import { next, rewrite } from '@vercel/functions';
import {
  crossDomainRedirect,
  robotsSitemapLine,
  CATALOG_DOMAIN_SPLIT_ENABLED,
  normalizeSiteMode,
} from './src/lib/sites';
import { analyticsRedirectUrl, isAnalyticsPath } from './src/lib/analyticsMove';
import { platformSunsetRedirect } from './src/lib/platformSunset';
import {
  RETIRED_TC_STORE_SLUGS,
  catalogPathShouldRedirectHome,
  type CatalogSlugs,
} from './src/lib/catalogGone';
import {
  MATRESHKA_PREVIEW_FLAG,
  MATRESHKA_TENANT_PARAM,
  isPreviewVercelHost,
  matreshkaSlugForHost,
} from './src/lib/matreshkaHosts.js';
import { handleUmamiProxy, isUmamiProxyPath } from './src/lib/umamiProxy';
import { lobstersNotFoundResponse, lobstersPageResponse } from './src/lib/lobstersPages';


// Vercel Routing Middleware — реальный HTTP 404 для несуществующих страниц.
// Плюс (2026-10-10) междоменные 301 каталогов БЦ/ТЦ на officelist.pro /
// malllist.pro, когда включён domain-split (src/data/domain-split.json).
//
// 2026-09-06: Яндекс.Вебмастер пожаловался, что ЛЮБОЙ путь (в т.ч. заведомо
// несуществующий) отдаёт 200 — см. комментарий в src/pages/NotFound.tsx.
// Причина — vercel.json делает общий SPA-рерайт "/(.*)" -> "/index.html",
// без него сломалась бы прямая навигация на реальные клиентские роуты
// (/minsk/one, /admin/... и т.п.). Это ограничение любой SPA без SSR на
// статическом хостинге, не решить одной правкой vercel.json — нужен код,
// который выполняется РАНЬШЕ рерайта и знает, какие пути реальны.
//
// Routing Middleware выполняется до применения rewrites/redirects из
// vercel.json (см. https://vercel.com/docs/routing-middleware — "executes
// code before a request is processed on a site"). Для заведомо валидных
// префиксов вызываем next() — запрос идёт дальше по обычному пути (общий
// SPA-рерайт на index.html, отдельные *.html-шеллы токен-страниц, statика).
// Для всего остального — настоящий Response со статусом 404, без падения в
// SPA-рерайт вовсе.
//
// Источник правды по реальным маршрутам — src/App.tsx (<Route path=...>).
// При добавлении НОВОГО топ-левел раздела (не под уже покрытым префиксом
// вроде /minsk или /admin) не забыть завести для него запись здесь же.

// Единственные два "голых" легаси-слага, которые реально существовали до
// переезда на city-scoped структуру /minsk/... (2026-08-23) — у обоих уже
// есть постоянный redirect в vercel.json. Любой другой одиночный сегмент
// (`/foo`, `/this-page-does-not-exist-xyz123`) — не настоящий маршрут:
// общий клиентский `<Route path="/:legacySlug">` в App.tsx это лишь
// backward-compat подстраховка на случай появления новых слагов ТАКОГО ЖЕ
// старого паттерна, а не признак того, что такой путь существует сегодня.
const EXACT_PATHS = new Set<string>([
  '/',
  '/one',
  '/redstorage',
  '/rayon-minsk-mir',
  '/business-upload',
  '/privacy',
  '/offer', // публичная оферта
  '/license/zuev', // индивидуальный договор (noindex, вне sitemap)
  '/requisites', // реквизиты
  '/zakupki', // лендинг модуля закупок (public/zakupki.html + rewrite в vercel.json)
]);

