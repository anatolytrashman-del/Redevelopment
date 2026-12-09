// Пререндер публичных лендингов объектов (SEO_PLAN.md, Э2-1) — после
// vite build открывает каждую опубликованную страницу headless-браузером
// и сохраняет реально отрисованный HTML в dist/<path>/index.html.
//
// Зачем: у SPA один статический index.html на все роуты, а контент
// (title/meta, H1, цены) появляется только после клиентского фетча из
// Supabase. Яндекс рендерит JS нестабильно (официальная рекомендация —
// SSR/пререндер), AI-краулеры (GPTBot, PerplexityBot, ClaudeBot) вообще
// не выполняют JS — без пререндера для них лендинга не существует.
//
// dist/<slug>/index.html Vercel отдаёт как статический файл РАНЬШЕ общего
// rewrite "/(.*)" → "/index.html" из vercel.json (проверено curl-ом после
// первого деплоя, см. журнал SEO_PLAN.md) — тот же принцип, что и у
// dist/tz.html (generate-tz-preview-html.mjs), только там просто другой
// <head> поверх пустого SPA-шелла, а здесь — уже отрисованный контент.
//
// Список слагов — не захардкожен: запрос к Supabase (тот же публичный
// anon-ключ, что и в lib/supabase.ts, доступ регулируется RLS, не
// секретностью ключа) за всеми объектами с непустым landing_slug — новые
// объекты с продающей страницей подхватываются сами, без правки скрипта.
//
// 2026-09-09 — БЫСТРЫЙ/ПОЛНЫЙ режим (владелец: "разделим маркетинговые
// страницы и платформу... чтобы можно было быстро править платформу, не
// ожидая полного рендера всего сервака на 250+ страниц"). Полный рендер
// (headless-браузер на каждый путь) — единственная по-настоящему долгая
// часть всей сборки (минуты, не секунды — запуск браузера на страницу,
// см. историю WORKER_COUNT ниже), и раньше выполнялся на КАЖДЫЙ пуш,
// включая пуши, не трогающие ни одну публичную страницу (правки CRM/API).
//
// Теперь по умолчанию (обычный пуш кода) — БЫСТРЫЙ режим: вместо рендера
// каждый путь просто СКАЧИВАЕТСЯ с уже живого прода (redevelopment.pro) —
// на порядок быстрее (голый HTTP, без браузера) и не оставляет ни одну
// страницу без снапшота (копируется актуальный на данный момент прод, не
// пусто). Если для конкретного пути живой копии нет/она невалидна (совсем
// новая страница, сетевая ошибка) — для НЕЁ ОДНОЙ делается настоящий
// рендер (fetchPathLive → renderPath как fallback), не всей сборки целиком.
//
// ПОЛНЫЙ режим (настоящий рендер каждого пути свежими данными) включается
// автоматически, когда сборку запустил Vercel Deploy Hook по сохранению
// объекта в админке (lib/objectsApi.ts → api/trigger-rebuild.js) — та же
// таблица deploy_debounce, что и debounce хука, служит вторым сигналом:
// свежий triggered_at (< FORCE_FULL_RECENT_MS) означает "эту сборку
// запустило реальное изменение данных, нужен настоящий рендер", а не
// просто пуш кода. Дополнительно — явный env `PRERENDER_FORCE_FULL=1` (для
// ручного полного прогона) и локальные/дев-запуски (без process.env.VERCEL)
// — там всегда полный режим, как и было. Любая ошибка при проверке флага
// (нет SUPABASE_SERVICE_ROLE_KEY, сеть подвела) — безопасный дефолт: полный
// рендер, не быстрый (чтобы баг в этой логике никогда не стал тихой SEO-
// регрессией).
//
// 2026-09-12 (вечер) — быстрый режим больше не сопоставляет имена чанков:
// в копию с прода целиком подставляются stylesheet-ссылка и лоадер ТЕКУЩЕЙ
// сборки из dist/index.html, результат проверяется по диску
// (scripts/prerender-snapshot.mjs — там история трёх сломанных версий и
// почему именно так; покрыто юнит-тестами). Итог быстрого режима пишется в
// .prerender-result.json для generate-og-cards.mjs (обложки скопированных
// страниц тоже берутся с прода, а не рисуются заново).
//
// 2026-09-12 — у полного режима появился ВТОРОЙ автоматический сигнал:
// правка кода самих публичных страниц (отпечаток их исходников,
// scripts/public-build-id.mjs, сверяется с живым продом — см.
// publicCodeChangedSinceLive ниже). Правки админки/API/скриптов отпечаток не
// меняют и идут быстрым путём.
//
// Важное следствие: страницы БЕЗ своего триггера обновления (каталог БЦ,
// хабы, аналитика — только лендинги объектов дёргают хук) больше не
// освежаются попутно от каждого пуша кода, как раньше — держать в голове,
// если понадобится гарантированная свежесть для них: либо завести им
// такой же вызов trigger-rebuild.js, либо гонять полный прогон по
// расписанию (см. вариант с крон-воркфлоу, ещё не заведён). Частично закрыто
// 2026-09-09 через ALWAYS_FULL_RENDER_PATHS ниже — короткий ручной список
// часто правящихся руками страниц, которые всегда получают настоящий рендер
// даже в быстром режиме, без полного прогона всех ~250 путей ради одной.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import os from 'node:os';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { computePublicBuildId } from './public-build-id.mjs';
import { adoptBuildAssets, extractBuildBlocks, snapshotRejectReason } from './prerender-snapshot.mjs';
import { needsHonestPublicRefresh as pathNeedsHonestPublicRefresh } from './prerender-public-refresh.mjs';
import { MALL_ANALYTICS_PAGES, OFFICE_ANALYTICS_PAGES, prerenderPaths } from './analyticsPaths.mjs';
import { stripThirdPartyAnalytics } from './stripThirdPartyAnalytics.mjs';
import { ensureCatalogProductCredit } from './catalogFooterCredit.mjs';
import { fallbackRows, offlineRows } from './_buildFallback.mjs';
import { tradeCenterPaths } from './_tcPaths.mjs';
import {
  DEPLOYED_SITE_MODE,
  MALLS_ORIGIN,
  OFFICES_ORIGIN,
  PLATFORM_ORIGIN,
  REDIRECT_MALLS_ENABLED,
  REDIRECT_OFFICES_ENABLED,
  catalogYandexVerification,
} from './domainSplit.mjs';

