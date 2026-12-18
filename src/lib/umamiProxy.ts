// First-party прокси cookieless-аналитики Umami (T-23c, 2026-12-18).
//
// Браузер ходит только на свой домен: /_m/s.js, /_m/e.js, /_m/api/send.
// Middleware (middleware.ts, самая первая ветка) пересылает это на
// https://vault.lobsters.pro/u/*. Так трекер не режут блокировщики по
// стороннему домену, а cookies нет ни у нас, ни у Umami.
//
// Почему код, а не rewrite в vercel.json: внешний rewrite Vercel теряет IP
// посетителя (Umami видел IP Vercel в Ashburn). Здесь реальный IP уходит в
// X-Umami-Client-Ip, Caddy на vault.lobsters.pro подставляет его в
// X-Forwarded-For для Umami.
//
// IP и тело запроса не логируются. Модуль без node:* — выполняется в Edge.

export const UMAMI_PROXY_PREFIX = '/_m';
export const UMAMI_UPSTREAM_ORIGIN = 'https://vault.lobsters.pro';

const UPSTREAM = {
  script: `${UMAMI_UPSTREAM_ORIGIN}/u/script.js`,
  ext: `${UMAMI_UPSTREAM_ORIGIN}/u/ext.js`,
  send: `${UMAMI_UPSTREAM_ORIGIN}/u/api/send`,
} as const;

/** Потолок тела события: обычное событие Umami — сотни байт. */
export const UMAMI_MAX_BODY_BYTES = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 8000;
/** Токен кэша сессии Umami (JWT из ответа /api/send, не cookie). */
const MAX_CACHE_HEADER_LENGTH = 4096;

// Тот же доверенный RU-прокси, что в api/_clientIp.js (nginx на Beget).
export const DEFAULT_TRUSTED_PROXY_IPS: readonly string[] = Object.freeze(['185.207.1.94']);

export function isUmamiProxyPath(pathname: string): boolean {
  return pathname === UMAMI_PROXY_PREFIX || pathname.startsWith(`${UMAMI_PROXY_PREFIX}/`);
}

// ── IP ───────────────────────────────────────────────────────────────────
// node:net isIP в Edge нет — своя проверка синтаксиса.

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isIPv4(s: string): boolean {
  return IPV4_RE.test(s);
}

export function isIPv6(s: string): boolean {
  // Только hex, двоеточия и точки (IPv4-хвост) — без зон (%eth0), скобок и
  // прочего, что могло бы протащить в заголовок что-то кроме адреса.
  if (!s || s.length > 45 || !s.includes(':') || !/^[0-9A-Fa-f:.]+$/.test(s)) return false;
  // Синтаксис проверяет WHATWG URL-парсер (есть в Edge): невалидный IPv6
  // в квадратных скобках хоста бросает TypeError.
  try {
    return new URL(`http://[${s}]/`).hostname.length > 2;
  } catch {
    return false;
  }
}

function firstListValue(raw: string | null | undefined): string {
  if (raw == null) return '';
  return String(raw).split(',')[0].trim();
}

// ::ffff:1.2.3.4 → 1.2.3.4, как normalizeIp в api/_clientIp.js.
function normalizeIp(ip: string): string {
  const s = String(ip || '').trim();
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(s);
  return m ? m[1] : s;
}

/** Валидный IPv4/IPv6 (первое значение списка) или null. */
export function parseIp(raw: string | null | undefined): string | null {
  const ip = normalizeIp(firstListValue(raw));
  return ip && (isIPv4(ip) || isIPv6(ip)) ? ip : null;
}

function edgeEnv(): Record<string, string | undefined> {
  const g = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return g?.env || {};
}

export function getTrustedProxyIps(env: Record<string, string | undefined> = edgeEnv()): string[] {
  const raw = env.TRUSTED_PROXY_IPS;
  if (raw == null || String(raw).trim() === '') return [...DEFAULT_TRUSTED_PROXY_IPS];
  return String(raw)
    .split(/[\s,]+/)
    .map((s) => normalizeIp(s))
    .filter((s) => s && (isIPv4(s) || isIPv6(s)));
}

/**
 * Реальный IP посетителя или null.
 *
 * Транспортный IP — то, что проставил сам Vercel: x-vercel-forwarded-for
 * (приоритетный, прокси его не перезапишет), иначе x-real-ip, иначе первый
 * x-forwarded-for. Если транспорт — доверенный RU-прокси, берём его
 * X-RF-Client-IP (логика api/_clientIp.js). Если прокси не передал валидный
 * адрес — null: IP прокси — это не посетитель, лучше не передать ничего,
 * чем приписать все визиты одному адресу.
 */