// Префиксы реальных разделов (без хвостового "/" — сравниваем через
// `=== prefix` или `startsWith(prefix + '/')`, см. isKnownPath).
const KNOWN_PREFIXES = [
  '/minsk', // хаб + гид района + бизнес-центры + лендинги объектов (/minsk/:slug)
  '/admin', // вся CRM за PasswordGate
  '/tz', // /tz/:token — публичное ТЗ
  '/estimate', // /estimate/:token — публичная смета для строителя
  '/plan', // /plan/:token — публичная планировка/бронирование
  '/summary', // /summary/:token — публичное саммери встречи
  '/favorites', // /favorites/:id — публичная ссылка на избранное без регистрации
  '/bc', // /bc/:slug — карточка БЦ для ссылки с сайта самого здания (vercel.json → пререндер /minsk/bc/:slug)
  '/pitch', // внутренние презентации (статика в public/pitch/*, noindex)
  '/api', // serverless-функции
  '/_vercel', // Vercel Web Analytics: скрипт и отправка визитов (/_vercel/insights/*)
  '/.well-known', // верификация доменов и т.п. — сейчас не используется, но не должно 404-иться, если появится
  '/platform', // админка платформы Redevelopment (SPA-шелл platform-admin.html)
  '/nl', // статическая страница «участок НЛ» (public/nl/*, noindex; в т.ч. .zip выписок ЕГРН)
];

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

// Статика (собранные JS/CSS-чанки, шрифты, картинки, favicon, robots.txt,
// sitemap.xml, tz.html/estimate.html/... шеллы) — последний сегмент пути
// оканчивается на одно из реально используемых на сайте расширений. Vercel
// и так отдаёт реальные файлы из filesystem раньше любых rewrites (см.
// документацию по rewrites — "precedence is given to the filesystem prior
// to rewrites being applied"), но это не освобождает от явной проверки
// здесь: middleware выполняется ДО того шага, и без этого правила статика
// тоже попала бы под 404-ветку. Список расширений намеренно ограничен (не
// "любой суффикс из точки и букв") — иначе типичные боты-пробники вроде
// /wp-login.php или /.env тоже молча получали бы 200 через общий SPA-
// рерайт, ровно та же проблема, из-за которой затевалась эта правка.
const STATIC_FILE_EXTENSIONS = new Set([
  'html', 'js', 'mjs', 'css', 'map', 'json', 'xml', 'txt',
  'ico', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif',
  'ttf', 'woff', 'woff2', 'otf', 'pdf',
]);

function hasKnownStaticExtension(pathname: string): boolean {
  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  const dotIndex = lastSegment.lastIndexOf('.');
  if (dotIndex <= 0) return false;
  return STATIC_FILE_EXTENSIONS.has(lastSegment.slice(dotIndex + 1).toLowerCase());
}

function isKnownPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  if (EXACT_PATHS.has(normalized)) return true;
  if (KNOWN_PREFIXES.some((prefix) => normalized === prefix || normalized.startsWith(prefix + '/'))) {
    return true;
  }
  return hasKnownStaticExtension(normalized);
}

function edgeVercelEnv(): string {
  const g = (globalThis as any).process?.env || {};
  return typeof g.VERCEL_ENV === 'string' ? g.VERCEL_ENV : '';
}

function requestHost(request: Request): string {
  return request.headers.get('host') || request.headers.get('x-forwarded-host') || '';
}

// Хосты клиента — из общего src/lib/matreshkaHosts.js.
function isMatreshkaClientHost(request: Request): boolean {
  const host = requestHost(request);
  if (matreshkaSlugForHost(host)) return true;
  if (!isPreviewVercelHost(host, edgeVercelEnv())) return false;
  const cookie = request.headers.get('cookie') || '';
  const url = new URL(request.url);
  if (cookie.includes(`${MATRESHKA_PREVIEW_FLAG}=1`) || url.searchParams.get('tenant') === MATRESHKA_TENANT_PARAM) return true;
  return false;
}

