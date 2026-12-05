import { describe, expect, it } from 'vitest';
import {
  RETIRED_TC_STORE_SLUGS,
  catalogPathShouldRedirectHome,
  catalogSlugsAreUsable,
  type CatalogSlugs,
} from './catalogGone';

const slugs: CatalogSlugs = {
  tc: ['zamok', 'dana-mall', 'galileo'],
  bc: ['port', 'titan', 'campus'],
  aliases: { tc: [], bc: ['gid', 'port-2', 'reyting', 'stroyashchiesya'] },
};

// Как в generate-catalog-slugs: fail-open, если строк меньше 50.
const live: CatalogSlugs = {
  tc: Array.from({ length: 60 }, (_, i) => (i === 0 ? 'zamok' : `tc-${i}`)),
  bc: Array.from({ length: 60 }, (_, i) => (i === 0 ? 'port' : `bc-${i}`)),
  aliases: slugs.aliases,
};

describe('catalogGone', () => {
  it('fail-open: без файла и при коротком списке ничего не режем', () => {
    expect(catalogSlugsAreUsable(null)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bc/metodika', null)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bc/metodika', slugs)).toBe(false);
  });

  it('удалённые карточки и мусорные store → редирект, живые и хабы — нет', () => {
    expect(catalogPathShouldRedirectHome('/minsk/tc/store/bankomat', live)).toBe(true);
    expect(catalogPathShouldRedirectHome('/minsk/tc/store/garderob/', live)).toBe(true);
    expect(catalogPathShouldRedirectHome('/minsk/tc/store/zara', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/tc/store/foo', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bc/metodika', live)).toBe(true);
    expect(catalogPathShouldRedirectHome('/minsk/bc/depart', live)).toBe(true);
    expect(catalogPathShouldRedirectHome('/minsk/bc/port', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/tc/zamok', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/tc/rating', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/tc/with/metro', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bc/rating', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bc/class/a', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bc/port-2', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/minsk/bcminsk/depart', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/this-does-not-exist', live)).toBe(false);
    expect(catalogPathShouldRedirectHome('/', live)).toBe(false);
    // Индекс /store в проде был 410: «store» — не карточка ТЦ и не хаб-секция.
    expect(catalogPathShouldRedirectHome('/minsk/tc/store', live)).toBe(true);
  });

  it('в денислисте ровно 27 мусорных store из аудита 10.11', () => {
    expect(RETIRED_TC_STORE_SLUGS.size).toBe(27);
    expect(RETIRED_TC_STORE_SLUGS.has('bankomat')).toBe(true);
    expect(RETIRED_TC_STORE_SLUGS.has('zara')).toBe(false);
  });
});
