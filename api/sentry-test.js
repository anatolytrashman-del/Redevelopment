import { withSentry } from './_sentry.js';

// GET /api/sentry-test — проверка Sentry на превью: бросает ошибку, withSentry отправляет её в Sentry, функция отвечает 500.
// В production маршрута нет (404), чтобы в боевом Sentry не было шума.
async function handler(_req, res) {
  if (process.env.VERCEL_ENV === 'production') {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  throw new Error('Sentry test: ошибка из серверной функции (redevelopment)');
}

export default withSentry(handler);
