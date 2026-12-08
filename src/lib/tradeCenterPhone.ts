/**
 * Телефон для JSON-LD ShoppingCenter (SEO-пачка 2, 08.12.2026, п. 4).
 * Берётся из контактов карточки (developerInfo.phone): это те же номера, что
 * посетитель видит на странице. Поле свободное: несколько номеров, пометки
 * в скобках, «8 (017) …» и номера без кода страны. Здесь выбирается один
 * номер и приводится к виду «+375 17 309-81-81». Если подходящего номера нет,
 * возвращается null, и разметка остаётся без telephone.
 */

// Код, затем семь цифр абонента с любыми пробелами и дефисами между ними:
// +375 (17) 309-81-81, 8 (017) 370-65-55, (017) 351-40-67, +375 44 7 888 880.
const PHONE_RE = /(?:\+\s*375|8\s*\(?\s*0|\(\s*0)\s*\(?\s*(\d{2})\s*\)?[\s-]*(\d(?:[\s-]*\d){6})(?!\d)/gu;

// Пометки, по которым номер не про сам торговый центр.
const NOT_TC_NOTE = /факс|юрлицо|компания|предприятие|ктуп|строительств|бухгалтер/iu;

export function telephoneFromText(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.replace(/\s+/gu, ' ');
  const found: Array<{ index: number; end: number; phone: string }> = [];
  for (const m of text.matchAll(PHONE_RE)) {
    if (m.index === undefined) continue;
    const subscriber = m[2].replace(/\D/gu, '');
    found.push({
      index: m.index,
      end: m.index + m[0].length,
      phone: `+375 ${m[1]} ${subscriber.slice(0, 3)}-${subscriber.slice(3, 5)}-${subscriber.slice(5, 7)}`,
    });
  }
  if (found.length === 0) return null;
  // Пометка номера — текст до следующего номера: «(юрлицо, тел/факс); ».
  const noted = found.map((f, i) => ({
    phone: f.phone,
    note: text.slice(f.end, i + 1 < found.length ? found[i + 1].index : undefined),
  }));
  return (noted.find((c) => !NOT_TC_NOTE.test(c.note)) ?? noted[0]).phone;
}
