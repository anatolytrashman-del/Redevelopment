// Хабы каталога БЦ, которые на проде officelist.pro отвечают 200 и не закрыты
// noindex (проверено 09.12.2026). Раньше они попадали в sitemap-offices.xml из
// статического public/sitemap.xml. После того как публичные URL ушли из карты
// платформы, генератор их потерял: было 245 адресов, стало 201.
// Тонкие срезы с noindex сюда не входят — краулера на них не зовём.

export const OFFICELIST_INDEXABLE_HUBS = [
  '/minsk/bc/new',
  '/minsk/bc/rating',
  '/minsk/bc/rating/largest',
  '/minsk/bc/rating/class-b-plus',
  '/minsk/bc/rating/class-b-c',
  '/minsk/bc/rating/affordable',
  '/minsk/bc/analytics',
  '/minsk/bc/guide',
  '/minsk/bc/class/a',
  '/minsk/bc/class/b-plus',
  '/minsk/bc/class/b',
  '/minsk/bc/class/c',
  '/minsk/bc/district/tsentralny',
  '/minsk/bc/district/oktyabrsky',
  '/minsk/bc/district/sovetsky',
  '/minsk/bc/district/frunzensky',
  '/minsk/bc/district/zavodskoy',
  '/minsk/bc/district/pervomaysky',
  '/minsk/bc/district/partizansky',
  '/minsk/bc/district/moskovsky',
  '/minsk/bc/district/leninsky',
  '/minsk/bc/district/velikiy-kamen',
  '/minsk/bc/area/komarovka',
  '/minsk/bc/area/chkalovsky',
  '/minsk/bc/area/vesnyanka',
  '/minsk/bc/area/zolotaya-gorka',
  '/minsk/bc/area/raduzhny',
  '/minsk/bc/class/a/district/moskovsky',
  '/minsk/bc/class/a/district/oktyabrsky',
  '/minsk/bc/class/a/district/tsentralny',
  '/minsk/bc/class/b/district/frunzensky',
  '/minsk/bc/class/b/district/leninsky',
  '/minsk/bc/class/b/district/moskovsky',
  '/minsk/bc/class/b/district/partizansky',
  '/minsk/bc/class/b/district/pervomaysky',
  '/minsk/bc/class/b/district/sovetsky',
  '/minsk/bc/class/b/district/tsentralny',
  '/minsk/bc/class/b/district/zavodskoy',
  '/minsk/bc/class/b-plus/district/frunzensky',
  '/minsk/bc/class/b-plus/district/leninsky',
  '/minsk/bc/class/b-plus/district/moskovsky',
  '/minsk/bc/class/b-plus/district/pervomaysky',
  '/minsk/bc/class/b-plus/district/tsentralny',
  '/minsk/bc/class/c/district/frunzensky',
  '/minsk/bc/class/c/district/moskovsky',
  '/minsk/bc/class/c/district/oktyabrsky',
  '/minsk/bc/class/c/district/pervomaysky',
  '/minsk/bc/class/c/district/sovetsky',
  '/minsk/bc/class/c/district/tsentralny',
];

function hubBlock(loc, today) {
  return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>\n`;
}

/** Дописывает индексируемые хабы, которых ещё нет в xml. Вызывать после чистки тонких срезов. */
export function appendIndexableHubs(xml, origin, today) {
  const present = new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  const extra = [];
  for (const path of OFFICELIST_INDEXABLE_HUBS) {
    const loc = `${origin}${path}`;
    if (present.has(loc)) continue;
    extra.push(hubBlock(loc, today));
  }
  if (!extra.length) return xml;
  const closing = xml.lastIndexOf('</urlset>');
  if (closing < 0) return xml;
  return `${xml.slice(0, closing)}${extra.join('')}${xml.slice(closing)}`;
}
