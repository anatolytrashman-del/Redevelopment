import { describe, expect, it } from 'vitest';
import { hideMessages, scrubEvent, scrubString, TRACES_SAMPLE_RATE } from './sentryScrub.js';

describe('очистка событий Sentry', () => {
  it('прячет почту, телефон, JWT и параметры адреса', () => {
    expect(scrubString('нет доступа для ivan@example.test')).toBe('нет доступа для [email]');
    expect(scrubString('позвонить +7 000 000-00-01 завтра')).toBe('позвонить [phone] завтра');
    const jwt = ['ey' + 'JhbGciOiJIUzI1NiJ9', 'ey' + 'JzdWIiOiIxMjM0NTY3ODkwIn0', 'abc'].join('.');
    expect(scrubString(`токен ${jwt}`)).toBe('токен [jwt]');
    expect(scrubString('GET https://x.test/rest/v1/t?email=eq.a&select=*')).toBe('GET https://x.test/rest/v1/t?[query]');
  });

  it('не трогает даты, время и операторы в коде', () => {
    expect(scrubString('2026-12-06T21:28:53.205Z')).toBe('2026-12-06T21:28:53.205Z');
    expect(scrubString('(router ?? createRouter())(request)')).toBe('(router ?? createRouter())(request)');
  });

  it('убирает пользователя, тело, куки и заголовки, оставляя метод и адрес', () => {
    const event = scrubEvent({
      user: { email: 'a@example.test' },
      request: { method: 'POST', url: 'https://x.test/api/a?id=1', data: 'тело', cookies: { a: 'b' }, headers: { h: 'v' } },
      exception: { values: [{ type: 'Error', value: 'сбой у b@example.test' }] },
    }) as { user?: unknown; request: unknown; exception: { values: { value: string }[] } };
    expect(event).not.toHaveProperty('user');
    expect(event.request).toEqual({ method: 'POST', url: 'https://x.test/api/a?[query]' });
    expect(event.exception.values[0].value).toBe('сбой у [email]');
  });

  it('текст серверной ошибки заменяется пометкой, тестовой — нет', () => {
    const event = hideMessages({ exception: { values: [{ value: 'ключ (a)=(b) занят' }, { value: 'Sentry test: x' }] } }) as {
      exception: { values: { value: string }[] };
    };
    expect(event.exception.values.map((v) => v.value)).toEqual(['[скрыто]', 'Sentry test: x']);
  });

  it('трассировка не выше 5%', () => {
    expect(TRACES_SAMPLE_RATE).toBeLessThanOrEqual(0.05);
  });
});
