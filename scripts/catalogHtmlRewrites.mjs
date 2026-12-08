// Правки готового HTML каталожных доменов (SEO-пачка 2, 08.12.2026).
// Раздел БЦ на officelist в быстром режиме пререндера копируется с прода, поэтому
// правки React-кода туда не попадают. Эти функции чистые (режим передаётся
// аргументом), их зовёт finalize-seo.mjs; тесты — catalogHtmlRewrites.test.mjs.

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Внутренние ссылки на корень каталога ведут на «/» (п. 2 пачки 2).
 * malls: /minsk/tc → /; offices: /minsk/bc → /; /minsk (логотип) → / в обоих.
 * Трогаем только href у <a>: canonical, JSON-LD и ссылки с query не меняем.
 * Ссылку на соседний каталог (на officelist — /minsk/tc) не трогаем.
 */
export function rewriteCatalogHomeLinks(html, mode, origin) {
  if (mode !== 'malls' && mode !== 'offices') return html;
  const own = mode === 'malls' ? 'tc' : 'bc';
  const originRe = origin ? origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
  const prefix = originRe ? `(?:${originRe})?` : '';
  const hrefRe = new RegExp(`(<a\\b[^>]*?\\bhref=")${prefix}/minsk(?:/${own})?/?(")`, 'g');
  return html.replace(hrefRe, '$1/$2');
}

/**
 * Title хабов officelist без устаревшего месяца (п. 3 пачки 2):
 * «13 БЦ у метро Молодёжная — независимый обзор | ноябрь 2026» →
 * «13 БЦ у метро Молодёжная — независимый обзор». Меняем <title>, og:title,
 * twitter:title и headline в JSON-LD. Видимая плашка «Обновлено: …» остаётся:
 * это месяц пересмотра данных, а не заголовок.
 */
const MONTH_SUFFIX_RE = /^(.*? — независимый обзор(?: и арендные ставки)?) \| [а-яё]+ \d{4}$/iu;

export function rewriteBcHubTitle(html, relPath) {
  if (!/^minsk\/bc\/.+\/index\.html$/.test(relPath)) return html;
  const titleMatch = html.match(/<title>([^<]*)<\/title>/);
  if (!titleMatch) return html;
  const oldTitle = titleMatch[1];
  const parsed = oldTitle.match(MONTH_SUFFIX_RE);
  if (!parsed) return html;
  const next = parsed[1];
  const escOld = escapeHtml(oldTitle);
  const escNext = escapeHtml(next);
  let out = html
    .replace(`<title>${oldTitle}</title>`, `<title>${escNext}</title>`)
    .replaceAll(`content="${escOld}"`, `content="${escNext}"`);
  // JSON-LD: строка в кавычках, как её пишет JSON.stringify.
  out = out.replaceAll(JSON.stringify(oldTitle), JSON.stringify(next));
  return out;
}
