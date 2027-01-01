// lobsters.pro — свои страницы домена (решение Анатолия t834u, 01.01.2027):
// главная, «Политика конфиденциальности» (/privacy), «Условия использования» (/terms)
// и файл подтверждения Search Console. Раньше на / и /privacy открывался SPA-шелл
// этого проекта с чужим брендом (деловой центр Red One).
// Обычный HTML без логотипа и без трекеров: edge middleware отдаёт его до сборки React.

export const LOBSTERS_OWNER = 'ИП Трэшмен';
export const LOBSTERS_CONTACT_EMAIL = 'anatoly.trashman@gmail.com';
export const LOBSTERS_EDITION_DATE = '01.01.2027';

// Search Console, ресурс https://lobsters.pro/ (URL prefix): файл и метатег — без DNS.
export const LOBSTERS_GSC_FILE = '/google72a4041c1d2a473f.html';
const LOBSTERS_GSC_META = 'b6Np6wI5SkyHaUzUUBAR7yCFMtZvDUL32ooZSP8Lsrg';

const STYLE = `body{margin:0;font:17px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#1a1a1a;background:#fff}
main{max-width:720px;margin:0 auto;padding:40px 20px 56px}
h1{font-size:28px;line-height:1.25;margin:0 0 8px}
.meta{color:#555;margin:0 0 28px}
ol{padding-left:22px}li{margin:0 0 12px}
a{color:#0b57d0}
nav{margin-top:36px;padding-top:16px;border-top:1px solid #e5e5e5;display:flex;flex-wrap:wrap;gap:8px 20px}`;

function page(title: string, body: string, extraHead = ''): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${extraHead}<style>${STYLE}</style>
</head>
<body>
<main>
${body}
<nav><a href="/">Главная</a><a href="/privacy">Политика конфиденциальности</a><a href="/terms">Условия использования</a></nav>
</main>
</body>
</html>
`;
}

const mail = `<a href="mailto:${LOBSTERS_CONTACT_EMAIL}">${LOBSTERS_CONTACT_EMAIL}</a>`;
const meta = `<p class="meta">Дата: ${LOBSTERS_EDITION_DATE}. Владелец сайта: ${LOBSTERS_OWNER}. Связь: ${mail}.</p>`;

export const LOBSTERS_HOME_HTML = page(
  'lobsters.pro — рабочая панель команды',
  `<h1>lobsters.pro</h1>
<p class="meta">Закрытая рабочая панель команды. Владелец: ${LOBSTERS_OWNER}. Связь: ${mail}.</p>
<p>lobsters.pro помогает команде владельца вести задачи, вопросы, подписки и проекты. Посторонние пользователи здесь не регистрируются: войти могут только люди, которым владелец дал доступ.</p>
<p>С разрешения владельца аккаунта Google панель читает письма Gmail и создаёт черновики, читает файлы Диска и события Календаря — только для работы команды. Подробно — в <a href="/privacy">Политике конфиденциальности</a>.</p>
<p><a href="/admin">Вход для команды</a></p>`,
  `<meta name="google-site-verification" content="${LOBSTERS_GSC_META}">
<meta name="description" content="lobsters.pro — закрытая рабочая панель команды ${LOBSTERS_OWNER}.">
`,
);

export const LOBSTERS_PRIVACY_HTML = page(
  'Политика конфиденциальности — lobsters.pro',
  `<h1>Политика конфиденциальности lobsters.pro</h1>
${meta}
<ol>
<li>Что это за сайт. lobsters.pro — закрытая рабочая панель команды владельца. Посторонние пользователи в ней не регистрируются.</li>
<li>Какие данные мы получаем через Google. Панель входит в Google только в аккаунт команды. С разрешения владельца аккаунта она читает письма Gmail и создаёт черновики, а также читает файлы Диска и события Календаря.</li>
<li>Зачем. Данные нужны только для работы команды: разобрать почту, найти документ, напомнить о встрече. Мы не продаём данные, не показываем рекламу и не передаём данные третьим лицам, кроме случаев, которые требует закон.</li>
<li>Где хранятся данные. Ключ входа хранится на сервере команды, доступ к нему есть только у администратора. Данные Google не используются для обучения моделей и не хранятся дольше, чем нужно для задачи.</li>
<li>Соблюдение правил Google. Использование данных, полученных через API Google, соответствует <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, включая требования Limited Use.</li>
<li>Как отозвать доступ. Доступ отзывается в аккаунте Google: «Безопасность» → «Сторонние приложения». После отзыва панель перестаёт читать данные.</li>
<li>Изменения. Новая редакция публикуется на этой странице с датой.</li>
</ol>`,
);

export const LOBSTERS_TERMS_HTML = page(
  'Условия использования — lobsters.pro',
  `<h1>Условия использования lobsters.pro</h1>
${meta}
<ol>
<li>lobsters.pro — закрытая рабочая панель команды владельца. Пользоваться ею могут только люди, которым владелец дал доступ.</li>
<li>Доступ выдаёт и отзывает владелец. Передавать доступ другим людям нельзя.</li>
<li>Панель работает «как есть». Владелец старается, чтобы она работала без перерывов, но не обещает этого.</li>
<li>Данные, которые панель получает из Google, используются по Политике конфиденциальности: <a href="https://lobsters.pro/privacy">https://lobsters.pro/privacy</a>.</li>
<li>Владелец может менять эти условия. Новая редакция публикуется на этой странице с датой.</li>
</ol>`,
);

export const LOBSTERS_NOT_FOUND_HTML = page(
  'Страница не найдена — lobsters.pro',
  `<h1>Страница не найдена</h1>
<p>Такой страницы на lobsters.pro нет.</p>`,
  `<meta name="robots" content="noindex, nofollow">
`,
);

const HTML_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'public, max-age=0, must-revalidate',
};

// Путь уже нормализован (без хвостового «/»). null — не страница lobsters.pro.
export function lobstersPageResponse(normalized: string): Response | null {
  if (normalized === LOBSTERS_GSC_FILE) {
    return new Response(`google-site-verification: ${LOBSTERS_GSC_FILE.slice(1)}`, {
      status: 200,
      headers: HTML_HEADERS,
    });
  }
  const html =
    normalized === '/' ? LOBSTERS_HOME_HTML
    : normalized === '/privacy' ? LOBSTERS_PRIVACY_HTML
    : normalized === '/terms' ? LOBSTERS_TERMS_HTML
    : null;
  return html ? new Response(html, { status: 200, headers: HTML_HEADERS }) : null;
}

export function lobstersNotFoundResponse(): Response {
  return new Response(LOBSTERS_NOT_FOUND_HTML, {
    status: 404,
    headers: { ...HTML_HEADERS, 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
  });
}
