import type { LucideIcon } from 'lucide-react';
import {
  LayoutGrid,
  Building2,
  Receipt,
  Users,
  UsersRound,
  ClipboardList,
  Calculator,
  FileStack,
  MessageSquareText,
  Settings,
  ListChecks,
  TrendingUp,
  Landmark,
  Palette,
  Globe,
  ClipboardCheck,
  ShoppingCart,
  HardHat,
  BarChart3,
  Mail,
} from 'lucide-react';

// Единый список страниц админки — здесь и маршрут, и ключ доступа (см.
// data/accessProfiles.ts), и то, что рисуется в сайдбаре. Раньше эти же
// данные жили только в Sidebar.tsx как список для меню; вынесено сюда,
// когда понадобилось использовать тот же список ещё и для проверки
// доступа на уровне маршрутов (RequirePage) — держать один источник
// правды проще, чем синхронизировать два похожих списка вручную.
export type PageKey =
  | 'dashboard'
  | 'tasks'
  | 'transactions'
  | 'leads'
  | 'landings'
  | 'siteMetrics'
  | 'marketOffers'
  | 'contractors'
  | 'mailbox'
  | 'objects'
  | 'tz'
  | 'estimates'
  | 'purchases'
  | 'workContractors'
  | 'finModels'
  | 'financing'
  | 'designProjects'
  | 'documents'
  | 'meetingSummaries'
  | 'settings'
  | 'backlog';

export interface AdminPage {
  key: PageKey;
  to: string;
  label: string;
  icon: LucideIcon;
}

// Все существующие страницы админки (включая скрытые из меню — Дашборд,
// Предложить идею/Бэклог — им всё равно нужен ключ доступа на случай
// прямого перехода по ссылке).
export const ADMIN_PAGES: AdminPage[] = [
  { key: 'dashboard', to: '/admin/dashboard', label: 'Дашборд', icon: LayoutGrid },
  { key: 'tasks', to: '/admin/tasks', label: 'Задачи', icon: ListChecks },
  { key: 'objects', to: '/admin/objects', label: 'Объекты', icon: Building2 },
  { key: 'tz', to: '/admin/tz', label: 'Техзадания', icon: ClipboardList },
  { key: 'estimates', to: '/admin/estimates', label: 'Сметы', icon: Calculator },
  { key: 'finModels', to: '/admin/finmodels', label: 'Финмодели', icon: TrendingUp },
  { key: 'financing', to: '/admin/financing', label: 'Финансирование', icon: Landmark },
  { key: 'designProjects', to: '/admin/design-projects', label: 'Дизайн-проекты', icon: Palette },
  { key: 'leads', to: '/admin/leads', label: 'Лиды', icon: Users },
  { key: 'landings', to: '/admin/landings', label: 'Лендинги', icon: Globe },
  // "Показатели" — посещаемость сайта из Яндекс.Метрики (2026-09-10). Урл и
  // компонент (SiteMetrics/site-metrics) намеренно НЕ /admin/metrics —
  // тот путь уже занят другой, не связанной страницей ("Метрики" Альмиры/
  // Светланы, staff-активность, RequireSuperAdmin, не в меню — см. Metrics.tsx).
  { key: 'siteMetrics', to: '/admin/site-metrics', label: 'Показатели', icon: BarChart3 },
  { key: 'marketOffers', to: '/admin/market-offers', label: 'Аналитика рынка', icon: ClipboardCheck },
  // "Команда" (бывшие "Подрядчики") — отдельный пункт сразу после "Объекты",
  // владелец явно поправил после первой версии (2026-08-29): "это страница
  // Команда, она должна быть в меню после Объектов" — не сливать с
  // Закупками, несмотря на то что обе темы обсуждались в одном заходе.
  // Ключ 'contractors' сохранён как есть (не заводили новый), в профиле
  // Светланы именно он, и на нём же завязан бейдж дней рождения в Sidebar.tsx.
  { key: 'contractors', to: '/admin/contractors', label: 'Команда', icon: UsersRound },
  // "Почта" — общий ящик компании a@redevelopment.pro и записная книжка
  // адресов (владелец, 2026-09-16: "мне нужен общий блок с email-ящиком в
  // интерфейсе, ставь после блока Команда"). Именно после "Команды", не
  // внутри "Закупок": закупочная переписка привязана к карточкам поставщиков
  // и живёт там, а это обычный общий ящик на всю компанию.
  { key: 'mailbox', to: '/admin/mail', label: 'Почта', icon: Mail },
  // "Закупки" — отдельный пункт внутри группы "Стройка". Ключ 'purchases' и
  // адрес /admin/purchases — исторические (страница существовала под этим
  // именем до слияния 2026-08-29), не переименовывали ради лишнего дифа в
  // профилях доступа/RequirePage.
  // История названия: 2026-09-03 владелец убрал вкладку "Закупки" внутри
  // страницы ("они только путают... Поставщики - Ведомости материалов -
  // Письма") и пункт меню переименовали в "Поставщики" вслед за набором
  // вкладок. 2026-09-12 владелец вернул "Закупки" как название всего раздела
  // — вкладка "Поставщики" при этом осталась первой вкладкой внутри, то есть
  // раздел (закупки) и его первая вкладка (поставщики) теперь называются
  // по-разному намеренно.
  { key: 'purchases', to: '/admin/purchases', label: 'Закупки', icon: ShoppingCart },
  // "Подрядчики" — подрядчики с Авито и переписка с ними. Владелец,
  // 2026-09-14: "вынеси Подрядчики в отдельный пункт меню, тоже в стройку,
  // прямо под закупками. Мы будем работать над ним позже" — в тот же день
  // это успело побывать вкладкой внутри "Закупок" и уехать в прод.
  // Ключ 'workContractors', а не 'contractors': последний давно занят
  // страницей "Команда" (см. выше) и на нём завязан бейдж дней рождения.
  // Адрес /admin/work-contractors по той же причине — /admin/contractors
  // это "Команда".
  { key: 'workContractors', to: '/admin/work-contractors', label: 'Подрядчики', icon: HardHat },
  { key: 'transactions', to: '/admin/transactions', label: 'Транзакции', icon: Receipt },
  { key: 'documents', to: '/admin/documents', label: 'Документы', icon: FileStack },
  { key: 'meetingSummaries', to: '/admin/meeting-summaries', label: 'Саммери встреч', icon: MessageSquareText },
  { key: 'settings', to: '/admin/settings', label: 'Настройки', icon: Settings },
  { key: 'backlog', to: '/admin/backlog', label: 'Предложить идею', icon: ListChecks },
];

