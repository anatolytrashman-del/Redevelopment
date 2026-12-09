import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyBase,
  canonicalHref,
  executeCheck,
  loadChecks,
  renderReport,
  resolveAgainst,
  sitemapLocs,
  summaryLine,
  tallyResults,
} from './run.mjs';
import { parseYaml } from './yaml.mjs';

function response({ status = 200, location, body = '' } = {}) {
  const headers = {};
  if (location) headers.location = location;
  return new Response(body, { status, headers });
}

describe('parseYaml', () => {
  it('читает вложенный список проверок и не путает двоеточие в тексте', () => {
    const doc = parseYaml(`
# комментарий
checks:
  - id: home
    kind: page
    url: https://redevelopment.pro/
    status: 200
    optional_until_deployed: false
    contains:
      - Где дороже и дешевле: районы Минска
    not_contains:
      - text: Загружаем каталог
        in: main
`);
    expect(doc.checks).toHaveLength(1);
    expect(doc.checks[0].url).toBe('https://redevelopment.pro/');
    expect(doc.checks[0].status).toBe(200);
    expect(doc.checks[0].optional_until_deployed).toBe(false);
    expect(doc.checks[0].contains).toEqual(['Где дороже и дешевле: районы Минска']);
    expect(doc.checks[0].not_contains).toEqual([{ text: 'Загружаем каталог', in: 'main' }]);
  });
});

