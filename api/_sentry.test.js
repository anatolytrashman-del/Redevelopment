import { describe, expect, it } from 'vitest';
import handler from './sentry-test.js';
import { reportServerError, withSentry } from './_sentry.js';

const response = () => {
  const res = { statusCode: 200, body: undefined };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
};

describe('Sentry в серверных функциях', () => {
  it('без SENTRY_DSN ничего не делает и не падает', async () => {
    await expect(reportServerError(new Error('x'), {})).resolves.toBeUndefined();
  });

  it('withSentry не меняет результат и пробрасывает ошибку дальше', async () => {
    expect(await withSentry(async () => 'ok', {})({}, {})).toBe('ok');
    await expect(withSentry(async () => { throw new Error('сбой'); }, {})({}, {})).rejects.toThrow('сбой');
  });

  it('/api/sentry-test в production отвечает 404', async () => {
    const before = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'production';
    try {
      const res = response();
      await handler({}, res);
      expect(res.statusCode).toBe(404);
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = before;
    }
  });

  it('/api/sentry-test вне production бросает тестовую ошибку', async () => {
    const before = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = 'preview';
    try {
      await expect(handler({}, response())).rejects.toThrow(/^Sentry test/);
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = before;
    }
  });
});