// Разделы, временно убранные из меню. Страницы, маршруты и данные на месте,
// прямая ссылка работает; вернуть раздел в меню — убрать ключ отсюда.
// «Дизайн-проекты» — владелец, 2026-09-29: «Скрой дизайн-проекты на время
// из админки».
const TEMPORARILY_HIDDEN_PAGE_KEYS: ReadonlySet<SidebarNavigationKey> = new Set<SidebarNavigationKey>(['designProjects']);

// Порядок и состав пунктов в основном меню сайдбара (без "Предложить
// идею" — у него свой пункт снизу, как и раньше).
export const VISIBLE_PAGE_KEYS: PageKey[] = ([
  'objects',
  'tasks',
  'mailbox',
  'contractors',
  'meetingSummaries',
  'tz',
  'estimates',
  'purchases',
  'workContractors',
  'finModels',
  'financing',
  'designProjects',
  'landings',
  'siteMetrics',
  'marketOffers',
  'leads',
  'transactions',
  'documents',
  'settings',
] satisfies PageKey[]).filter((key) => !TEMPORARILY_HIDDEN_PAGE_KEYS.has(key));

// Раскладка сайдбара поверх VISIBLE_PAGE_KEYS: обычно пункт меню = страница,
// но некоторые пункты хочется сгруппировать под общим подзаголовком (см.
// Sidebar.tsx) — например "Маркетинг" объединяет "Лендинги" и "Лиды", когда
// пунктов в этой теме набирается больше одного. Остальные пункты остаются
// плоским списком, как раньше.
// staffMetrics — специальный пункт /admin/metrics, который не входит в
// ADMIN_PAGES и не наследует обычный pages:'all': он виден только владельцу
// через isSuperAdminAllowed (см. Sidebar.tsx и RequireSuperAdmin в App.tsx).
// Сентинел позволяет поставить его внутрь HR, не ослабляя модель доступа.
// r4sDemo — тот же приём: демо следующего этапа (Vercel r4s-admin-demo),
// только у владельца, не в списке обычных страниц профиля.
export type SidebarNavigationKey = PageKey | 'staffMetrics' | 'r4sDemo';
export type SidebarEntry =
  | { type: 'page'; key: SidebarNavigationKey }
  | { type: 'group'; label: string; keys: SidebarNavigationKey[] };

const FULL_SIDEBAR_LAYOUT: SidebarEntry[] = [
  { type: 'page', key: 'objects' },
  { type: 'page', key: 'tasks' },
  { type: 'page', key: 'mailbox' },
  { type: 'group', label: 'Кадры', keys: ['contractors', 'staffMetrics', 'meetingSummaries'] },
  { type: 'group', label: 'Стройка', keys: ['tz', 'estimates', 'purchases', 'workContractors', 'designProjects'] },
  { type: 'group', label: 'Финансы', keys: ['finModels', 'financing', 'transactions', 'documents'] },
  { type: 'group', label: 'Маркетинг', keys: ['landings', 'siteMetrics', 'marketOffers', 'leads'] },
  { type: 'page', key: 'settings' },
  { type: 'page', key: 'r4sDemo' },
];

export const SIDEBAR_LAYOUT: SidebarEntry[] = FULL_SIDEBAR_LAYOUT.flatMap((entry): SidebarEntry[] => {
  if (entry.type === 'page') return TEMPORARILY_HIDDEN_PAGE_KEYS.has(entry.key) ? [] : [entry];
  const keys = entry.keys.filter((key) => !TEMPORARILY_HIDDEN_PAGE_KEYS.has(key));
  return keys.length > 0 ? [{ ...entry, keys }] : [];
});

export function findPage(key: PageKey): AdminPage {
  const page = ADMIN_PAGES.find((p) => p.key === key);
  if (!page) throw new Error(`Unknown page key: ${key}`);
  return page;
}