describe('loadChecks', () => {
  const yaml = readFileSync(new URL('./checks.yml', import.meta.url), 'utf8');
  const checks = loadChecks(yaml);

  it('держит короткий осмысленный список', () => {
    expect(checks.length).toBeGreaterThanOrEqual(40);
    expect(checks.length).toBeLessThanOrEqual(80);
    expect(new Set(checks.map((check) => check.id)).size).toBe(checks.length);
  });

  it('у каждого редиректа есть точный location, у карты — present или absent', () => {
    for (const check of checks) {
      expect(check.url.startsWith('https://')).toBe(true);
      if (check.kind === 'page' && (check.status === 301 || check.status === 308)) {
        expect(check.location, check.id).toMatch(/^https:\/\//);
        expect(check.hops, check.id).toBe(1);
      }
      if (check.kind === 'sitemap') {
        expect(check.present.length + check.absent.length, check.id).toBeGreaterThan(0);
      }
    }
  });

  it('подменяет origin у url, location, canonical и адресов карты', () => {
    const [home] = loadChecks(
      `
checks:
  - id: home
    kind: page
    url: https://redevelopment.pro/minsk
    status: 308
    location: https://officelist.pro/minsk/bc/port
    canonical: https://redevelopment.pro/minsk
  - id: map
    kind: sitemap
    url: https://redevelopment.pro/sitemap.xml
    present:
      - https://redevelopment.pro/
    absent:
      - https://officelist.pro/minsk/bc/port
`,
      { base: 'https://redevelopment.pro=https://preview.example, https://officelist.pro=https://offices.example' },
    );
    expect(home.url).toBe('https://preview.example/minsk');
    expect(home.location).toBe('https://offices.example/minsk/bc/port');
    const map = loadChecks(
      `
checks:
  - id: map
    kind: sitemap
    url: https://redevelopment.pro/sitemap.xml
    absent:
      - https://officelist.pro/minsk/bc/port
`,
      { base: 'https://officelist.pro=https://offices.example' },
    )[0];
    expect(map.url).toBe('https://redevelopment.pro/sitemap.xml');
    expect(map.absent).toEqual(['https://offices.example/minsk/bc/port']);
  });
});

describe('executeCheck', () => {
  it('редирект: один прыжок на 200 и точный Location, относительный тоже', async () => {
    const [check] = loadChecks(`
checks:
  - id: minsk
    kind: page
    url: https://officelist.pro/minsk
    status: 308
    location: https://officelist.pro/
`);
    const result = await executeCheck(check, {
      fetchImpl: async (url) => {
        if (url === 'https://officelist.pro/minsk') return response({ status: 308, location: '/' });
        if (url === 'https://officelist.pro/') return response({ status: 200, body: '<h1>ok</h1>' });
        throw new Error(url);
      },
    });
    expect(result.result).toBe('PASS');
    expect(result.hops).toBe(1);
    expect(result.got).toBe('308→200');
  });

  it('второй прыжок вместо конечного 200 — сбой', async () => {
    const [check] = loadChecks(`
checks:
  - id: www
    kind: page
    url: https://www.redevelopment.pro/
    status: 308
    location: https://redevelopment.pro/
`);
    const result = await executeCheck(check, {
      fetchImpl: async (url) => {
        if (url === 'https://www.redevelopment.pro/') {
          return response({ status: 308, location: 'https://redevelopment.pro/' });
        }
        return response({ status: 308, location: 'https://redevelopment.pro/minsk' });
      },
    });
    expect(result.result).toBe('FAIL');
    expect(result.hops).toBe(2);
    expect(result.reasons.join(' ')).toMatch(/после редиректа/);
  });

  it('несовпавший Location — сбой', async () => {
    const [check] = loadChecks(`
checks:
  - id: old
    kind: page
    url: https://redevelopment.pro/minsk/bc
    status: 308
    location: https://officelist.pro/
`);
    const result = await executeCheck(check, {
      fetchImpl: async () => response({ status: 308, location: 'https://officelist.pro/minsk/bc' }),
    });
    expect(result.result).toBe('FAIL');
    expect(result.reasons.join(' ')).toMatch(/Location/);
  });

  it('200 с текстом в main, canonical относительный', async () => {
    const [check] = loadChecks(`
checks:
  - id: page
    kind: page
    url: https://officelist.pro/minsk/analytics
    status: 200
    contains:
      - Аналитика рынка офисов Минска
    not_contains:
      - text: Загружаем каталог
        in: main
    canonical: https://officelist.pro/minsk/analytics
`);
    const html = `<html><head><link rel="canonical" href="/minsk/analytics"></head>
      <body><main><h1>Аналитика рынка офисов Минска</h1></main>
      <p>Загружаем каталог</p></body></html>`;
    const result = await executeCheck(check, {
      fetchImpl: async () => response({ status: 200, body: html }),
    });
    expect(result.result).toBe('PASS');
    expect(result.hops).toBe(0);
  });

  it('заглушка в main — сбой', async () => {
    const [check] = loadChecks(`
checks:
  - id: card
    kind: page
    url: https://officelist.pro/
    status: 200
    not_contains:
      - text: Загружаем каталог
        in: main
`);
    const html = '<main><p>Загружаем каталог…</p></main>';
    const result = await executeCheck(check, {
      fetchImpl: async () => response({ status: 200, body: html }),
    });
    expect(result.result).toBe('FAIL');
    expect(result.reasons.join(' ')).toMatch(/Загружаем каталог/);
  });

  it('sitemap: есть нужные адреса и нет лишних', async () => {
    const [check] = loadChecks(`
checks:
  - id: map
    kind: sitemap
    url: https://redevelopment.pro/sitemap.xml
    present:
      - https://redevelopment.pro/
    absent:
      - https://officelist.pro/minsk/analytics/ofisy/arenda
`);
    const xml = `<urlset>
      <loc>https://redevelopment.pro/</loc>
      <loc>https://redevelopment.pro/minsk</loc>
    </urlset>`;
    const ok = await executeCheck(check, {
      fetchImpl: async () => response({ status: 200, body: xml }),
    });
    expect(ok.result).toBe('PASS');
    const bad = await executeCheck(check, {
      fetchImpl: async () =>
        response({
          status: 200,
          body: '<urlset><loc>https://officelist.pro/minsk/analytics/ofisy/arenda</loc></urlset>',
        }),
    });
    expect(bad.result).toBe('FAIL');
    expect(bad.reasons.join(' ')).toMatch(/нет https:\/\/redevelopment\.pro\//);
    expect(bad.reasons.join(' ')).toMatch(/лишний/);
  });

  it('404 проходит, если статус и текст совпали', async () => {
    const [check] = loadChecks(`
checks:
  - id: missing
    kind: page
    url: https://redevelopment.pro/nope
    status: 404
    contains:
      - Страница не найдена
`);
    const result = await executeCheck(check, {
      fetchImpl: async () => response({ status: 404, body: '<h1>Страница не найдена</h1>' }),
    });
    expect(result.result).toBe('PASS');
  });

  it('optional_until_deployed не красит прогон, 410 красит всегда', async () => {
    const checks = loadChecks(`
checks:
  - id: later
    kind: page
    url: https://officelist.pro/minsk/analytics
    status: 200
    optional_until_deployed: true
  - id: gone
    kind: page
    url: https://officelist.pro/gone
    status: 404
    optional_until_deployed: true
`);
    const later = await executeCheck(checks[0], {
      fetchImpl: async () => response({ status: 404, body: 'no' }),
    });
    const gone = await executeCheck(checks[1], {
      fetchImpl: async () => response({ status: 410, body: 'gone' }),
    });
    expect(later.result).toBe('OPTIONAL');
    expect(gone.result).toBe('FAIL');
    const tally = tallyResults([later, gone]);
    expect(tally).toMatchObject({ pass: 0, fail: 1, optional: 1, exitCode: 1 });
    expect(summaryLine(tally)).toBe('PASS 0 / FAIL 1');
  });

  it('сетевая ошибка повторяется один раз и затем проходит', async () => {
    const [check] = loadChecks(`
checks:
  - id: home
    kind: page
    url: https://redevelopment.pro/
    status: 200
`);
    let calls = 0;
    const result = await executeCheck(check, {
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) throw new Error('socket hang up');
        return response({ status: 200, body: 'ok' });
      },
    });
    expect(calls).toBe(2);
    expect(result.result).toBe('PASS');
  });

  it('повторный таймаут — сбой, не бесконечный цикл', async () => {
    const [check] = loadChecks(`
checks:
  - id: home
    kind: page
    url: https://redevelopment.pro/
    status: 200
`);
    let calls = 0;
    const result = await executeCheck(check, {
      timeoutMs: 20,
      fetchImpl: (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          calls += 1;
          signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'TimeoutError';
            reject(error);
          });
        }),
    });
    expect(calls).toBe(2);
    expect(result.result).toBe('FAIL');
    expect(result.got).toBe('error');
    expect(result.reasons.join(' ')).toMatch(/таймаут/);
  });
});