// Обычный HTML/CSS, не JSX — edge middleware выполняется до сборки React,
// импортировать сюда компонент из src/pages/NotFound.tsx нельзя. Держать
// внешний вид в паре с ним вручную (тот же значок, тот же текст, ссылка на
// главную), см. 2026-09-20 в docs/session-journal.md — до этой правки здесь
// был совсем другой, тёмный дизайн без единой ссылки на сайт, и никто не
// заметил, что src/pages/NotFound.tsx его не покрывает: тот компонент рендерится
// только когда путь ПРОШЁЛ проверку isKnownPath (например, /minsk/несуществующий-раздел),
// а любой путь вне KNOWN_PREFIXES/EXACT_PATHS до React вообще не доходит —
// ответ формирует целиком эта строка.
const NOT_FOUND_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Страница не найдена — REDEVELOPMENT</title>
<style>
  html,body{margin:0;height:100%;background:#f0efed;color:#14151a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
  body{display:flex;align-items:center;justify-content:center;text-align:center;padding:0 1rem}
  .wrap{display:flex;flex-direction:column;align-items:center;gap:1.5rem}
  .icon{display:flex;align-items:center;justify-content:center;width:5rem;height:5rem;border-radius:9999px;background:#fde3e5}
  .logo{font-size:1.125rem;font-weight:800;letter-spacing:.02em}
  .logo b{color:#e4152b;font-weight:900}
  h1{margin:.5rem 0 0;font-size:1.5rem;font-weight:800}
  p{margin:.5rem 0 0;max-width:24rem;font-size:.875rem;color:#6b6d76}
  a{display:inline-flex;align-items:center;gap:.5rem;margin-top:.5rem;padding:.75rem 1.5rem;border-radius:9999px;background:#e4152b;color:#fff;font-size:.875rem;font-weight:600;text-decoration:none}
  a:hover{background:#c81124}
</style>
</head>
<body>
  <div class="wrap">
    <span class="icon">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#e4152b" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
        <path d="m13.5 8.5-5 5"/>
        <path d="m8.5 8.5 5 5"/>
        <circle cx="11" cy="11" r="8"/>
        <path d="m21 21-4.3-4.3"/>
      </svg>
    </span>
    <div>
      <div class="logo"><b>RED</b>EVELOPMENT</div>
      <h1>Страница не найдена</h1>
      <p>Такой страницы не существует или она была перемещена. Возможно, ссылка устарела или в адресе есть ошибка.</p>
    </div>
    <a href="/">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 9.5 12 3l9 6.5"/>
        <path d="M5 10v10a1 1 0 0 0 1 1h3v-6h6v6h3a1 1 0 0 0 1-1V10"/>
      </svg>
      На главную
    </a>
  </div>
</body>
</html>
`;

const MALLLIST_NOT_FOUND_HTML = NOT_FOUND_HTML
  .replace('— REDEVELOPMENT', '— MallList')
  .replace('<b>RED</b>EVELOPMENT', 'Mall<span style="color:#e4152b">List</span>');

const OFFICELIST_NOT_FOUND_HTML = NOT_FOUND_HTML
  .replace('— REDEVELOPMENT', '— OfficeList')
  .replace('<b>RED</b>EVELOPMENT', 'Office<span style="color:#e4152b">List</span>');

export const config = {
  runtime: 'edge',
};

const PLATFORM_ROBOTS = `User-agent: *
Disallow: /admin
Disallow: /420
Disallow: /tasks
Disallow: /pitch
Disallow: /*/draft

`;

const CATALOG_ROBOTS = `User-agent: *
Disallow: /admin
Disallow: /api/
Disallow: /pitch
Disallow: /*/draft
Clean-param: utm_source&utm_medium&utm_campaign&utm_content&utm_term

`;

/** Пути, которые отдаёт отдельный проект malllist (только каталог ТЦ). */
function isMallsSitePath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  if (normalized === '/' || normalized === '') return true;
  if (normalized === '/privacy') return true;
  if (normalized === '/favorites' || normalized.startsWith('/favorites/')) return true;
  if (normalized === '/minsk/tc' || normalized.startsWith('/minsk/tc/')) return true;
  if (
    normalized === '/minsk/analytics' ||
    normalized === '/minsk/analytics/torgovye' ||
    normalized.startsWith('/minsk/analytics/torgovye/')
  ) {
    return true;
  }
  if (normalized === '/api' || normalized.startsWith('/api/')) return true;
  if (normalized === '/_vercel' || normalized.startsWith('/_vercel/')) return true;
  if (normalized === '/.well-known' || normalized.startsWith('/.well-known/')) return true;
  if (
    normalized === '/robots.txt' ||
    normalized === '/sitemap.xml' ||
    normalized === '/sitemap-index.xml' ||
    normalized === '/favicon.ico' ||
    normalized === '/favicon.svg' ||
    normalized === '/favicon.png' ||
    normalized === '/apple-touch-icon.png'
  ) {
    return true;
  }
  return hasKnownStaticExtension(normalized);
}

/**
 * Старые адреса, которые на officelist отдавали 200 с HTML главной.
 * depart → каталог «/». Методика → своя страница, не копия главной.
 */
function officesRetiredPath(path: string): string | null {
  if (path === '/minsk/bcminsk/depart' || path === '/minsk/bc/depart' || path === '/bc/depart') return '/';
  if (
    path === '/metodika' ||
    path === '/minsk/bcminsk/metodika' ||
    path === '/minsk/bc/metodika' ||
    path === '/bc/metodika'
  ) {
    return '/minsk/analytics/metodika';
  }
  return null;
}

/** Пути отдельного проекта officelist (каталог БЦ + гид по районам). */
function isOfficesSitePath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  if (normalized === '/' || normalized === '') return true;
  if (normalized === '/privacy' || normalized === '/offer' || normalized === '/requisites') return true;
  if (normalized === '/license/zuev' || normalized.startsWith('/license/')) return true;
  if (normalized === '/favorites' || normalized.startsWith('/favorites/')) return true;
  if (normalized === '/minsk/bc' || normalized.startsWith('/minsk/bc/')) return true;
  if (normalized === '/minsk/bcminsk' || normalized.startsWith('/minsk/bcminsk/')) return true;
  if (normalized === '/bc' || normalized.startsWith('/bc/')) return true;
  if (normalized === '/minsk/minsk-mir' || normalized.startsWith('/minsk/minsk-mir/')) return true;
  if (normalized === '/rayon-minsk-mir') return true;
  if (
    normalized === '/minsk/analytics' ||
    normalized === '/minsk/analytics/ofisy' ||
    normalized.startsWith('/minsk/analytics/ofisy/') ||
    normalized === '/minsk/analytics/metodika' ||
    normalized.startsWith('/minsk/analytics/metodika/')
  ) {
    return true;
  }
  if (normalized === '/api' || normalized.startsWith('/api/')) return true;
  if (normalized === '/_vercel' || normalized.startsWith('/_vercel/')) return true;
  if (normalized === '/.well-known' || normalized.startsWith('/.well-known/')) return true;
  if (
    normalized === '/robots.txt' ||
    normalized === '/sitemap.xml' ||
    normalized === '/sitemap-index.xml' ||
    normalized === '/favicon.ico' ||
    normalized === '/favicon.svg' ||
    normalized === '/favicon.png' ||
    normalized === '/apple-touch-icon.png'
  ) {
    return true;
  }
  return hasKnownStaticExtension(normalized);
}

function edgeSiteMode(): ReturnType<typeof normalizeSiteMode> {
  // Edge: дублируем VITE_PUBLIC_SITE в PUBLIC_SITE на Vercel (см. docs/domain-split.md).
  // Vite-define (__DEPLOYED_SITE_MODE__) сюда не попадает — только process.env.
  const gProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return normalizeSiteMode(gProcess?.env?.PUBLIC_SITE || gProcess?.env?.VITE_PUBLIC_SITE);
}


const CATALOG_SLUGS_MIN = 50;
let catalogSlugsCache: CatalogSlugs | null | undefined;

async function loadCatalogSlugs(request: Request): Promise<CatalogSlugs | null> {
  if (catalogSlugsCache !== undefined) return catalogSlugsCache;
  try {
    const res = await fetch(new URL('/data/catalog-slugs.json', request.url));
    if (!res.ok) {
      catalogSlugsCache = null;
      return null;
    }
    const data = (await res.json()) as CatalogSlugs;
    const total = (Array.isArray(data?.tc) ? data.tc.length : 0) + (Array.isArray(data?.bc) ? data.bc.length : 0);
    catalogSlugsCache = total >= CATALOG_SLUGS_MIN ? data : null;
    return catalogSlugsCache;
  } catch {
    catalogSlugsCache = null;
    return null;
  }
}

/** Путь с сохранением query-строки (?utm_...). */
function withSearch(path: string, url: URL): URL {
  return new URL(path + url.search, url);
}

async function catalogHomeRedirect(request: Request, url: URL, pathname: string): Promise<Response | null> {
  const slugs = await loadCatalogSlugs(request);
  if (!catalogPathShouldRedirectHome(pathname, slugs)) return null;
  return Response.redirect(new URL('/', url), 308);
}

/**
 * Шесть старых адресов /minsk/bcminsk/* без раннего абсолютного правила в
 * vercel.json: ловились общим относительным `/minsk/bcminsk/:path*` →
 * `/minsk/bc/...` и только вторым шагом уходили на officelist.pro.
 * Здесь — один 308 сразу на конечный адрес officelist.pro.
 */
const BCMINSK_ONE_STEP: Record<string, string> = {
  '/minsk/bcminsk/abk-park': '/minsk/bc/abk-park',
  '/minsk/bcminsk/metro/vokzalnaya': '/minsk/bc/metro/vokzalnaya',
  '/minsk/bcminsk/metro/vostok': '/minsk/bc/metro/vostok',
  '/minsk/bcminsk/microrayon/chkalovsky': '/minsk/bc/area/chkalovsky',
  '/minsk/bcminsk/microrayon/raduzhny': '/minsk/bc/area/raduzhny',
  '/minsk/bcminsk/ulitsa/logoyskiy-trakt': '/minsk/bc/street/logoyskiy-trakt',
};

/**
 * Старые адреса каталогов на платформе (redevelopment.pro и его превью),
 * SEO-аудит 08.12.2026, раздел 8: один шаг до конечного адреса.
 * Анатолий 08.12.2026 отказался от 410 («страница удалена» пользователю не
 * показываем): если карточки нет — 308 на ближайшую живую страницу каталога.
 * - хабы /minsk/tc и /minsk/bc → корень malllist.pro / officelist.pro;
 * - /minsk/tc/store/<бренд>: живая подборка → та же страница на malllist.pro,
 *   мусорные бренды и индекс /minsk/tc/store → главная malllist.pro
 *   (отдельного раздела магазинов нет: /minsk/tc/store сам отдаёт 308 на «/»);
 * - удалённые depart/metodika → главная officelist.pro (список БЦ, 200);
 * - шесть /minsk/bcminsk/* → officelist.pro одним шагом.
 * Вызывается только в платформенной ветке (siteMode === 'platform').
 */
function platformOldCatalogRedirect(url: URL): Response | null {
  const path = normalizePathname(url.pathname);
  if (path === '/minsk/tc') return Response.redirect(new URL('/' + url.search, 'https://malllist.pro'), 308);
  if (path === '/minsk/bc') return Response.redirect(new URL('/' + url.search, 'https://officelist.pro'), 308);
  const oneStep = BCMINSK_ONE_STEP[path];
  if (oneStep) return Response.redirect(new URL(oneStep + url.search, 'https://officelist.pro'), 308);
  const store = path.match(/^\/minsk\/tc\/store(?:\/([a-z0-9-]+))?$/);
  if (store) {
    if (!store[1] || RETIRED_TC_STORE_SLUGS.has(store[1])) {
      return Response.redirect(new URL('/' + url.search, 'https://malllist.pro'), 308);
    }
    return Response.redirect(new URL(path + url.search, 'https://malllist.pro'), 308);
  }
  if (/^\/minsk\/(?:bc|bcminsk)\/depart$/.test(path)) {
    return Response.redirect(new URL('/' + url.search, 'https://officelist.pro'), 308);
  }
  if (/^\/minsk\/(?:bc|bcminsk)\/metodika$/.test(path)) {
    return Response.redirect(new URL('/minsk/analytics/metodika' + url.search, 'https://officelist.pro'), 308);
  }
  return null;
}

export default async function middleware(request: Request) {
  const url = new URL(request.url);
  const { pathname } = url;

  // Umami (cookieless) через свой домен: /_m/s.js, /_m/e.js, /_m/api/send →
  // vault.lobsters.pro/u/*. Самая первая ветка — раньше хостов «Матрешки»,
  // редиректов, 404 и прокси lobsters.pro/admin: /_m/* ни на одном хосте не
  // уходит дальше. Подробности — src/lib/umamiProxy.ts.
  if (isUmamiProxyPath(pathname)) {
    return handleUmamiProxy(request);
  }

  const host = request.headers.get('host') ?? url.host;
  const siteMode = edgeSiteMode();
  const normalized = normalizePathname(pathname);

  // lobsters.pro: своя главная, /privacy, /terms и файл Search Console (src/lib/lobstersPages.ts),
  // раньше siteMode и корня платформы — иначе / и /privacy отдавали SPA-шелл с чужим брендом.
  // Остальные страницы — нейтральный 404; /admin, /420, /tasks (ветки ниже), /api/, /_vercel/ и статика кроме .html — как раньше.
  {
    const bareHost = host.replace(/^www\./, '').toLowerCase();
    if (bareHost === 'lobsters.pro') {
      const lobstersPage = lobstersPageResponse(normalized);
      if (lobstersPage) return lobstersPage;
      const passThrough =
        ['/admin', '/420', '/tasks'].some((p) => normalized === p || normalized.startsWith(p + '/')) ||
        normalized.startsWith('/api/') ||
        normalized.startsWith('/_vercel/') ||
        (hasKnownStaticExtension(normalized) && !/\.html?$/i.test(normalized));
      if (!passThrough) return lobstersNotFoundResponse();
    }
  }

  // Ранняя ветка для клиентских хостов «Матрешка» (блок 1 auth, до siteMode-логики и KNOWN).
  // /api/* + статика → next(); /robots.txt → Disallow; остальное → rewrite на matreshka.html + noindex.
  // Превью-override (cookie/ ?tenant) активен только при VERCEL_ENV=preview (см. _matreshkaTenant).
  if (isMatreshkaClientHost(request)) {
    if (pathname === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=600' },
      });
    }
    const isApiOrStatic =
      normalized.startsWith('/api/') ||
      normalized.startsWith('/_vercel/') ||
      normalized === '/favicon.ico' ||
      hasKnownStaticExtension(normalized);
    if (isApiOrStatic) {
      return next();
    }
    return rewrite(new URL('/matreshka.html', url), {
      headers: { 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }

  // Корень сайта — в middleware (не в vercel.json): иначе на malllist
  // старый redirect "/"→"/minsk" из vercel.json срабатывал до Edge.
  // Платформа: на redevelopment.pro корень — 308 на officelist, на превью — главная модулей.
  // Malllist: / — index.html (meta Вебмастера) + SPA Navigate на /minsk/tc;
  // /minsk → каталог ТЦ.
  //
  // Корень redevelopment.pro и www — один 308 на каталог офисов.
  // Раньше early-return отдавал 200 (главная модулей) раньше sunset-редиректа.
  // Превью и localhost по-прежнему отдают страницу: platformSunsetRedirect
  // смотрит на хост и для них возвращает null.
  const isPlatformRoot =
    siteMode === 'platform' && (normalized === '/' || normalized === '');
  if (isPlatformRoot) {
    const home = platformSunsetRedirect(host, pathname);
    if (home) return Response.redirect(home + url.search, 308);
    return next({
      headers: {
        'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'Vercel-CDN-Cache-Control': 'no-store',
      },
    });
  }

  if (siteMode === 'malls') {
    // SEO-аудит 08.12.2026 (P2): главная каталога — «/», дубль /minsk/tc и
    // промежуточный /minsk (был 307) уводим постоянным 308 на корень.
    if (normalized === '/minsk' || normalized === '/minsk/tc') {
      return Response.redirect(withSearch('/', url), 308);
    }
    const mallsAnalytics = analyticsRedirectUrl(host, pathname);
    if (mallsAnalytics) return Response.redirect(mallsAnalytics + url.search, 308);
    if (pathname === '/robots.txt') {
      return new Response(`${CATALOG_ROBOTS}Sitemap: https://malllist.pro/sitemap-index.xml\n`, {
        status: 200,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'public, max-age=600',
        },
      });
    }
    if (!isMallsSitePath(pathname)) {
      return new Response(MALLLIST_NOT_FOUND_HTML, {
        status: 404,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }
    const mallsGone = await catalogHomeRedirect(request, url, pathname);
    if (mallsGone) return mallsGone;
    return next();
  }

  if (siteMode === 'offices') {
    // / — отдаём index.html (meta yandex-verification для Вебмастера +
    // SPA Navigate на /minsk/bc). 307 с корня ломал HTML-meta проверку.
    // SEO-аудит 08.12.2026 (P3): главная каталога — «/», дубль /minsk/bc и
    // промежуточный /minsk (был 307) уводим постоянным 308 на корень.
    if (normalized === '/minsk' || normalized === '/minsk/bc') {
      return Response.redirect(withSearch('/', url), 308);
    }
    // /minsk/bcminsk/depart и /metodika не должны отдавать 200 с HTML главной.
    // depart — 308 на каталог, методика — на свою страницу.
    const retired = officesRetiredPath(normalized);
    if (retired && host.replace(/^www\./, '').toLowerCase() === 'officelist.pro') {
      return Response.redirect('https://officelist.pro' + retired + url.search, 308);
    }
    // Офисная аналитика и методика живут здесь. Торговые и аналитика Минск Мира
    // уходят на malllist, склады и районы — на ближайшую страницу офисов.
    const officesAnalytics = analyticsRedirectUrl(host, pathname);
    if (officesAnalytics) return Response.redirect(officesAnalytics + url.search, 308);
    if (pathname === '/robots.txt') {
      return new Response(`${CATALOG_ROBOTS}Sitemap: https://officelist.pro/sitemap-index.xml\n`, {
        status: 200,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'public, max-age=600',
        },
      });
    }
    if (!isOfficesSitePath(pathname)) {
      return new Response(OFFICELIST_NOT_FOUND_HTML, {
        status: 404,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        },
      });
    }
    const officesGone = await catalogHomeRedirect(request, url, pathname);
    if (officesGone) return officesGone;
    return next();
  }

  // lobsters.pro/admin — админка группы Lobsters: проект vibe-relocation (vibecoding-xi-ecru.vercel.app).
  // Прокси только для lobsters.pro: у redevelopment.pro и www /admin — это своя CRM, её не трогаем.
  // Через middleware, а не одним vercel.json: статика dist/admin/index.html в filesystem идёт раньше rewrites.
  {
    const bareHost = host.replace(/^www\./, '').toLowerCase();
    if (
      bareHost === 'lobsters.pro' &&
      (pathname === '/admin' || pathname.startsWith('/admin/'))
    ) {
      return rewrite(new URL(pathname + url.search, 'https://vibecoding-xi-ecru.vercel.app'));
    }
  }

  // lobsters.pro/420 и /tasks — личный задачник: vercel.json проксирует их в проект vibe-relocation
  // (там же вход по паролю, noindex и X-Robots-Tag). Здесь только пропускаем путь мимо 404.
  {
    const bareHost = host.replace(/^www\./, '').toLowerCase();
    if (
      bareHost === 'lobsters.pro' &&
      (normalized === '/420' || normalized.startsWith('/420/') ||
       normalized === '/tasks' || normalized.startsWith('/tasks/'))
    ) {
      return next();
    }
  }

  // Публичные страницы redevelopment.pro — один 308 на живой адрес нового домена.
  // Аналитика тоже 308, не 301 из crossDomainRedirect: иначе www-правило и
  // middleware дают разный код, а цель должна быть конечной страницей.
  if (isAnalyticsPath(pathname)) {
    const analyticsTo = analyticsRedirectUrl(host, pathname);
    if (analyticsTo) return Response.redirect(analyticsTo + url.search, 308);
  }
  const sunsetTo = platformSunsetRedirect(host, pathname);
  if (sunsetTo) return Response.redirect(sunsetTo + url.search, 308);

  // Старые адреса каталогов на redevelopment.pro: один 308 до конечного адреса (раздел 8 аудита).
  {
    const oldCatalog = platformOldCatalogRedirect(url);
    if (oldCatalog) return oldCatalog;
  }

  // Междоменные 301 каталогов — раньше 404 и SPA-рерайта, чтобы Google/
  // Яндекс сразу увидели permanent redirect со старого URL.
  const cross = crossDomainRedirect(host, pathname);
  if (cross) {
    // С платформы каталог уходит 308, тем же кодом, что и остальные публичные
    // адреса. Иначе /bc/<slug>/ даёт 301 вторым шагом после www→apex.
    const bare = host.replace(/^www\./, '').toLowerCase();
    const status = bare === 'redevelopment.pro' ? 308 : 301;
    return Response.redirect(cross, status);
  }

  // robots.txt с правильным Sitemap под хост (после включения сплита).
  if (pathname === '/robots.txt' && CATALOG_DOMAIN_SPLIT_ENABLED) {
    const bare = host.replace(/^www\./, '').toLowerCase();
    const body =
      bare === 'officelist.pro' || bare === 'malllist.pro' ? CATALOG_ROBOTS : PLATFORM_ROBOTS;
    return new Response(`${body}${robotsSitemapLine(host)}\n`, {
      status: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'public, max-age=600',
      },
    });
  }

  // /nl → /nl/: у статической страницы public/nl/index.html относительные пути
  // к assets/img/docs, без хвостового «/» они резолвились бы от корня сайта.
  if (pathname === '/nl') {
    return Response.redirect(new URL('/nl/' + url.search, url), 308);
  }

  if (isKnownPath(pathname)) {
    return next();
  }

  return new Response(NOT_FOUND_HTML, {
    status: 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
