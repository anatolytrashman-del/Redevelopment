// Куда переехала публичная аналитика (решение владельца, 2026-12-09).
// Офисы — officelist.pro, торговые помещения — malllist.pro.
// Склады, машиноместа, методика, районы и Минск Мир остаются на redevelopment.pro:
// это не офисы и не ТЦ/ритейл (Минск Мир и районы смешивают сегменты, в Минск Мире ещё апартаменты).
//
// Хаб /minsk/analytics — три разные страницы: сводка всех сегментов на платформе,
// вход в офисную аналитику на officelist, вход в торговую на malllist.
// Голого /minsk/analytics/ofisy и /torgovye нет — 308 на страницу аренды.
import domainSplit from '../data/domain-split.json';

export type AnalyticsOwner = 'offices' | 'malls' | 'platform';

const ORIGIN: Record<AnalyticsOwner, string> = {
  offices: domainSplit.offices.origin,
  malls: domainSplit.malls.origin,
  platform: domainSplit.platform.origin,
};

const HOST: Record<AnalyticsOwner, string> = {
  offices: domainSplit.offices.host,
  malls: domainSplit.malls.host,
  platform: domainSplit.platform.host,
};

export function normalizePublicPath(pathname: string): string {
  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return withSlash.length > 1 && withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash;
}

export function isAnalyticsPath(pathname: string): boolean {
  const path = normalizePublicPath(pathname);
  return path === '/minsk/analytics' || path.startsWith('/minsk/analytics/');
}

/** ofisy → officelist, torgovye → malllist. Хаб и остальные сегменты — null. */
export function movedAnalyticsOwner(pathname: string): 'offices' | 'malls' | null {
  const path = normalizePublicPath(pathname);
  if (path === '/minsk/analytics/ofisy' || path.startsWith('/minsk/analytics/ofisy/')) return 'offices';
  if (path === '/minsk/analytics/torgovye' || path.startsWith('/minsk/analytics/torgovye/')) return 'malls';
  return null;
}

function hostOwner(bareHost: string): AnalyticsOwner | null {
  if (bareHost === HOST.offices) return 'offices';
  if (bareHost === HOST.malls) return 'malls';
  if (bareHost === HOST.platform) return 'platform';
  return null;
}

/**
 * Канонический URL страницы.
 * Для хаба /minsk/analytics нужен servedOn: на каталоге это вход в свой сегмент,
 * на платформе — сводка всех сегментов. По умолчанию — платформенный хаб.
 */
export function analyticsCanonicalUrl(pathname: string, servedOn: AnalyticsOwner = 'platform'): string {
  const path = normalizePublicPath(pathname);
  if (path === '/minsk/analytics/ofisy') return `${ORIGIN.offices}/minsk/analytics/ofisy/arenda`;
  if (path === '/minsk/analytics/torgovye') return `${ORIGIN.malls}/minsk/analytics/torgovye/arenda`;
  if (path === '/minsk/analytics/sklady') return `${ORIGIN.platform}/minsk/analytics/sklady/arenda`;
  if (path === '/minsk/analytics/mashinomesta') return `${ORIGIN.platform}/minsk/analytics/mashinomesta/arenda`;
  const moved = movedAnalyticsOwner(path);
  if (moved) return `${ORIGIN[moved]}${path}`;
  if (path === '/minsk/analytics' && (servedOn === 'offices' || servedOn === 'malls')) {
    return `${ORIGIN[servedOn]}${path}`;
  }
  return `${ORIGIN.platform}${path}`;
}

/**
 * Куда отдать 308, если запрос ещё не на каноническом URL.
 * null — страница живёт на этом хосте и путь уже без www и хвостового слэша.
 */
export function analyticsRedirectUrl(host: string, pathname: string): string | null {
  if (!isAnalyticsPath(pathname)) return null;
  const bare = host.replace(/^www\./, '').toLowerCase();
  const owner = hostOwner(bare);
  if (!owner) return null;

  const path = normalizePublicPath(pathname);
  const isWww = host.toLowerCase().startsWith('www.');
  const hadSlash = pathname.length > 1 && pathname.endsWith('/');
  const moved = movedAnalyticsOwner(path);

  let target: string;
  if (moved || path === '/minsk/analytics/sklady' || path === '/minsk/analytics/mashinomesta') {
    target = analyticsCanonicalUrl(path);
  } else if (path === '/minsk/analytics') {
    target = `${ORIGIN[owner]}${path}`;
  } else {
    target = `${ORIGIN.platform}${path}`;
  }

  if (!isWww && !hadSlash && target === `${ORIGIN[owner]}${path}`) return null;
  return target;
}