const ROOT_DIR = new URL('..', import.meta.url).pathname;
const DIST_DIR = join(ROOT_DIR, 'dist');
const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}`;
const IS_MALLS_DEPLOY = DEPLOYED_SITE_MODE === 'malls';
const IS_OFFICES_DEPLOY = DEPLOYED_SITE_MODE === 'offices';
const IS_CATALOG_DEPLOY = IS_MALLS_DEPLOY || IS_OFFICES_DEPLOY;

// Публичный anon-ключ (см. src/lib/supabase.ts) — тот же, что зашит в
// клиентский бандл, отдельного секрета для сборки не требует.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? 'https://iohcdylttyuhwovztrbk.supabase.co';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? 'sb_publishable_EQwXLOy5TmSPj5tzKjbSeg_xj6SM2Iz';
// Только для проверки deploy_debounce (см. быстрый/полный режим ниже) —
// эта таблица закрыта RLS даже на select для anon (P0.2 аудита
// безопасности), нужен сервисный ключ. Он уже есть в Vercel env (используют
// api/*.js) — новый секрет от владельца не требуется.
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Источник эталонных снапшотов каталогов — всегда платформа (там уже полный
// пререндер). Для malllist/officelist копии переписываем на свой origin.
const SITE_ORIGIN = PLATFORM_ORIGIN;
const PUBLIC_ORIGIN = IS_MALLS_DEPLOY
  ? MALLS_ORIGIN
  : IS_OFFICES_DEPLOY
    ? OFFICES_ORIGIN
    : PLATFORM_ORIGIN;
// h1, который prepare-*-shell кладёт в #root до React. waitForSelector('h1')
// иначе снимает шелл мгновенно — на officelist так уехали все снапшоты БЦ.
const CATALOG_SHELL_H1 = IS_OFFICES_DEPLOY
  ? 'OfficeList — каталог бизнес-центров Минска'
  : IS_MALLS_DEPLOY
    ? 'MallList — каталог торговых центров'
    : null;
// Главная каталога на своём домене: dist/<путь>/index.html копируется в
// dist/index.html (scripts/sync-catalog-root-shell.mjs).
const CATALOG_HOME_PATH = IS_OFFICES_DEPLOY ? 'minsk/bc' : IS_MALLS_DEPLOY ? 'minsk/tc' : null;
// Сборка, запущенная Deploy Hook'ом (реальное изменение данных), должна
// успеть дойти до этой проверки, пока triggered_at ещё «свежий» — щедрый
// запас на очередь Vercel + предыдущие шаги сборки (tsc/vite build/сгенери-
// рованные html/sitemap), которые все идут ДО prerender.mjs.
//
// 2026-09-19: было 15 минут, стало 90. С переходом на почасовую сборку
// (api/trigger-rebuild.js больше не дёргает хук сам, это делает pg_cron раз
// в час) отметка к моменту сборки почти всегда СТАРШЕ 15 минут: сохранили в
// 10:05, крон пришёл в 11:00. Со старым окном такая сборка не забрала бы
// флаг и ушла бы в быстрый режим — то есть правка, ради которой её и
// запустили, не попала бы в пререндеренный HTML вообще. 90 минут = час
// расписания + запас на очередь Vercel и предыдущие шаги сборки.
const FORCE_FULL_RECENT_MS = 90 * 60_000;

// Все публичные страницы теперь под /minsk/... (см. docs/session-journal.md, урл-
// структура) — переменная переименована из STATIC_SLUGS в STATIC_PATHS:
// это уже полные пути от корня, не голые слаги (у хабов их и не может
// быть, они не привязаны к одному сегменту). Добавлять сюда каждую новую
// контентную страницу вне сущности "объект" (гиды — Э3-1 в SEO_PLAN.md).
// /minsk/analytics и /minsk/analytics/minsk-mir были в списке — раздел
// аналитики по районам целиком удалён владельцем 2026-08-25.
// Хаб-страницы каталога БЦ по классу/району (Fable-анализ, 2026-09-06,
// src/lib/businessCenterHubs.ts) — slug'и конечного известного множества
// (4 класса + 9 админ-районов Минска + "Великий камень"), сознательно
// продублированы здесь как плоский список, а не импортированы из .ts
// модуля — этот скрипт запускается голым node без TS-загрузчика (см.
// package.json), импорт .ts напрямую не заработает. Если карта slug'ов в
// businessCenterHubs.ts когда-нибудь изменится — обновить и здесь.
const CLASS_HUB_SLUGS = ['a', 'b-plus', 'b', 'c'];
const DISTRICT_HUB_SLUGS = [
  'tsentralny',
  'oktyabrsky',
  'sovetsky',
  'frunzensky',
  'zavodskoy',
  'pervomaysky',
  'partizansky',
  'moskovsky',
  'leninsky',
  'velikiy-kamen',
];

// Посадочные под подсказки Google по Минск Миру — тот же список, что
// MINSK_MIR_TOPIC_SLUGS в src/data/minskMirTopics.ts (продублирован plain-
// массивом по той же причине, что и хабы каталога ниже).
const MINSK_MIR_TOPIC_SLUGS = ['biznes-centr', 'kovorking', 'kupit-ofis', 'arenda-ofisa', 'kommercheskie-pomeshcheniya'];

// Владелец, 2026-09-09 — прямой вопрос после правки контента
// /minsk/minsk-mir: "это лендинг, они парсятся отдельно, да? Как бы
// перезапустить только одну страницу, а не все сотни". Реальная причина
// вопроса — правка КОДА содержания (текст/структура таблицы) не то же
// самое, что правка ДАННЫХ через сохранение объекта в админке: у последней
// есть свой триггер (lib/objectsApi.ts → api/trigger-rebuild.js →
// deploy_debounce → ПОЛНЫЙ режим на следующей сборке), а у первой — нет
// никакого (см. комментарий "Важное следствие" в шапке файла, это был
// известный, но не закрытый пробел). Без явного полного режима обычный
// пуш кода идёт БЫСТРЫМ путём — а тот для уже существующего пути просто
// СКАЧИВАЕТ текущую живую (ещё СТАРУЮ) страницу с прода, значит свежий
// текст рискует не попасть в сохранённый снапшот именно на той сборке,
// где его правили (реальным посетителям с JS не мешает — React
// перерисует поверх снапшота, — но боты/соцсети до следующего полного
// прогона видели бы старый текст).
//
// Решение — не гонять полный рендер ВСЕХ ~250 путей ради одной правленой
// страницы (дорого и не нужно), а держать здесь короткий список "всегда
// рендерить по-настоящему, даже в быстром режиме" — эти несколько страниц
// правятся руками достаточно часто, чтобы цена лишних секунд рендера на
// каждую сборку была разумной платой за гарантированную свежесть. Хабы
// каталога БЦ/лендинги объектов сюда сознательно не входят — их сотни, и
// у объектов уже есть свой триггер выше.
//
// 2026-09-10 — найден реальный, более тяжёлый баг того же механизма,
// затронувший /minsk/one: `fetchPathLive` копирует HTML живой страницы
// КАК ЕСТЬ, включая её ссылки на JS-чанки (`/assets/index-<hash>.js` и
// т.д.) — а хэши этих файлов у КАЖДОЙ новой сборки перегенерируются
// заново (обычный content-hash Vite), даже если сама эта страница
// внешне не менялась, стоит поменяться хоть одному файлу общего бандла
// (публичные страницы не lazy — см. "Код-сплиттинг админки" в другой
// части журнала). Итог — снапшот путей БЕЗ полного рендера ссылается на
// JS-файлы уже ПРЕДЫДУЩЕЙ сборки, которых в текущем деплое физически
// нет: `/assets/index-<старый-hash>.js` отдаёт 404 → общий SPA-рерайт
// vercel.json подменяет его на index.html → браузер получает вместо
// JS-модуля HTML и не может его выполнить → JS вообще не запускается.
// Это ОПРОВЕРГАЕТ прежнее допущение в комментарии выше ("реальным
// посетителям с JS не мешает — React перерисует поверх снапшота") — на
// самом деле мешает, React ничего не перерисовывает, если сам его код
// не смог загрузиться. Живой пример: коммит, убравший вкладки "План/
// Список" с лендинга Red One (/minsk/one), ушёл в деплой, где эта
// страница пошла быстрым путём — посетители час спустя всё ещё видели
// старые вкладки с планировкой, потому что снапшот страницы был
// заморожен на JS предыдущей сборки. `minsk/one` добавлен в этот же
// список по той же логике, что и minsk-mir — это не рядовой лендинг
// объекта, а флагманская продающая страница, которую правят часто и
// которой критично не зависать на устаревшем JS. Если тот же симптом
// повторится на других лендингах объектов — добавлять их сюда по
// одному, не переводить всю сотню сразу.
const ALWAYS_FULL_RENDER_PATHS = new Set([
  // Корень и /minsk/one на redevelopment.pro больше не снимаем: это 308
  // на officelist.pro, а статический HTML обогнал бы редирект.
  'minsk/minsk-mir',
  // Посадочные гида — на officelist; копия с платформы даёт 301.
  ...MINSK_MIR_TOPIC_SLUGS.map((s) => `minsk/minsk-mir/${s}`),
  // Хабы с CatalogTopNav на officelist: иначе быстрый режим копирует старый
  // HTML с прода и в снапшоте остаётся прошлое меню (2026-10-10 — после
  // смены «Аналитика по районам» на общую вкладку «Аналитика»).
  'minsk/bc',
  'minsk/bc/analytics',
  'minsk/bc/guide',
  'minsk/bc/new',
  'minsk/bc/rating',
  'minsk/bc/rating/largest',
  'minsk/bc/rating/class-b-plus',
  'minsk/bc/rating/class-b-c',
  'minsk/bc/rating/affordable',
  // Хабы malllist — иначе копия со старым подвалом без «Продукт компании».
  'minsk/tc',
  'minsk/tc/rating',
  'minsk/tc/rating/largest',
  // /offer, /requisites, /license/zuev на officelist. Быстрый режим копировал
  // оболочку главной платформы: у неё есть h1, но это «Каталоги недвижимости»,
  // а не страница документа. Честный рендер — единственный источник этих трёх
  // адресов (на redevelopment.pro они уже 308, копировать оттуда нечего).
  'offer',
  'requisites',
  'license/zuev',
]);

/** Копия с платформы → URL/бренд каталожного домена (каноникал, og, JSON-LD). */
function rewriteSnapshotForPublicOrigin(html) {
  if (!IS_CATALOG_DEPLOY || PUBLIC_ORIGIN === SITE_ORIGIN) return html;
  const brand = IS_MALLS_DEPLOY ? 'MallList' : 'OfficeList';
  // Снапшоты тянем с redevelopment.pro — там Метрика/VK платформы. На
  // каталожных доменах их быть не должно (свой счётчик pageViewTracker).
  let out = stripThirdPartyAnalytics(html)
    .replaceAll(SITE_ORIGIN, PUBLIC_ORIGIN)
    .replace(/(<meta property="og:site_name" content=")[^"]*(")/, `$1${brand}$2`);
  // Подвал: «продукт REDEVELOPMENT» + ссылка всегда на платформу (не на
  // officelist/malllist после replaceAll выше). См. catalogFooterCredit.mjs.
  out = ensureCatalogProductCredit(out, PLATFORM_ORIGIN);
  // Вебмастер проверяет meta на финальной странице (/ у officelist → /minsk/bc).
  const yandex = catalogYandexVerification();
  if (yandex) {
    if (/<meta name="yandex-verification"/i.test(out)) {
      out = out.replace(
        /(<meta name="yandex-verification" content=")[^"]*(")/i,
        `$1${yandex}$2`,
      );
    } else {
      out = out.replace('</head>', `<meta name="yandex-verification" content="${yandex}" />\n</head>`);
    }
  }
  return out;
}

const OFFICE_ANALYTICS_PRERENDER = prerenderPaths(OFFICE_ANALYTICS_PAGES);
const MALL_ANALYTICS_PRERENDER = prerenderPaths(MALL_ANALYTICS_PAGES);
// Сделки офисов и торговых на платформе не снимаем: статический HTML в dist
// ответил бы 200 раньше 308 на профильный домен.
const MOVED_ANALYTICS_PRERENDER = new Set([
  'minsk/analytics/ofisy/arenda',
  'minsk/analytics/ofisy/prodazha',
  'minsk/analytics/torgovye/arenda',
  'minsk/analytics/torgovye/prodazha',
]);

const STATIC_PATHS = [
  // Публичные страницы redevelopment.pro (хаб города, privacy, аналитика
  // складов и районов) больше не пререндерим: статический HTML ответил бы
  // 200 раньше 308. Методика офисов входит в OFFICE_ANALYTICS_PRERENDER.
  'minsk/minsk-mir',
  ...MINSK_MIR_TOPIC_SLUGS.map((s) => `minsk/minsk-mir/${s}`),
  'minsk/bc',
  'minsk/bc/new',
  'minsk/bc/rating',
  'minsk/bc/rating/largest',
  'minsk/bc/rating/class-b-plus',
  'minsk/bc/rating/class-b-c',
  'minsk/bc/rating/affordable',
  'minsk/bc/analytics',
  'minsk/bc/guide',
  ...CLASS_HUB_SLUGS.map((s) => `minsk/bc/class/${s}`),
  ...DISTRICT_HUB_SLUGS.map((s) => `minsk/bc/district/${s}`),
];

// Хаб-страницы по пересечению класс×район (владелец, 2026-09-06: "структура
// урлов [пересечений]... точечные страницы будут очень хорошо приняты
// поиском") — slug'и класса/района из тех же конечных списков выше, но сам
// список НЕПУСТЫХ пар — динамический (запрос business_class+district всех
// БЦ, группировка на месте), не хардкожен: план (`BCMINSK_SEO_PLAN.md`)
// явно предупреждал не генерировать хаб для комбинации без единого БЦ.
const CLASS_HUB_SLUG_BY_VALUE = { A: 'a', 'B+': 'b-plus', B: 'b', C: 'c' };
const DISTRICT_HUB_SLUG_BY_NAME = {
  Центральный: 'tsentralny',
  Октябрьский: 'oktyabrsky',
  Советский: 'sovetsky',
  Фрунзенский: 'frunzensky',
  Заводской: 'zavodskoy',
  Первомайский: 'pervomaysky',
  Партизанский: 'partizansky',
  Московский: 'moskovsky',
  Ленинский: 'leninsky',
};

// Хабы по неформальным микрорайонам (владелец, 2026-09-07: "Бизнес-центры
// Уручье") — та же карта slug'ов, что в businessCenterHubs.ts (сознательно
// продублирована, см. комментарий выше про DISTRICT_HUB_SLUGS — этот скрипт
// без TS-загрузчика). Список НЕПУСТЫХ микрорайонов — динамический (та же
// защита от тонкого контента, что и у комбо класс×район).
const MICRODISTRICT_HUB_SLUG_BY_NAME = {
  Комаровка: 'komarovka',
  Чкаловский: 'chkalovsky',
  'Каменная Горка': 'kamennaya-gorka',
  Веснянка: 'vesnyanka',
  'Зелёный Луг': 'zelenyy-lug',
  Сухарево: 'suharevo',
  'Золотая Горка': 'zolotaya-gorka',
  Уручье: 'uruchye',
  Степянка: 'stepyanka',
  Барановщина: 'baranovschina',
  Магистр: 'magistr',
  Радужный: 'raduzhny',
  'Раковское Шоссе-1': 'rakovskoe-shosse-1',
  Лошица: 'loshitsa',
  'Великий Лес': 'velikiy-les',
  Грушевка: 'grushevka',
  Слепянка: 'slepyanka',
  'Михалово-2': 'mihalovo-2',
};


// Хабы по станциям метро (аудит поиска 2026-09-07) — та же карта slug'ов и
// тот же радиус 1500 м, что в src/lib/businessCenterHubs.ts
// (METRO_STATION_SLUGS / METRO_HUB_MAX_DISTANCE_M — продублировано, скрипт
// без TS-загрузчика). Хаб — только для станций с ≥1 БЦ в радиусе.
const METRO_HUB_MAX_DISTANCE_M = 1500;
const METRO_HUB_SLUG_BY_STATION = {
  Молодёжная: 'molodezhnaya',
  Фрунзенская: 'frunzenskaya',
  'Площадь Франтишка Богушевича': 'ploshchad-bogushevicha',
  'Академия наук': 'akademiya-nauk',
  Пушкинская: 'pushkinskaya',
  'Институт культуры': 'institut-kultury',
  Вокзальная: 'vokzalnaya',
  'Юбилейная площадь': 'yubileynaya-ploshchad',
  'Площадь Победы': 'ploshchad-pobedy',
  Купаловская: 'kupalovskaya',
  'Ковальская Слобода': 'kovalskaya-sloboda',
  Московская: 'moskovskaya',
  'Площадь Якуба Коласа': 'ploshchad-yakuba-kolasa',
  Михалово: 'mihalovo',
  'Площадь Ленина': 'ploshchad-lenina',
  Грушевка: 'grushevka',
  Восток: 'vostok',
  Петровщина: 'petrovshchina',
  Немига: 'nemiga',
  Аэродромная: 'aerodromnaya',
  Уручье: 'uruchye',
  Октябрьская: 'oktyabrskaya',
  'Борисовский тракт': 'borisovskiy-trakt',
  'Каменная горка': 'kamennaya-gorka',
  'Парк Челюскинцев': 'park-chelyuskintsev',
  Спортивная: 'sportivnaya',
  Кунцевщина: 'kuntsevshchina',
  Первомайская: 'pervomayskaya',
  'Тракторный завод': 'traktornyy-zavod',
  Партизанская: 'partizanskaya',
  Пролетарская: 'proletarskaya',
  Малиновка: 'malinovka',
  Автозаводская: 'avtozavodskaya',
  Могилёвская: 'mogilevskaya',
};

// Хабы по улицам (аудит поиска 2026-09-07) — та же карта slug'ов, что в
// src/lib/businessCenterHubs.ts (STREET_SLUGS — продублировано, скрипт без
// TS-загрузчика), тот же streetOfAddress (businessCenterDisplay.ts,
// продублирован как streetOfAddressJs — чистая синтаксическая функция от
// адреса, не тянет БД). Хаб — только для улиц с 2+ БЦ (STREET_HUB_SLUG_BY_NAME
// содержит только уже подтверждённые slug'и таких улиц).
const STREET_HUB_SLUG_BY_NAME = {
  'пр-т Победителей': 'prospekt-pobediteley',
  'пр-т Независимости': 'prospekt-nezavisimosti',
  'пр-т Дзержинского': 'prospekt-dzerzhinskogo',
  'ул. Притыцкого': 'pritytskogo',
  'ул. Сурганова': 'surganova',
  'ул. Платонова': 'platonova',
  'ул. Клары Цеткин': 'klary-tsetkin',
  'пер. Козлова': 'pereulok-kozlova',
  'пр-т Партизанский': 'prospekt-partizanskiy',
  'Логойский тракт': 'logoyskiy-trakt',
  'ул. Хоружей': 'horuzhey',
  'ул. Филимонова': 'filimonova',
  'ул. Немига': 'nemiga',
  'ул. Мележа': 'melezha',
  'ул. Толбухина': 'tolbuhina',
  'ул. Железнодорожная': 'zheleznodorozhnaya',
  'ул. Интернациональная': 'internatsionalnaya',
  'ул. Лобанка': 'lobanka',
  'ул. Ольшевского': 'olshevskogo',
  'ул. Свердлова': 'sverdlova',
  'ул. Скрыганова': 'skryganova',
  'ул. Тимирязева': 'timiryazeva',
  'ул. Скорины': 'skoriny',
};

function shortAddressJs(a) {
  return a
    .replace(/^г\.\s*Минск,\s*/i, '')
    .replace(/^Минская\s+область,\s*/i, '')
    .replace(/^[А-ЯЁ][а-яё]+\s+район,\s*/, '')
    .trim();
}

function streetOfAddressJs(fullAddress) {
  const short = shortAddressJs(fullAddress);
  const parts = short.split(',').map((p) => p.trim());
  const houseIndex = parts.findIndex((p) => /^\d/.test(p));
  if (houseIndex > 0) return parts.slice(0, houseIndex).join(', ');
  if (houseIndex === 0) return short;
  return parts.length > 1 ? parts.slice(0, -1).join(', ') : short;
}

// Запрос к Supabase с повторами (2026-09-12). Реальная причина: за один день
// два прод-деплоя упали красным на ровном месте — Supabase free-tier отдал
// 504 на обычный select (сборки 05:59 и 11:59, Build Logs: «[prerender] сбой:
// Error: Supabase вернул 504 при запросе landing_slug»). Одна такая осечка
// роняла весь билд, и пересборку приходилось заказывать заново — ещё один
// цикл ожидания поверх и без того долгого пререндера. Та же беда, от которой
// на фронте защищает src/lib/withRetry.ts («холодный старт» free-tier), здесь
// защиты не было вовсе. Повторяем до трёх раз с нарастающей паузой; таймаут
// на попытку — чтобы зависший запрос не съедал минуты сборки молча.
const SUPABASE_ATTEMPTS = 3;

async function supabaseSelect(query, what) {
  const offline = offlineRows(query, 'prerender');
  if (offline) return offline;
  let lastError;
  for (let attempt = 1; attempt <= SUPABASE_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`Supabase вернул ${res.status} при запросе ${what}`);
      return await res.json();
    } catch (err) {
      lastError = err;
      if (attempt < SUPABASE_ATTEMPTS) {
        const pauseMs = attempt * 2000;
        console.warn(
          `[prerender] ${what}: попытка ${attempt} не удалась (${err instanceof Error ? err.message : err}) — повтор через ${pauseMs / 1000}с`,
        );
        await new Promise((resolve) => setTimeout(resolve, pauseMs));
      }
    }
  }
  const rows = fallbackRows(query, 'prerender');
  if (rows) return rows;
  throw lastError;
}

async function fetchStreetHubPaths() {
  const rows = await supabaseSelect('business_centers?select=address&kind=eq.bc', 'business_centers.address');
  const slugs = new Set();
  for (const r of rows) {
    const slug = STREET_HUB_SLUG_BY_NAME[streetOfAddressJs(r.address)];
    if (slug) slugs.add(`minsk/bc/street/${slug}`);
  }
  return [...slugs];
}

async function fetchMetroHubStations() {
  const rows = await supabaseSelect(
    'business_centers?select=nearest_metro_stations&nearest_metro_stations=not.is.null&kind=eq.bc',
    'nearest_metro_stations',
  );
  const slugs = new Set();
  for (const r of rows) {
    for (const s of Array.isArray(r.nearest_metro_stations) ? r.nearest_metro_stations : []) {
      const slug = METRO_HUB_SLUG_BY_STATION[s?.name];
      if (slug && typeof s.distanceMeters === 'number' && s.distanceMeters <= METRO_HUB_MAX_DISTANCE_M) slugs.add(slug);
    }
  }
  return [...slugs];
}

// Каталог ТЦ (открыт 2026-09-30) — из списка, который уже положил в dist
// generate-catalog-data.mjs (там только видимые ТЦ), без отдельного похода
// в базу. Нет файла — ТЦ просто не пререндерятся, сборка идёт дальше.
function tradeCenterCatalogPaths() {
  const listPath = join(DIST_DIR, 'data', 'trade-centers.json');
  if (!existsSync(listPath)) {
    console.warn('[prerender] нет dist/data/trade-centers.json — каталог ТЦ не пререндерится');
    return [];
  }
  const { rows } = JSON.parse(readFileSync(listPath, 'utf8'));
  const filtersPath = join(DIST_DIR, 'data', 'tc-filters.json');
  const tcFilters = existsSync(filtersPath) ? (JSON.parse(readFileSync(filtersPath, 'utf8')).rows ?? null) : null;
  // /store/* вне пререндера и с 2026-10-07 вне sitemap (см. includeStores).
  return tradeCenterPaths(Array.isArray(rows) ? rows : [], {
    districtSlugs: DISTRICT_HUB_SLUG_BY_NAME,
    metroSlugs: METRO_HUB_SLUG_BY_STATION,
    metroMaxDistance: METRO_HUB_MAX_DISTANCE_M,
    tcFilters,
    includeStores: false,
  });
}

async function fetchMetroHubPaths() {
  return (await fetchMetroHubStations()).map((slug) => `minsk/bc/metro/${slug}`);
}

// Грушевка/Уручье/Каменная Горка — одновременно и микрорайон, и станция
// метро с тем же slug; страница станции отдаёт объединённый список (см.
// businessCenterHubs.ts, METRO_MICRODISTRICT_ALIAS), а страница микрорайона
// на эти 3 slug'а теперь только 301-редиректит (vercel.json) — пререндерить
// её незачем, редирект срабатывает на грани раньше статики (продублировано
// из src/lib/businessCenterHubs.ts, MICRODISTRICT_METRO_COLLISION_SLUGS —
// скрипт без TS-загрузчика).
const MICRODISTRICT_METRO_COLLISION_SLUGS = new Set(['grushevka', 'uruchye', 'kamennaya-gorka']);

// Сухарево — тот же дубль, но не с метро, а с улицей (см. businessCenterHubs.ts,
// microdistrictMergeUrl): проверка по базе 2026-09-21 показала, что оба БЦ
// микрорайона и все БЦ «ул. Лобанка» по городу — одни и те же 2 здания.
// /microrayon/suharevo тоже только редиректит, пререндерить незачем.
const MICRODISTRICT_STREET_COLLISION_SLUGS = new Set(['suharevo']);

async function fetchMicrodistrictHubPaths() {
  const rows = await supabaseSelect(
    'business_centers?select=microdistrict&microdistrict=not.is.null&kind=eq.bc',
    'microdistrict',
  );
  const slugs = new Set();
  for (const r of rows) {
    const slug = MICRODISTRICT_HUB_SLUG_BY_NAME[r.microdistrict];
    if (slug && !MICRODISTRICT_METRO_COLLISION_SLUGS.has(slug) && !MICRODISTRICT_STREET_COLLISION_SLUGS.has(slug)) {
      slugs.add(`minsk/bc/area/${slug}`);
    }
  }
  return [...slugs];
}

async function fetchClassDistrictComboPaths() {
  const rows = await supabaseSelect('business_centers?select=business_class,district&kind=eq.bc', 'business_class/district');
  const combos = new Set();
  for (const r of rows) {
    const classSlug = CLASS_HUB_SLUG_BY_VALUE[r.business_class];
    const districtSlug = DISTRICT_HUB_SLUG_BY_NAME[r.district];
    if (classSlug && districtSlug) combos.add(`minsk/bc/class/${classSlug}/district/${districtSlug}`);
  }
  return [...combos];
}

async function fetchLandingPaths() {
  const rows = await supabaseSelect('objects?select=landing_slug&landing_slug=not.is.null', 'landing_slug');
  return rows
    .map((r) => r.landing_slug)
    .filter((slug) => typeof slug === 'string' && slug.trim() !== '')
    .map((slug) => `minsk/${slug}`);
}

// Отдельные страницы бизнес-центров (/minsk/bc/:slug) — та же причина
// пререндера, что и у лендингов объектов выше: без снапшота у AI-краулеров/
// Яндекса контента конкретного БЦ не существует. Список слагов — из той же
// таблицы, что читает публичная страница (business_centers), не хардкожен.
async function fetchBusinessCenterPaths() {
  const rows = await supabaseSelect('business_centers?select=slug&kind=eq.bc', 'business_centers.slug');
  return rows
    .map((r) => r.slug)
    .filter((slug) => typeof slug === 'string' && slug.trim() !== '')
    .map((slug) => `minsk/bc/${slug}`);
}

// `vite preview` — тот же сервер, что уже настроен как npm-скрипт
// (package.json → "preview"), отдаёт dist/ с правильными MIME-типами и
// SPA-фолбэком из коробки. Не переизобретаю сервер вручную — самодельный
// без точного MIME для .js/.css рискует сломать загрузку ES-модулей в
// headless-браузере (Chromium требует text/javascript у <script type="module">).
// Свой статический сервер для dist вместо `vite preview` (2026-09-12):
//  • SPA-шелл (dist/index.html) на любой навигацию без расширения — ровно то,
//    что нужно рендеру; файлы (assets/fonts/images/…) — как есть;
//  • /assets/* отдаются с `Cache-Control: immutable` — vite preview отдавал
//    `no-cache`, и браузер на каждой странице перепроверял каждый чанк; с
//    общим на воркер контекстом (см. renderPath) бандл и его скомпилированный
//    код теперь переживают переход между страницами;
//  • никакого дочернего процесса: раньше `proc.kill()` убивал npx, а его
//    дочерний vite оставался сиротой и держал пайпы — node не завершался после
//    последней страницы (локально висел до таймаута с уже записанным
//    результатом).
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
};

function startPreviewServer() {
  const shell = readFileSync(join(DIST_DIR, 'index.html'));
  const server = createServer((req, res) => {
    const pathname = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const rel = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const file = join(DIST_DIR, rel);
    const ext = extname(rel);
    if (ext && file.startsWith(DIST_DIR) && existsSync(file)) {
      res.writeHead(200, {
        'Content-Type': MIME[ext] ?? 'application/octet-stream',
        'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(readFileSync(file));
      return;
    }
    if (ext) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    res.end(shell);
  });
  return server;
}

function waitForServer(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve());
  });
}

// На Vercel обычный playwright-браузер не факт что запустится (минимальный
// build-контейнер, нет гарантии системных библиотек под Chromium) —
// @sparticuz/chromium собран специально под такие serverless/build-среды
// (тот же образ, что используют для Lambda). Локально (эта песочница,
// возможная будущая разработка) используем уже готовый Chromium из
// PLAYWRIGHT_BROWSERS_PATH напрямую по пути — тот же приём, что скилл `run`
// советует для случаев с закреплённой версией браузера в окружении.
//
// `sparticuzChromium.executablePath()` при первом вызове РАСПАКОВЫВАЕТ
// бинарник Chromium во временный файл — это не идемпотентное чтение
// готового пути, а запись. Реальный сбой на проде (PAGESPEED_PLAN.md,
// Э0-3): несколько воркеров стартуют параллельно и все разом зовут
// `executablePath()` — один процесс ещё дописывает файл, другой в этот
// момент пытается его запустить → `spawn ETXTBSY` ("text file busy"),
// сборка падает целиком. Фикс — распаковка ровно один раз на всю сборку
// (кэшируем ПРОМИС, не результат, иначе конкурентные вызовы до его
// разрешения всё равно затеяли бы вторую параллельную распаковку);
// `launchBrowser()` теперь зовётся на КАЖДЫЙ рендер (см. историю у
// WORKER_COUNT ниже — переиспользование браузера между страницами в этой
// сборке не работает), так что без этого кэша распаковка гонялась бы не
// 4 раза, а сотни.
//
// 2026-09-12 (вечер) — ОБЩИЙ МНОГОПРОЦЕССНЫЙ БРАУЗЕР вместо отдельного на
// каждую страницу. Вся история выше (п.2–5 у WORKER_COUNT в main) упиралась
// в одно: @sparticuz/chromium запускает Chromium с `--single-process` — это
// флаг под AWS Lambda, где нет места под процессы-рендереры; в нём крах или
// закрытие ОДНОЙ вкладки валит весь процесс вместе с чужими вкладками,
// поэтому и пришлось запускать браузер заново на каждый путь (~7с на
// страницу при 4 воркерах, ~8.5 минут на 286 путей — Build Logs 3d750e2).
// Сборка Vercel — не Lambda, а обычный контейнер (несколько vCPU, гигабайты
// памяти): убираем `--single-process` из аргументов sparticuz, и Chromium
// работает как везде — по процессу на вкладку, вкладки изолированы, ОДИН
// браузер на всю сборку, страницы открываются/закрываются в нём, JS-бандл и
// скомпилированный код кешируются между страницами. Остальные аргументы
// sparticuz (`--no-zygote`, `--disable-dev-shm-usage`-подобные, swiftshader)
// с многопроцессным режимом совместимы.
//
// Страховка на случай, если многопроцессный Chromium в контейнере сборки всё
// же нестабилен: падение общего браузера считается; после
// MAX_SHARED_BROWSER_CRASHES падений оставшиеся пути рендерятся по-старому —
// отдельный `--single-process`-браузер на страницу (медленно, но надёжно,
// ровно как до этой правки). Ручной выключатель — PRERENDER_SINGLE_PROCESS=1.
//
// `sparticuzChromium.executablePath()` при первом вызове РАСПАКОВЫВАЕТ
// бинарник во временный файл — это запись, не чтение: параллельные вызовы
// ловили `spawn ETXTBSY` (PAGESPEED_PLAN.md, Э0-3). Кешируем ПРОМИС, чтобы
// распаковка шла ровно один раз на сборку.
const MAX_SHARED_BROWSER_CRASHES = 3;
let legacyPerPageBrowser = process.env.PRERENDER_SINGLE_PROCESS === '1';

let executablePathPromise = null;
async function chromiumExecutable() {
  if (!executablePathPromise) {
    executablePathPromise = (async () => {
      // Облачные агенты/CI часто без /opt/pw-browsers — тот же @sparticuz, что на Vercel.
      const localPw = '/opt/pw-browsers/chromium';
      if (!process.env.VERCEL && existsSync(localPw)) {
        return { executablePath: localPw, args: [] };
      }
      const sparticuzChromium = (await import('@sparticuz/chromium')).default;
      return { executablePath: await sparticuzChromium.executablePath(), args: sparticuzChromium.args };
    })();
  }
  return executablePathPromise;
}

async function launchBrowser({ singleProcess }) {
  const { executablePath, args } = await chromiumExecutable();
  return chromium.launch({
    executablePath,
    args: singleProcess ? args : args.filter((a) => a !== '--single-process'),
    headless: true,
  });
}

let sharedBrowserPromise = null;
let sharedBrowserCrashes = 0;
function sharedBrowser() {
  if (!sharedBrowserPromise) {
    sharedBrowserPromise = launchBrowser({ singleProcess: false });
    // Пустой обработчик: отказ запуска получит тот, кто ждёт промис через
    // await; без обработчика он стал бы unhandledRejection и убил процесс.
    sharedBrowserPromise.catch(() => {});
  }
  return sharedBrowserPromise;
}
// Перезапуск общего браузера после его падения. `used` — промис, с которым
// работал упавший воркер: если другой воркер уже перезапустил браузер, второй
// раз не трогаем (иначе несколько воркеров, упавших разом от одного краха,
// перезапускали бы его по кругу и накрутили бы счётчик).
async function resetSharedBrowser(used, reason) {
  if (sharedBrowserPromise !== used) return;
  sharedBrowserPromise = null;
  sharedBrowserCrashes++;
  console.warn(`[prerender] общий браузер потерян (${reason}) — падение №${sharedBrowserCrashes}, перезапускаю`);
  try {
    await (await used).close();
  } catch {
    // уже мёртв
  }
  if (sharedBrowserCrashes >= MAX_SHARED_BROWSER_CRASHES && !legacyPerPageBrowser) {
    legacyPerPageBrowser = true;
    console.warn(
      `[prerender] общий браузер падал ${sharedBrowserCrashes} раз — дальше по-старому: отдельный --single-process браузер на каждую страницу`,
    );
  }
}
const isBrowserGone = (browser, message) =>
  !browser || !browser.isConnected() || /has been closed|Target closed|crashed|Browser closed|Connection closed/i.test(message);

// Общий на всю сборку кеш GET-ответов Supabase REST (2026-09-23). Каждая из
// ~285 страниц сама качала одни и те же данные: 22.09 пререндер сделал
// 142 тыс. запросов к базе из 194 тыс. за сутки, из них 19 030 — полная
// таблица business_centers по ~969 КБ, итог ~18 ГБ за день при лимите
// бесплатного плана 5 ГБ в месяц — Supabase закрыл проект (402
// exceed_egress_quota, не пускало даже в админку). Теперь одинаковый запрос
// уходит в базу один раз, остальные вкладки получают копию из памяти.
// В ключе — всё, от чего зависит ответ PostgREST: URL и заголовки формы
// ответа (Accept у maybeSingle, Prefer у count, Range). Кешируются только
// 2xx: ошибка не залипает, повтор страницы пойдёт в базу заново.
const SUPABASE_REST_RE = /^https:\/\/[^/]+\/rest\/v1\//;
const supabaseRestCache = new Map(); // ключ → Promise<{status, headers, body}>
const supabaseRestStats = { hits: 0, misses: 0 };

async function serveSupabaseRestFromCache(route) {
  const request = route.request();
  if (request.method() !== 'GET') return route.continue();
  const h = await request.allHeaders();
  const key = [request.url(), h['accept'], h['accept-profile'], h['prefer'], h['range']].join('\n');
  let entry = supabaseRestCache.get(key);
  if (entry) {
    supabaseRestStats.hits++;
  } else {
    supabaseRestStats.misses++;
    entry = (async () => {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      // Тело уже распаковано — прежние длина и сжатие к нему не относятся.
      delete headers['content-encoding'];
      delete headers['content-length'];
      return { status: response.status(), headers, body: await response.body() };
    })();
    supabaseRestCache.set(key, entry);
    // Не 2xx отдаём как есть (страница видит настоящую ошибку), но из кеша
    // убираем — следующая попытка пойдёт в базу заново.
    entry.then(
      (r) => (r.status < 200 || r.status >= 300) && supabaseRestCache.delete(key),
      () => supabaseRestCache.delete(key),
    );
  }
  let cached;
  try {
    cached = await entry;
  } catch {
    // Сетевой сбой самого запроса — пусть страница сходит сама, как без кеша.
    return route.continue();
  }
  return route.fulfill(cached);
}

// true — полный рендер headless-браузером (см. комментарий про быстрый/
// полный режим в шапке файла), false — быстрое скачивание с живого прода.
//
// 2026-09-10 — реальный баг, пойманный владельцем на живом проде: билды
// снова стали занимать ~9 минут вместо ~1, «рендерит вообще все страницы,
// включая бизнес-центры». Причина — старая версия просто читала
// triggered_at и сравнивала с окном FORCE_FULL_RECENT_MS (15 минут): КАЖДЫЙ
// билд, попавший в это окно, уходил в полный рендер, не только тот, что
// реально запустил Deploy Hook по сохранению объекта. Живой инцидент
// (проверено через Vercel API + Management API): сохранение объекта в
// 10:47:53 выставило triggered_at → ручной Redeploy владельца в 10:48:08
// (15с спустя) попал в окно и занял 547с; следующий обычный пуш кода в
// 10:50:24 — тоже попал в то же окно (ещё < 15 минут прошло) и тоже ушёл в
// полный рендер, хотя не имел отношения к тому сохранению. При активной
// работе (пуши раз в несколько минут) это означает каскад медленных
// сборок от одного-единственного сохранения объекта.
//
// Настоящий инвариант, который нужен: НЕ «каждый билд в окне N минут», а
// «хотя бы ОДИН прод-билд после сохранения объекта должен сделать полный
// рендер с живыми данными» — дальше все остальные fast-режимные билды и
// так корректно скопируют уже посвежевший прод (fetchPathLive читает
// ЖИВУЮ страницу, а не конкретный git-коммит — какой именно билд сделал
// полный рендер, не важно, лишь бы хоть один). Поэтому вместо временного
// окна — атомарное «потребление один раз» (PATCH ... WHERE consumed_at IS
// NULL RETURNING ...): первый прод-билд, дошедший до этой проверки после
// триггера, забирает флаг и делает полный рендер, ВСЕ последующие видят
// его уже потреблённым и идут быстрым путём, даже если попали в то же
// «окно». FORCE_FULL_RECENT_MS остаётся подстраховкой на случай, если
// очередь Vercel аномально большая — не потреблять флаг, если он старше
// этого возраста (не зависать в полном режиме навечно из-за протухшего
// триггера).
//
// Preview/dev-сборки исключены из потребления флага совсем (не SEO-
// критичны, никто их не индексирует) — иначе гонка «кто первый прочитает»
// между прод- и preview-билдом одного и того же пуша могла бы отдать флаг
// preview, оставив прод на устаревшем быстром снапшоте. Неизвестный/не
// проставленный VERCEL_ENV — НЕ считается «точно preview», падаем в общую
// логику ниже (безопасный дефолт этой функции — при любой неуверенности
// полный рендер, не тихая регрессия).
// 2026-09-12 (вечер) — ЧАСТИЧНЫЙ полный режим. Сохранение объекта в админке
// запускало полный рендер всех ~286 страниц (~6 минут даже после общего
// браузера), хотя от таблицы objects зависят только лендинги объектов
// (ObjectLandingPage — единственная публичная страница, читающая objectsApi;
// проверено по графу публичных импортов). api/trigger-rebuild.js теперь
// пишет в deploy_debounce.scope, ЧТО менялось (см. api/_rebuildScope.js):
//   objects          — честно рендерим только лендинги объектов (+ /minsk и
//                      ALWAYS_FULL_RENDER_PATHS), остальное копируем с прода
//                      тем же быстрым путём, что и при пуше кода;
//   business_centers — полный рендер (карточки и хабы БЦ — почти весь сайт);
//   null / всё иное  — полный рендер (в т.ч. флаг от старого кода без scope).
// Частичный режим допустим ТОЛЬКО если код публичных страниц не менялся —
// иначе копии с прода несли бы старую разметку; поэтому отпечаток сверяется
// всегда, а не только когда флага нет.
//
// Возвращает { full, scope, reason }: full=false — быстрый режим (всё
// копируется), full=true + scope='objects' — частичный, full=true + 'all' —
// полный. Любая неопределённость → полный, как и раньше.
// Режим «база закрыта» (2026-09-23): Supabase отвечает 402 на всё (проект
// закрыт за трафик). Честный рендер тогда снимет страницы, у которых данные
// не пришли, поэтому ВСЕ пути только копируются с прода — включая
// ALWAYS_FULL_RENDER_PATHS; не скопировалось — путь остаётся SPA-шеллом, а
// сборка не падает (прошлая разметка лучше красного деплоя, из-за которого
// не доезжают и исправления). PRERENDER_OUTAGE=1 — включить руками.
// Страницы раздела БЦ — у них все данные в файлах сборки, поэтому в аварии
// их можно рендерить честно (см. processPathFast).
function isBusinessCenterSectionPath(path) {
  return path === 'minsk/bc' || path.startsWith('minsk/bc/');
}

/**
 * В режиме public-refresh (сменился отпечаток публичного кода) честно
 * рендерим хабы/карточки ТЦ, лендинги и статику. Раздел БЦ копируем с прода
 * (сотни страниц). Карточки ТЦ раньше тоже копировали (2026-10-04) — после
 * правок спойлеров на проде мигало «старый HTML → гидрация новым JS»
 * (2026-10-12); логика — scripts/prerender-public-refresh.mjs.
 */
function needsHonestPublicRefresh(path, landingPathSet) {
  return pathNeedsHonestPublicRefresh(path, {
    landingPathSet,
    alwaysFullPaths: ALWAYS_FULL_RENDER_PATHS,
    // Офисная и торговая аналитика не в STATIC_PATHS платформы, но на своём
    // деплое должны перерендериться честно: копия со старого redevelopment.pro
    // ещё отдаёт 200 и переписала бы ссылки, которые должны остаться там.
    staticPaths: [...STATIC_PATHS, ...OFFICE_ANALYTICS_PRERENDER, ...MALL_ANALYTICS_PRERENDER],
  });
}

const SUPABASE_OUTAGE_REASON = 'Supabase закрыт (402) — раздел БЦ рендерится из файлов сборки, остальное копируется с прода';

async function decidePrerenderMode() {
  if (process.env.PRERENDER_OUTAGE === '1') return { full: false, scope: 'all', reason: 'PRERENDER_OUTAGE=1', outage: true };
  if (process.env.PRERENDER_FORCE_FULL === '1') return { full: true, scope: 'all', reason: 'PRERENDER_FORCE_FULL=1' };
  // malllist / officelist: fetchPathLive сначала берёт HTML со СВОЕГО прода
  // (PUBLIC_ORIGIN), платформа при redirects.* на каталог отвечает 308.
  // Отпечаток тоже сверяем со своим продом: сверка с платформой при
  // параллельном деплое давала ложное «код не менялся» → быстрый режим →
  // копия своего же старого HTML + новый JS (мигание на zamok, 2026-10-12).
  if (IS_MALLS_DEPLOY) {
    if (await publicCodeChangedSinceLive(PUBLIC_ORIGIN)) {
      return {
        full: true,
        scope: 'public-refresh',
        reason: 'malls: публичный код изменился относительно своего прода — честный рендер карточек ТЦ',
      };
    }
    return {
      full: false,
      scope: 'all',
      reason: 'malls: копия со своего прода / платформы + честный рендер главной',
    };
  }
  if (IS_OFFICES_DEPLOY) {
    if (await publicCodeChangedSinceLive(PUBLIC_ORIGIN)) {
      return {
        full: true,
        scope: 'public-refresh',
        reason: 'offices: публичный код изменился относительно своего прода — честный рендер',
      };
    }
    return {
      full: false,
      scope: 'all',
      reason: 'offices: копия со своего прода / платформы',
    };
  }
  if (!process.env.VERCEL) {
    // Локальный/ручной прогон — как и раньше, всегда полный; PRERENDER_SCOPE
    // (objects|all) — только чтобы прогнать частичный режим локально.
    const scope = process.env.PRERENDER_SCOPE === 'objects' ? 'objects' : 'all';
    return { full: true, scope, reason: 'локальный прогон' };
  }
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') return { full: false, scope: 'all', reason: 'preview-сборка' };
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    console.warn('[prerender] SUPABASE_SERVICE_ROLE_KEY не задан — не могу проверить deploy_debounce, полный режим');
    return { full: true, scope: 'all', reason: 'нет ключа для deploy_debounce' };
  }
  let consumed = null; // { scope } — если именно этот билд забрал флаг
  try {
    const cutoffIso = new Date(Date.now() - FORCE_FULL_RECENT_MS).toISOString();
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/deploy_debounce?id=eq.default&consumed_at=is.null&triggered_at=gt.${encodeURIComponent(cutoffIso)}`,
      {
        method: 'PATCH',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ consumed_at: new Date().toISOString() }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (res.status === 402) return { full: false, scope: 'all', reason: SUPABASE_OUTAGE_REASON, outage: true };
    if (!res.ok) {
      console.warn(`[prerender] deploy_debounce ответил ${res.status} — полный режим на всякий случай`);
      return { full: true, scope: 'all', reason: `deploy_debounce ${res.status}` };
    }
    const rows = await res.json();
    if (rows.length > 0) consumed = { scope: rows[0].scope === 'objects' ? 'objects' : 'all' };
  } catch (err) {
    console.warn('[prerender] не удалось проверить/потребить deploy_debounce — полный режим на всякий случай:', err);
    return { full: true, scope: 'all', reason: 'deploy_debounce недоступен' };
  }
  // Код публичных страниц менялся? Раньше — полный рендер всех ~300+ путей
  // (~20+ мин с ростом /minsk/tc/*, 2026-10-04). Теперь — public-refresh:
  // честно хабы и карточки ТЦ / статика / лендинги; раздел БЦ копируем.
  if (await publicCodeChangedSinceLive()) {
    return { full: true, scope: 'public-refresh', reason: 'код публичных страниц изменился' };
  }
  if (consumed) {
    return consumed.scope === 'objects'
      ? { full: true, scope: 'objects', reason: 'сохранён объект в админке' }
      : { full: true, scope: 'all', reason: 'изменились данные (сохранение в админке)' };
  }
  return { full: false, scope: 'all', reason: 'ни код публичных страниц, ни данные не менялись' };
}

