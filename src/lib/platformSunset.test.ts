import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { platformSunsetRedirect } from './platformSunset';

const ROBOTS = readFileSync(new URL('../../public/robots.txt', import.meta.url), 'utf8');
const SITEMAP = readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');
const APP = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

/** Уже живые страницы. Методику на проде может ещё не быть — её проверяет маршрут и sitemap-источник. */
const LIVE_TARGETS = [
  'https://officelist.pro/',
  'https://officelist.pro/minsk/analytics',
  'https://officelist.pro/minsk/analytics/ofisy/arenda',
  'https://officelist.pro/minsk/analytics/ofisy/prodazha',
  'https://officelist.pro/privacy',
  'https://malllist.pro/',
  'https://malllist.pro/minsk/analytics',
  'https://malllist.pro/minsk/analytics/torgovye/arenda',
  'https://malllist.pro/minsk/analytics/torgovye/prodazha',
];

describe('вывод redevelopment.pro из поиска', () => {
  it('служебные пути и превью не уводятся на каталоги', () => {
    for (const path of ['/admin', '/admin/leads', '/api/cron', '/plan/abc', '/tz/abc', '/estimate/abc', '/summary/abc', '/business-upload', '/favorites/abc', '/robots.txt', '/sitemap.xml']) {
      expect(platformSunsetRedirect('redevelopment.pro', path), path).toBeNull();
      expect(platformSunsetRedirect('www.redevelopment.pro', path), path).toBeNull();
    }
    expect(platformSunsetRedirect('preview.vercel.app', '/')).toBeNull();
    expect(platformSunsetRedirect('redevelopment.pro', '/minsk/bc/titan')).toBeNull();
    expect(platformSunsetRedirect('redevelopment.pro', '/minsk/tc/dana-mall')).toBeNull();
  });

  it('шесть страниц аналитики не ссылаются на redevelopment.pro', () => {
    const files = [
      '../pages/OfficeAnalyticsPage.tsx',
      '../pages/RetailAnalyticsPage.tsx',
      '../pages/SegmentAnalyticsIndex.tsx',
    ];
    for (const file of files) {
      const src = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(src, file).not.toContain('redevelopment.pro');
    }
    const meta = readFileSync(new URL('./pageMeta.ts', import.meta.url), 'utf8');
    expect(meta).toContain("license: 'https://officelist.pro/minsk/analytics/metodika'");
    expect(meta).not.toContain('redevelopment.pro/minsk/analytics');
  });

  it('sitemap платформы без публичных URL, robots их не закрывает', () => {
    expect(SITEMAP).not.toContain('redevelopment.pro');
    expect(ROBOTS).not.toMatch(/Disallow:\s*\/minsk/);
    expect(ROBOTS).not.toMatch(/Disallow:\s*\/$/m);
    expect(ROBOTS).toMatch(/Disallow:\s*\/admin/);
    expect(APP).toContain('path="/minsk/analytics/metodika"');
  });

  it('живые цели отвечают 200', async () => {
    for (const url of LIVE_TARGETS) {
      const res = await fetch(url, { redirect: 'manual' });
      expect(res.status, url).toBe(200);
    }
  }, 60_000);
});
