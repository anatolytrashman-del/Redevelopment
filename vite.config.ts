import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// Sentry (org redevelopment, de.sentry.io): карты исходников грузятся только при SENTRY_AUTH_TOKEN (настройка Vercel-проекта) и
// только для каталогов с проектом в Sentry: malls → malllist, offices → officelist. Без токена сборка как раньше: ни плагина,
// ни карт, ни сетевых запросов. После сборки все *.map удаляются из dist, даже если загрузка не удалась.
const SENTRY_PROJECTS: Record<string, string> = { malls: 'malllist', offices: 'officelist' }
const siteMode = process.env.VITE_PUBLIC_SITE || process.env.PUBLIC_SITE || 'platform'
const sentryToken = process.env.SENTRY_AUTH_TOKEN?.trim()
const sentryProject = SENTRY_PROJECTS[siteMode]
const sentryMaps = Boolean(sentryToken && sentryProject)
const release = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12)

function removeSourceMaps() {
  let outDir = 'dist'
  return {
    name: 'remove-source-maps',
    configResolved: (config: { build: { outDir: string } }) => { outDir = config.build.outDir },
    closeBundle() {
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const path = join(dir, entry.name)
          if (entry.isDirectory()) walk(path)
          else if (entry.name.endsWith('.map')) rmSync(path)
        }
      }
      try { walk(outDir) } catch { /* нет папки сборки */ }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(sentryMaps
      ? [sentryVitePlugin({
          org: 'redevelopment',
          project: sentryProject,
          url: 'https://de.sentry.io',
          authToken: sentryToken,
          release: { name: release },
          sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.map'] },
          telemetry: false,
          errorHandler: (error) => console.warn('Sentry: карты исходников не загружены:', error.message),
        }), removeSourceMaps()]
      : []),
  ],
  build: { sourcemap: sentryMaps ? 'hidden' : false },
  define: {
    // Момент сборки — для карточки агента «Claude Code» в «Команде»
    // (последняя задача = «Релиз на прод», см. data/aiAgents.ts). На Vercel
    // сборка идёт ровно при публикации, так что это и есть время релиза.
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    // Режим отдельного Vercel-проекта: malls | offices | platform
    // (env VITE_PUBLIC_SITE). Не import.meta — middleware тоже импортирует sites.ts.
    __DEPLOYED_SITE_MODE__: JSON.stringify(process.env.VITE_PUBLIC_SITE || process.env.PUBLIC_SITE || 'platform'),
    __VERCEL_ENV__: JSON.stringify(process.env.VERCEL_ENV ?? ''),
    // Коммит сборки — release в Sentry (src/lib/sentry.ts).
    __SENTRY_RELEASE__: JSON.stringify(release),
  },
})