// Второй сигнал полного режима (владелец, 2026-09-12: «большинство правок я
// вношу в админку, а оно рендерит и все маркетинговые страницы; нужен быстрый
// рендер чисто для админки и полный при правках маркетинговых страниц»).
//
// Перенацеливание ассетов выше починило быстрый режим технически: копия с
// прода снова годится, чем бы ни отличались имена чанков. Но остаётся вторая,
// содержательная половина вопроса — копия несёт РАЗМЕТКУ прода, а она
// устаревает, как только правится код самой публичной страницы (боты и
// соцсети видели бы старый текст до следующего полного прогона; ровно от
// этого и защищал ALWAYS_FULL_RENDER_PATHS, но вручную и лишь для двух
// страниц). Отличить «правили админку» от «правили маркетинг» по хэшам
// чанков нельзя: они пересчитываются каскадом от любой правки.
//
// Поэтому отдельный отпечаток исходников публичной части
// (scripts/public-build-id.mjs — граф СТАТИЧЕСКИХ импортов от src/main.tsx;
// админ-страницы в него не попадают по построению, они все за lazy() в
// App.tsx). Сборка кладёт его в dist/public-build-id.txt, здесь сверяем свой
// с тем, что лежит на живом проде: совпал — правки маркетинга не касались,
// копии корректны; не совпал — полный рендер.
//
// Любая неопределённость (файла на проде ещё нет, сеть подвела, отпечаток не
// посчитался) — полный режим, как и везде в этой логике: тихая SEO-регрессия
// дороже лишних минут сборки.
/** @param {string} [liveOrigin] с каким продом сверять отпечаток (по умолчанию платформа). */
async function publicCodeChangedSinceLive(liveOrigin = SITE_ORIGIN) {
  let localId;
  try {
    localId = computePublicBuildId().id;
  } catch (err) {
    console.warn('[prerender] не удалось посчитать отпечаток публичного кода — полный режим:', err);
    return true;
  }
  try {
    const res = await fetch(`${liveOrigin}/public-build-id.txt`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.log(`[prerender] ${liveOrigin}/public-build-id.txt недоступен (${res.status}) — полный режим`);
      return true;
    }
    // До первого деплоя с этим шагом сборки файла на проде нет, и SPA-рерайт
    // vercel.json отдаёт на этот путь index.html с кодом 200 — поэтому
    // недостаточно проверить res.ok, нужен ещё и формат отпечатка.
    const liveId = (await res.text()).trim();
    if (!/^[0-9a-f]{32}$/.test(liveId)) {
      console.log(`[prerender] на ${liveOrigin} ещё нет /public-build-id.txt (ответ не похож на отпечаток) — полный режим`);
      return true;
    }
    if (liveId === localId) {
      console.log(`[prerender] публичный код не менялся vs ${liveOrigin} (отпечаток ${localId}) — правки не касаются маркетинговых страниц`);
      return false;
    }
    console.log(`[prerender] публичный код изменился vs ${liveOrigin} (${liveId} → ${localId}) — полный режим`);
    return true;
  } catch (err) {
    console.warn('[prerender] не удалось сверить отпечаток публичного кода с продом — полный режим:', err);
    return true;
  }
}

