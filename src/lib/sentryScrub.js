// Очистка событий Sentry от персональных данных. Чистый JS без зависимостей: его импортируют и браузер (src/lib/sentryBrowser.ts),
// и серверные функции (api/_sentry.js, где TypeScript из src/ не подключить), как matreshkaHosts.js. Типы — sentryScrub.d.ts.
// Из события убираются пользователь, тело запроса, куки, заголовки и строка запроса; в любых строках почты, телефоны, JWT и
// параметры адреса заменяются пометками.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /\+?\d[\d\s().-]{8,}\d/g;
const JWT = /\beyJ[\w-]{10,}\.[\w-]{10,}(?:\.[\w-]*)?/g;
// параметры адреса: «?имя=значение…» (а не оператор ?? в строке кода)
const QUERY = /\?[\w.%[\]-]+=[^\s"'#]*/g;
const MAX_DEPTH = 12;

// Телефон: 10–15 цифр; даты вида 2026-12-07 не в счёт.
const phone = (match) => {
  const digits = match.replace(/\D/g, '').length;
  return digits >= 10 && digits <= 15 && !/^\d{4}-\d{2}-\d{2}/.test(match) ? '[phone]' : match;
};

export function scrubString(value) {
  return value.replace(JWT, '[jwt]').replace(EMAIL, '[email]').replace(QUERY, '?[query]').replace(PHONE, phone);
}

function scrubValue(value, depth) {
  if (typeof value === 'string') return scrubString(value);
  if (depth >= MAX_DEPTH || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value)) out[key] = scrubValue(item, depth + 1);
  return out;
}

// Событие или транзакция Sentry: возвращается очищенная копия. Из request остаются метод и адрес без строки запроса.
export function scrubEvent(event) {
  const copy = scrubValue(event, 0);
  delete copy.user;
  const request = copy.request;
  if (request) {
    copy.request = {
      ...(typeof request.method === 'string' ? { method: request.method } : {}),
      ...(typeof request.url === 'string' ? { url: request.url } : {}),
    };
  }
  return copy;
}

// Серверные ошибки: в тексте ошибки базы или запроса бывают значения, поэтому уходят имя и стек, а текст заменён пометкой.
// Исключение — тестовая ошибка (текст начинается с «Sentry test»).
export function hideMessages(event) {
  for (const item of event.exception?.values ?? []) {
    if (item.value !== undefined && !item.value.startsWith('Sentry test')) item.value = '[скрыто]';
  }
  if (event.message !== undefined) event.message = '[скрыто]';
  return event;
}

// Что не собирать по умолчанию: пользователь, куки, заголовки, тела запросов, параметры адреса, переменные стека.
export const NO_DATA = {
  userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, databaseQueryData: false, queues: false,
  stackFrameVariables: false,
};

// Доля трассируемых запросов: 2%, чтобы уложиться в бесплатные 5 млн спанов.
export const TRACES_SAMPLE_RATE = 0.02;
