// Списки публичных страниц аналитики для пререндера и sitemap.
// Классификация и редиректы — src/lib/analyticsMove.ts (тест сверяет списки).
//
// Хаб /minsk/analytics на каждом домене свой: на officelist — вход в офисы,
// на malllist — во торговые помещения, на redevelopment — сводка всех сегментов.
// Голого /ofisy и /torgovye нет: живые страницы — arenda и prodazha.

export const OFFICE_ANALYTICS_PAGES = [
  '/minsk/analytics',
  '/minsk/analytics/ofisy/arenda',
  '/minsk/analytics/ofisy/prodazha',
];

export const MALL_ANALYTICS_PAGES = [
  '/minsk/analytics',
  '/minsk/analytics/torgovye/arenda',
  '/minsk/analytics/torgovye/prodazha',
];

/** Страницы, которые остаются на redevelopment.pro. */
export const PLATFORM_ANALYTICS_PAGES = [
  '/minsk/analytics',
  '/minsk/analytics/metodika',
  '/minsk/analytics/sklady/arenda',
  '/minsk/analytics/sklady/prodazha',
  '/minsk/analytics/mashinomesta/arenda',
  '/minsk/analytics/mashinomesta/prodazha',
  '/minsk/analytics/minsk-mir',
  '/minsk/analytics/rajony',
];

/** Пути без ведущего слэша — для scripts/prerender.mjs. */
export function prerenderPaths(pages) {
  return pages.map((p) => p.replace(/^\//, ''));
}