// Быстрый путь: вместо рендера — скачать уже готовый снапшот с прода и
// подставить в него ассеты ТЕКУЩЕЙ сборки (scripts/prerender-snapshot.mjs —
// там же история трёх сломанных версий этой логики и почему теперь именно
// так). Валидной считаем только страницу с реальным <h1> (то же условие,
// что renderPath ждёт от headless-рендера) — «голый» SPA-шелл (например,
// если путь на проде почему-то ещё не был пререндерен) не проходит, и
// вызывающий код делает настоящий рендер именно для этого пути.

// Итог быстрого режима для следующего шага сборки
// (scripts/generate-og-cards.mjs): какие пути скопированы с прода — для них
// и OG-обложку можно взять с прода, а не рисовать браузером заново (это было
// ~45 секунд на КАЖДОЙ сборке, половина всего быстрого билда). Лежит в корне
// репозитория: не в dist/ (в деплой не попадает) и не в node_modules/.cache
// (его Vercel восстанавливает между сборками — устаревший список был бы
// опасен). Стирается в начале каждого прогона и читателем после чтения.
const PRERENDER_RESULT_PATH = join(ROOT_DIR, '.prerender-result.json');

// Блоки текущей сборки (stylesheet + лоадер) из dist/index.html — читаются
// один раз, лениво (к этому моменту vite build и defer-entry-script.mjs уже
// отработали). Бросает, если формат вывода сборки неожиданный — main()
// в этом случае уходит в полный режим целиком, с внятной строкой в логе.
let buildBlocksCache;
function currentBuildBlocks() {
  if (!buildBlocksCache) buildBlocksCache = extractBuildBlocks(readFileSync(join(DIST_DIR, 'index.html'), 'utf8'));
  return buildBlocksCache;
}

