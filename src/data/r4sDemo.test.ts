import { describe, expect, it } from 'vitest';
import { R4S_DEMO_PATH, R4S_DEMO_TITLE, R4S_DEMO_URL } from './r4sDemo';

describe('r4sDemo', () => {
  it('указывает на прод-алиас проекта, а не на SSO-защищённый preview-хост', () => {
    expect(R4S_DEMO_URL).toBe('https://r4s-admin-demo.vercel.app');
    expect(R4S_DEMO_URL).not.toMatch(/trashman\.vercel\.app|git-main|dpl_/);
  });

  it('держит путь и подпись раздела', () => {
    expect(R4S_DEMO_PATH).toBe('/admin/r4s-demo');
    expect(R4S_DEMO_TITLE).toBe('Демо R4S');
  });
});
