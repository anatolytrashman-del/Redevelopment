import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OFFICELIST_INDEXABLE_HUBS, appendIndexableHubs } from './officelist-indexable-hubs.mjs';

describe('индексируемые хабы officelist', () => {
  it('49 живых адресов, все под /minsk/bc/', () => {
    expect(OFFICELIST_INDEXABLE_HUBS).toHaveLength(49);
    expect(new Set(OFFICELIST_INDEXABLE_HUBS).size).toBe(49);
    for (const path of OFFICELIST_INDEXABLE_HUBS) {
      expect(path.startsWith('/minsk/bc/')).toBe(true);
      expect(path.endsWith('/')).toBe(false);
    }
    expect(OFFICELIST_INDEXABLE_HUBS).toContain('/minsk/bc/analytics');
    expect(OFFICELIST_INDEXABLE_HUBS).toContain('/minsk/bc/guide');
    expect(OFFICELIST_INDEXABLE_HUBS).toContain('/minsk/bc/new');
  });

  it('дописывает хабы после чистки и не дублирует уже лежащие', () => {
    const xml = appendIndexableHubs(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset>\n  <url>\n    <loc>https://officelist.pro/minsk/bc/analytics</loc>\n  </url>\n</urlset>\n',
      'https://officelist.pro',
      '2026-12-09',
    );
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.filter((loc) => loc.endsWith('/minsk/bc/analytics'))).toHaveLength(1);
    expect(locs).toContain('https://officelist.pro/minsk/bc/guide');
    expect(locs).toHaveLength(49);
  });

  it('генератор карты вызывает дописывание хабов', () => {
    const src = readFileSync(new URL('./generate-sitemap.mjs', import.meta.url), 'utf8');
    expect(src).toContain('appendIndexableHubs');
  });
});