const assetExistsInDist = (name) => existsSync(join(DIST_DIR, 'assets', name));

// { ok: true } — снапшот записан; { ok: false, reason } — копию использовать
// нельзя, вызывающий код рендерит путь честно и учитывает причину в сводке.
async function fetchPathLive(path) {
  // Каталожный деплой: сначала свой прод (уже честные снапшоты), потом
  // платформа. redirect: 'manual' — иначе 301 платформы → свой шелл
  // принимался как «живая копия» и навсегда зацикливал пустые страницы.
  const origins = IS_CATALOG_DEPLOY ? [PUBLIC_ORIGIN, SITE_ORIGIN] : [SITE_ORIGIN];
  let lastReason = 'нет источника';
  for (const origin of origins) {
    try {
      const url = path ? `${origin}/${path}` : `${origin}/`;
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      if (res.status >= 300 && res.status < 400) {
        lastReason = `${origin} ответил ${res.status} (редирект)`;
        continue;
      }
      if (!res.ok) {
        lastReason = `${origin} ответил ${res.status}`;
        continue;
      }
      const html = await res.text();
      const reject = snapshotRejectReason(html, path);
      if (reject) {
        lastReason = `${origin}: ${reject}`;
        continue;
      }
      const adopted = adoptBuildAssets(html, currentBuildBlocks(), assetExistsInDist);
      if (!adopted.html) {
        lastReason = adopted.reason;
        continue;
      }
      const rewritten = rewriteSnapshotForPublicOrigin(adopted.html);
      const dir = path ? join(DIST_DIR, path) : DIST_DIR;
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'index.html'), rewritten);
      const label =
        origin === PUBLIC_ORIGIN && IS_CATALOG_DEPLOY
          ? 'скопировано с своего прода'
          : IS_CATALOG_DEPLOY
            ? 'скопировано с платформы'
            : 'скопировано с прода';
      console.log(
        `[prerender] /${path} → dist/${path ? `${path}/` : ''}index.html (${label}, ${Math.round(rewritten.length / 1024)} КБ)`,
      );
      return { ok: true };
    } catch (err) {
      lastReason = `не удалось скачать ${origin}: ${err instanceof Error ? err.message : err}`;
    }
  }
  return { ok: false, reason: lastReason };
}

