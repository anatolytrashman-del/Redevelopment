// Sentry в серверных функциях (org redevelopment, регион de.sentry.io). Адрес приёма — SENTRY_DSN у Vercel-проекта (malllist,
// officelist); без него withSentry ничего не делает. Пакет @sentry/node подгружается только при первой ошибке, поэтому на запуск
// функции и на её время ответа он не влияет. Только ошибки, без трассировки: функции CRM платформы работают с данными клиентов.
// ПДн не уходят: dataCollection выключен, события проходят scrubEvent, текст ошибки заменён пометкой (уходят имя и стек).
import { hideMessages, NO_DATA, scrubEvent } from '../src/lib/sentryScrub.js';

let sentry;

async function load(env) {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return null;
  if (sentry) return sentry;
  const Sentry = await import('@sentry/node');
  Sentry.init({
    dsn,
    environment: env.VERCEL_ENV || 'development',
    release: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12),
    dataCollection: NO_DATA,
    tracesSampleRate: 0,
    beforeBreadcrumb: () => null,
    beforeSend: (event) => hideMessages(scrubEvent(event)),
  });
  sentry = Sentry;
  return Sentry;
}

// Передать ошибку в Sentry и дождаться отправки (не дольше 2 секунд). Без DSN или при сбое Sentry — молча ничего.
export async function reportServerError(error, env = process.env) {
  try {
    const Sentry = await load(env);
    if (!Sentry) return;
    Sentry.captureException(error);
    await Sentry.flush(2000);
  } catch {
    // сбой Sentry не должен ломать ответ функции
  }
}

// Обёртка обработчика Vercel: неперехваченную ошибку отправляет в Sentry и бросает дальше, поведение функции не меняется.
export function withSentry(handler, env = process.env) {
  return async function wrapped(req, res) {
    try {
      return await handler(req, res);
    } catch (error) {
      await reportServerError(error, env);
      throw error;
    }
  };
}
