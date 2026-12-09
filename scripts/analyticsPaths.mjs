// Списки публичных страниц аналитики для пререндера и sitemap.
// Классификация и редиректы — src/lib/analyticsMove.ts (тест сверяет списки).
//
// Хаб /minsk/analytics на officelist — вход в офисы, на malllist — в торговлю.
// Методика живёт на officelist. На redevelopment публичной аналитики больше нет.
// Голого /ofisy и /torgovye нет: живые страницы — arenda и prodazha.

export const OFFICE_ANALYTICS_PAGES = [
  '/minsk/analytics',
  '/minsk/analytics/metodika',
  '/minsk/analytics/ofisy/arenda',
  '/minsk/analytics/ofisy/prodazha',
];

export const MALL_ANALYTICS_PAGES = [
  '/minsk/analytics',
  '/minsk/analytics/torgovye/arenda',
  '/minsk/analytics/torgovye/prodazha',
];

/** На redevelopment публичной аналитики не осталось (308 на профильные домены). */
export const PLATFORM_ANALYTICS_PAGES = [];

/** Пути без ведущего слэша — для scripts/prerender.mjs. */
export function prerenderPaths(pages) {
  return pages.map((p) => p.replace(/^\//, ''));
}
