import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useEffect } from 'react';
import { cn } from '../lib/cn';
import { glassCardClass, glassCardShadow } from '../lib/glass';
import { analyticsCanonicalUrl } from '../lib/analyticsMove';
import { setBreadcrumbJsonLd, setFaqJsonLd, setGenericPageMeta, setOrganizationJsonLd } from '../lib/pageMeta';

const OFFICE_INDEX = analyticsCanonicalUrl('/minsk/analytics', 'offices');
const MALL_INDEX = analyticsCanonicalUrl('/minsk/analytics', 'malls');
const PLATFORM_INDEX = analyticsCanonicalUrl('/minsk/analytics', 'platform');
const METODIKA = analyticsCanonicalUrl('/minsk/analytics/metodika');

const OFFICE_FAQ = [
  {
    question: 'Где посмотреть ставки аренды офисов в Минске?',
    answer:
      'На странице аренды офисов: медиана и коридор цен по городу, районам и бизнес-центрам. Рядом — отдельная страница цен продажи.',
  },
  {
    question: 'Чем эта аналитика отличается от аналитики каталога бизнес-центров?',
    answer:
      'Каталог считает только здания OfficeList: класс, метро, окупаемость. Здесь — городской рынок офисов целиком, категория «Офисы» на площадках объявлений, плюс более узкий срез по тем же зданиям.',
  },
  {
    question: 'Куда переехали склады, машиноместа и сравнение районов?',
    answer:
      'Они не относятся только к офисам и остаются на redevelopment.pro: склады, машиноместа, методика расчёта, сравнение районов и сводка по всем сегментам сразу.',
  },
  {
    question: 'Откуда берутся цифры?',
    answer:
      'Из активных объявлений Kufar, Realt.by, Domovita, Garantiruem.by и Pro-N.by. Это ставка предложения, не цена сделки. Как считаем медиану и когда скрываем тонкую выборку — на странице методики.',
  },
];

const MALL_FAQ = [
  {
    question: 'Где ставки аренды и цены продажи торговых помещений?',
    answer:
      'Две страницы: аренда и продажа. На каждой — медиана по Минску, районы и тип здания (торговый центр, жилой дом, отдельно стоящее здание).',
  },
  {
    question: 'Это аналитика конкретных торговых центров?',
    answer:
      'Нет. Срез идёт по объявлениям категории «Магазины, торговые помещения» по всему городу, без привязки к карточке ТЦ. Каталог зданий — отдельно, на главной MallList.',
  },
  {
    question: 'Куда переехали офисы, склады и машиноместа?',
    answer:
      'Офисы — на OfficeList. Склады, машиноместа, методика и сводка по всем сегментам остаются на redevelopment.pro: это не аналитика торговых помещений.',
  },
  {
    question: 'Откуда берутся цифры?',
    answer:
      'Из активных объявлений Kufar, Realt.by, Domovita, Garantiruem.by и Pro-N.by. Это ставка предложения, не цена сделки. Подробности расчёта — на странице методики.',
  },
];

function BrandLink({ brand, home }: { brand: 'Office' | 'Mall'; home: string }) {
  return (
    <Link to={home} className="text-lg font-extrabold tracking-wide text-ink">
      {brand}
      <span className="text-primary">List</span>
    </Link>
  );
}

/**
 * Вход в аналитику одного сегмента на профильном домене.
 * Сводка всех сегментов (склады, машиноместа, районы) остаётся на redevelopment.pro.
 */
