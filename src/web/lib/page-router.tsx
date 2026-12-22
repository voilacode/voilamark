/**
 * FBCA page router: every features/{feature}/pages/**.tsx file is a route.
 *   features/main/pages/index.tsx      → /
 *   features/main/pages/login.tsx      → /login
 *   features/{feature}/pages/index.tsx → /{feature}
 *   features/{feature}/pages/[id].tsx  → /{feature}/:id
 * Pages are lazy-loaded so heavy modules (the Konva editor) load only where used.
 */
import { lazy, Suspense, useEffect, useMemo, type ComponentType } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import { NotFound } from '../shared/layout/NotFound';
import { PageSkeleton } from '../shared/ui/skeleton';

const pageFiles = import.meta.glob<{ default: ComponentType }>('../features/*/pages/**/*.tsx');

const toSegment = (s: string) => (s.startsWith('[...') ? '*' : s.startsWith('[') ? ':' + s.slice(1, -1) : s.toLowerCase());

function buildRoutes() {
  const routes = Object.entries(pageFiles).flatMap(([file, loader]) => {
    const m = file.match(/\.\.\/features\/([^/]+)\/pages\/(.+)\.tsx$/);
    if (!m) return [];
    const [, feature, nested] = m;
    if (nested.split('/').some((s) => s.startsWith('_'))) return []; // _private files are not routes
    const segs = nested.split('/').filter((s) => s !== 'index').map(toSegment);
    const path = feature === 'main' ? '/' + segs.join('/') : '/' + [feature, ...segs].join('/');
    return [{ path, Component: lazy(loader) }];
  });
  return routes.sort((a, b) => (a.path === '/' ? 1 : b.path === '/' ? -1 : b.path.length - a.path.length));
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

export function PageRouter() {
  const routes = useMemo(buildRoutes, []);
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          {routes.map(({ path, Component }) => <Route key={path} path={path} element={<Component />} />)}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}
