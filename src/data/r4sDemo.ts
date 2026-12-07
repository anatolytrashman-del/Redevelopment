// Прод-адрес Vercel-проекта r4s-admin-demo (команда trashman).
// Проверено 07.12.2026: этот алиас открывается без Vercel Authentication
// и без X-Frame-Options / CSP frame-ancestors, поэтому раздел админки
// встраивает его iframe-ом. Соседние алиасы (r4s-admin-demo-trashman.vercel.app,
// r4s-admin-demo-git-main-trashman.vercel.app и уникальные dpl-хосты)
// закрыты SSO (ssoProtection: all_except_custom_domains) и отдают
// X-Frame-Options: DENY — их не используем. Защиту проекта не снимали,
// share-ссылки не создавали.
export const R4S_DEMO_URL = 'https://r4s-admin-demo.vercel.app';
export const R4S_DEMO_PATH = '/admin/r4s-demo';
export const R4S_DEMO_TITLE = 'Демо R4S';
