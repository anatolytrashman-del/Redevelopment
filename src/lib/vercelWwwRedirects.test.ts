import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Redirect {
  source: string;
  destination: string;
  permanent?: boolean;
  has?: Array<{ type: string; value?: string }>;
}

const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as { redirects: Redirect[] };
const hostOf = (r: Redirect) => r.has?.find((h) => h.type === 'host')?.value;

// SEO 09.12.2026: у www.malllist.pro и www.officelist.pro пути должны уходить одним 308 сразу
// на конечный адрес. Конкретные правила стоят раньше общего www → apex.
describe.each(['www.malllist.pro', 'www.officelist.pro'])('vercel.json: %s', (host) => {
  const rules = vercel.redirects.map((r, index) => ({ r, index })).filter(({ r }) => hostOf(r) === host);
  const catchAll = rules.find(({ r }) => r.source === '/(.*)');

  it('общий www → apex есть и стоит после всех конкретных правил', () => {
    expect(catchAll).toBeDefined();
    for (const { index } of rules) expect(index).toBeLessThanOrEqual(catchAll!.index);
  });

  it('все правила — 308 на абсолютный адрес без www', () => {
    for (const { r } of rules) {
      expect(r.permanent).toBe(true);
      expect(r.destination).toMatch(/^https:\/\/(?!www\.)[a-z.]+\//);
    }
  });
});

describe('vercel.json: www.officelist.pro, пути, которые на apex обрабатывает middleware', () => {
  const has = (source: string, destination: string) =>
    vercel.redirects.some((r) => hostOf(r) === 'www.officelist.pro' && r.source === source && r.destination === destination);

  it('офисная аналитика остаётся на officelist, bcminsk/depart — на свою страницу', () => {
    expect(has('/minsk/analytics{/}?', 'https://officelist.pro/minsk/analytics')).toBe(true);
    expect(has('/minsk/analytics/ofisy/arenda{/}?', 'https://officelist.pro/minsk/analytics/ofisy/arenda')).toBe(true);
    expect(has('/minsk/analytics/torgovye/arenda{/}?', 'https://malllist.pro/minsk/analytics/torgovye/arenda')).toBe(true);
    expect(has('/minsk/analytics/:path*', 'https://officelist.pro/minsk/analytics')).toBe(true);
    expect(has('/minsk/bc/depart{/}?', 'https://officelist.pro/')).toBe(true);
    expect(has('/minsk/bcminsk/depart{/}?', 'https://officelist.pro/')).toBe(true);
    expect(has('/minsk/bcminsk/metodika{/}?', 'https://officelist.pro/minsk/analytics/metodika')).toBe(true);
  });
});
