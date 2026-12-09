import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import vercelConfig from '../../vercel.json';
import { catalogPathShouldRedirectHome, RETIRED_TC_STORE_SLUGS, type CatalogSlugs } from './catalogGone';
import { analyticsRedirectUrl } from './analyticsMove';
import { platformSunsetRedirect } from './platformSunset';
import slugSnapshot from './fixtures/catalog-slugs.snapshot.json';

const SLUGS = slugSnapshot as CatalogSlugs;
import { matchVercelRedirect, type RedirectRule } from './redirectChainSim';

const rules = vercelConfig.redirects as RedirectRule[];

const APEX = ['redevelopment.pro', 'malllist.pro', 'officelist.pro'] as const;
const WWW_OF: Record<string, string> = {
  'redevelopment.pro': 'www.redevelopment.pro',
  'malllist.pro': 'www.malllist.pro',
  'officelist.pro': 'www.officelist.pro',
};


const STATIC_EXT = /\.(js|css|png|jpe?g|svg|webp|ico|json|xml|txt|woff2?|map|pdf|html)$/;
const COMMON = ['/robots.txt', '/sitemap.xml', '/sitemap-index.xml', '/favicon.ico', '/favicon.svg', '/favicon.png', '/apple-touch-icon.png'];
function isMallsSitePath(pathname: string): boolean {
  const n = norm(pathname);
  return (
    n === '/' || n === '' || n === '/privacy' || n === '/favorites' || n.startsWith('/favorites/') ||
    n === '/minsk/tc' || n.startsWith('/minsk/tc/') || n.startsWith('/api') || n.startsWith('/_vercel') ||
    n.startsWith('/.well-known') || COMMON.includes(n) || STATIC_EXT.test(n)
  );
}
function isOfficesSitePath(pathname: string): boolean {
  const n = norm(pathname);
  return (
    n === '/' || n === '' || n === '/privacy' || n === '/favorites' || n.startsWith('/favorites/') ||
    n === '/minsk/bc' || n.startsWith('/minsk/bc/') || n === '/minsk/bcminsk' || n.startsWith('/minsk/bcminsk/') ||
    n === '/bc' || n.startsWith('/bc/') || n === '/minsk/minsk-mir' || n.startsWith('/minsk/minsk-mir/') ||
    n === '/rayon-minsk-mir' || n.startsWith('/api') || n.startsWith('/_vercel') || n.startsWith('/.well-known') ||
    COMMON.includes(n) || STATIC_EXT.test(n)
  );
}

const norm = (p: string) => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p);

/** Редиректы middleware на apex-хосте (после vercel.json). Возвращает следующий URL или null. */
function middlewareRedirect(urlStr: string): string | null {
  const u = new URL(urlStr);
  const host = u.host.replace(/^www\./, '');
  const analytics = analyticsRedirectUrl(u.host, u.pathname);
  if (analytics) return analytics + u.search;
  const sunset = platformSunsetRedirect(u.host, u.pathname);
  if (sunset) return sunset + u.search;
  const n = norm(u.pathname);
  if (host === 'malllist.pro') {
    if (n === '/minsk' || n === '/minsk/tc') return `https://malllist.pro/${u.search}`;
    if (isMallsSitePath(u.pathname) && catalogPathShouldRedirectHome(u.pathname, SLUGS)) return `https://malllist.pro/${u.search}`;
    return null;
  }
  if (host === 'officelist.pro') {
    if (n === '/minsk/bcminsk/depart' || n === '/minsk/bc/depart' || n === '/bc/depart') {
      return `https://officelist.pro/${u.search}`;
    }
    if (n === '/metodika' || n === '/minsk/bcminsk/metodika' || n === '/minsk/bc/metodika' || n === '/bc/metodika') {
      return `https://officelist.pro/minsk/analytics/metodika${u.search}`;
    }
    if (n === '/minsk' || n === '/minsk/bc') return `https://officelist.pro/${u.search}`;
    if (isOfficesSitePath(u.pathname) && catalogPathShouldRedirectHome(u.pathname, SLUGS)) return `https://officelist.pro/${u.search}`;
    return null;
  }
  if (host === 'redevelopment.pro') {
    if (n === '/minsk/tc') return `https://malllist.pro/${u.search}`;
    if (n === '/minsk/bc') return `https://officelist.pro/${u.search}`;
    const store = n.match(/^\/minsk\/tc\/store(?:\/([a-z0-9-]+))?$/);
    if (store) {
      if (!store[1] || RETIRED_TC_STORE_SLUGS.has(store[1])) return `https://malllist.pro/${u.search}`;
      return `https://malllist.pro${n}${u.search}`;
    }
    if (/^\/minsk\/(?:bc|bcminsk)\/depart$/.test(n)) return `https://officelist.pro/${u.search}`;
    if (/^\/minsk\/(?:bc|bcminsk)\/metodika$/.test(n)) {
      return `https://officelist.pro/minsk/analytics/metodika${u.search}`;
    }
  }
  return null;
}

