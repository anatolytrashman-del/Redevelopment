import { Link } from 'react-router-dom';
import { deployedSiteMode } from '../../lib/sites';

/**
 * Начало видимых хлебных крошек хабов каталога.
 * Платформа (redevelopment.pro): «Минск» (/minsk) / «Торговые центры|Бизнес-центры» (/minsk/tc|bc).
 * malllist.pro / officelist.pro (SEO-аудит 08.12.2026, P2/P3): главная каталога — «/»,
 * /minsk отдаёт редирект, поэтому уровень «Минск» убран, а корень каталога ведёт на «/».
 */
export function CatalogBreadcrumbLead({ catalog }: { catalog: 'tc' | 'bc' }) {
  const mode = deployedSiteMode();
  const onCatalogDomain = mode === 'malls' || mode === 'offices';
  const catalogPath = catalog === 'tc' ? '/minsk/tc' : '/minsk/bc';
  const label = catalog === 'tc' ? 'Торговые центры' : 'Бизнес-центры';
  return (
    <>
      {!onCatalogDomain && (
        <>
          <Link to="/minsk" className="hover:text-ink">
            Минск
          </Link>
          <span aria-hidden="true">/</span>
        </>
      )}
      <Link to={onCatalogDomain ? '/' : catalogPath} className="hover:text-ink">
        {label}
      </Link>
    </>
  );
}
