import { describe, expect, it } from 'vitest';
import { collectPublicSourceFiles, computePublicBuildId } from './public-build-id.mjs';

// Отпечаток решает, нужен ли полный пререндер (десять минут сборки против
// одной), поэтому граница «публичное против админки» проверяется на реальном
// дереве проекта, а не на фикстуре.
describe('отпечаток публичного кода', () => {
  const files = collectPublicSourceFiles();

  it('включает публичные страницы и SPA-шелл', () => {
    expect(files).toContain('index.html');
    expect(files).toContain('src/main.tsx');
    expect(files).toContain('src/App.tsx');
    // дизайн OG-обложек — тоже публичный вывод (быстрый режим копирует PNG с прода)
    expect(files).toContain('scripts/generate-og-cards.mjs');
    expect(files).toContain('public/fonts/Montserrat-SemiBold.woff2');
    for (const page of [
      'src/pages/MinskHub.tsx',
      'src/pages/ObjectLandingPage.tsx',
      'src/pages/BusinessCentersMinskPage.tsx',
      'src/pages/BusinessCenterDetailPage.tsx',
      'src/pages/DistrictGuidePage.tsx',
    ]) {
      expect(files).toContain(page);
    }
  });

  it('видит импорт из многострочного import { ... } from — не только однострочный', () => {
    // Регресс 2026-09-20: BusinessCenterDetailPage.tsx импортирует этот файл
    // многострочным import { A, B,\n C,\n } from '...' — старая версия регэкспа
    // исключала \n из тела клозы и молча теряла такие файлы из графа. Итог:
    // правки в них никогда не доводили отпечаток до полного пререндера —
    // прод показывал старый снапшот страницы сколько угодно долго.
    expect(files).toContain('src/components/businessCenters/BusinessCenterMarketBlocks.tsx');
  });

  it('не включает админ-страницы (они за lazy() в App.tsx)', () => {
    for (const page of [
      'src/pages/Suppliers.tsx',
      'src/pages/Leads.tsx',
      'src/pages/Objects.tsx',
      'src/pages/Estimates.tsx',
      'src/pages/Settings.tsx',
      'src/components/layout/AppLayout.tsx',
    ]) {
      expect(files).not.toContain(page);
    }
  });

  it('включает скрипт пререндера и его модули', () => {
    // Регресс 2026-12-09: PR #903 добавил в scripts/prerender.mjs ожидание среза
    // «По площади помещения» на /minsk/analytics/ofisy/*, но prerender.mjs не
    // входил в отпечаток — прод и превью собрались быстрым режимом и
    // скопировали старый снапшот (13 H2 вместо 18).
    for (const script of [
      'scripts/prerender.mjs',
      'scripts/prerender-snapshot.mjs',
      'scripts/prerender-public-refresh.mjs',
      'scripts/analyticsPaths.mjs',
    ]) {
      expect(files).toContain(script);
    }
  });

  it('стабилен между вызовами и выглядит как короткий hex', () => {
    const { id } = computePublicBuildId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(computePublicBuildId().id).toBe(id);
  });
});
