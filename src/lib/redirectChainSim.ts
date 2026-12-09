/**
 * Симулятор цепочек редиректов по vercel.json (SEO, www в один шаг, 09.12.2026).
 *
 * Повторяет порядок Vercel: redirects из vercel.json проверяются раньше middleware.
 * Middleware моделируется отдельно (см. redirectChainSim.test.ts) по коду middleware.ts
 * и src/lib/catalogGone.ts: malllist и officelist уводят /minsk, /minsk/tc, /minsk/bc,
 * индекс /minsk/tc/store, мусорные store и удалённые карточки на «/», officelist уводит
 * аналитику офисов и торговых — на свой домен (src/lib/analyticsMove.ts).
 *
 * Сопоставление source — подмножество path-to-regexp 6, которое использует vercel.json:
 * литералы, `{/}?`, `(...)`-группы (в т.ч. с lookahead), `:name`, `:name*`, `(.*)`.
 */

export interface RedirectRule {
  source: string;
  destination: string;
  permanent?: boolean;
  has?: Array<{ type: string; value?: string }>;
}

interface Compiled {
  rule: RedirectRule;
  index: number;
  re: RegExp;
  names: Array<string | number>;
}

const cache = new WeakMap<RedirectRule[], Compiled[]>();

function hostOf(rule: RedirectRule): string | null {
  return rule.has?.find((h) => h.type === 'host')?.value ?? null;
}

function compile(source: string): { re: RegExp; names: Array<string | number> } {
  let out = '';
  const names: Array<string | number> = [];
  let unnamed = 0;
  let i = 0;
  while (i < source.length) {
    if (source.startsWith('{/}?', i)) {
      out += '/?';
      i += 4;
      continue;
    }
    if (source[i] === ':') {
      const named = /^:([A-Za-z0-9_]+)([*+?])?/.exec(source.slice(i));
      if (named) {
        names.push(named[1]);
        out += named[2] === '*' ? '(.*)' : '([^/]+)';
        i += named[0].length;
        continue;
      }
    }
    if (source[i] === '(') {
      let depth = 0;
      let end = i;
      for (; end < source.length; end++) {
        if (source[end] === '\\') {
          end++;
          continue;
        }
        if (source[end] === '(') depth++;
        else if (source[end] === ')') {
          depth--;
          if (depth === 0) break;
        }
      }
      const group = source.slice(i, end + 1);
      // Группа без захвата: (?:...) и (?!...)
      if (!/^\(\?(?!:|!|=)/.test(group) && !group.startsWith('(?:') && !group.startsWith('(?!')) {
        names.push(unnamed++);
      }
      out += group;
      i = end + 1;
      continue;
    }
    const ch = source[i];
    out += /[\\^$.|+?{}[\]]/.test(ch) ? `\\${ch}` : ch;
    i += 1;
  }
  return { re: new RegExp(`^${out}$`), names };
}

function compiled(rules: RedirectRule[]): Compiled[] {
  let c = cache.get(rules);
  if (!c) {
    c = rules.map((rule, index) => ({ rule, index, ...compile(rule.source) }));
    cache.set(rules, c);
  }
  return c;
}

/** Первый подходящий redirect из vercel.json для host+path, либо null. */
export function matchVercelRedirect(
  rules: RedirectRule[],
  host: string,
  path: string,
): { index: number; destination: string } | null {
  for (const c of compiled(rules)) {
    const h = hostOf(c.rule);
    if (h && h !== host) continue;
    const m = c.re.exec(path);
    if (!m) continue;
    let dest = c.rule.destination;
    c.names.forEach((name, idx) => {
      const value = m[idx + 1] ?? '';
      if (typeof name === 'number') {
        dest = dest.replace(new RegExp(`\\$${name + 1}(?!\\d)`, 'g'), value);
      } else {
        dest = dest.replace(new RegExp(`:${name}(?:\\*|\\+|\\?)?(?![\\w])`, 'g'), value);
      }
    });
    return { index: c.index, destination: dest };
  }
  return null;
}