describe('отчёт', () => {
  it('рисует таблицу и строку PASS / FAIL', () => {
    const markdown = renderReport([
      { id: 'home', url: 'https://redevelopment.pro/', expected: '200', got: '200', hops: 0, result: 'PASS', reasons: [] },
      { id: 'old', url: 'https://redevelopment.pro/minsk/bc', expected: '308 https://officelist.pro/', got: '404', hops: 0, result: 'FAIL', reasons: ['статус 404, ждали 308'] },
    ]);
    expect(markdown).toContain('| URL | expected | got | hops | result |');
    expect(markdown).toContain('PASS 1 / FAIL 1');
    expect(markdown).toContain('статус 404, ждали 308');
  });
});

describe('мелочи разбора HTML', () => {
  it('canonical и loc и относительный Location', () => {
    expect(canonicalHref('<link href="/minsk/analytics" rel="canonical">')).toBe('/minsk/analytics');
    expect(resolveAgainst('/', 'https://officelist.pro/minsk')).toBe('https://officelist.pro/');
    expect(sitemapLocs('<loc> https://redevelopment.pro/ </loc>')).toEqual(['https://redevelopment.pro/']);
    expect(applyBase('https://redevelopment.pro/minsk', '')).toBe('https://redevelopment.pro/minsk');
  });
});
