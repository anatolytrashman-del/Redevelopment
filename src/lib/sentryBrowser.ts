// Сам Sentry для браузера; грузится отдельным чанком из sentry.ts (scheduleSentry). Проект Sentry определяется адресом DSN.
// Org redevelopment, регион de.sentry.io. Трассировка 2%, replay нет. Персональные данные не собираются: dataCollection выключен,
// из хлебных крошек остаются только переходы, события и транзакции проходят scrubEvent.
import * as Sentry from '@sentry/browser';
import { NO_DATA, scrubEvent, TRACES_SAMPLE_RATE } from './sentryScrub.js';

export interface BrowserSentryOptions {
  dsn: string;
  environment: string;
  release?: string;
  site: string;
  test: boolean;
}

export function initSentry(options: BrowserSentryOptions): (error: unknown) => void {
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    dataCollection: NO_DATA,
    tracesSampleRate: TRACES_SAMPLE_RATE,
    traceLifecycle: 'static', // в потоковом режиме beforeSendTransaction не вызывается, а очистка спанов нужна
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.breadcrumbsIntegration({ dom: false, fetch: false, xhr: false, history: true }),
    ],
    beforeBreadcrumb: (crumb) => (crumb.category === 'navigation' ? crumb : null),
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: (event) => scrubEvent(event),
  });
  Sentry.setTag('site', options.site);
  if (options.test) Sentry.captureException(new Error(`Sentry test: ошибка из браузера (${options.site})`));
  return (error) => { Sentry.captureException(error); };
}
