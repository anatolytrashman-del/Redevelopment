import { ExternalLink } from 'lucide-react';
import { PageHeader } from '../components/layout/PageHeader';
import { R4S_DEMO_TITLE, R4S_DEMO_URL } from '../data/r4sDemo';
import { glassCardClass, glassCardShadow } from '../lib/glass';
import { cn } from '../lib/cn';
import { buttonClasses } from '../components/ui/Button';

// Раздел не в data/pages.ts и не в обычных правах профиля: доступ только
// через RequireSuperAdmin (см. App.tsx), как у /admin/metrics. Степан и
// Светлана с pages:'all' этот пункт не видят. Демо встраивается iframe-ом
// с прод-алиаса (см. data/r4sDemo.ts); ссылка «в новой вкладке» — запасной
// путь, если встраивание в конкретном браузере не сработает.
export function R4sDemo() {
  return (
    <>
      <PageHeader
        title={R4S_DEMO_TITLE}
        action={
          <a
            href={R4S_DEMO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses('secondary', 'px-5 py-2.5')}
          >
            <ExternalLink className="h-4 w-4" />
            Открыть в новой вкладке
          </a>
        }
      />
      <p className="text-sm text-ink-muted">
        Следующий этап платформы. Демо открывается здесь, внутри админки.
      </p>
      <div
        className={cn('min-h-[70vh] flex-1 overflow-hidden p-0', glassCardClass)}
        style={glassCardShadow}
      >
        <iframe
          title="R4S — внутренняя панель (демо)"
          src={R4S_DEMO_URL}
          className="h-full min-h-[70vh] w-full border-0 bg-white"
          allow="clipboard-read; clipboard-write"
        />
      </div>
    </>
  );
}
