// Загрузчик cookieless-аналитики Umami (T-23c, 2026-12-18).
//
// Источник правды для inline-скрипта <script id="umami-loader"> в index.html:
// scripts/umamiTracker.test.mjs сверяет, что index.html содержит РОВНО
// UMAMI_LOADER_TAG. Правка — здесь и в index.html одновременно.
//
// Что делает скрипт в браузере: по location.hostname выбирает websiteId и
// вставляет /_m/s.js (трекер Umami) и /_m/e.js (скролл, outbound/cta-клики,
// engaged_time). Оба идут через свой домен — middleware.ts проксирует /_m/* на
// vault.lobsters.pro/u/* (src/lib/umamiProxy.ts). Cookies нет, баннер не нужен.
//
// Не подключается:
// - на хостах вне списка (превью *.vercel.app, localhost, «Матрешка» и т.п.);
// - на служебных путях (/admin, /420, /tasks, /platform, токен-страницы
//   /tz /estimate /plan /summary /business-upload /favorites/<id>, /pitch, /nl);
// - ботам (window.__isLikelyBot из index.html) и при ?prerender=1 (снятие
//   снапшота в scripts/prerender.mjs) — те же исключения, что у Vercel Analytics.
// SPA-переход на служебный путь отсекает data-before-send.
//
// Пост-обработка dist (scripts/finalize-seo.mjs, последний шаг обеих сборок):
// ensureUmamiLoader — в публичных HTML (в т.ч. снапшотах, скопированных
// пререндером с прода, где загрузчика ещё нет); stripUmamiLoader — в шеллах
// админки и служебных страниц, чтобы трекера там не было даже в разметке.

export const UMAMI_WEBSITE_IDS = Object.freeze({
  'lobsters.pro': '062c8d8f-e524-49c5-a869-8b46735194eb',
  'www.lobsters.pro': '062c8d8f-e524-49c5-a869-8b46735194eb',
  'officelist.pro': '909e296b-da6c-4919-a455-76ba3461efb6',
  'www.officelist.pro': '909e296b-da6c-4919-a455-76ba3461efb6',
  'malllist.pro': '90dba21d-f215-45e4-98b8-1148b50d8d30',
  'www.malllist.pro': '90dba21d-f215-45e4-98b8-1148b50d8d30',
  // redevelopment.pro отдаёт 308 на officelist.pro; id — на случай, если
  // какая-то публичная страница всё же отдаётся этим кодом.
  'redevelopment.pro': '3ed22932-61c1-419b-abe2-01fc541c71b4',
  'www.redevelopment.pro': '3ed22932-61c1-419b-abe2-01fc541c71b4',
});

// Служебные пути: та же регулярка — в теле скрипта ниже.
export const UMAMI_SERVICE_PATH_RE =
  /^\/(?:admin|420|tasks|platform|tz|estimate|plan|summary|business-upload|pitch|nl)(?:[/.]|$)|^\/favorites\/./;

/** websiteId для hostname или null (неизвестный хост — трекера нет). */
export function umamiWebsiteIdForHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(UMAMI_WEBSITE_IDS, host) ? UMAMI_WEBSITE_IDS[host] : null;
}

export function isUmamiServicePath(pathname) {
  return UMAMI_SERVICE_PATH_RE.test(String(pathname || ''));
}

// ES5 без стрелок — inline в <head>, выполняется до бандла во всех браузерах.
// Вставленные скриптом <script> и так асинхронны; порядок s.js/e.js не важен
// (e.js проверяет window.umami в момент события).
// String.raw без подстановок: текст байт-в-байт тот, что лежит в index.html.
// Список id продублирован литералом — тест прогоняет этот скрипт в vm по
// всем хостам UMAMI_WEBSITE_IDS и сверяет выбранный id.
export const UMAMI_LOADER_TAG = String.raw`<script type="text/javascript" id="umami-loader">
      (function () {
        try {
          var ids = {
            'lobsters.pro': '062c8d8f-e524-49c5-a869-8b46735194eb',
            'www.lobsters.pro': '062c8d8f-e524-49c5-a869-8b46735194eb',
            'officelist.pro': '909e296b-da6c-4919-a455-76ba3461efb6',
            'www.officelist.pro': '909e296b-da6c-4919-a455-76ba3461efb6',
            'malllist.pro': '90dba21d-f215-45e4-98b8-1148b50d8d30',
            'www.malllist.pro': '90dba21d-f215-45e4-98b8-1148b50d8d30',
            'redevelopment.pro': '3ed22932-61c1-419b-abe2-01fc541c71b4',
            'www.redevelopment.pro': '3ed22932-61c1-419b-abe2-01fc541c71b4'
          };
          var host = location.hostname;
          var id = Object.prototype.hasOwnProperty.call(ids, host) ? ids[host] : '';
          if (!id || window.__isLikelyBot || location.search.indexOf('prerender=1') !== -1) { return; }
          var service = /^\/(?:admin|420|tasks|platform|tz|estimate|plan|summary|business-upload|pitch|nl)(?:[/.]|$)|^\/favorites\/./;
          if (service.test(location.pathname)) { return; }
          window.__umamiBeforeSend = function (type, payload) {
            try {
              var path = payload && payload.url ? new URL(payload.url, location.href).pathname : location.pathname;
              return service.test(path) ? null : payload;
            } catch (e) { return payload; }
          };
          var add = function (src, attrs) {
            var s = document.createElement('script');
            s.defer = true;
            s.src = src;
            for (var k in attrs) { if (Object.prototype.hasOwnProperty.call(attrs, k)) { s.setAttribute(k, attrs[k]); } }
            document.head.appendChild(s);
          };
          add('/_m/s.js', { 'data-website-id': id, 'data-host-url': '/_m', 'data-exclude-hash': 'true', 'data-before-send': '__umamiBeforeSend' });
          add('/_m/e.js', {});
        } catch (e) { /* аналитика не должна ломать страницу */ }
      })();
    </script>`;

