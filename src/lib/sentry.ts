// Sentry в браузере: лёгкая часть без самого Sentry. Адрес приёма — VITE_SENTRY_DSN (у каждого Vercel-проекта свой: malllist,
// officelist). Без него в сборке нет ни запроса, ни запуска. Сам пакет лежит в отдельном чанке (sentryBrowser.ts) и грузится
// после загрузки страницы, в простое, чтобы не бить по PageSpeed (LCP/TBT). Пререндер (headless-браузер сборки) и боты-автоматы
// Sentry не запускают.
const env = import.meta.env.VITE_SENTRY_DSN?.trim() ?? '';

let report: ((error: unknown) => void) | null = null;

export function sentryEnabled(dsn: string = env): boolean {
  return dsn.length > 0;
}

// Автоматический браузер (пререндер сборки, Playwright) — не пользователь.
export function isAutomatedBrowser(nav: Pick<Navigator, 'userAgent' | 'webdriver'> = navigator): boolean {
  return nav.webdriver === true || /HeadlessChrome/i.test(nav.userAgent);
}

// Проверка тестовой ошибки: адрес вида /?sentry_test=1, только вне production.
export function wantsSentryTest(vercelEnv: string, search: string): boolean {
  return vercelEnv !== 'production' && new URLSearchParams(search).has('sentry_test');
}

export function scheduleSentry(): void {
  if (!sentryEnabled() || isAutomatedBrowser()) return;
  const start = () => {
    import('./sentryBrowser').then((m) => {
      report = m.initSentry({
        dsn: env,
        environment: __VERCEL_ENV__ || 'development',
        release: __SENTRY_RELEASE__,
        site: __DEPLOYED_SITE_MODE__,
        test: wantsSentryTest(__VERCEL_ENV__, window.location.search),
      });
    }).catch(() => undefined); // нет сети до чанка — сайт работает без Sentry
  };
  const idle = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(start, { timeout: 4000 }) : setTimeout(start, 2000));
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}

// Ошибка рендера из ErrorBoundary: уходит, если Sentry уже запущен. Иначе молча пропускается.
export function reportRenderError(error: unknown): void {
  try {
    report?.(error);
  } catch {
    // Sentry не должен ломать обработку ошибки
  }
}
