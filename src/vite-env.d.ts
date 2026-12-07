/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_MATRESHKA_SUPABASE_URL?: string;
  readonly VITE_MATRESHKA_SUPABASE_ANON_KEY?: string;
  /** platform | offices | malls — какой сайт отдаёт этот деплой */
  readonly VITE_PUBLIC_SITE?: string;
  /** адрес приёма Sentry своего проекта; пусто — Sentry не запускается */
  readonly VITE_SENTRY_DSN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// ISO-время сборки, подставляется через define в vite.config.ts.
declare const __BUILD_TIME__: string;
/** platform | offices | malls — vite.config.ts define из VITE_PUBLIC_SITE */
declare const __DEPLOYED_SITE_MODE__: string;
/** '' | 'production' | 'preview' | 'development' — vite.config.ts define из VERCEL_ENV (для превью-override клиента) */
declare const __VERCEL_ENV__: string;

/** коммит сборки (VERCEL_GIT_COMMIT_SHA) — release в Sentry; vite.config.ts define */
declare const __SENTRY_RELEASE__: string | undefined;

declare module '*.html?raw' {
  const content: string;
  export default content;
}
