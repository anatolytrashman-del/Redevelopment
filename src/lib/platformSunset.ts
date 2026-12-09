// redevelopment.pro выводится из поиска (владелец, 09.12.2026): публичные
// страницы — один 308 на живую страницу officelist.pro или malllist.pro.
// /admin, /api, токены клиентов и статика здесь не редиректятся.
import domainSplit from '../data/domain-split.json';
import { isAnalyticsPath, normalizePublicPath } from './analyticsMove';

const OFFICE = domainSplit.offices.origin;
const MALL = domainSplit.malls.origin;

const SERVICE_ROOTS = [
  '/admin',
  '/api',
  '/plan',
  '/tz',
  '/estimate',
  '/summary',
  '/business-upload',
  '/favorites',
  '/platform',
  '/420',
  '/tasks',
  '/pitch',
  '/_vercel',
  '/.well-known',
  '/assets',
  '/fonts',
  '/images',
  '/icons',
  '/og',
  '/data',
];

function isServicePath(path: string): boolean {
  if (path === '/robots.txt' || path === '/favicon.ico' || path === '/favicon.svg' || path === '/favicon.png') return true;
  if (path === '/apple-touch-icon.png' || path === '/og-image.png') return true;
  if (path === '/sitemap.xml' || path.startsWith('/sitemap')) return true;
  if (SERVICE_ROOTS.some((root) => path === root || path.startsWith(`${root}/`))) return true;
  return /\.(?:js|css|map|json|txt|xml|png|jpe?g|webp|svg|woff2?|ico)$/i.test(path);
}

/** Каталоги уже уехали своими правилами — здесь их не переписываем. */
function isCatalogPath(path: string): boolean {
  return (
    path === '/minsk/bc' ||
    path.startsWith('/minsk/bc/') ||
    path === '/minsk/bcminsk' ||
    path.startsWith('/minsk/bcminsk/') ||
    path === '/bc' ||
    path.startsWith('/bc/') ||
    path === '/minsk/tc' ||
    path.startsWith('/minsk/tc/') ||
    path === '/minsk/minsk-mir' ||
    path.startsWith('/minsk/minsk-mir/') ||
    path === '/rayon-minsk-mir'
  );
}

/**
 * Куда увести публичный адрес redevelopment.pro, если это не аналитика
 * (её считает analyticsRedirectUrl) и не каталог.
 * null — путь служебный или его уже забирает другое правило.
 */
export function platformSunsetRedirect(host: string, pathname: string): string | null {
  const bare = host.replace(/^www\./, '').toLowerCase();
  if (bare !== domainSplit.platform.host) return null;
  if (isAnalyticsPath(pathname)) return null;
  const path = normalizePublicPath(pathname);
  if (isServicePath(path) || isCatalogPath(path)) return null;
  if (path === '/' || path === '/minsk' || path === '/minsk/one') return `${OFFICE}/`;
  if (path === '/privacy') return `${OFFICE}/privacy`;
  if (path === '/offer') return `${OFFICE}/offer`;
  if (path === '/requisites') return `${OFFICE}/requisites`;
  if (path === '/license/zuev' || path.startsWith('/license/')) return `${OFFICE}/license/zuev`;
  // /metodika — не карточка объекта: страница методики на officelist.
  if (path === '/metodika') return `${OFFICE}/minsk/analytics/metodika`;
  // Лендинги объектов (/minsk/<slug>) и старые односегментные слаги.
  // Своей карточки на новых доменах нет — ближайшая живая страница: каталог офисов.
  if (path.startsWith('/minsk/') || /^\/[a-z0-9-]+$/i.test(path)) return `${OFFICE}/`;
  return null;
}

export const SUNSET_MALL_ORIGIN = MALL;
export const SUNSET_OFFICE_ORIGIN = OFFICE;
