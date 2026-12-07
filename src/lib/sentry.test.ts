import { describe, expect, it } from 'vitest';
import { isAutomatedBrowser, sentryEnabled, wantsSentryTest } from './sentry';

describe('Sentry в браузере', () => {
  it('без адреса приёма не включается', () => {
    expect(sentryEnabled('')).toBe(false);
    expect(sentryEnabled('https://example.test/1')).toBe(true);
  });

  it('тестовая ошибка /?sentry_test=1 работает вне production и закрыта в production', () => {
    expect(wantsSentryTest('preview', '?sentry_test=1')).toBe(true);
    expect(wantsSentryTest('', '?sentry_test')).toBe(true);
    expect(wantsSentryTest('production', '?sentry_test=1')).toBe(false);
    expect(wantsSentryTest('preview', '?a=1')).toBe(false);
  });

  it('автоматический браузер (пререндер сборки) не запускает Sentry', () => {
    expect(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 HeadlessChrome/149', webdriver: false })).toBe(true);
    expect(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 Chrome/149', webdriver: true })).toBe(true);
    expect(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 Chrome/149', webdriver: false })).toBe(false);
  });
});
