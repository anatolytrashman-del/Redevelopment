import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PATHS_SRC = readFileSync(new URL('../../scripts/analyticsPaths.mjs', import.meta.url), 'utf8');

function exportedList(name: string): string[] {
  const match = PATHS_SRC.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\];`));
  if (!match) throw new Error(`нет списка ${name}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}
import {
  analyticsCanonicalUrl,
  analyticsRedirectUrl,
  isAnalyticsPath,
  movedAnalyticsOwner,
} from './analyticsMove';

const SITEMAP = readFileSync(new URL('../../public/sitemap.xml', import.meta.url), 'utf8');

describe('аналитика: каноникал и 308', () => {
  it('офисы принадлежат officelist, торговые — malllist', () => {
    expect(movedAnalyticsOwner('/minsk/analytics/ofisy/arenda')).toBe('offices');
    expect(movedAnalyticsOwner('/minsk/analytics/ofisy/prodazha/')).toBe('offices');
    expect(movedAnalyticsOwner('/minsk/analytics/torgovye/arenda')).toBe('malls');
    expect(movedAnalyticsOwner('/minsk/analytics')).toBeNull();
    expect(movedAnalyticsOwner('/minsk/analytics/sklady/arenda')).toBeNull();
    expect(movedAnalyticsOwner('/minsk/analytics/mashinomesta/prodazha')).toBeNull();
    expect(movedAnalyticsOwner('/minsk/analytics/metodika')).toBeNull();
    expect(movedAnalyticsOwner('/minsk/analytics/minsk-mir')).toBeNull();
    expect(movedAnalyticsOwner('/minsk/analytics/rajony')).toBeNull();
    expect(isAnalyticsPath('/minsk/bc/analytics')).toBe(false);
  });

  it('каноникал офисов и торговых — на своём домене, голый сегмент ведёт на аренду', () => {
    expect(analyticsCanonicalUrl('/minsk/analytics/ofisy/arenda')).toBe(
      'https://officelist.pro/minsk/analytics/ofisy/arenda',
    );
    expect(analyticsCanonicalUrl('/minsk/analytics/ofisy/prodazha/')).toBe(
      'https://officelist.pro/minsk/analytics/ofisy/prodazha',
    );
    expect(analyticsCanonicalUrl('/minsk/analytics/ofisy')).toBe(
      'https://officelist.pro/minsk/analytics/ofisy/arenda',
    );
    expect(analyticsCanonicalUrl('/minsk/analytics/torgovye/prodazha')).toBe(
      'https://malllist.pro/minsk/analytics/torgovye/prodazha',
    );
    expect(analyticsCanonicalUrl('/minsk/analytics/torgovye')).toBe(
      'https://malllist.pro/minsk/analytics/torgovye/arenda',
    );
    expect(analyticsCanonicalUrl('/minsk/analytics/sklady/arenda')).toBe(
      'https://redevelopment.pro/minsk/analytics/sklady/arenda',
    );
    expect(analyticsCanonicalUrl('/minsk/analytics', 'platform')).toBe('https://redevelopment.pro/minsk/analytics');
    expect(analyticsCanonicalUrl('/minsk/analytics', 'offices')).toBe('https://officelist.pro/minsk/analytics');
    expect(analyticsCanonicalUrl('/minsk/analytics', 'malls')).toBe('https://malllist.pro/minsk/analytics');
  });

  it('старый адрес, www и хвостовой слэш — один 308 на живую страницу', () => {
    const cases: Array<[string, string, string]> = [
      ['redevelopment.pro', '/minsk/analytics/ofisy/arenda', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['www.redevelopment.pro', '/minsk/analytics/ofisy/arenda/', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['redevelopment.pro', '/minsk/analytics/ofisy/prodazha', 'https://officelist.pro/minsk/analytics/ofisy/prodazha'],
      ['malllist.pro', '/minsk/analytics/ofisy/arenda', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['www.malllist.pro', '/minsk/analytics/ofisy/prodazha/', 'https://officelist.pro/minsk/analytics/ofisy/prodazha'],
      ['redevelopment.pro', '/minsk/analytics/torgovye/arenda', 'https://malllist.pro/minsk/analytics/torgovye/arenda'],
      ['www.redevelopment.pro', '/minsk/analytics/torgovye/prodazha/', 'https://malllist.pro/minsk/analytics/torgovye/prodazha'],
      ['officelist.pro', '/minsk/analytics/torgovye/arenda', 'https://malllist.pro/minsk/analytics/torgovye/arenda'],
      ['www.officelist.pro', '/minsk/analytics/torgovye/prodazha/', 'https://malllist.pro/minsk/analytics/torgovye/prodazha'],
      ['officelist.pro', '/minsk/analytics/sklady/arenda/', 'https://redevelopment.pro/minsk/analytics/sklady/arenda'],
      ['malllist.pro', '/minsk/analytics/mashinomesta/prodazha', 'https://redevelopment.pro/minsk/analytics/mashinomesta/prodazha'],
      ['www.malllist.pro', '/minsk/analytics/metodika/', 'https://redevelopment.pro/minsk/analytics/metodika'],
      ['officelist.pro', '/minsk/analytics/minsk-mir', 'https://redevelopment.pro/minsk/analytics/minsk-mir'],
      ['malllist.pro', '/minsk/analytics/rajony/', 'https://redevelopment.pro/minsk/analytics/rajony'],
      ['redevelopment.pro', '/minsk/analytics/ofisy', 'https://officelist.pro/minsk/analytics/ofisy/arenda'],
      ['redevelopment.pro', '/minsk/analytics/torgovye/', 'https://malllist.pro/minsk/analytics/torgovye/arenda'],
    ];
    for (const [host, path, dest] of cases) {
      expect(analyticsRedirectUrl(host, path), `${host}${path}`).toBe(dest);
    }
  });

  it('живая страница на своём домене не редиректится', () => {
    expect(analyticsRedirectUrl('officelist.pro', '/minsk/analytics')).toBeNull();
    expect(analyticsRedirectUrl('officelist.pro', '/minsk/analytics/ofisy/arenda')).toBeNull();
    expect(analyticsRedirectUrl('officelist.pro', '/minsk/analytics/ofisy/prodazha')).toBeNull();
    expect(analyticsRedirectUrl('malllist.pro', '/minsk/analytics')).toBeNull();
    expect(analyticsRedirectUrl('malllist.pro', '/minsk/analytics/torgovye/arenda')).toBeNull();
    expect(analyticsRedirectUrl('malllist.pro', '/minsk/analytics/torgovye/prodazha')).toBeNull();
    expect(analyticsRedirectUrl('redevelopment.pro', '/minsk/analytics')).toBeNull();
    expect(analyticsRedirectUrl('redevelopment.pro', '/minsk/analytics/sklady/arenda')).toBeNull();
    expect(analyticsRedirectUrl('redevelopment.pro', '/minsk/analytics/metodika')).toBeNull();
    expect(analyticsRedirectUrl('redevelopment.pro', '/minsk/analytics/minsk-mir')).toBeNull();
    expect(analyticsRedirectUrl('redevelopment.pro', '/minsk/analytics/rajony')).toBeNull();
    expect(analyticsRedirectUrl('preview.vercel.app', '/minsk/analytics/ofisy/arenda')).toBeNull();
  });

  it('хаб на чужом домене остаётся своим входом, www снимается одним адресом', () => {
    expect(analyticsRedirectUrl('www.officelist.pro', '/minsk/analytics')).toBe('https://officelist.pro/minsk/analytics');
    expect(analyticsRedirectUrl('www.officelist.pro', '/minsk/analytics/')).toBe('https://officelist.pro/minsk/analytics');
    expect(analyticsRedirectUrl('www.malllist.pro', '/minsk/analytics/')).toBe('https://malllist.pro/minsk/analytics');
    expect(analyticsRedirectUrl('www.redevelopment.pro', '/minsk/analytics/')).toBe(
      'https://redevelopment.pro/minsk/analytics',
    );
  });

  it('списки страниц для sitemap совпадают с классификацией', () => {
    expect(exportedList('OFFICE_ANALYTICS_PAGES')).toEqual([
      '/minsk/analytics',
      '/minsk/analytics/ofisy/arenda',
      '/minsk/analytics/ofisy/prodazha',
    ]);
    expect(exportedList('MALL_ANALYTICS_PAGES')).toEqual([
      '/minsk/analytics',
      '/minsk/analytics/torgovye/arenda',
      '/minsk/analytics/torgovye/prodazha',
    ]);
    for (const path of exportedList('PLATFORM_ANALYTICS_PAGES')) {
      expect(analyticsCanonicalUrl(path, 'platform')).toBe(`https://redevelopment.pro${path}`);
    }
  });

  it('sitemap платформы не содержит переехавшие URL и хранит оставшиеся', () => {
    for (const path of ['/minsk/analytics/ofisy/arenda', '/minsk/analytics/ofisy/prodazha', '/minsk/analytics/torgovye/arenda', '/minsk/analytics/torgovye/prodazha']) {
      expect(SITEMAP).not.toContain(`https://redevelopment.pro${path}<`);
      expect(SITEMAP).not.toContain(`https://officelist.pro${path}<`);
      expect(SITEMAP).not.toContain(`https://malllist.pro${path}<`);
    }
    for (const path of exportedList('PLATFORM_ANALYTICS_PAGES')) {
      expect(SITEMAP).toContain(`<loc>https://redevelopment.pro${path}</loc>`);
    }
  });
});
