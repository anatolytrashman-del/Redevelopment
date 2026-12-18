// Последний шаг сборки (ТЗ индексации, 2026-10-20). Только техника, без
// видимых изменений:
// 1) Убирает ПУСТЫЕ <script type="application/ld+json" id="…"></script> из
//    уже отрисованных (пререндер) страниц. Пустой JSON-LD Google Search
//    Console считает «Unparsable structured data». В SPA-шеллах (пустой
//    #root) плейсхолдеры оставляем — их заполняет клиент (lib/pageMeta.ts),
//    у каждой функции там есть проверка `if (!ld) return`.
// 2) Пишет dist/sitemap-index.xml (sitemapindex) для каталожных доменов —
//    на него ссылается robots.txt (middleware.ts).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEPLOYED_SITE_MODE, MALLS_ORIGIN, OFFICES_ORIGIN, PLATFORM_ORIGIN } from './domainSplit.mjs';
import { rewriteBcHubTitle, rewriteCatalogHomeLinks } from './catalogHtmlRewrites.mjs';
import { applyUmamiTracker } from './umamiTracker.mjs';

const DIST = resolve(process.cwd(), 'dist');

const EMPTY_LD = /[ \t]*<script type="application\/ld\+json"(?: id="[^"]*")?>\s*<\/script>\n?/g;
const EMPTY_ROOT = /<div id="root">\s*<\/div>/;

export function stripEmptyJsonLd(html) {
  if (EMPTY_ROOT.test(html)) return html;
  return html.replace(EMPTY_LD, '');
}

function* htmlFiles(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* htmlFiles(p);
    else if (name.endsWith('.html')) yield p;
  }
}

/**
 * Пост-обработка скопированных с прода снапшотов (SEO-аудит 08.12.2026).
 * Раздел БЦ на officelist в быстром режиме пререндера копируется с прода,
 * поэтому правки React-кода (title, крошки) туда не попадают. Здесь —
 * те же правки прямо в готовом HTML каталожных сборок.
 */
const CATALOG_ORIGIN = DEPLOYED_SITE_MODE === 'malls' ? MALLS_ORIGIN : DEPLOYED_SITE_MODE === 'offices' ? OFFICES_ORIGIN : null;

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** «БЦ X — независимый обзор [| и арендные ставки] | ноябрь 2026» → «БЦ X, Минск: аренда офисов, цены, отзывы». */
export function rewriteBcCardTitle(html, relPath) {
  const m = relPath.match(/^minsk\/bc\/([^/]+)\/index\.html$/);
  if (!m) return html;
  const sections = new Set(['new', 'rating', 'guide', 'analytics', 'class', 'district', 'area', 'metro', 'street']);
  if (sections.has(m[1])) return html;
  const titleMatch = html.match(/<title>([^<]*)<\/title>/);
  if (!titleMatch) return html;
  const oldTitle = titleMatch[1];
  const parsed = oldTitle.match(/^(.*?) — независимый обзор(?: и арендные ставки)? \| [а-яё]+ \d{4}$/iu);
  if (!parsed) return html;
  let name = parsed[1].trim();
  if (!/^БЦ(?![\p{L}])/u.test(name)) name = `БЦ ${name}`;
  const next = `${name}, Минск: аренда офисов, цены, отзывы`;
  const escOld = escapeHtml(oldTitle);
  const escNext = escapeHtml(next);
  return html
    .replace(`<title>${oldTitle}</title>`, `<title>${escNext}</title>`)
    .replaceAll(`content="${escOld}"`, `content="${escNext}"`);
}

