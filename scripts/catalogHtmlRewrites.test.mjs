import { describe, expect, it } from 'vitest';
import { rewriteBcHubTitle, rewriteCatalogHomeLinks } from './catalogHtmlRewrites.mjs';

const OFFICES = 'https://officelist.pro';
const MALLS = 'https://malllist.pro';

describe('rewriteCatalogHomeLinks', () => {
  const page = `<a href="/minsk/bc" class="x">Весь каталог</a> <a class="y" href="/minsk/bc/" data-discover="true">Каталог</a>
<a href="/minsk" class="logo"><span>RED</span>EVELOPMENT</a>
<a href="${OFFICES}/minsk/bc">Полный каталог</a>
<a href="/minsk/bc/rating">Рейтинг</a> <a href="/minsk/bc?view=list">Список</a>
<a href="/minsk/tc">Торговые центры</a> <a href="/minsk/minsk-mir">Минск Мир</a>
<link rel="canonical" href="${OFFICES}/minsk/bc"><a href="${OFFICES}/minsk/bcminsk">чужой</a>`;

  it('officelist: /minsk/bc и /minsk → /, остальное не трогаем', () => {
    const out = rewriteCatalogHomeLinks(page, 'offices', OFFICES);
    expect(out).toContain('<a href="/" class="x">Весь каталог</a>');
    expect(out).toContain('<a class="y" href="/" data-discover="true">Каталог</a>');
    expect(out).toContain('<a href="/" class="logo">');
    expect(out).toContain(`<a href="/">Полный каталог</a>`);
    expect(out).toContain('<a href="/minsk/bc/rating">');
    expect(out).toContain('<a href="/minsk/bc?view=list">');
    expect(out).toContain('<a href="/minsk/tc">Торговые центры</a>');
    expect(out).toContain('<a href="/minsk/minsk-mir">');
    expect(out).toContain(`<link rel="canonical" href="${OFFICES}/minsk/bc">`);
    expect(out).toContain(`href="${OFFICES}/minsk/bcminsk"`);
  });

  it('malllist: /minsk/tc → /, /minsk/bc не трогаем', () => {
    const html = `<a href="/minsk/tc">Все ТЦ</a> <a href="${MALLS}/minsk/tc/">Каталог</a> <a href="/minsk">logo</a> <a href="/minsk/bc">БЦ</a> <a href="/minsk/tc/rating">Рейтинг</a>`;
    expect(rewriteCatalogHomeLinks(html, 'malls', MALLS)).toBe(
      '<a href="/">Все ТЦ</a> <a href="/">Каталог</a> <a href="/">logo</a> <a href="/minsk/bc">БЦ</a> <a href="/minsk/tc/rating">Рейтинг</a>',
    );
  });

  it('платформу не трогает', () => {
    expect(rewriteCatalogHomeLinks('<a href="/minsk/bc">x</a>', 'platform', null)).toBe('<a href="/minsk/bc">x</a>');
  });
});

describe('rewriteBcHubTitle', () => {
  const TITLE = '13 БЦ у метро Молодёжная — независимый обзор | ноябрь 2026';
  const html = `<title>${TITLE}</title><meta property="og:title" content="${TITLE}"><meta name="twitter:title" content="${TITLE}">
<script type="application/ld+json" id="article-json-ld">{"@type":"Article","headline":${JSON.stringify(TITLE)},"description":"x"}</script>
<span>Обновлено: ноябрь 2026</span>`;

  it('убирает месяц из title, og, twitter и headline; плашку не трогает', () => {
    const out = rewriteBcHubTitle(html, 'minsk/bc/metro/molodezhnaya/index.html');
    const clean = '13 БЦ у метро Молодёжная — независимый обзор';
    expect(out).toContain(`<title>${clean}</title>`);
    expect(out).toContain(`property="og:title" content="${clean}"`);
    expect(out).toContain(`name="twitter:title" content="${clean}"`);
    expect(out).toContain(`"headline":"${clean}"`);
    expect(out).toContain('<span>Обновлено: ноябрь 2026</span>');
    expect(out).not.toMatch(/\| ноябрь 2026/);
  });

  it('понимает «и арендные ставки» и любой месяц', () => {
    const t = '3 БЦ класса B Заводского района — независимый обзор и арендные ставки | декабрь 2026';
    const out = rewriteBcHubTitle(`<title>${t}</title>`, 'minsk/bc/class/b/district/zavodskoy/index.html');
    expect(out).toBe('<title>3 БЦ класса B Заводского района — независимый обзор и арендные ставки</title>');
  });

  it('не трогает страницы вне /minsk/bc и title без месяца', () => {
    expect(rewriteBcHubTitle(html, 'minsk/tc/x/index.html')).toBe(html);
    expect(rewriteBcHubTitle('<title>Лучшие бизнес-центры Минска</title>', 'minsk/bc/rating/index.html')).toBe(
      '<title>Лучшие бизнес-центры Минска</title>',
    );
  });
});