export function SegmentAnalyticsIndex({ segment }: { segment: 'offices' | 'malls' }) {
  const offices = segment === 'offices';
  const url = offices ? OFFICE_INDEX : MALL_INDEX;
  const title = offices ? 'Аналитика рынка офисов Минска — OfficeList' : 'Аналитика торговых помещений Минска — MallList';
  const description = offices
    ? 'Ставки аренды и цены продажи офисов в Минске: городской срез по объявлениям и разбор по бизнес-центрам.'
    : 'Ставки аренды и цены продажи торговых помещений и ПСН в Минске по районам и типу здания.';
  const h1 = offices ? 'Аналитика рынка офисов Минска' : 'Аналитика торговых помещений Минска';
  const faq = offices ? OFFICE_FAQ : MALL_FAQ;

  useEffect(() => {
    setGenericPageMeta({ title, description, url, ogType: 'article' });
    setOrganizationJsonLd(false);
    setBreadcrumbJsonLd(
      offices
        ? [
            { name: 'Бизнес-центры Минска', url: 'https://officelist.pro/' },
            { name: 'Аналитика офисов' },
          ]
        : [
            { name: 'Торговые центры Минска', url: 'https://malllist.pro/' },
            { name: 'Аналитика торговых помещений' },
          ],
    );
    setFaqJsonLd(faq);
  }, [description, faq, offices, title, url]);

  return (
    <div className="min-h-svh bg-bg">
      <div className="border-b border-border py-5">
        <div className="mx-auto flex max-w-5xl items-center justify-center px-4 sm:px-8">
          <BrandLink brand={offices ? 'Office' : 'Mall'} home="/" />
        </div>
      </div>

      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-10 sm:px-8">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{h1}</h1>
          <p className="max-w-2xl text-ink-muted">{description} Обновляется раз в месяц.</p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {offices ? (
            <>
              <IndexCard to="/minsk/analytics/ofisy/arenda" title="Аренда офисов" text="Ставки по городу, районам и бизнес-центрам" />
              <IndexCard to="/minsk/analytics/ofisy/prodazha" title="Продажа офисов" text="Цены за м² по городу, районам и бизнес-центрам" />
              <IndexCard to="/minsk/bc/analytics" title="Аналитика каталога БЦ" text="Класс, метро, окупаемость по зданиям OfficeList" />
            </>
          ) : (
            <>
              <IndexCard to="/minsk/analytics/torgovye/arenda" title="Аренда торговых помещений" text="Ставки по районам и типу здания" />
              <IndexCard to="/minsk/analytics/torgovye/prodazha" title="Продажа торговых помещений" text="Цены за м² по районам и типу здания" />
              <IndexCard to="/" title="Каталог торговых центров" text="Карточки ТЦ Минска, рейтинги и подборки" />
            </>
          )}
          <a
            href={PLATFORM_INDEX}
            className={cn('flex items-center justify-between gap-2 p-4 transition-colors hover:border-primary/40', glassCardClass)}
            style={glassCardShadow}
          >
            <span className="flex flex-col gap-0.5">
              <span className="font-medium text-ink">Все сегменты рынка</span>
              <span className="text-xs text-ink-muted">Склады, машиноместа и сводка на redevelopment.pro</span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-ink-faint" />
          </a>
        </div>

        <section className={cn('flex flex-col gap-4 p-6', glassCardClass)} style={glassCardShadow}>
          <h2 className="text-lg font-bold text-ink">Частые вопросы</h2>
          <div className="flex flex-col divide-y divide-border">
            {faq.map((item) => (
              <div key={item.question} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold text-ink">{item.question}</p>
                <p className="text-sm leading-relaxed text-ink-muted">{item.answer}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2 text-sm text-ink-muted">
          <h2 className="text-lg font-bold text-ink">Источники</h2>
          <p>
            Цифры на страницах этого раздела — медиана активных объявлений Kufar (re.kufar.by), Realt.by, Domovita
            (domovita.by), Garantiruem (garantiruem.by) и Pro-N.by. Это ставка предложения, не зарегистрированная сделка.
            Как устроена выборка, дедупликация и порог достаточности — на{' '}
            <a href={METODIKA} className="text-primary-hover hover:underline">
              странице методики
            </a>
            . Склады, машиноместа и сравнение районов по нескольким сегментам сразу в этот раздел не входят.
          </p>
        </section>
      </main>
    </div>
  );
}

function IndexCard({ to, title, text }: { to: string; title: string; text: string }) {
  return (
    <Link
      to={to}
      className={cn('flex items-center justify-between gap-2 p-4 transition-colors hover:border-primary/40', glassCardClass)}
      style={glassCardShadow}
    >
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-ink">{title}</span>
        <span className="text-xs text-ink-muted">{text}</span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-ink-faint" />
    </Link>
  );
}
