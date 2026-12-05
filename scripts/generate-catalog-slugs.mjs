// Список живых карточек каталогов для middleware (аудит SEO 2026-11-10).
// Удалённые/скрытые ТЦ и БЦ раньше отдавали 200 с главной и canonical «/»
// (soft-404). Middleware по этому файлу отвечает на /minsk/tc/<slug> и
// /minsk/bc/<slug>, которых нет в данных сборки. Если файла нет или он пуст —
// middleware ничего не режет (fail-open), поэтому при сбое данных сборка не
// превращает живые карточки в редирект.
//
// aliases — одиночные сегменты с постоянным редиректом в vercel.json
// (port-2 → port, reyting → rating…): middleware выполняется раньше
// redirects из vercel.json и не должен их перехватывать.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DIST_DATA = resolve(process.cwd(), 'dist/data');
const OUT = resolve(DIST_DATA, 'catalog-slugs.json');
const MIN_ROWS = 50;

// Совпадает с прод-сборкой 10.11.2026 (dpl malllist/officelist) и с
// редиректами /minsk/bcminsk и /minsk/bc в vercel.json.
const ALIASES = {
  tc: [],
  bc: ['gid', 'port-2', 'reyting', 'stroyashchiesya'],
};

function slugsOf(file, kind) {
  const path = resolve(DIST_DATA, file);
  if (!existsSync(path)) return null;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.rows) ? raw.rows : [];
    const slugs = rows
      .filter((r) => !kind || !r?.kind || r.kind === kind)
      .map((r) => r?.slug)
      .filter((s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s));
    return [...new Set(slugs)].sort();
  } catch (err) {
    console.warn(`[catalog-slugs] не прочитал ${file}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

const tc = slugsOf('trade-centers.json', 'tc');
const bc = slugsOf('business-centers.json', 'bc');
const total = (tc?.length ?? 0) + (bc?.length ?? 0);

if (total < MIN_ROWS) {
  console.warn(
    `[catalog-slugs] мало данных (tc=${tc == null ? 'нет файла' : tc.length}, bc=${bc == null ? 'нет файла' : bc.length}) — файл не пишу, middleware fail-open`,
  );
  process.exit(0);
}

mkdirSync(DIST_DATA, { recursive: true });
const payload = {
  generatedAt: new Date().toISOString(),
  tc: tc ?? [],
  bc: bc ?? [],
  aliases: ALIASES,
};
writeFileSync(OUT, `${JSON.stringify(payload)}\n`);
console.log(
  `[catalog-slugs] tc=${payload.tc.length} bc=${payload.bc.length} aliases tc=${ALIASES.tc.length} bc=${ALIASES.bc.length}`,
);