async function main() {
  rmSync(PRERENDER_RESULT_PATH, { force: true });
  // PRERENDER_SKIP=1 — полностью пропустить пререндер (2026-09-11, владелец:
  // «меняю админку, мне не нужна повторная регенерация страниц маркетинга»).
  // Локальный прогон идёт в ПОЛНОМ режиме (см. decidePrerenderMode) —
  // это ~285 путей по headless-браузеру на каждый, минут двадцать, тогда как
  // весь остальной билд (tsc + vite + sitemap + preview-html) укладывается в
  // ~10 секунд. Для проверки правок админки/CRM пререндер не нужен вообще:
  // `npm run build:app` (см. package.json) просто не доходит до этого шага,
  // а этот env — тот же выход для тех, кто всё же зовёт `npm run build`.
  if (process.env.PRERENDER_SKIP === '1') {
    console.log('[prerender] PRERENDER_SKIP=1 — пропускаю пререндер целиком');
    return;
  }
  if (!existsSync(DIST_DIR)) throw new Error('dist/ не найден — запускать после vite build');

  const landingPaths = IS_CATALOG_DEPLOY ? [] : await fetchLandingPaths();
  // malllist / officelist: privacy + каталог (корень — SPA Navigate на каталог).
  // Платформа при redirects.*: уехавший каталог не пререндерим — иначе
  // статика в dist могла бы ответить 200 до Edge-редиректа.
  const includeTcOnPlatform = !REDIRECT_MALLS_ENABLED;
  const includeBcOnPlatform = !REDIRECT_OFFICES_ENABLED;
  const bcCatalogPaths = async () => [
    ...(await fetchBusinessCenterPaths()),
    ...(await fetchClassDistrictComboPaths()),
    ...(await fetchMicrodistrictHubPaths()),
    ...(await fetchMetroHubPaths()),
    ...(await fetchStreetHubPaths()),
  ];
  const paths = IS_MALLS_DEPLOY
    ? ['privacy', ...MALL_ANALYTICS_PRERENDER, ...tradeCenterCatalogPaths()]
    : IS_OFFICES_DEPLOY
      ? [
          'privacy',
          'offer',
          'requisites',
          'license/zuev',
          ...OFFICE_ANALYTICS_PRERENDER,
          ...STATIC_PATHS.filter(
            (p) =>
              p === 'minsk/bc' ||
              p.startsWith('minsk/bc/') ||
              p === 'minsk/minsk-mir' ||
              p.startsWith('minsk/minsk-mir/'),
          ),
          ...(await bcCatalogPaths()),
        ]
      : [
          // Публичное на redevelopment.pro — 308, в dist его не кладём.
          ...(includeBcOnPlatform ? await bcCatalogPaths() : []),
          ...(includeTcOnPlatform ? tradeCenterCatalogPaths() : []),
          ...STATIC_PATHS.filter((p) => {
            if (MOVED_ANALYTICS_PRERENDER.has(p)) return false;
            if (!includeBcOnPlatform && (p === 'minsk/bc' || p.startsWith('minsk/bc/'))) return false;
            // Гид по Минск Миру уехал на officelist вместе с каталогом БЦ.
            if (!includeBcOnPlatform && (p === 'minsk/minsk-mir' || p.startsWith('minsk/minsk-mir/'))) return false;
            return true;
          }),
        ];
  if (paths.length === 0) {
    console.warn('[prerender] пререндерить нечего — нет ни объектов с landing_slug, ни статических страниц');
    return;
  }
  if (IS_MALLS_DEPLOY) {
    console.log(
      `[prerender] режим malls: ${paths.length} путей (privacy + ТЦ), снапшоты с ${SITE_ORIGIN} → ${PUBLIC_ORIGIN}`,
    );
  } else if (IS_OFFICES_DEPLOY) {
    console.log(
      `[prerender] режим offices: ${paths.length} путей (privacy + БЦ), снапшоты с ${SITE_ORIGIN} → ${PUBLIC_ORIGIN}`,
    );
  } else if (REDIRECT_MALLS_ENABLED || REDIRECT_OFFICES_ENABLED) {
    if (REDIRECT_MALLS_ENABLED) {
      console.log('[prerender] redirects.malls: каталог ТЦ не пререндерю (живёт на malllist.pro)');
    }
    if (REDIRECT_OFFICES_ENABLED) {
      console.log('[prerender] redirects.offices: каталог БЦ не пререндерю (живёт на officelist.pro)');
    }
  }
  // PRERENDER_ONLY=префикс[,префикс…] — только для локальных замеров/отладки:
  // оставить пути, начинающиеся с одного из префиксов (например
  // `PRERENDER_ONLY=minsk/minsk-mir,minsk/bc/district`). На Vercel намеренно
  // игнорируется, чтобы случайно не уехал частичный прод.
  if (!process.env.VERCEL && process.env.PRERENDER_ONLY) {
    const prefixes = process.env.PRERENDER_ONLY.split(',').map((p) => p.trim()).filter(Boolean);
    const kept = paths.filter((p) => prefixes.some((prefix) => p.startsWith(prefix)));
    paths.splice(0, paths.length, ...kept);
    console.log(`[prerender] PRERENDER_ONLY — ограничиваюсь ${paths.length} путями по префиксам: ${prefixes.join(', ')}`);
  }

  // Пути, без снапшота которых сборка не должна тихо проезжать (PAGESPEED_PLAN.md,
  // Э0-2) — лендинги объектов (деньги) и все статические контентные страницы
  // (в т.ч. /minsk/minsk-mir). Карточки БЦ и хабы класса×района сюда
  // намеренно не входят — их 150+, единичный сбой не должен ронять весь
  // деплой, но полный список пропущенных путей всё равно печатается ниже.
  const criticalPaths = IS_MALLS_DEPLOY
    ? new Set(['privacy', 'minsk/tc', ...MALL_ANALYTICS_PRERENDER])
    : IS_OFFICES_DEPLOY
      ? new Set(['privacy', 'offer', 'requisites', 'license/zuev', 'minsk/bc', 'minsk/minsk-mir', ...OFFICE_ANALYTICS_PRERENDER])
      : new Set([
          ...STATIC_PATHS.filter((p) => {
            if (MOVED_ANALYTICS_PRERENDER.has(p)) return false;
            if (!includeBcOnPlatform && (p === 'minsk/bc' || p.startsWith('minsk/bc/'))) return false;
            if (!includeBcOnPlatform && (p === 'minsk/minsk-mir' || p.startsWith('minsk/minsk-mir/'))) return false;
            return true;
          }),
        ]);

  // История (важно для будущих правок этого файла, четыре захода подряд):
  // 1) Исходно — новый браузер на КАЖДУЮ страницу и КАЖДУЮ попытку. Со
  //    182+ страницами в каталоге (145 карточек БЦ + хабы класса/района +
  //    32 хаба пересечений класс×район + лендинги объектов) это стало
  //    заметно давить на время сборки — запуск headless-браузера на
  //    порядок дороже открытия вкладки в уже запущенном.
  // 2) 2026-09-06, "оптимизируй пайплайн" — переехали на ОДИН браузер на
  //    всю сборку + пул из WORKER_COUNT=4 параллельных вкладок
  //    (`newPage()` в одном и том же браузере). На проде (Build Logs,
  //    владелец прислал) это дало ~94 из ~194 путей потерянными
  //    («page.content: Target page, context or browser has been closed»),
  //    включая сам /minsk/minsk-mir. Причина — `@sparticuz/chromium` на
  //    Vercel запускает Chromium с флагом `--single-process` (виден в
  //    логах при релонче): один OS-процесс на весь браузер И все его
  //    вкладки разом, без изоляции рендереров — крах рендерера ОДНОЙ
  //    вкладки убивал процесс целиком, вместе с остальными вкладками ТОГО
  //    ЖЕ браузера, открытыми в этот момент другими воркерами.
  // 3) Первый фикс — WORKER_COUNT=1, строго последовательно: убрал потери,
  //    но увеличил время пререндера примерно в 4 раза — неприемлемо долго.
  // 4) Второй фикс — свой процесс браузера на каждый воркер (переиспользуем
  //    его между страницами ОДНОГО воркера). Ловил `spawn ETXTBSY` при
  //    параллельной распаковке (см. выше, chromiumExecutable), но и
  //    после фикса ETXTBSY на реальном деплое (Build Logs) вскрылось: у
  //    ЭТОЙ СБОРКИ `--single-process`-браузер надёжно переживает ровно
  //    ОДНУ страницу — на второй же `newPage()` того же процесса стабильно
  //    падает с "Target page, context or browser has been closed", и
  //    приходится закрывать/перезапускать процесс заново на каждой
  //    странице всё равно, просто ценой одной гарантированно провальной
  //    попытки перед этим (лишний relaunch + backoff на КАЖДУЮ страницу).
  // 5) Настоящий фикс — раз переиспользование браузера между страницами в
  //    этой сборке в принципе не работает, не пытаемся: свежий браузер
  //    (свой OS-процесс) на КАЖДЫЙ рендер, без попытки его переживать между
  //    страницами — это и есть исходная схема (п.1), просто с сохранённым
  //    параллелизмом (WORKER_COUNT воркеров, каждый в своём цикле). Не
  //    красивее, зато без единой лишней проваленной попытки на страницу.
  // 2026-09-12 (вечер): один общий многопроцессный браузер (см. launchBrowser
  // выше), поэтому параллелизм ограничен уже не «сколько отдельных Chromium
  // выдержит контейнер», а CPU: по две вкладки на ядро, в пределах 4..8;
  // PRERENDER_WORKERS — ручная настройка без правки кода.
  const cpuCount = os.cpus().length || 2;
  const WORKER_COUNT = Number(process.env.PRERENDER_WORKERS) || Math.min(8, Math.max(4, cpuCount * 2));
  console.log(
    `[prerender] машина сборки: ${cpuCount} vCPU, ${Math.round(os.totalmem() / 2 ** 30)} ГБ; воркеров полного режима: ${WORKER_COUNT}` +
      (legacyPerPageBrowser ? ' (PRERENDER_SINGLE_PROCESS=1 — отдельный браузер на страницу)' : ''),
  );
  // Быстрый режим — просто HTTP GET, без единого браузера: constraint выше
  // (single-process Chromium) тут ни при чём, можно куда больше параллелизма.
  const FAST_WORKER_COUNT = 16;

  const decision = await decidePrerenderMode();
  let fullMode = decision.full;
  // 'objects' | 'public-refresh' | 'all'
  let fullScope = decision.scope;
  const outage = decision.outage === true;
  const landingPathSet = new Set(landingPaths);
  // В аварии раздел БЦ рендерится честно, только если код публичных
  // страниц (или снимок данных — он в отпечатке) изменился с прода. Иначе
  // копии с прода уже честные — их и берём: на сборке из-за правки одной
  // админки рендерить 266 страниц — это 8 минут вместо полутора (замер
  // первого деплоя с честным рендером, 2026-09-23), а сессий, которые
  // мержат параллельно, много. Проверка отпечатка базы не требует.
  const outageSectionStale = outage ? await publicCodeChangedSinceLive() : false;
  if (outage) {
    console.log(
      outageSectionStale
        ? '[prerender] раздел БЦ: публичный код или снимок данных изменились — рендерю из файлов сборки'
        : '[prerender] раздел БЦ: публичный код не менялся — копирую с прода, как остальное',
    );
  }
  // Частичный режим: честный рендер только зависимых от объектов страниц,
  // остальное — копии с прода (см. decidePrerenderMode).
  const partialRenderPaths = new Set([...landingPaths, 'minsk', ...ALWAYS_FULL_RENDER_PATHS]);
  const publicRefreshPaths = new Set(paths.filter((p) => needsHonestPublicRefresh(p, landingPathSet)));
  const copiesAllowed = () => !fullMode || fullScope === 'objects' || fullScope === 'public-refresh';
  if (copiesAllowed()) {
    try {
      currentBuildBlocks();
    } catch (err) {
      console.warn(
        '[prerender] не удалось взять блоки ассетов текущей сборки из dist/index.html — полный режим:',
        err instanceof Error ? err.message : err,
      );
      fullMode = true;
      fullScope = 'all';
    }
  }
  const partialCount = paths.filter((p) => partialRenderPaths.has(p)).length;
  const publicRefreshCount = publicRefreshPaths.size;
  console.log(
    !fullMode
      ? `[prerender] БЫСТРЫЙ режим (${decision.reason}) — копирую уже живые страницы с прода, рендерю только то, чего там ещё нет`
      : fullScope === 'objects'
        ? `[prerender] ЧАСТИЧНЫЙ режим (${decision.reason}) — заново рендерю ${partialCount} путей, зависящих от объектов, остальные ${paths.length - partialCount} копирую с прода`
        : fullScope === 'public-refresh'
          ? `[prerender] ТОЧЕЧНЫЙ режим (${decision.reason}) — заново рендерю ${publicRefreshCount} путей (хабы и карточки ТЦ/статика/лендинги), раздел БЦ копирую с прода; /store/* в пререндер не входят`
          : `[prerender] ПОЛНЫЙ режим (${decision.reason}) — рендерю каждый путь headless-браузером`,
  );
  if (fullMode && fullScope === 'all' && !process.env.VERCEL) {
    console.warn(
      `[prerender] это локальный полный прогон: ${paths.length} путей по отдельному headless-браузеру на каждый — ` +
        'десятки минут. Если правились только админка/CRM/api — прерывайте и используйте `npm run build:app` ' +
        '(тот же tsc + vite build + sitemap, без пререндера) либо `PRERENDER_SKIP=1 npm run build`.',
    );
  }

  const server = startPreviewServer();

  // Пути, которые не удалось снять снапшотом ни за одну попытку — собираем,
  // чтобы в конце сборки явно провалиться, если среди них есть что-то
  // критичное (см. criticalPaths выше), а не молча оставить старый/пустой
  // HTML на проде.
  const failedPaths = [];

  const RENDER_ATTEMPTS = 3;

  // Контексты воркеров: ключ — сам объект браузера, чтобы после перезапуска
  // общего браузера старые контексты не переиспользовались. При legacy-режиме
  // (свой браузер на страницу) контекст тоже свой — там переиспользовать нечего.
  const workerContexts = new WeakMap();
  async function workerContext(browser, workerId) {
    let byWorker = workerContexts.get(browser);
    if (!byWorker) {
      byWorker = new Map();
      workerContexts.set(browser, byWorker);
    }
    if (!byWorker.has(workerId)) {
      const context = await browser.newContext();
      await context.route(SUPABASE_REST_RE, serveSupabaseRestFromCache);
      byWorker.set(workerId, context);
    }
    return byWorker.get(workerId);
  }

  async function renderPath(path, workerId = 0) {
    for (let attempt = 1; attempt <= RENDER_ATTEMPTS; attempt++) {
      let browser;
      let context;
      let page;
      let ownBrowser = false;
      let usedShared = null;
      try {
        if (legacyPerPageBrowser) {
          browser = await launchBrowser({ singleProcess: true });
          ownBrowser = true;
        } else {
          usedShared = sharedBrowser();
          browser = await usedShared;
        }
        // Один BrowserContext на воркер (см. workerContext): страницы одного
        // воркера делят HTTP-кеш и скомпилированный код бандла — мегабайт JS не
        // качается и не компилируется заново на каждый путь. Сторадж между
        // путями при этом общий, но публичный код в него не пишет (проверено
        // 2026-09-12: sessionStorage трогает только ErrorBoundary при краше).
        // Вкладка на каждый путь — своя, чтобы JS-состояние одной страницы не
        // пережило переход к следующей.
        context = await workerContext(browser, workerId);
        page = await context.newPage();
        // ?prerender=1 — сигнал для инлайн-скрипта Яндекс.Метрики в
        // index.html не считать этот заход реальным визитом (см.
        // комментарий там же). В сохранённый HTML параметр не попадает —
        // только управляет тем, что выполнится при заходе именно отсюда.
        await page.goto(`${BASE_URL}/${path}?prerender=1`, { waitUntil: 'domcontentloaded' });
        // ObjectLandingPage держит спиннер, пока не пришли данные из
        // Supabase (см. состояние loading) — h1 в разметке появляется
        // только у реального контента, это и есть сигнал готовности
        // (для статических страниц вроде DistrictGuidePage h1 есть сразу).
        // На malllist/officelist в #root уже лежит h1 шелла (prepare-*-shell) —
        // ждём, пока React подменит его на заголовок страницы.
        if (CATALOG_SHELL_H1) {
          await page.waitForFunction(
            (shellH1) => {
              const h1 = document.querySelector('h1');
              if (!h1) return false;
              const text = (h1.textContent || '').trim();
              return text.length > 0 && text !== shellH1;
            },
            CATALOG_SHELL_H1,
            { timeout: 25_000 },
          );
        } else {
          await page.waitForSelector('h1', { timeout: 20_000 });
        }
        // Юридические страницы: h1 в React есть сразу, title и canonical
        // ставит useEffect. Без этого ожидания снапшот успевал сняться с
        // title оболочки («Redevelopment — каталоги…») и canonical на корень.
        if (path === 'offer' || path === 'requisites' || path === 'license/zuev') {
          await page.waitForFunction(
            (p) => {
              const href = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
              const title = document.title || '';
              return href.replace(/\/+$/, '').endsWith(`/${p}`) && !/redevelopment/i.test(title);
            },
            path,
            { timeout: 25_000 },
          );
        }
        // У гида района h1 статический и появляется ДО прихода данных из
        // Supabase — таблицы первичного/вторичного рынка в этот момент ещё
        // показывают плейсхолдер «Загрузка…», и он попадал в снапшот
        // (проверено на проде 2026-08-25: обе таблицы отсутствовали в
        // сохранённом HTML). Дожидаемся, пока на странице не останется ни
        // одного «Загрузка…» (данные пришли ИЛИ отрисовался терминальный
        // «Данные пока не собраны»). Не фатально: по таймауту снимаем как
        // есть — хуже прежнего поведения не станет. Опрос раз в 200мс, а не
        // каждый кадр: innerText большой страницы — это полный layout.
        await page
          .waitForFunction(() => !document.body.innerText.includes('Загрузка…'), { timeout: 15_000, polling: 200 })
          .catch(() => console.warn(`[prerender] /${path}: «Загрузка…» не исчезла за 15с — снапшот с плейсхолдером`));
        // Главная каталога (/minsk/tc, /minsk/bc): h1 страницы появляется раньше
        // списка зданий, а «Загрузка…» тут не показывается — в панели меню
        // (скрыта, поэтому innerText её не видит) стоит «Загружаем каталог…»,
        // пока каталог не приехал. Снапшот, снятый в этот момент, уходит в
        // dist/index.html (sync-catalog-root-shell.mjs) — 08.12.2026 так на
        // проде главная malllist.pro стала пустой (42 КБ, без FAQPage и
        // ItemList). Ждём, пока подпись исчезнет; по таймауту — ошибка, путь
        // перерисуется (RENDER_ATTEMPTS).
        if (CATALOG_HOME_PATH && path === CATALOG_HOME_PATH) {
          await page.waitForFunction(() => !document.body.textContent.includes('Загружаем каталог…'), {
            timeout: 30_000,
            polling: 200,
          });
        } else if (CATALOG_SHELL_H1) {
          // Карточки и хабы каталога (09.12.2026, drift Аналитика): h1 и текст карточки
          // приходят раньше, чем список зданий. Блоки «Торговые центры рядом» и «у станции»
          // считаются по этому списку, поэтому снапшот, снятый до него, терял их
          // (komarovskiy-rynok: H2 24 → 22, в HTML оставалось «Загружаем каталог…»).
          // Ждём, пока подпись исчезнет; по таймауту — повтор (RENDER_ATTEMPTS), на
          // последней попытке снимаем как есть, чтобы одна страница не роняла сборку.
          await page
            .waitForFunction(() => !document.body.textContent.includes('Загружаем каталог…'), {
              timeout: 30_000,
              polling: 200,
            })
            .catch((err) => {
              if (attempt < RENDER_ATTEMPTS) throw err;
              console.warn(`[prerender] /${path}: «Загружаем каталог…» не исчезла за 30с — снапшот без блоков по каталогу`);
            });
        }
        // Аналитика офисов (/minsk/analytics/ofisy/*): срезы «По площади помещения»,
        // «По этажу», «По станции метро», «Лидеры по числу объявлений», «Аренда vs покупка»
        // строятся по объявлениям из базы (fetchAllBusinessCenterOffers), которые приходят
        // позже h1. Снапшот, снятый раньше, терял эти 5 разделов (H2 18 → 13, drift 09.12.2026).
        // Ждём появления блока «По площади помещения»; если объявлений правда нет, по таймауту
        // повторяем рендер, на последней попытке снимаем как есть.
        if (/^minsk\/analytics\/ofisy\//.test(path)) {
          await page
            .waitForFunction(
              () => [...document.querySelectorAll('h2')].some((h) => (h.textContent || '').includes('По площади помещения')),
              { timeout: 30_000, polling: 200 },
            )
            .catch((err) => {
              if (attempt < RENDER_ATTEMPTS) throw err;
              console.warn(`[prerender] /${path}: срезы по объявлениям не появились за 30с — снапшот без них`);
            });
        }
        // scripts/defer-entry-script.mjs подключает главный JS не из <head>,
        // а инлайн-лоадером после первого кадра — в живом DOM к этому
        // моменту уже висят вставленные им <script type="module">/<link
        // rel="modulepreload"> (помечены data-entry-injected). В снапшот они
        // попасть не должны: иначе на проде модуль подключится напрямую из
        // разметки, сразу (весь смысл отложенной загрузки пропадёт), а
        // лоадер добавит его второй раз. Сам лоадер (data-entry-loader) —
        // обычный инлайн-скрипт в конце body, остаётся как есть.
        await page.evaluate(() => {
          document.querySelectorAll('[data-entry-injected]').forEach((el) => el.remove());
        });
        const html = rewriteSnapshotForPublicOrigin(await page.content());
        if (!html.includes('data-entry-loader')) {
          throw new Error('в снапшоте нет лоадера главного JS (data-entry-loader) — defer-entry-script.mjs не отработал?');
        }
        const dir = path ? join(DIST_DIR, path) : DIST_DIR;
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), html);
        console.log(`[prerender] /${path} → dist/${path ? `${path}/` : ''}index.html (${Math.round(html.length / 1024)} КБ)`);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (usedShared && isBrowserGone(browser, message)) await resetSharedBrowser(usedShared, message);
        if (attempt === RENDER_ATTEMPTS) {
          // Одна проблемная страница не должна ронять сборку остальных —
          // без снапшота роут просто останется на клиентском рендере, как
          // и было раньше, до Э2-1 (не хуже текущего состояния). Критичность
          // конкретно этого пути разбирается в конце main() (criticalPaths).
          console.error(`[prerender] /${path} пропущен после ${RENDER_ATTEMPTS} попыток:`, message);
          failedPaths.push(path);
        } else {
          console.warn(`[prerender] /${path}: попытка ${attempt} не удалась (${message}), повтор`);
          await new Promise((r) => setTimeout(r, 300 * attempt));
        }
      } finally {
        if (page) {
          try {
            await page.close();
          } catch {
            // страница могла умереть вместе с браузером — не роняем сборку
          }
        }
        if (ownBrowser && browser) {
          try {
            await browser.close();
          } catch {
            // мог быть уже мёртв — не мешает финалу
          }
        }
      }
    }
  }

  // Быстрый режим: сперва пробуем скачать живую копию с прода, и только если
  // её нет/не прошла проверку — настоящий рендер именно для этого пути
  // (тот же renderPath, что и в полном режиме, с его же ретраями/failedPaths).
  const copiedFromProd = [];
  const rerenderReasons = new Map(); // причина → сколько путей
  let alwaysFullCount = 0;
  // Раздел БЦ, отрендеренный честно в аварии, — запланированный рендер, а не
  // «непригодная копия»: иначе итоговая строка ниже, по которой ищут поломку
  // быстрого пути (в норме там 0), показывала бы 266 тревожных рендеров.
  let outageSectionCount = 0;

  async function processPathFast(path, workerId) {
    // Раздел БЦ в аварии рендерим ЧЕСТНО, а не копируем (2026-09-23): его
    // страницы берут все данные из файлов сборки (/data/*.json, см.
    // scripts/generate-catalog-data.mjs и src/lib/buildData.ts) и в
    // Supabase не ходят вовсе — закрытая база им не мешает, а локальный
    // сервер пререндера отдаёт эти файлы из dist. Копия с прода тут хуже:
    // правки разметки раздела (srcset главного фото, роли для доступности)
    // до статического HTML не доезжали бы, пока база закрыта. Остальной сайт
    // по-прежнему только копируется — ему данные без базы взять неоткуда.
    if (outage && isBusinessCenterSectionPath(path) && outageSectionStale) {
      outageSectionCount++;
      await renderPath(path, workerId);
      return;
    }
    // ALWAYS_FULL_RENDER_PATHS — см. комментарий у самой константы: эти
    // несколько страниц правятся кодом достаточно часто, чтобы не
    // полагаться на "скачать текущую (возможно ещё старую) живую копию".
    if (ALWAYS_FULL_RENDER_PATHS.has(path) && !outage) {
      alwaysFullCount++;
      await renderPath(path, workerId);
      return;
    }
    const live = await fetchPathLive(path);
    if (live.ok) {
      copiedFromProd.push(path);
      return;
    }
    if (outage) {
      console.warn(`[prerender] /${path}: ${live.reason} — база закрыта, не рендерю, остаётся SPA-шелл`);
      rerenderReasons.set(live.reason, (rerenderReasons.get(live.reason) ?? 0) + 1);
      return;
    }
    console.log(`[prerender] /${path}: ${live.reason} — рендерю заново`);
    rerenderReasons.set(live.reason, (rerenderReasons.get(live.reason) ?? 0) + 1);
    await renderPath(path, workerId);
  }

  try {
    await waitForServer(server);
    let cursor = 0;
    async function worker(workerId) {
      while (cursor < paths.length) {
        const path = paths[cursor++];
        const honest =
          fullMode &&
          (fullScope === 'all' ||
            (fullScope === 'objects' && partialRenderPaths.has(path)) ||
            (fullScope === 'public-refresh' && publicRefreshPaths.has(path)));
        await (honest ? renderPath(path, workerId) : processPathFast(path, workerId));
      }
    }
    // full/public-refresh/objects — есть честные headless-рендеры; быстрый — только HTTP.
    const parallel = fullMode ? WORKER_COUNT : FAST_WORKER_COUNT;
    await Promise.all(Array.from({ length: parallel }, (_, i) => worker(i)));
  } finally {
    server.close();
    if (sharedBrowserPromise) {
      try {
        await (await sharedBrowserPromise).close();
      } catch {
        // уже закрыт
      }
    }
  }

  writeFileSync(PRERENDER_RESULT_PATH, JSON.stringify({ fullMode, scope: fullScope, copiedFromProd }));

  if (supabaseRestStats.misses > 0) {
    console.log(
      `[prerender] Supabase REST: в базу ушло ${supabaseRestStats.misses} запросов, из кеша сборки отдано ${supabaseRestStats.hits}`,
    );
  }

  // Одна строка-итог, по которой видно здоровье быстрого режима, не листая
  // сотни строк лога: «отрендерено из-за непригодной копии» в норме 0 (или
  // единицы — реально новые страницы). Десятки/сотни — сломан сам быстрый
  // путь (как 2026-09-11 и дважды 2026-09-12), и причины напечатаны ниже.
  if (copiesAllowed()) {
    const rerendered = paths.length - copiedFromProd.length;
    const planned = fullMode
      ? fullScope === 'public-refresh'
        ? publicRefreshCount
        : partialCount
      : alwaysFullCount + outageSectionCount; // сколько рендеров было запланировано, а не вынуждено
    const modeLabel = !fullMode ? 'быстрого' : fullScope === 'public-refresh' ? 'точечного' : 'частичного';
    console.log(
      `[prerender] ИТОГ ${modeLabel} режима: путей ${paths.length}, скопировано с прода ${copiedFromProd.length}, ` +
        `отрендерено браузером ${rerendered} (запланировано: ${planned}, ` +
        `из-за непригодной копии: ${Math.max(0, rerendered - planned)})` +
        (outageSectionCount ? `; раздел БЦ отрендерен из файлов сборки, пока Supabase закрыт: ${outageSectionCount}` : ''),
    );
    if (rerenderReasons.size > 0) {
      const top = [...rerenderReasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      console.warn(
        '[prerender] причины повторного рендера (много одинаковых — баг быстрого пути, а не новые страницы):\n' +
          top.map(([reason, n]) => `  - ${n} × ${reason}`).join('\n'),
      );
    }
  }

  // Э0-2 (PAGESPEED_PLAN.md) — раньше пропуск ЛЮБОГО пути (включая
  // /minsk/minsk-mir и лендинги объектов) был тихим console.error, сборка
  // всё равно завершалась успешно и на прод уезжал пустой SPA-шелл вместо
  // контента. Теперь пропуск критичного пути валит сборку явно — Vercel
  // покажет красный деплой и оставит прод на прошлой рабочей версии, а не
  // тихо задеплоит регресс.
  const failedCritical = failedPaths.filter((p) => criticalPaths.has(p));
  if (failedCritical.length > 0) {
    console.error(
      `[prerender] СБОЙ: ${failedCritical.length} критичных путей остались без снапшота:\n` +
        failedCritical.map((p) => `  - /${p}`).join('\n'),
    );
    process.exitCode = 1;
  } else if (failedPaths.length > 0) {
    console.warn(
      `[prerender] ${failedPaths.length} некритичных путей (карточки БЦ/хабы) остались без снапшота — сборка продолжается:\n` +
        failedPaths.map((p) => `  - /${p}`).join('\n'),
    );
  }
}

main()
  .then(() => {
    // Явный выход: после main() не должно оставаться ни живых хендлов
    // (браузер закрыт, preview-сервер убит), но если что-то всё же держит
    // event loop — сборка не должна висеть до таймаута Vercel.
    process.exit(process.exitCode ?? 0);
  })
  .catch((err) => {
    console.error('[prerender] сбой:', err);
    process.exit(1);
  });
