import { describe, expect, it } from 'vitest';
import { anthropicApiKey, anthropicKeyProblem, anthropicMessagesUrl, openaiApiKey, openaiChatCompletionsUrl, openaiKeyProblem } from './_llm.js';

describe('_llm: прямые API Anthropic/OpenAI', () => {
  it('с прямыми ключами ходит напрямую', () => {
    const env = { ANTHROPIC_API_KEY: 'sk-ant-x', OPENAI_API_KEY: 'sk-oa-x', PROXYAPI_KEY: 'sk-old' };
    expect(anthropicMessagesUrl(env)).toBe('https://api.anthropic.com/v1/messages');
    expect(openaiChatCompletionsUrl(env)).toBe('https://api.openai.com/v1/chat/completions');
    expect(anthropicApiKey(env)).toBe('sk-ant-x');
    expect(openaiApiKey(env)).toBe('sk-oa-x');
    expect(anthropicKeyProblem(env)).toBeNull();
  });
  it('переходный режим: без прямых ключей использует старый шлюз', () => {
    const env = { PROXYAPI_KEY: 'sk-old' };
    expect(anthropicMessagesUrl(env)).toContain('proxyapi.ru');
    expect(anthropicApiKey(env)).toBe('sk-old');
    expect(openaiKeyProblem(env)).toBeNull();
  });
  it('без ключей — понятная ошибка и прямой адрес', () => {
    expect(anthropicKeyProblem({})).toContain('ANTHROPIC_API_KEY');
    expect(openaiKeyProblem({})).toContain('OPENAI_API_KEY');
    expect(anthropicMessagesUrl({})).toBe('https://api.anthropic.com/v1/messages');
  });
  it('ловит замаскированный ключ', () => {
    expect(anthropicKeyProblem({ ANTHROPIC_API_KEY: 'sk-••••' })).toContain('посторонние символы');
  });
});