/** Крошки на каталогах: без уровня /minsk, корень каталога → «/». */
export function rewriteCatalogBreadcrumbs(html) {
  if (!CATALOG_ORIGIN) return html;
  const origin = CATALOG_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // JSON-LD
  html = html.replace(
    /(<script type="application\/ld\+json" id="breadcrumb-json-ld">)([\s\S]*?)(<\/script>)/g,
    (all, open, body, close) => {
      let data;
      try {
        data = JSON.parse(body);
      } catch {
        return all;
      }
      if (!Array.isArray(data?.itemListElement)) return all;
      const items = [];
      for (const el of data.itemListElement) {
        const item = typeof el.item === 'string' ? el.item : el.item?.['@id'];
        let path = null;
        if (typeof item === 'string') {
          try {
            path = new URL(item, CATALOG_ORIGIN).pathname.replace(/(.)\/$/, '$1');
          } catch {
            path = null;
          }
        }
        if (path === '/minsk') continue;
        if (path === '/minsk/tc' || path === '/minsk/bc') {
          items.push({ ...el, item: typeof el.item === 'object' && el.item ? { ...el.item, '@id': `${CATALOG_ORIGIN}/` } : `${CATALOG_ORIGIN}/` });
          continue;
        }
        items.push(el);
      }
      items.forEach((el, i) => {
        el.position = i + 1;
      });
      data.itemListElement = items;
      return `${open}${JSON.stringify(data)}${close}`;
    },
  );
  // Видимые крошки
  html = html.replace(/(<nav aria-label="Хлебные крошки"[^>]*>)([\s\S]*?)(<\/nav>)/g, (all, open, body, close) => {
    let next = body.replace(/<a\b[^>]*href="(?:https?:\/\/[^/"]+)?\/minsk\/?"[^>]*>\s*Минск\s*<\/a>\s*<span aria-hidden="true">\/<\/span>\s*/g, '');
    next = next.replace(/(<a\b[^>]*href=")(?:https?:\/\/[^/"]+)?\/minsk\/(?:tc|bc)\/?"/g, '$1/"');
    return `${open}${next}${close}`;
  });
  void origin;
  return html;
}

