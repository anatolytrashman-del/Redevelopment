import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  UMAMI_LOADER_TAG,
  UMAMI_SERVICE_PATH_RE,
  UMAMI_WEBSITE_IDS,
  applyUmamiTracker,
  ensureUmamiLoader,
  hasUmamiLoader,
  isUmamiServicePath,
  isUmamiServiceShell,
  stripUmamiLoader,
  umamiWebsiteIdForHost,
} from './umamiTracker.mjs';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPTS_DIR, '..');
const INDEX_HTML = readFileSync(join(ROOT, 'index.html'), 'utf8');

const LOADER_BODY = /^<script[^>]*>([\s\S]*)<\/script>$/.exec(UMAMI_LOADER_TAG)[1];

/**
 * Выполняет тело загрузчика в изолированном контексте с поддельными
 * window/location/document. Возвращает вставленные скрипты и window.
 */
function runLoader({ host = 'officelist.pro', path = '/', search = '', bot = false } = {}) {
  const appended = [];
  const location = { hostname: host, pathname: path, search, href: `https://${host}${path}${search}` };
  const document = {
    createElement(tag) {
      const attrs = {};
      return {
        tag,
        attrs,
        setAttribute(k, v) {
          attrs[k] = String(v);
        },
      };
    },
    head: {
      appendChild(el) {
        appended.push(el);
      },
    },
  };
  const window = { __isLikelyBot: bot };
  const ctx = vm.createContext({ window, location, document, URL });
  vm.runInContext(LOADER_BODY, ctx);
  return { appended, window };
}

const PUBLIC_PAGE = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <script type="text/javascript" id="vercel-analytics-gate">window.x = 1;</script>
  </head>
  <body><div id="root"></div></body>
