import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import middleware from '../../middleware';
import { MATRESHKA_HOSTS } from './matreshkaHosts.js';
import {
  UMAMI_MAX_BODY_BYTES,
  clientIpFromHeaders,
  getTrustedProxyIps,
  handleUmamiProxy,
  isIPv4,
  isIPv6,
  isUmamiProxyPath,
  parseIp,
} from './umamiProxy';

type Call = { url: string; init: RequestInit };

/** Мок fetch: запоминает вызовы, отвечает тем, что вернул responder. */
function mockFetch(responder: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return responder(call);
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const JS = 'console.log("umami")';
const scriptUpstream = () =>
  new Response(JS, {
    status: 200,
    headers: { 'content-type': 'text/javascript', 'set-cookie': 'umami=1; Path=/', etag: '"abc"' },
  });

function sendRequest(headers: Record<string, string> = {}, body: BodyInit | null = '{"type":"event","payload":{}}') {
  return new Request('https://officelist.pro/_m/api/send', { method: 'POST', headers, body });
}

function upstreamHeaders(call: Call): Headers {
  return new Headers(call.init.headers);
}

beforeEach(() => {
  // Дефолтный список доверенных прокси (185.207.1.94), независимо от окружения.
  vi.stubEnv('TRUSTED_PROXY_IPS', '');
  vi.stubEnv('UMAMI_PROXY_SECRET', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('isUmamiProxyPath', () => {
  it('ловит /_m и всё под ним, но не похожие пути', () => {
    expect(isUmamiProxyPath('/_m')).toBe(true);
    expect(isUmamiProxyPath('/_m/s.js')).toBe(true);
    expect(isUmamiProxyPath('/_m/api/send')).toBe(true);
    expect(isUmamiProxyPath('/_mx/s.js')).toBe(false);
    expect(isUmamiProxyPath('/m/s.js')).toBe(false);
    expect(isUmamiProxyPath('/minsk/bc')).toBe(false);
  });
});

describe('IP', () => {
  it('isIPv4 / isIPv6', () => {
    expect(isIPv4('203.0.113.7')).toBe(true);
    expect(isIPv4('256.1.1.1')).toBe(false);
    expect(isIPv4('01.2.3.4')).toBe(false);
    expect(isIPv6('2001:db8::1')).toBe(true);
    expect(isIPv6('::1')).toBe(true);
    expect(isIPv6('2001:db8::zz')).toBe(false);
    expect(isIPv6('fe80::1%eth0')).toBe(false);
    expect(isIPv6('1:2:3:4:5:6:7:8:9')).toBe(false);
    expect(isIPv6('203.0.113.7')).toBe(false);
  });

  it('parseIp берёт первое значение списка и снимает ::ffff:', () => {
    expect(parseIp('203.0.113.7, 10.0.0.1')).toBe('203.0.113.7');
    expect(parseIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(parseIp('not-an-ip')).toBeNull();
    expect(parseIp('1.2.3.4\r\nx-evil: 1')).toBeNull();
    expect(parseIp(null)).toBeNull();
  });

  it('x-vercel-forwarded-for важнее x-real-ip и x-forwarded-for', () => {
    const h = new Headers({
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-real-ip': '198.51.100.1',
      'x-forwarded-for': '192.0.2.1',
    });
    expect(clientIpFromHeaders(h, ['185.207.1.94'])).toBe('203.0.113.7');
    expect(clientIpFromHeaders(new Headers({ 'x-forwarded-for': '192.0.2.1, 10.0.0.1' }), [])).toBe('192.0.2.1');
  });

  it('доверенный прокси: только валидный x-rf-client-ip, иначе null', () => {
    const proxy = { 'x-vercel-forwarded-for': '185.207.1.94' };
    const trusted = ['185.207.1.94'];
    expect(clientIpFromHeaders(new Headers(proxy), trusted)).toBeNull();
    expect(clientIpFromHeaders(new Headers({ ...proxy, 'x-rf-client-ip': '203.0.113.9' }), trusted)).toBe('203.0.113.9');
    expect(clientIpFromHeaders(new Headers({ ...proxy, 'x-rf-client-ip': 'garbage' }), trusted)).toBeNull();
    // Не прокси — x-rf-client-ip подделка, игнорируется.
    expect(
      clientIpFromHeaders(new Headers({ 'x-vercel-forwarded-for': '198.51.100.1', 'x-rf-client-ip': '203.0.113.9' }), trusted),
    ).toBe('198.51.100.1');
  });

  it('TRUSTED_PROXY_IPS из env заменяет дефолт', () => {
    expect(getTrustedProxyIps({})).toEqual(['185.207.1.94']);
    expect(getTrustedProxyIps({ TRUSTED_PROXY_IPS: ' ' })).toEqual(['185.207.1.94']);
    expect(getTrustedProxyIps({ TRUSTED_PROXY_IPS: '10.0.0.5, bad, 2001:db8::1' })).toEqual(['10.0.0.5', '2001:db8::1']);
  });
});

describe('handleUmamiProxy: скрипты', () => {
  it('/_m/s.js → /u/script.js, JS с часовым кэшем и без чужих заголовков', async () => {
    const { fn, calls } = mockFetch(scriptUpstream);
    const res = await handleUmamiProxy(new Request('https://officelist.pro/_m/s.js'), fn);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://vault.lobsters.pro/u/script.js');
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].init.redirect).toBe('manual');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(JS);
    expect(res.headers.get('content-type')).toBe('application/javascript; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('etag')).toBeNull();
  });

  it('/_m/e.js → /u/ext.js', async () => {
    const { fn, calls } = mockFetch(scriptUpstream);
    const res = await handleUmamiProxy(new Request('https://malllist.pro/_m/e.js'), fn);
    expect(calls[0].url).toBe('https://vault.lobsters.pro/u/ext.js');
    expect(res.status).toBe(200);
  });

  it('ошибка, редирект или обрыв upstream → 502 без кэша', async () => {
    for (const responder of [
      () => new Response('oops', { status: 500 }),
      () => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }),
      () => {
        throw new TypeError('network');
      },
    ]) {
      const { fn } = mockFetch(responder);
      const res = await handleUmamiProxy(new Request('https://officelist.pro/_m/s.js'), fn);
      expect(res.status).toBe(502);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('не-GET → 405 с Allow, upstream не трогаем', async () => {
    const { fn, calls } = mockFetch(scriptUpstream);
    const res = await handleUmamiProxy(new Request('https://officelist.pro/_m/s.js', { method: 'POST', body: 'x' }), fn);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
    expect(calls).toHaveLength(0);
  });
});

describe('handleUmamiProxy: /_m/api/send', () => {
  const ok = () =>
    new Response('{"cache":"tok"}', {
      status: 200,
      headers: { 'content-type': 'application/json', 'set-cookie': 'sid=1' },
    });

  it('пересылает тело и нужные заголовки, IP — в X-Umami-Client-Ip', async () => {
    const { fn, calls } = mockFetch(ok);
    const body = '{"type":"event","payload":{"website":"w","url":"/minsk/bc"}}';
    const res = await handleUmamiProxy(
      sendRequest(
        {
          'content-type': 'text/plain',
          'user-agent': 'Mozilla/5.0 Test',
          'accept-language': 'ru-RU,ru;q=0.9',
          'x-umami-cache': 'jwt-token',
          'x-vercel-forwarded-for': '203.0.113.7',
          cookie: 'secret=1',
          authorization: 'Bearer x',
        },
        body,
      ),
      fn,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://vault.lobsters.pro/u/api/send');
    expect(calls[0].init.method).toBe('POST');
    expect(new TextDecoder().decode(calls[0].init.body as ArrayBuffer)).toBe(body);
    const h = upstreamHeaders(calls[0]);
    expect(h.get('content-type')).toBe('application/json');
    expect(h.get('user-agent')).toBe('Mozilla/5.0 Test');
    expect(h.get('accept-language')).toBe('ru-RU,ru;q=0.9');
    expect(h.get('x-umami-cache')).toBe('jwt-token');
    expect(h.get('x-umami-client-ip')).toBe('203.0.113.7');
    expect(h.get('cookie')).toBeNull();
    expect(h.get('authorization')).toBeNull();

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"cache":"tok"}');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('невалидный IP → заголовка нет', async () => {
    for (const ip of ['not-an-ip', '999.1.1.1', '1.2.3.4 <script>', '']) {
      const { fn, calls } = mockFetch(ok);
      await handleUmamiProxy(sendRequest({ 'x-vercel-forwarded-for': ip }), fn);
      expect(upstreamHeaders(calls[0]).has('x-umami-client-ip')).toBe(false);
    }
  });

  it('доверенный прокси без X-RF-Client-IP → IP не передаётся; с ним → передаётся', async () => {
    let m = mockFetch(ok);
    await handleUmamiProxy(sendRequest({ 'x-vercel-forwarded-for': '185.207.1.94' }), m.fn);
    expect(upstreamHeaders(m.calls[0]).has('x-umami-client-ip')).toBe(false);

    m = mockFetch(ok);
    await handleUmamiProxy(
      sendRequest({ 'x-vercel-forwarded-for': '185.207.1.94', 'x-rf-client-ip': '2001:db8::7' }),
      m.fn,
    );
    expect(upstreamHeaders(m.calls[0]).get('x-umami-client-ip')).toBe('2001:db8::7');
  });

  it('TRUSTED_PROXY_IPS из окружения учитывается в запросе', async () => {
    vi.stubEnv('TRUSTED_PROXY_IPS', '198.51.100.50');
    const m = mockFetch(ok);
    await handleUmamiProxy(
      sendRequest({ 'x-vercel-forwarded-for': '198.51.100.50', 'x-rf-client-ip': '203.0.113.1' }),
      m.fn,
    );
    expect(upstreamHeaders(m.calls[0]).get('x-umami-client-ip')).toBe('203.0.113.1');
  });

  it('слишком длинный x-umami-cache не пересылается', async () => {
    const m = mockFetch(ok);
    await handleUmamiProxy(sendRequest({ 'x-umami-cache': 'a'.repeat(4097) }), m.fn);
    expect(upstreamHeaders(m.calls[0]).has('x-umami-cache')).toBe(false);
  });

  it('тело больше лимита → 413 (и по потоку, и по content-length)', async () => {
    const m = mockFetch(ok);
    const res = await handleUmamiProxy(sendRequest({}, 'a'.repeat(UMAMI_MAX_BODY_BYTES + 1)), m.fn);
    expect(res.status).toBe(413);

    // content-length в Request из undici не выставить — проверяем ранний отказ
    // на минимальном объекте с нужными полями (тело не читается вовсе).
    const declared = {
      url: 'https://officelist.pro/_m/api/send',
      method: 'POST',
      headers: new Headers({ 'content-length': String(UMAMI_MAX_BODY_BYTES * 4) }),
      body: null,
    } as unknown as Request;
    expect((await handleUmamiProxy(declared, m.fn)).status).toBe(413);
    expect(m.calls).toHaveLength(0);

    const exact = await handleUmamiProxy(sendRequest({}, 'a'.repeat(UMAMI_MAX_BODY_BYTES)), m.fn);
    expect(exact.status).toBe(200);
  });

  it('пустое тело → 400', async () => {
    const m = mockFetch(ok);
    expect((await handleUmamiProxy(sendRequest({}, null), m.fn)).status).toBe(400);
    expect((await handleUmamiProxy(sendRequest({}, ''), m.fn)).status).toBe(400);
    expect(m.calls).toHaveLength(0);
  });

  it('статус Umami пробрасывается; 204 — без тела; 3xx и обрыв → 502', async () => {
    let m = mockFetch(() => new Response('{"error":"bad"}', { status: 400, headers: { 'content-type': 'application/json' } }));
    let res = await handleUmamiProxy(sendRequest(), m.fn);
    expect(res.status).toBe(400);
    expect(await res.text()).toBe('{"error":"bad"}');

    m = mockFetch(() => new Response(null, { status: 204 }));
    res = await handleUmamiProxy(sendRequest(), m.fn);
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();

    m = mockFetch(() => new Response(null, { status: 307, headers: { location: '/x' } }));
    expect((await handleUmamiProxy(sendRequest(), m.fn)).status).toBe(502);

    m = mockFetch(() => {
      throw new TypeError('network');
    });
    expect((await handleUmamiProxy(sendRequest(), m.fn)).status).toBe(502);
  });

  it('GET → 405 Allow: POST; прочие /_m/* → 404', async () => {
    const m = mockFetch(ok);
    const get = await handleUmamiProxy(new Request('https://officelist.pro/_m/api/send'), m.fn);
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    expect((await handleUmamiProxy(new Request('https://officelist.pro/_m/api/websites'), m.fn)).status).toBe(404);
    expect((await handleUmamiProxy(new Request('https://officelist.pro/_m'), m.fn)).status).toBe(404);
    expect((await handleUmamiProxy(new Request('https://officelist.pro/_m/script.js'), m.fn)).status).toBe(404);
    expect(m.calls).toHaveLength(0);
  });
});

describe('middleware: /_m/* — первая ветка на любом хосте', () => {
  function stubFetch() {
    const m = mockFetch((call) =>
      call.url.endsWith('/api/send') ? new Response('{}', { status: 200 }) : scriptUpstream(),
    );
    vi.stubGlobal('fetch', m.fn);
    return m;
  }

  const hosts = ['lobsters.pro', 'www.lobsters.pro', 'officelist.pro', 'malllist.pro', 'redevelopment.pro', MATRESHKA_HOSTS[0]];

  it.each(hosts)('%s: /_m/s.js отдаётся прокси, без rewrite/next', async (host) => {
    const m = stubFetch();
    const res = await middleware(new Request(`https://${host}/_m/s.js`, { headers: { host } }));
    expect(m.calls.map((c) => c.url)).toEqual(['https://vault.lobsters.pro/u/script.js']);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/javascript; charset=utf-8');
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBeNull();
    expect(await res.text()).toBe(JS);
  });

  it('lobsters.pro: POST /_m/api/send уходит в Umami с IP, не в админку Lobsters', async () => {
    const m = stubFetch();
    const res = await middleware(
      new Request('https://lobsters.pro/_m/api/send', {
        method: 'POST',
        headers: { host: 'lobsters.pro', 'x-vercel-forwarded-for': '203.0.113.7' },
        body: '{"type":"event"}',
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].url).toBe('https://vault.lobsters.pro/u/api/send');
    expect(upstreamHeaders(m.calls[0]).get('x-umami-client-ip')).toBe('203.0.113.7');
  });

  it('контроль: lobsters.pro/admin по-прежнему rewrite в vibe-relocation, fetch не вызывается', async () => {
    // Проект redevelopment (platform) — тот, что обслуживает lobsters.pro.
    vi.stubEnv('PUBLIC_SITE', 'platform');
    vi.stubEnv('VITE_PUBLIC_SITE', 'platform');
    const m = stubFetch();
    const res = await middleware(new Request('https://lobsters.pro/admin/x', { headers: { host: 'lobsters.pro' } }));
    expect(res.headers.get('x-middleware-rewrite')).toContain('vibecoding-xi-ecru.vercel.app/admin/x');
    expect(m.calls).toHaveLength(0);
  });
});

describe('UMAMI_PROXY_SECRET', () => {
  it('прокидывает x-umami-proxy-secret при заданном UMAMI_PROXY_SECRET и не шлёт без него', async () => {
    const m = mockFetch(() => new Response('{"ok":true}', { status: 200 }));

    vi.stubEnv('UMAMI_PROXY_SECRET', '  secret-token-123  ');
    const r1 = await handleUmamiProxy(sendRequest({ 'x-vercel-forwarded-for': '217.69.128.1' }), m.fn);
    expect(r1.status).toBe(200);
    expect(upstreamHeaders(m.calls[0]).get('x-umami-proxy-secret')).toBe('secret-token-123');

    vi.stubEnv('UMAMI_PROXY_SECRET', '');
    const r2 = await handleUmamiProxy(sendRequest({ 'x-vercel-forwarded-for': '217.69.128.1' }), m.fn);
    expect(r2.status).toBe(200);
    expect(upstreamHeaders(m.calls[1]).has('x-umami-proxy-secret')).toBe(false);
  });
});