interface Hop {
  kind: 'vercel' | 'middleware';
  to: string;
}

function simulate(start: string): { hops: Hop[]; final: string } {
  const hops: Hop[] = [];
  let cur = start;
  for (let i = 0; i < 8; i++) {
    const u = new URL(cur);
    const v = matchVercelRedirect(rules, u.host, u.pathname);
    if (v) {
      const d = new URL(v.destination);
      d.search = u.search;
      if (d.href !== cur) {
        hops.push({ kind: 'vercel', to: d.href });
        cur = d.href;
        continue;
      }
    }
    const m = middlewareRedirect(cur);
    if (!m || m === cur) break;
    hops.push({ kind: 'middleware', to: m });
    cur = m;
  }
  return { hops, final: cur };
}

function oldPaths(): string[] {
  const xml = readFileSync(new URL('../../public/sitemap-old.xml', import.meta.url), 'utf8');
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
}

function variants(path: string): string[] {
  return path.endsWith('/') || path === '/' ? [path] : [path, `${path}/`];
}

describe('цепочки редиректов: www и apex в один шаг', () => {
  const paths = oldPaths();
  const extra = [
    '/minsk',
    '/minsk/tc',
    '/minsk/bc',
    '/minsk/bcminsk',
    '/minsk/analytics',
    '/minsk/analytics/ofisy/arenda',
    '/minsk/bc/depart',
    '/minsk/bc/metodika',
    '/minsk/bcminsk/depart',
    '/minsk/tc/store',
    ...[...RETIRED_TC_STORE_SLUGS].map((s) => `/minsk/tc/store/${s}`),
  ];
  const all = [...new Set([...paths, ...extra])].flatMap(variants);

  it('в списке старых адресов 748 URL', () => {
    expect(paths.length).toBe(748);
  });

  it.each(APEX)('%s и его www: каждый старый адрес и служебный путь — не больше одного перехода', (apex) => {
    const bad: string[] = [];
    for (const host of [apex, WWW_OF[apex]]) {
      for (const p of all) {
        const { hops } = simulate(`https://${host}${p}`);
        if (hops.length > 1) bad.push(`${host}${p} => ${hops.map((h) => `${h.kind} ${h.to}`).join(' | ')}`);
      }
    }
    expect(bad, bad.slice(0, 10).join('\n')).toEqual([]);
  });

  it('www и apex одного домена приходят на один и тот же конечный адрес', () => {
    const bad: string[] = [];
    for (const apex of APEX) {
      for (const p of all) {
        const a = simulate(`https://${apex}${p}`).final;
        const w = simulate(`https://${WWW_OF[apex]}${p}`).final;
        const strip = (x: string) => x.replace(/\/$/, '');
        if (strip(a) !== strip(w)) bad.push(`${p}: apex ${a} / www ${w}`);
      }
    }
    expect(bad, bad.slice(0, 10).join('\n')).toEqual([]);
  });

  it('примеры из задачи: один 308 сразу на конечный адрес', () => {
    const cases: Array<[string, string]> = [
      ['https://www.malllist.pro/minsk/tc/store/veloparkovka', 'https://malllist.pro/'],
      ['https://www.malllist.pro/minsk', 'https://malllist.pro/'],
      ['https://www.malllist.pro/minsk/tc/store', 'https://malllist.pro/'],
      ['https://www.officelist.pro/minsk/bcminsk/abk-park', 'https://officelist.pro/minsk/bc/abk-park'],
      ['https://www.redevelopment.pro/minsk/analytics/ofisy/arenda/', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['https://redevelopment.pro/minsk/analytics/torgovye/prodazha', 'https://malllist.pro/minsk/analytics/torgovye/prodazha'],
      ['https://www.officelist.pro/minsk/analytics', 'https://officelist.pro/minsk/analytics'],
      ['https://malllist.pro/minsk/analytics/torgovye/arenda/', 'https://malllist.pro/minsk/analytics/torgovye/arenda'],
      ['https://www.officelist.pro/minsk/bcminsk/depart', 'https://officelist.pro/'],
      ['https://officelist.pro/minsk/bcminsk/depart/', 'https://officelist.pro/'],
      ['https://www.officelist.pro/minsk/bcminsk/metodika/', 'https://officelist.pro/minsk/analytics/metodika'],
      ['https://officelist.pro/metodika', 'https://officelist.pro/minsk/analytics/metodika'],
      ['https://www.officelist.pro/minsk/analytics/sklady/arenda/', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['https://redevelopment.pro/', 'https://officelist.pro/'],
      ['https://www.redevelopment.pro/', 'https://officelist.pro/'],
      ['https://redevelopment.pro/metodika', 'https://officelist.pro/minsk/analytics/metodika'],
      ['https://redevelopment.pro/metodika/', 'https://officelist.pro/minsk/analytics/metodika'],
      ['https://www.redevelopment.pro/metodika/', 'https://officelist.pro/minsk/analytics/metodika'],
      ['https://redevelopment.pro/bc/port/', 'https://officelist.pro/minsk/bc/port'],
      ['https://www.redevelopment.pro/bc/port/', 'https://officelist.pro/minsk/bc/port'],
      ['https://redevelopment.pro/minsk/bc/port/', 'https://officelist.pro/minsk/bc/port'],
      ['https://www.redevelopment.pro/minsk/bc/port/', 'https://officelist.pro/minsk/bc/port'],
      ['https://redevelopment.pro/minsk/tc/dana-mall/', 'https://malllist.pro/minsk/tc/dana-mall'],
      ['https://www.redevelopment.pro/minsk/tc/dana-mall/', 'https://malllist.pro/minsk/tc/dana-mall'],
      ['https://www.redevelopment.pro/minsk/', 'https://officelist.pro/'],
      ['https://redevelopment.pro/privacy/', 'https://officelist.pro/privacy'],
      ['https://www.redevelopment.pro/minsk/one/', 'https://officelist.pro/'],
      ['https://redevelopment.pro/minsk/analytics/metodika/', 'https://officelist.pro/minsk/analytics/metodika'],
      ['https://www.redevelopment.pro/minsk/analytics/minsk-mir', 'https://malllist.pro/minsk/analytics'],
      ['https://redevelopment.pro/minsk/analytics/rajony/', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['https://www.malllist.pro/minsk/analytics/ofisy/arenda', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['https://www.officelist.pro/minsk', 'https://officelist.pro/'],
    ];
    for (const [from, to] of cases) {
      const r = simulate(from);
      expect(r.hops.length, from).toBe(1);
      expect(r.final, from).toBe(to);
    }
  });

  it('публичные страницы redevelopment.pro — один переход на живой адрес', () => {
    const office = 'https://officelist.pro';
    const mall = 'https://malllist.pro';
    const cases: Array<[string, string]> = [
      ['/', `${office}/`],
      ['/minsk', `${office}/`],
      ['/minsk/one', `${office}/`],
      ['/minsk/some-object', `${office}/`],
      ['/privacy', `${office}/privacy`],
      ['/offer', `${office}/offer`],
      ['/requisites', `${office}/requisites`],
      ['/license/zuev', `${office}/license/zuev`],
      ['/minsk/analytics', `${office}/minsk/analytics`],
      ['/minsk/analytics/metodika', `${office}/minsk/analytics/metodika`],
      ['/minsk/analytics/metodika/extra', `${office}/minsk/analytics/metodika`],
      ['/minsk/analytics/sklady', `${office}/minsk/analytics/ofisy/arenda`],
      ['/minsk/analytics/sklady/arenda', `${office}/minsk/analytics/ofisy/arenda`],
      ['/minsk/analytics/sklady/prodazha', `${office}/minsk/analytics/ofisy/prodazha`],
      ['/minsk/analytics/sklady/arenda/extra', `${office}/minsk/analytics/ofisy/arenda`],
      ['/minsk/analytics/mashinomesta', `${office}/minsk/analytics/ofisy/arenda`],
      ['/minsk/analytics/mashinomesta/prodazha', `${office}/minsk/analytics/ofisy/prodazha`],
      ['/minsk/analytics/minsk-mir', `${mall}/minsk/analytics`],
      ['/minsk/analytics/minsk-mir/extra', `${mall}/minsk/analytics`],
      ['/minsk/analytics/rajony', `${office}/minsk/analytics/ofisy/arenda`],
      ['/minsk/analytics/rajony/extra', `${office}/minsk/analytics/ofisy/arenda`],
      ['/minsk/analytics/unknown', `${office}/minsk/analytics`],
      ['/legacy-slug', `${office}/`],
    ];
    for (const [path, dest] of cases) {
      for (const host of ['redevelopment.pro', 'www.redevelopment.pro']) {
        for (const slash of path === '/' ? [''] : ['', '/']) {
          const from = `https://${host}${path}${slash}`;
          const r = simulate(from);
          expect(r.hops.length, from).toBe(1);
          expect(r.final, from).toBe(dest);
        }
      }
    }
    for (const path of ['/admin', '/admin/leads', '/api/foo', '/plan/token', '/tz/t', '/estimate/t', '/summary/t', '/business-upload', '/favorites/abc']) {
      const apex = simulate(`https://redevelopment.pro${path}`);
      expect(apex.hops, path).toEqual([]);
      const www = simulate(`https://www.redevelopment.pro${path}`);
      expect(www.final, path).toBe(`https://redevelopment.pro${path}`);
      expect(www.hops.length, path).toBeLessThanOrEqual(1);
    }
  });

  it('все редиректы постоянные (308), ответов 410 нет', () => {
    for (const r of rules) {
      expect(r.permanent).toBe(true);
      expect((r as { statusCode?: number }).statusCode).toBeUndefined();
    }
  });
});