</html>
`;

describe('index.html ↔ UMAMI_LOADER_TAG', () => {
  it('index.html содержит тег ровно один раз и байт-в-байт', () => {
    expect(INDEX_HTML.split(UMAMI_LOADER_TAG)).toHaveLength(2);
    expect(INDEX_HTML.match(/id="umami-loader"/g)).toHaveLength(1);
  });

  it('загрузчик в <head>, после гейта Vercel Analytics', () => {
    const at = INDEX_HTML.indexOf(UMAMI_LOADER_TAG);
    expect(at).toBeGreaterThan(INDEX_HTML.indexOf('id="vercel-analytics-gate"'));
    expect(at).toBeLessThan(INDEX_HTML.indexOf('</head>'));
  });

  it('applyUmamiTracker не меняет актуальный index.html', () => {
    expect(applyUmamiTracker(INDEX_HTML, 'index.html')).toBe(INDEX_HTML);
  });

  it('регулярка служебных путей в теге та же, что UMAMI_SERVICE_PATH_RE', () => {
    const m = /var service = \/(.+)\/;\n/.exec(UMAMI_LOADER_TAG);
    expect(m).not.toBeNull();
    expect(m[1]).toBe(UMAMI_SERVICE_PATH_RE.source);
  });

  it('в теге нет «</script>» внутри тела (ленивый захват безопасен)', () => {
    expect(LOADER_BODY).not.toMatch(/<\/script/i);
  });
});

describe('загрузчик в браузере (vm)', () => {
  it.each(Object.entries(UMAMI_WEBSITE_IDS))('%s → свой data-website-id', (host, id) => {
    const { appended, window } = runLoader({ host, path: '/minsk/bc' });
    expect(appended.map((s) => s.src)).toEqual(['/_m/s.js', '/_m/e.js']);
    const [s, e] = appended;
    expect(s.defer).toBe(true);
    expect(s.attrs).toEqual({
      'data-website-id': id,
      'data-host-url': '/_m',
      'data-exclude-hash': 'true',
      'data-before-send': '__umamiBeforeSend',
    });
    expect(e.attrs).toEqual({});
    expect(typeof window.__umamiBeforeSend).toBe('function');
    expect(umamiWebsiteIdForHost(host)).toBe(id);
  });

  it('ids: lobsters / officelist / malllist / redevelopment и www-алиасы совпадают', () => {
    expect(UMAMI_WEBSITE_IDS['lobsters.pro']).toBe('062c8d8f-e524-49c5-a869-8b46735194eb');
    expect(UMAMI_WEBSITE_IDS['officelist.pro']).toBe('909e296b-da6c-4919-a455-76ba3461efb6');
    expect(UMAMI_WEBSITE_IDS['malllist.pro']).toBe('90dba21d-f215-45e4-98b8-1148b50d8d30');
    expect(UMAMI_WEBSITE_IDS['redevelopment.pro']).toBe('3ed22932-61c1-419b-abe2-01fc541c71b4');
    for (const host of ['lobsters.pro', 'officelist.pro', 'malllist.pro', 'redevelopment.pro']) {
      expect(UMAMI_WEBSITE_IDS[`www.${host}`]).toBe(UMAMI_WEBSITE_IDS[host]);
    }
  });

  it.each(['redevelopment-git-preview-x.vercel.app', 'localhost', '127.0.0.1', 'example.com', 'officelist.pro.evil.com', 'matreshka-crm.ru'])(
    'неизвестный хост %s — трекера нет',
    (host) => {
      const { appended, window } = runLoader({ host });
      expect(appended).toHaveLength(0);
      expect(window.__umamiBeforeSend).toBeUndefined();
      expect(umamiWebsiteIdForHost(host)).toBeNull();
    },
  );

  const SERVICE = [
    '/admin',
    '/admin/',
    '/admin/leads',
    '/420',
    '/420/x',
    '/tasks',
    '/tasks/1',
    '/platform',
    '/platform/clients',
    '/tz/abc',
    '/tz.html',
    '/estimate/x',
    '/plan/token',
    '/summary/1',
    '/business-upload/1',
    '/favorites/abc',
    '/pitch',
    '/nl/',
  ];
  const PUBLIC = ['/', '/minsk/bc', '/minsk/tc/galleria', '/favorites', '/administrator', '/planirovka', '/tasks-list', '/nlx', '/privacy'];

  it.each(SERVICE)('служебный путь %s — трекера нет', (path) => {
    expect(runLoader({ path }).appended).toHaveLength(0);
    expect(isUmamiServicePath(path)).toBe(true);
  });

  it.each(PUBLIC)('публичный путь %s — трекер есть', (path) => {
    expect(runLoader({ path }).appended).toHaveLength(2);
    expect(isUmamiServicePath(path)).toBe(false);
  });

  it('?prerender=1 и __isLikelyBot — трекера нет', () => {
    expect(runLoader({ search: '?prerender=1' }).appended).toHaveLength(0);
    expect(runLoader({ search: '?a=b&prerender=1' }).appended).toHaveLength(0);
    expect(runLoader({ bot: true }).appended).toHaveLength(0);
  });

  it('beforeSend режет SPA-переходы на служебные пути', () => {
    const { window } = runLoader({ host: 'officelist.pro', path: '/minsk/bc' });
    const send = window.__umamiBeforeSend;
    const pub = { url: '/minsk/bc/arenda' };
    expect(send('event', pub)).toBe(pub);
    expect(send('event', { url: '/admin/leads' })).toBeNull();
    expect(send('event', { url: 'https://officelist.pro/tz/123?x=1' })).toBeNull();
    expect(send('event', { url: '/favorites/abc' })).toBeNull();
    // без url — по текущему location (публичный)
    const noUrl = { name: 'cta' };
    expect(send('event', noUrl)).toBe(noUrl);
  });
});

describe('ensure / strip / apply', () => {
  it('ensureUmamiLoader вставляет перед </head> и идемпотентен', () => {
    const once = ensureUmamiLoader(PUBLIC_PAGE);
    expect(once.split(UMAMI_LOADER_TAG)).toHaveLength(2);
    expect(once.indexOf(UMAMI_LOADER_TAG)).toBeLessThan(once.indexOf('</head>'));
    expect(ensureUmamiLoader(once)).toBe(once);
  });

  it('старую версию заменяет на месте, дубликаты схлопывает', () => {
    const old = '<script type="text/javascript" id="umami-loader">/* old */</script>';
    const html = PUBLIC_PAGE.replace('</head>', `  ${old}\n    ${old}\n  </head>`);
    const out = ensureUmamiLoader(html);
    expect(out).not.toContain('/* old */');
    expect(out.match(/id="umami-loader"/g)).toHaveLength(1);
    expect(out).toContain(UMAMI_LOADER_TAG);
  });

  it('HTML без </head> не трогается', () => {
    expect(ensureUmamiLoader('<p>fragment</p>')).toBe('<p>fragment</p>');
  });

  it('stripUmamiLoader убирает загрузчик целиком и идемпотентен', () => {
    const stripped = stripUmamiLoader(INDEX_HTML);
    expect(hasUmamiLoader(stripped)).toBe(false);
    expect(stripped).not.toContain('/_m/s.js');
    expect(stripUmamiLoader(stripped)).toBe(stripped);
    // остальное на месте
    expect(stripped).toContain('id="vercel-analytics-gate"');
    expect(stripUmamiLoader(ensureUmamiLoader(PUBLIC_PAGE))).toBe(PUBLIC_PAGE);
  });

  it('isUmamiServiceShell', () => {
    for (const p of [
      'admin/index.html',
      'admin/leads/index.html',
      '420/index.html',
      'tasks/index.html',
      'platform/index.html',
      'pitch/index.html',
      'nl/index.html',
      'platform-admin.html',
      'matreshka.html',
      'tz.html',
      'estimate.html',
      'plan.html',
      'summary.html',
      'business-upload.html',
      'favorites.html',
      '/admin/index.html',
      'admin\\index.html',
    ]) {
      expect(isUmamiServiceShell(p), p).toBe(true);
    }
    for (const p of ['index.html', '404.html', 'minsk/bc/index.html', 'administrator/index.html', 'plans.html']) {
      expect(isUmamiServiceShell(p), p).toBe(false);
    }
  });

  it('applyUmamiTracker: публичные — с загрузчиком, служебные — без, прочая статика — как есть', () => {
    const withLoader = ensureUmamiLoader(PUBLIC_PAGE);
    expect(applyUmamiTracker(PUBLIC_PAGE, 'minsk/bc/index.html')).toBe(withLoader);
    expect(applyUmamiTracker(withLoader, 'minsk/bc/index.html')).toBe(withLoader);
    for (const shell of ['admin/index.html', 'admin/leads/index.html', 'platform-admin.html', 'matreshka.html', 'tz.html', 'platform/x/index.html']) {
      const out = applyUmamiTracker(withLoader, shell);
      expect(hasUmamiLoader(out), shell).toBe(false);
      expect(applyUmamiTracker(out, shell)).toBe(out);
    }
    const plain = '<html><head><title>Закупки</title></head><body></body></html>';
    expect(applyUmamiTracker(plain, 'zakupki.html')).toBe(plain);
  });
});

describe('генераторы шеллов снимают загрузчик', () => {
  function withDist(fn) {
    const dir = mkdtempSync(join(tmpdir(), 'umami-shells-'));
    try {
      mkdirSync(join(dir, 'dist'));
      const page = applyUmamiTracker(INDEX_HTML, 'index.html');
      expect(hasUmamiLoader(page)).toBe(true);
      writeFileSync(join(dir, 'dist', 'index.html'), page);
      writeFileSync(join(dir, 'dist', '404.html'), page);
      fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  function run(script, cwd) {
    const r = spawnSync(process.execPath, [join(SCRIPTS_DIR, script)], { cwd, encoding: 'utf8' });
    expect(r.status, `${script}: ${r.stderr}`).toBe(0);
  }

  it('generate-matreshka-shell: matreshka.html и platform-admin.html без Umami', () => {
    withDist((dir) => {
      run('generate-matreshka-shell.mjs', dir);
      for (const f of ['matreshka.html', 'platform-admin.html']) {
        const html = readFileSync(join(dir, 'dist', f), 'utf8');
        expect(hasUmamiLoader(html), f).toBe(false);
        expect(html, f).not.toContain('/_m/');
      }
    });
  });

  it('generate-admin-shells: dist/admin/** без Umami', () => {
    withDist((dir) => {
      run('generate-admin-shells.mjs', dir);
      for (const f of ['admin/index.html', 'admin/leads/index.html', 'admin/settings/index.html']) {
        const html = readFileSync(join(dir, 'dist', f), 'utf8');
        expect(hasUmamiLoader(html), f).toBe(false);
        expect(html, f).toContain('noindex, nofollow');
      }
    });
  });
});
