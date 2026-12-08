import { describe, expect, it } from 'vitest';
import { telephoneFromText } from './tradeCenterPhone';

describe('telephoneFromText', () => {
  it('приводит номер к единому виду', () => {
    expect(telephoneFromText('+375 (17) 309-81-81')).toBe('+375 17 309-81-81');
    expect(telephoneFromText('+375 44 500 88 00')).toBe('+375 44 500-88-00');
    expect(telephoneFromText('+375 (29) 32-32-914')).toBe('+375 29 323-29-14');
    expect(telephoneFromText('+375 44 7 888 880')).toBe('+375 44 788-88-80');
  });

  it('понимает «8 (017) …» и «(017) …»', () => {
    expect(telephoneFromText('8 (017) 370-65-55; 8 (017) 370-75-55')).toBe('+375 17 370-65-55');
    expect(telephoneFromText('(017) 393 07 84')).toBe('+375 17 393-07-84');
    expect(telephoneFromText('(017) 351-40-67; +375 (44) 580-00-94')).toBe('+375 17 351-40-67');
  });

  it('берёт первый номер, если их несколько', () => {
    expect(telephoneFromText('+375 17 270-40-00, +375 29 698-69-29')).toBe('+375 17 270-40-00');
  });

  it('пропускает юрлицо и факс, берёт номер самого ТЦ', () => {
    expect(telephoneFromText('+375 17 207-50-45 (юрлицо, тел/факс); +375 17 301-63-32 (инфоцентр ТЦ)')).toBe('+375 17 301-63-32');
    expect(telephoneFromText('+375 17 352-66-08 (КТУП); торговый центр: +375 17 392-20-00, +375 17 399-21-00')).toBe(
      '+375 17 392-20-00',
    );
  });

  it('если все номера с пометкой «не ТЦ», берёт первый', () => {
    expect(telephoneFromText('+375 17 259-60-65 (тел./факс)')).toBe('+375 17 259-60-65');
  });

  it('пропускает короткие и чужие номера', () => {
    expect(telephoneFromText('7675; +375 17 269-32-79')).toBe('+375 17 269-32-79');
    expect(telephoneFromText('7675')).toBeNull();
    expect(telephoneFromText('')).toBeNull();
    expect(telephoneFromText(null)).toBeNull();
    expect(telephoneFromText(undefined)).toBeNull();
    expect(telephoneFromText('+7 495 123-45-67')).toBeNull();
  });
});
