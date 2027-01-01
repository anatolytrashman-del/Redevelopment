import { describe, expect, it } from 'vitest';
import middleware from '../../middleware';
import { LOBSTERS_CONTACT_EMAIL, LOBSTERS_GSC_FILE } from './lobstersPages';

const get = (url: string) => middleware(new Request(url, { headers: { host: new URL(url).host } })) as Promise<Response>;
const FOREIGN = /red ?one|redevelopment|<b>RED<\/b>|Минск/i;

describe('lobsters.pro: свои страницы (t834u)', () => {
  it.each(['/', '/privacy', '/privacy/', '/terms', '/terms/'])('%s — 200, владелец и почта, без чужого бренда', async (path) => {
    for (const host of ['lobsters.pro', 'www.lobsters.pro']) {
      const res = await get(`https://${host}${path}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
      const body = await res.text();
      expect(body).toContain('ИП Трэшмен');
      expect(body).not.toMatch(/Трэшман/);
      expect(body).toContain(LOBSTERS_CONTACT_EMAIL);
      expect(body).not.toMatch(FOREIGN);
      expect(body).not.toMatch(/\[(?:дата|имя|адрес)/);
      expect(body).toContain('href="/privacy"');
      expect(body).toContain('href="/terms"');
    }
  });

  it('заголовки страниц', async () => {
    expect(await (await get('https://lobsters.pro/privacy')).text()).toContain('<h1>Политика конфиденциальности lobsters.pro</h1>');
    expect(await (await get('https://lobsters.pro/terms')).text()).toContain('<h1>Условия использования lobsters.pro</h1>');
    const privacy = await (await get('https://lobsters.pro/privacy')).text();
    expect(privacy).toContain('Limited Use');
  });

  it('главная — метатег Search Console, файл подтверждения отдаётся', async () => {
    expect(await (await get('https://lobsters.pro/')).text()).toMatch(/<meta name="google-site-verification" content="[\w-]{20,}">/);
    const res = await get(`https://lobsters.pro${LOBSTERS_GSC_FILE}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(`google-site-verification: ${LOBSTERS_GSC_FILE.slice(1)}`);
  });

  it('прочие страницы lobsters.pro — нейтральный 404 без чужого бренда', async () => {
    for (const path of ['/pitch', '/minsk/bc', '/google123.html', '/privacy-old']) {
      const res = await get(`https://lobsters.pro${path}`);
      expect(res.status).toBe(404);
      expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(await res.text()).not.toMatch(FOREIGN);
    }
  });

  it('/admin, /420, /tasks, /api и статика на lobsters.pro — как раньше', async () => {
    expect((await get('https://lobsters.pro/admin')).headers.get('x-middleware-rewrite')).toBe('https://vibecoding-xi-ecru.vercel.app/admin');
    for (const path of ['/420', '/tasks/x', '/api/health', '/favicon.ico', '/_vercel/insights/script.js']) {
      const res = await get(`https://lobsters.pro${path}`);
      expect(res.headers.get('x-middleware-next')).toBe('1');
    }
    expect((await get('https://lobsters.pro/robots.txt')).status).toBe(200);
  });

  it('другие домены не меняются', async () => {
    const res = await get('https://redevelopment.pro/privacy');
    expect(res.status).toBe(308);
    const office = await get('https://officelist.pro/terms');
    expect(await office.text()).not.toContain('lobsters.pro');
  });
});
