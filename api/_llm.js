// Прямой доступ к моделям: Anthropic (api.anthropic.com) и OpenAI
// (api.openai.com). Решение владельца 12.12.2026: российские прослойки к
// зарубежным моделям (ProxyAPI) больше не нужны, ходим напрямую.
//
// Переходный режим: пока на Vercel не заведены ANTHROPIC_API_KEY /
// OPENAI_API_KEY, вызовы продолжают идти через старый шлюз по PROXYAPI_KEY,
// чтобы прод не сломался. Как только прямые ключи стоят и проверены —
// PROXYAPI_KEY удаляется из окружения, а ветка fallback ниже из кода.
//
// Проверка на посторонние символы — не перестраховка: ключ, скопированный
// в замаскированном виде (sk-…•••••), ронял fetch с невнятным «Cannot
// convert argument to a ByteString…». Ловим это ДО fetch.

const ANTHROPIC_DIRECT = 'https://api.anthropic.com/v1/messages';
const OPENAI_DIRECT = 'https://api.openai.com/v1/chat/completions';
const LEGACY_ANTHROPIC = 'https://api.proxyapi.ru/anthropic/v1/messages';
const LEGACY_OPENAI = 'https://api.proxyapi.ru/openai/v1/chat/completions';

function pick(directName, env) {
  if (env[directName]) return { name: directName, key: env[directName], direct: true };
  if (env.PROXYAPI_KEY) return { name: 'PROXYAPI_KEY', key: env.PROXYAPI_KEY, direct: false };
  return null;
}

function problem(directName, env) {
  const p = pick(directName, env);
  if (!p) return directName + ' не настроен в переменных окружения Vercel';
  if (/[^\x21-\x7e]/.test(p.key)) {
    return p.name + ' на Vercel повреждён: в значении есть посторонние символы (похоже, ключ скопирован в замаскированном виде — с точками «•»). Вставьте полный ключ заново и передеплойте.';
  }
  return null;
}

export function anthropicKeyProblem(env = process.env) { return problem('ANTHROPIC_API_KEY', env); }
export function openaiKeyProblem(env = process.env) { return problem('OPENAI_API_KEY', env); }

export function anthropicApiKey(env = process.env) { return pick('ANTHROPIC_API_KEY', env)?.key; }
export function openaiApiKey(env = process.env) { return pick('OPENAI_API_KEY', env)?.key; }

export function anthropicMessagesUrl(env = process.env) {
  return env.ANTHROPIC_API_KEY || !env.PROXYAPI_KEY ? ANTHROPIC_DIRECT : LEGACY_ANTHROPIC;
}
export function openaiChatCompletionsUrl(env = process.env) {
  return env.OPENAI_API_KEY || !env.PROXYAPI_KEY ? OPENAI_DIRECT : LEGACY_OPENAI;
}
