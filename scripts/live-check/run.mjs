// Живая проверка прод-сайтов. Node 20, без зависимостей.
// fetch с redirect: 'manual': редирект не прячется, цепочку считаем сами.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseYaml } from './yaml.mjs';

export const TIMEOUT_MS = 15_000;
export const RETRIES = 1;
export const CONCURRENCY = 5;
export const CHECKS_PATH = new URL('./checks.yml', import.meta.url);

const STATUSES = new Set([200, 301, 308, 404]);
const USER_AGENT = 'redevelopment-live-check';

export function applyBase(url, spec) {
  if (!spec || !url) return url;
  let out = String(url);
  for (const part of String(spec).split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) throw new Error(`base: нужна пара from=to, получено «${trimmed}»`);
    const from = trimmed.slice(0, eq).trim().replace(/\/$/, '');
    const to = trimmed.slice(eq + 1).trim().replace(/\/$/, '');
    if (out === from || out.startsWith(`${from}/`)) out = to + out.slice(from.length);
  }
  return out;
}

export function loadChecks(yamlText, { base = '' } = {}) {
  const doc = parseYaml(yamlText);
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.checks)) {
    throw new Error('в корне checks.yml нужен список checks');
  }
  return doc.checks.map((raw, index) => normalizeCheck(raw, index, base));
}

function normalizeCheck(raw, index, base) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`проверка ${index + 1}: ожидался словарь`);
  }
  const id = raw.id ? String(raw.id) : `check-${index + 1}`;
  const kind = raw.kind ?? (raw.present || raw.absent ? 'sitemap' : 'page');
  if (kind !== 'page' && kind !== 'sitemap') throw new Error(`${id}: kind должен быть page или sitemap`);
  const url = requireHttps(applyBase(raw.url, base), `${id}: url`);
  const optional = raw.optional_until_deployed === true;
  if (kind === 'sitemap') {
    const present = asUrlList(raw.present, id, 'present', base);
    const absent = asUrlList(raw.absent, id, 'absent', base);
    if (present.length + absent.length === 0) throw new Error(`${id}: у sitemap нужен present или absent`);
    return { id, kind, url, present, absent, optional, status: 200 };
  }
  const status = Number(raw.status);
  if (!STATUSES.has(status)) throw new Error(`${id}: status должен быть 200, 301, 308 или 404`);
  const location = raw.location ? requireHttps(applyBase(raw.location, base), `${id}: location`) : null;
  const canonical = raw.canonical ? requireHttps(applyBase(raw.canonical, base), `${id}: canonical`) : null;
  const follow = raw.follow !== false;
  const redirect = status === 301 || status === 308;
  const hops = raw.hops == null ? (redirect && follow ? 1 : 0) : Number(raw.hops);
  if (!Number.isInteger(hops) || hops < 0 || hops > 8) throw new Error(`${id}: hops — целое от 0 до 8`);
  const finalStatus = raw.final_status == null ? 200 : Number(raw.final_status);
  if (!STATUSES.has(finalStatus)) throw new Error(`${id}: final_status должен быть 200, 301, 308 или 404`);
  return {
    id,
    kind,
    url,
    status,
    location,
    canonical,
    contains: needles(raw.contains, id, 'contains'),
    notContains: needles(raw.not_contains, id, 'not_contains'),
    follow: redirect && follow,
    hops,
    finalStatus,
    optional,
  };
}

function requireHttps(url, label) {
  if (typeof url !== 'string' || !url.startsWith('https://')) {
    throw new Error(`${label}: нужен абсолютный https-URL`);
  }
  return url;
}

function asUrlList(value, id, field, base) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error(`${id}: ${field} — список URL`);
  return value.map((item) => requireHttps(applyBase(item, base), `${id}: ${field}`));
}

function needles(value, id, field) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) => {
    if (typeof item === 'string') return { text: item, scope: 'document' };
    if (item && typeof item.text === 'string') {
      const scope = item.in == null || item.in === 'document' ? 'document' : item.in;
      if (scope !== 'document' && scope !== 'main') {
        throw new Error(`${id}: ${field}.in — document или main`);
      }
      return { text: item.text, scope };
    }
    throw new Error(`${id}: ${field} — строка или { text, in }`);
  });
}