// Содержимое загрузчика не содержит «</script>», ленивый захват безопасен.
const LOADER_TAG_RE = /<script\b[^>]*\bid="umami-loader"[^>]*>[\s\S]*?<\/script>/g;
// Вместе с тегом захватывается HTML-комментарий, стоящий вплотную перед ним
// (в index.html — пояснение «Umami (T-23c…) … под /_m/ проксирует …»):
// иначе в шеллах служебных страниц остаётся упоминание /_m/. Комментарий
// снимается, только если он про Umami, — чужой остаётся на месте.
const LOADER_LINE_RE =
  /([ \t]*<!--(?:(?!-->|<!--)[\s\S])*-->[ \t]*\r?\n)?[ \t]*<script\b[^>]*\bid="umami-loader"[^>]*>[\s\S]*?<\/script>[ \t]*\n?/g;

export function hasUmamiLoader(html) {
  return /<script\b[^>]*\bid="umami-loader"/.test(html);
}

export function stripUmamiLoader(html) {
  return html.replace(LOADER_LINE_RE, (_m, comment) => (comment && !/umami/i.test(comment) ? comment : ''));
}

/**
 * Ровно один актуальный загрузчик: существующий заменяется на месте на
 * UMAMI_LOADER_TAG (снапшот с прода мог нести старую версию), отсутствующий
 * вставляется перед </head>. HTML без </head> не трогаем.
 */
export function ensureUmamiLoader(html) {
  if (hasUmamiLoader(html)) {
    let seen = false;
    return html.replace(LOADER_TAG_RE, () => {
      if (seen) return '';
      seen = true;
      return UMAMI_LOADER_TAG;
    });
  }
  if (!/<\/head>/i.test(html)) return html;
  return html.replace(/([ \t]*)<\/head>/i, (_m, indent) => `    ${UMAMI_LOADER_TAG}\n${indent}</head>`);
}

// Шеллы служебных страниц в dist (путь относительно dist, через «/»).
const SERVICE_SHELL_FILES = new Set([
  'platform-admin.html',
  'matreshka.html',
  'tz.html',
  'estimate.html',
  'plan.html',
  'summary.html',
  'business-upload.html',
  'favorites.html',
]);
const SERVICE_SHELL_DIRS = ['admin/', '420/', 'tasks/', 'platform/', 'pitch/', 'nl/'];

export function isUmamiServiceShell(relPath) {
  const p = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return SERVICE_SHELL_FILES.has(p) || SERVICE_SHELL_DIRS.some((d) => p.startsWith(d));
}

/**
 * Публичная страница из нашего шаблона index.html (SPA-шелл или снапшот
 * пререндера). Признак — гейт Vercel Analytics, он есть в каждом HTML,
 * собранном из index.html, и его нет в статике public/*.html (/zakupki, /nl,
 * /pitch — noindex-страницы без счётчиков, их не трогаем).
 */
export function isUmamiPublicPage(html, relPath) {
  if (isUmamiServiceShell(relPath)) return false;
  return /id="vercel-analytics-gate"/.test(html);
}

/** Шаг finalize-seo для одного файла dist. */
export function applyUmamiTracker(html, relPath) {
  if (isUmamiServiceShell(relPath)) return stripUmamiLoader(html);
  if (isUmamiPublicPage(html, relPath)) return ensureUmamiLoader(html);
  return html;
}
