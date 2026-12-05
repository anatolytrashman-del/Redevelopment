// Удалённые карточки каталогов и мусорные /minsk/tc/store/* (аудит SEO 2026-11-10).
// Прод malllist/officelist от 10.11.2026 отдавал на них HTTP 410. По решению
// владельца вместо 410 — один 308 на корень того же домена.
//
// Список живых слагов пишет scripts/generate-catalog-slugs.mjs в
// dist/data/catalog-slugs.json. Если файла нет или в нём мало строк —
// ничего не режем (fail-open): сбой сборки не должен закрыть живые карточки.

/** Мусорные «бренды» (туалет, банкомат, парковка…) — 27 штук из аудита 10.11. */
export const RETIRED_TC_STORE_SLUGS = new Set([
  'atm-belinvestbank',
  'avtomat-igrushek-i-sladostey',
  'avtomobilnaya-parkovka',
  'avtomobilnaya-parkovka-tts-nemiga-3',
  'bankomat',
  'garderob',
  'infokiosk',
  'kamera-hraneniya',
  'kofeavtomat',
  'kofeynyy-avtomat',
  'komnata-materi-i-rebenka',
  'kurilka',
  'massazhnoe-kreslo',
  'parkovka',
  'parkovka-arena-city',
  'platezhnyy-terminal',
  'pochtomat',
  'punkt-vaktsinatsii',
  'punkt-vaktsinatsii-ot-covid-19',
  'punkty-vaktsinatsii-rb',
  'qiwi',
  'skameyka',
  'tualet',
  'tualet-dlya-invalidov',
  'tualet-muzhskoy',
  'veloparkovka',
  'zaryadka',
]);

/** Первые сегменты хабов ТЦ, это не карточки зданий. «store» сюда не входит:
 *  /minsk/tc/store (без слага) в проде был 410, /minsk/tc/store/:slug — отдельно. */
const TC_CARD_SECTIONS = new Set(['rating', 'district', 'metro', 'format', 'with']);

const BC_CARD_SECTIONS = new Set([
  'new',
  'rating',
  'guide',
  'analytics',
  'class',
  'district',
  'area',
  'metro',
  'street',
]);

const MIN_ROWS = 50;

export type CatalogSlugs = {
  tc: string[];
  bc: string[];
  aliases?: { tc?: string[]; bc?: string[] };
};

export function catalogSlugsAreUsable(slugs: CatalogSlugs | null | undefined): slugs is CatalogSlugs {
  if (!slugs) return false;
  const tc = Array.isArray(slugs.tc) ? slugs.tc.length : 0;
  const bc = Array.isArray(slugs.bc) ? slugs.bc.length : 0;
  return tc + bc >= MIN_ROWS;
}

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
  return pathname;
}

/**
 * Нужен ли 308 на «/» для этого пути. false — не трогаем (живая страница,
 * хаб, алиас под vercel.json, неизвестный store, или данных нет).
 */
export function catalogPathShouldRedirectHome(pathname: string, slugs: CatalogSlugs | null | undefined): boolean {
  if (!catalogSlugsAreUsable(slugs)) return false;
  const path = normalizePathname(pathname);

  const store = path.match(/^\/minsk\/tc\/store\/([a-z0-9-]+)$/);
  if (store) return RETIRED_TC_STORE_SLUGS.has(store[1]);

  const tc = path.match(/^\/minsk\/tc\/([a-z0-9-]+)$/);
  if (tc) {
    const slug = tc[1];
    if (TC_CARD_SECTIONS.has(slug)) return false;
    if (slugs.aliases?.tc?.includes(slug)) return false;
    return !slugs.tc.includes(slug);
  }

  const bc = path.match(/^\/minsk\/bc\/([a-z0-9-]+)$/);
  if (bc) {
    const slug = bc[1];
    if (BC_CARD_SECTIONS.has(slug)) return false;
    if (slugs.aliases?.bc?.includes(slug)) return false;
    return !slugs.bc.includes(slug);
  }

  return false;
}