const ANALYTICS_HREF = /href="(?:https?:\/\/[^/"]+)?(\/minsk\/analytics(?:\/[^"#?]*)?)"/g;

function dealOf(path) {
  return path.includes('prodazha') ? 'prodazha' : 'arenda';
}

/** Живой адрес аналитики после вывода redevelopment.pro из поиска. */
function livingAnalytics(path, siteMode) {
  const bare = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  if (bare === '/minsk/analytics') {
    return { owner: siteMode === 'malls' ? 'malls' : 'offices', path: '/minsk/analytics' };
  }
  if (bare === '/minsk/analytics/metodika' || bare.startsWith('/minsk/analytics/metodika/')) {
    return { owner: 'offices', path: '/minsk/analytics/metodika' };
  }
  if (bare === '/minsk/analytics/ofisy' || bare.startsWith('/minsk/analytics/ofisy/')) {
    return { owner: 'offices', path: `/minsk/analytics/ofisy/${dealOf(bare)}` };
  }
  if (bare === '/minsk/analytics/torgovye' || bare.startsWith('/minsk/analytics/torgovye/')) {
    return { owner: 'malls', path: `/minsk/analytics/torgovye/${dealOf(bare)}` };
  }
  if (bare.startsWith('/minsk/analytics/sklady') || bare.startsWith('/minsk/analytics/mashinomesta')) {
    return { owner: 'offices', path: `/minsk/analytics/ofisy/${dealOf(bare)}` };
  }
  if (bare === '/minsk/analytics/minsk-mir' || bare.startsWith('/minsk/analytics/minsk-mir/')) {
    return { owner: 'malls', path: '/minsk/analytics' };
  }
  if (bare === '/minsk/analytics/rajony' || bare.startsWith('/minsk/analytics/rajony/')) {
    return { owner: 'offices', path: '/minsk/analytics/ofisy/arenda' };
  }
  return { owner: 'offices', path: '/minsk/analytics' };
}

/**
 * На каталоге ссылки аналитики остаются на своём домене, если страница его,
 * и становятся абсолютными, если живут на другом. Хаб /minsk/analytics на
 * каталоге — свой вход, его не уводим на redevelopment.pro.
 */
function isCanonicalHref(html, offset) {
  const tagStart = html.lastIndexOf('<', offset);
  if (tagStart < 0) return false;
  const tag = html.slice(tagStart, offset + 80);
  return /^<link\b/i.test(tag) && /\brel="canonical"/i.test(tag);
}

export function rewriteAnalyticsLinks(html, siteMode = DEPLOYED_SITE_MODE) {
  if (siteMode !== 'offices' && siteMode !== 'malls') return html;
  const origin = { offices: OFFICES_ORIGIN, malls: MALLS_ORIGIN, platform: PLATFORM_ORIGIN };
  return html.replace(ANALYTICS_HREF, (_full, path, offset) => {
    const living = livingAnalytics(path, siteMode);
    const absolute = `${origin[living.owner]}${living.path}`;
    // canonical и og-ссылка страницы остаются абсолютными на своём домене.
    // Относительный canonical поисковик склеивает не всегда так, как абсолютный.
    if (isCanonicalHref(html, offset)) return `href="${absolute}"`;
    if (living.owner === siteMode) return `href="${living.path}"`;
    return `href="${absolute}"`;
  });
}

export function applyCatalogSeoFixes(html, relPath) {
  if (DEPLOYED_SITE_MODE !== 'malls' && DEPLOYED_SITE_MODE !== 'offices') return html;
  let out = rewriteCatalogBreadcrumbs(html);
  out = rewriteCatalogHomeLinks(out, DEPLOYED_SITE_MODE, CATALOG_ORIGIN);
  if (DEPLOYED_SITE_MODE === 'offices') {
    out = rewriteBcCardTitle(out, relPath);
    out = rewriteBcHubTitle(out, relPath);
  }
  out = rewriteAnalyticsLinks(out);
  return out;
}

function runFinalizeSeo() {
  if (!existsSync(DIST)) {
    console.warn('[finalize-seo] нет dist/ — пропуск');
    return;
  }
let changed = 0;
let scanned = 0;
for (const file of htmlFiles(DIST)) {
  scanned++;
  const html = readFileSync(file, 'utf8');
  const relPath = file.slice(DIST.length + 1).split('\\').join('/');
  // 3) Umami (T-23c): загрузчик в каждом публичном HTML — в т.ч. в снапшотах,
  // которые быстрый режим пререндера скопировал с прода без него; из шеллов
  // админки и служебных страниц — вырезать (scripts/umamiTracker.mjs).
  const next = applyUmamiTracker(applyCatalogSeoFixes(stripEmptyJsonLd(html), relPath), relPath);
  if (next !== html) {
    writeFileSync(file, next);
    changed++;
  }
}
console.log(`[finalize-seo] пустые JSON-LD / Umami обновлены в ${changed} из ${scanned} HTML`);

const origin =
  DEPLOYED_SITE_MODE === 'offices' ? OFFICES_ORIGIN : DEPLOYED_SITE_MODE === 'malls' ? MALLS_ORIGIN : PLATFORM_ORIGIN;
const maps = DEPLOYED_SITE_MODE === 'platform' ? ['sitemap.xml', 'sitemap-old-urls.xml'] : ['sitemap.xml'];
const today = new Date().toISOString().slice(0, 10);
const entries = maps
  .filter((m) => existsSync(join(DIST, m)))
  .map((m) => `  <sitemap>\n    <loc>${origin}/${m}</loc>\n    <lastmod>${today}</lastmod>\n  </sitemap>`);
writeFileSync(
  join(DIST, 'sitemap-index.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</sitemapindex>\n`,
);
console.log(`[finalize-seo] sitemap-index.xml (${DEPLOYED_SITE_MODE}): ${entries.length} карт`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runFinalizeSeo();
}
