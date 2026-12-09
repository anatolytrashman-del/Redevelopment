// Куда ведёт публичная аналитика (владелец, 09.12.2026).
// Офисы и методика — officelist.pro. Торговля и аналитика Минск Мира — malllist.pro.
// Складов и машиномест на новых доменах нет: ближайшая живая страница — та же
// сделка по офисам. Сводка районов — на аренду офисов. Хаб redevelopment.pro
// /minsk/analytics больше не публикуется: 308 на вход офисной аналитики.
// На officelist и malllist тот же путь — свой вход, его не уводим.
// Голого /ofisy и /torgovye нет — 308 на страницу аренды.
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

function dealPage(path: string): 'arenda' | 'prodazha' {
  return path.includes('prodazha') ? 'prodazha' : 'arenda';
}

/**
 * Живой URL аналитики. servedOn нужен только хабу /minsk/analytics:
 * на malllist это вход в торговлю, иначе — вход в офисы
 * (бывшая сводка всех сегментов на redevelopment туда же).
 */
export function analyticsCanonicalUrl(pathname: string, servedOn: AnalyticsOwner = 'platform'): string {
  const path = normalizePublicPath(pathname);
  if (path === '/minsk/analytics') {
    return servedOn === 'malls' ? `${ORIGIN.malls}/minsk/analytics` : `${ORIGIN.offices}/minsk/analytics`;
  }
  if (path === '/minsk/analytics/metodika' || path.startsWith('/minsk/analytics/metodika/')) {
    return `${ORIGIN.offices}/minsk/analytics/metodika`;
  }
  if (path === '/minsk/analytics/ofisy' || path.startsWith('/minsk/analytics/ofisy/')) {
    return `${ORIGIN.offices}/minsk/analytics/ofisy/${dealPage(path)}`;
  }
  if (path === '/minsk/analytics/torgovye' || path.startsWith('/minsk/analytics/torgovye/')) {
    return `${ORIGIN.malls}/minsk/analytics/torgovye/${dealPage(path)}`;
  }
  if (path.startsWith('/minsk/analytics/sklady') || path.startsWith('/minsk/analytics/mashinomesta')) {
    return `${ORIGIN.offices}/minsk/analytics/ofisy/${dealPage(path)}`;
  }
  if (path === '/minsk/analytics/minsk-mir' || path.startsWith('/minsk/analytics/minsk-mir/')) {
    return `${ORIGIN.malls}/minsk/analytics`;
  }
  if (path === '/minsk/analytics/rajony' || path.startsWith('/minsk/analytics/rajony/')) {
    return `${ORIGIN.offices}/minsk/analytics/ofisy/arenda`;
  }
  if (path.startsWith('/minsk/analytics/')) return `${ORIGIN.offices}/minsk/analytics`;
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
  const hubOn: AnalyticsOwner = owner === 'malls' ? 'malls' : 'offices';
  const target = analyticsCanonicalUrl(path, path === '/minsk/analytics' ? hubOn : 'platform');
  if (!isWww && !hadSlash && target === `${ORIGIN[owner]}${path}`) return null;
  return target;
}
