import { describe, expect, it } from 'vitest';
import { rewriteAnalyticsLinks } from './finalize-seo.mjs';

describe('rewriteAnalyticsLinks', () => {
  it('на officelist оставляет офисы и свой хаб, торговые и склады уводит абсолютно', () => {
    const html = [
      '<a href="/minsk/analytics">хаб</a>',
      '<a href="/minsk/analytics/ofisy/arenda">аренда</a>',
      '<a href="/minsk/analytics/ofisy">голое</a>',
      '<a href="/minsk/analytics/torgovye/prodazha">торговля</a>',
      '<a href="/minsk/analytics/sklady/arenda">склады</a>',
      '<a href="/minsk/analytics/metodika">методика</a>',
      '<a href="https://redevelopment.pro/minsk/analytics">старый хаб</a>',
      '<a href="https://officelist.pro/minsk/analytics/ofisy/prodazha">уже свой</a>',
    ].join('');
    const out = rewriteAnalyticsLinks(html, 'offices');
    expect(out).toContain('href="/minsk/analytics">хаб');
    expect(out).toContain('href="/minsk/analytics">старый хаб');
    expect(out.match(/href="\/minsk\/analytics\/ofisy\/arenda"/g)).toHaveLength(3);
    expect(out).toContain('href="https://malllist.pro/minsk/analytics/torgovye/prodazha"');
    expect(out).toContain('href="/minsk/analytics/ofisy/arenda"');
    expect(out).toContain('href="/minsk/analytics/metodika"');
    expect(out).toContain('href="/minsk/analytics/ofisy/prodazha"');
  });

  it('на malllist оставляет торговые и свой хаб, офисы уводит на officelist', () => {
    const html = [
      '<a href="/minsk/analytics/torgovye/arenda">аренда</a>',
      '<a href="/minsk/analytics/ofisy/arenda">офисы</a>',
      '<a href="/minsk/analytics/rajony">районы</a>',
      '<a href="/minsk/bc/analytics">каталог</a>',
    ].join('');
    const out = rewriteAnalyticsLinks(html, 'malls');
    expect(out).toContain('href="/minsk/analytics/torgovye/arenda"');
    expect(out).toContain('href="https://officelist.pro/minsk/analytics/ofisy/arenda"');
    expect(out).toContain('href="https://officelist.pro/minsk/analytics/ofisy/arenda"');
    expect(out).toContain('href="/minsk/bc/analytics"');
  });

  it('canonical абсолютный, ссылки на redevelopment.pro уходят на конечный адрес', () => {
    const office = [
      '<link rel="canonical" href="https://officelist.pro/minsk/analytics/ofisy/arenda">',
      '<link rel="canonical" href="/minsk/analytics/ofisy/prodazha">',
      '<a href="https://redevelopment.pro/minsk/analytics/metodika">методика</a>',
      '<a href="https://redevelopment.pro/minsk/analytics/rajony">районы</a>',
      '<a href="https://redevelopment.pro/minsk/analytics/sklady/arenda">склады</a>',
      '<a href="https://redevelopment.pro/minsk/analytics/sklady/prodazha">склады продажа</a>',
    ].join('');
    const out = rewriteAnalyticsLinks(office, 'offices');
    expect(out).toContain('href="https://officelist.pro/minsk/analytics/ofisy/arenda"');
    expect(out).toContain('<link rel="canonical" href="https://officelist.pro/minsk/analytics/ofisy/prodazha">');
    expect(out).not.toContain('redevelopment.pro');
    expect(out).toContain('href="/minsk/analytics/metodika"');
    expect(out).toContain('href="/minsk/analytics/ofisy/arenda"');
    expect(out).toContain('href="/minsk/analytics/ofisy/prodazha"');

    const mall = [
      '<link rel="canonical" href="/minsk/analytics/torgovye/arenda">',
      '<a href="https://redevelopment.pro/minsk/analytics/metodika">методика</a>',
    ].join('');
    const mallOut = rewriteAnalyticsLinks(mall, 'malls');
    expect(mallOut).toContain('<link rel="canonical" href="https://malllist.pro/minsk/analytics/torgovye/arenda">');
    expect(mallOut).toContain('href="https://officelist.pro/minsk/analytics/metodika"');
    expect(mallOut).not.toContain('redevelopment.pro');
  });

  it('на платформе ссылки не переписывает', () => {
    const html = '<a href="/minsk/analytics/ofisy/arenda">офисы</a>';
    expect(rewriteAnalyticsLinks(html, 'platform')).toBe(html);
  });
});