export function clientIpFromHeaders(headers: Headers, trustedProxyIps: readonly string[] = getTrustedProxyIps()): string | null {
  const transport =
    parseIp(headers.get('x-vercel-forwarded-for')) ||
    parseIp(headers.get('x-real-ip')) ||
    parseIp(headers.get('x-forwarded-for'));
  if (!transport) return null;
  if (trustedProxyIps.includes(transport)) {
    return parseIp(headers.get('x-rf-client-ip'));
  }
  return transport;
}

// ── Ответы ───────────────────────────────────────────────────────────────
// Заголовки ответа собираем с нуля: от upstream не берём ничего, кроме тела
// и статуса, — так Set-Cookie и прочее не могут просочиться.

function plain(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  });
}

function timeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    : undefined;
}

async function proxyScript(upstreamUrl: string, fetchImpl: typeof fetch): Promise<Response> {
  let res: Response;
  try {
    // redirect: 'manual' — за редиректом upstream не ходим, 3xx ниже → 502.
    res = await fetchImpl(upstreamUrl, { method: 'GET', redirect: 'manual', signal: timeoutSignal() });
  } catch {
    return plain(502, 'Bad Gateway');
  }
  if (!res.ok) {
    // Не кэшируем чужую ошибку как скрипт на час.
    return plain(502, 'Bad Gateway');
  }
  let body: ArrayBuffer;
  try {
    body = await res.arrayBuffer();
  } catch {
    return plain(502, 'Bad Gateway');
  }
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}

/** Тело не больше limit байт; null — превышение. */
async function readLimitedBody(request: Request, limit: number): Promise<ArrayBuffer | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      try {
        await reader.cancel();
      } catch {
        // поток уже закрыт — неважно
      }
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer;
}

async function proxySend(request: Request, fetchImpl: typeof fetch): Promise<Response> {
  let body: ArrayBuffer | null;
  try {
    body = await readLimitedBody(request, UMAMI_MAX_BODY_BYTES);
  } catch {
    return plain(400, 'Bad Request');
  }
  if (body === null) return plain(413, 'Payload Too Large');
  if (body.byteLength === 0) return plain(400, 'Bad Request');

  const headers = new Headers({ 'content-type': 'application/json' });
  const ua = request.headers.get('user-agent');
  if (ua) headers.set('user-agent', ua);
  const lang = request.headers.get('accept-language');
  if (lang) headers.set('accept-language', lang);
  const cache = request.headers.get('x-umami-cache');
  if (cache && cache.length <= MAX_CACHE_HEADER_LENGTH) headers.set('x-umami-cache', cache);
  const ip = clientIpFromHeaders(request.headers);
  if (ip) headers.set('x-umami-client-ip', ip);
  const secret = String(edgeEnv().UMAMI_PROXY_SECRET || '').trim();
  if (secret) headers.set('x-umami-proxy-secret', secret);

  let res: Response;
  let text: string;
  try {
    res = await fetchImpl(UPSTREAM.send, {
      method: 'POST',
      headers,
      body,
      redirect: 'manual',
      signal: timeoutSignal(),
    });
    text = await res.text();
  } catch {
    return plain(502, 'Bad Gateway');
  }
  // 3xx (redirect: 'manual') и opaqueredirect со status 0 — не ответ Umami;
  // к тому же new Response со status 0 бросает RangeError.
  if (res.status < 200 || res.status > 599 || (res.status >= 300 && res.status < 400)) {
    return plain(502, 'Bad Gateway');
  }
  // 204/205 не могут иметь тела — иначе конструктор Response бросает.
  const nullBody = res.status === 204 || res.status === 205;
  return new Response(nullBody ? null : text, {
    status: res.status,
    headers: {
      'content-type': res.headers.get('content-type') || 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

/**
 * Обработчик всех путей /_m/*. Вызывать до любой маршрутизации middleware.
 * fetchImpl — для тестов.
 */
export async function handleUmamiProxy(request: Request, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method.toUpperCase();

  const script =
    pathname === `${UMAMI_PROXY_PREFIX}/s.js` ? UPSTREAM.script : pathname === `${UMAMI_PROXY_PREFIX}/e.js` ? UPSTREAM.ext : null;
  if (script) {
    if (method !== 'GET') return plain(405, 'Method Not Allowed', { allow: 'GET' });
    return proxyScript(script, fetchImpl);
  }

  if (pathname === `${UMAMI_PROXY_PREFIX}/api/send`) {
    if (method !== 'POST') return plain(405, 'Method Not Allowed', { allow: 'POST' });
    return proxySend(request, fetchImpl);
  }

  return plain(404, 'Not Found');
}