export function resolveAgainst(href, base) {
  return new URL(href, base).href;
}

export function sitemapLocs(xml) {
  return [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((match) => match[1]);
}

export function canonicalHref(html) {
  const tags = String(html).match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (!/\brel\s*=\s*["']?canonical["']?/i.test(tag)) continue;
    const href = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (href) return href[1];
  }
  return null;
}

function mainHtml(html) {
  const match = String(html).match(/<main\b[^>]*>[\s\S]*?<\/main>/i);
  return match ? match[0] : null;
}

function scopeText(html, scope) {
  if (scope === 'document') return html;
  return mainHtml(html);
}

export async function fetchWithRetry(url, { fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS, retries = RETRIES } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchImpl(url, {
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xml,text/plain,*/*',
        },
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function readUsefulBody(response, needed) {
  if (!needed) return '';
  return response.text();
}

export async function executeCheck(check, options = {}) {
  const reasons = [];
  let hard = false;
  const chain = [];
  try {
    let current = check.url;
    const steps = check.kind === 'page' && check.follow ? check.hops : 0;
    for (let step = 0; step <= steps; step++) {
      const response = await fetchWithRetry(current, options);
      const status = response.status;
      const locationHeader = response.headers.get('location');
      const terminal = step === steps || status < 300 || status >= 400 || !locationHeader;
      const body = await readUsefulBody(response, terminal && needsBody(check));
      chain.push({ url: current, status, locationHeader, body });
      if (status === 410) hard = true;
      if (terminal) break;
      current = resolveAgainst(locationHeader, current);
    }
  } catch (error) {
    const message = error?.name === 'TimeoutError' ? 'таймаут 15 с' : (error?.message || 'сетевая ошибка');
    return finish(check, {
      got: 'error',
      hops: 0,
      hard: false,
      reasons: [`сеть: ${message}`],
    });
  }

  const first = chain[0];
  const last = chain[chain.length - 1];
  const hops = chain.filter((item) => item.status >= 300 && item.status < 400).length;
  const got = formatGot(first.status, last.status, hops);

  if (hard) reasons.push('ответ 410');

  if (check.kind === 'sitemap') {
    if (first.status !== 200) reasons.push(`статус ${first.status}, ждали 200`);
    else judgeSitemap(check, first.body, reasons);
    return finish(check, { got, hops, hard, reasons });
  }

  if (first.status !== check.status) reasons.push(`статус ${first.status}, ждали ${check.status}`);
  if (check.location) {
    if (!first.locationHeader) reasons.push('нет заголовка Location');
    else {
      const resolved = resolveAgainst(first.locationHeader, first.url);
      if (resolved !== check.location) reasons.push(`Location ${resolved}, ждали ${check.location}`);
    }
  }
  if (check.follow) {
    if (hops !== check.hops) reasons.push(`прыжков ${hops}, ждали ${check.hops}`);
    if (last.status !== check.finalStatus) {
      reasons.push(`после редиректа статус ${last.status}, ждали ${check.finalStatus}`);
    }
  }

  const document = last.body || '';
  if (check.canonical) judgeCanonical(check, document, last.url, reasons);
  for (const needle of check.contains) {
    const haystack = scopeText(document, needle.scope);
    if (haystack == null) reasons.push(`нет <${needle.scope}> для «${needle.text}»`);
    else if (!haystack.includes(needle.text)) reasons.push(`нет «${needle.text}»${needle.scope === 'main' ? ' в <main>' : ''}`);
  }
  for (const needle of check.notContains) {
    const haystack = scopeText(document, needle.scope);
    if (haystack == null) reasons.push(`нет <${needle.scope}> для запрета «${needle.text}»`);
    else if (haystack.includes(needle.text)) reasons.push(`есть «${needle.text}»${needle.scope === 'main' ? ' в <main>' : ''}`);
  }

  return finish(check, { got, hops, hard, reasons });
}

function needsBody(check) {
  if (check.kind === 'sitemap') return true;
  return Boolean(check.canonical || check.contains?.length || check.notContains?.length);
}

function judgeSitemap(check, body, reasons) {
  const locs = new Set(sitemapLocs(body));
  for (const url of check.present) {
    if (!locs.has(url)) reasons.push(`в карте нет ${url}`);
  }
  for (const url of check.absent) {
    if (locs.has(url)) reasons.push(`в карте лишний ${url}`);
  }
}

function judgeCanonical(check, html, pageUrl, reasons) {
  const href = canonicalHref(html);
  if (!href) {
    reasons.push('нет canonical');
    return;
  }
  const resolved = resolveAgainst(href, pageUrl);
  if (resolved !== check.canonical) reasons.push(`canonical ${resolved}, ждали ${check.canonical}`);
}

function formatGot(first, last, hops) {
  if (hops > 0 && first !== last) return `${first}→${last}`;
  return String(first);
}

function finish(check, { got, hops, hard, reasons }) {
  const failed = hard || reasons.length > 0;
  let result = 'PASS';
  if (failed && hard) result = 'FAIL';
  else if (failed && check.optional) result = 'OPTIONAL';
  else if (failed) result = 'FAIL';
  return {
    id: check.id,
    url: check.url,
    expected: expectedCell(check),
    got,
    hops,
    result,
    reasons,
  };
}

export function expectedCell(check) {
  if (check.kind === 'sitemap') {
    const parts = ['sitemap'];
    if (check.present.length) parts.push(`+${check.present.length}`);
    if (check.absent.length) parts.push(`−${check.absent.length}`);
    return parts.join(' ');
  }
  if (check.location) return `${check.status} ${check.location}`;
  return String(check.status);
}

export async function runAll(checks, options = {}) {
  const limit = options.concurrency ?? CONCURRENCY;
  const results = new Array(checks.length);
  let cursor = 0;
  async function worker() {
    while (cursor < checks.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await executeCheck(checks[index], options);
    }
  }
  const workers = Array.from({ length: Math.min(limit, checks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export function tallyResults(results) {
  let pass = 0;
  let fail = 0;
  let optional = 0;
  for (const result of results) {
    if (result.result === 'PASS') pass += 1;
    else if (result.result === 'OPTIONAL') optional += 1;
    else fail += 1;
  }
  return { pass, fail, optional, exitCode: fail > 0 ? 1 : 0 };
}

export function summaryLine(tally) {
  return `PASS ${tally.pass} / FAIL ${tally.fail}`;
}

function cell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function renderReport(results) {
  const tally = tallyResults(results);
  const lines = [
    `# Живая проверка`,
    '',
    summaryLine(tally),
    '',
    '| URL | expected | got | hops | result |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const result of results) {
    lines.push(`| ${cell(result.url)} | ${cell(result.expected)} | ${cell(result.got)} | ${result.hops} | ${result.result} |`);
  }
  const problems = results.filter((result) => result.result !== 'PASS');
  lines.push('', '## Не прошло', '');
  if (problems.length === 0) lines.push('Сбоев нет.');
  else {
    for (const result of problems) {
      const why = result.reasons.length ? result.reasons.join('; ') : result.result;
      lines.push(`- \`${result.result}\` ${result.id} — ${result.url} — ${why}`);
    }
  }
  if (tally.optional > 0) {
    lines.push('', `Необязательных (optional_until_deployed), которые ещё не зелёные: ${tally.optional}. На код выхода они не влияют. Ответ 410 считается сбоем всегда.`);
  }
  lines.push('');
  return lines.join('\n');
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const baseFlag = argv.find((arg) => arg.startsWith('--base='));
  const base = baseFlag ? baseFlag.slice('--base='.length) : env.LIVE_CHECK_BASE || '';
  const yaml = readFileSync(CHECKS_PATH, 'utf8');
  const checks = loadChecks(yaml, { base });
  const results = await runAll(checks);
  const markdown = renderReport(results);
  writeFileSync('live-check-report.md', markdown);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  process.stdout.write(markdown);
  const line = summaryLine(tallyResults(results));
  console.log(line);
  return tallyResults(results).exitCode;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error?.message || error);
      process.exit(1);
    });
}
