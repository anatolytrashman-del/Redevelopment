import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { describe, it, expect, afterEach } from 'vitest';

const script = join(process.cwd(), 'scripts/sync-catalog-root-shell.mjs');
const dirs = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

// Заглушка хаба, который годится для главной: есть JSON-LD ItemList и FAQPage
// и нет «Загружаем каталог…» (защита в sync-catalog-root-shell.mjs).
function goodHub(label) {
  return (
    '<html><head>' +
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","itemListElement":[{"@type":"ListItem","position":1,"name":"' +
    label +
    '"}]}</script>' +
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Вопрос?","acceptedAnswer":{"@type":"Answer","text":"Ответ."}}]}</script>' +
    '</head><body><div id="root"><div class="hub">' +
    label +
    '</div></div></body></html>'
  );
}

// Снапшот, снятый до загрузки каталога (инцидент malllist.pro 08.12.2026).
const EMPTY_HUB =
  '<html><body><div id="root"><div class="hub">Hub</div><div class="menu">Загружаем каталог\u2026</div></div></body></html>';

function runSync(env, hubs = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'sync-root-'));
  dirs.push(cwd);
  mkdirSync(join(cwd, 'dist', 'minsk', 'bc'), { recursive: true });
  mkdirSync(join(cwd, 'dist', 'minsk', 'tc'), { recursive: true });
  writeFileSync(join(cwd, 'dist', 'index.html'), '<html><body><div id="root"><h1>shell</h1></div></body></html>');
  writeFileSync(join(cwd, 'dist', 'minsk', 'bc', 'index.html'), hubs.bc ?? goodHub('BC hub'));
  writeFileSync(join(cwd, 'dist', 'minsk', 'tc', 'index.html'), hubs.tc ?? goodHub('TC hub'));
  const result = spawnSync(process.execPath, [script], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  return { cwd, result };
}

describe('sync-catalog-root-shell', () => {
  it('copies bc hub into index.html for offices', () => {
    const { cwd, result } = runSync({ PUBLIC_SITE: 'offices', VITE_PUBLIC_SITE: 'offices' });
    expect(result.status).toBe(0);
    expect(readFileSync(join(cwd, 'dist', 'index.html'), 'utf8')).toContain('BC hub');
    expect(readFileSync(join(cwd, 'dist', 'index.html'), 'utf8')).not.toContain('<h1>shell</h1>');
  });

  it('copies tc hub into index.html for malls', () => {
    const { cwd, result } = runSync({ PUBLIC_SITE: 'malls', VITE_PUBLIC_SITE: 'malls' });
    expect(result.status).toBe(0);
    expect(readFileSync(join(cwd, 'dist', 'index.html'), 'utf8')).toContain('TC hub');
  });

  it('no-op on platform', () => {
    const { cwd, result } = runSync({ PUBLIC_SITE: 'platform', VITE_PUBLIC_SITE: 'platform' });
    expect(result.status).toBe(0);
    expect(readFileSync(join(cwd, 'dist', 'index.html'), 'utf8')).toContain('<h1>shell</h1>');
  });

  it('fails for malls when tc hub is an empty snapshot (loading catalog, no ItemList/FAQPage)', () => {
    const { cwd, result } = runSync(
      { PUBLIC_SITE: 'malls', VITE_PUBLIC_SITE: 'malls' },
      { tc: EMPTY_HUB },
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('не годится для главной');
    // Корень не перезаписан пустым хабом.
    expect(readFileSync(join(cwd, 'dist', 'index.html'), 'utf8')).toContain('<h1>shell</h1>');
  });

  it('fails for offices when bc hub is an empty snapshot (loading catalog, no ItemList/FAQPage)', () => {
    const { cwd, result } = runSync(
      { PUBLIC_SITE: 'offices', VITE_PUBLIC_SITE: 'offices' },
      { bc: EMPTY_HUB },
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('не годится для главной');
    expect(readFileSync(join(cwd, 'dist', 'index.html'), 'utf8')).toContain('<h1>shell</h1>');
  });
});
