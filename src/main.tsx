import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import './index.css';
import { useSession } from './lib/session';
import { initTheme } from './lib/theme';
import { HERE } from './lib/utils';
import { start } from './model/store';
import { Agents } from './routes/Agents';
import { Auth } from './routes/Auth';
import { Authorize } from './routes/Authorize';
import { Home } from './routes/Home';
import { Join } from './routes/Join';
import { Forgot, Reset } from './routes/Password';
import { ProjectPage } from './routes/Project';

const Docs = lazy(() => import('./routes/Docs')), Landing = lazy(() => import('./routes/Landing'));

/** Everything but signing in and the docs needs an account. */
function SignedIn() {
  const { state } = useSession(), { pathname, search } = useLocation();
  return state === 'in' ? <Outlet /> : <Navigate to="/signin" replace state={{ from: pathname + search }} />;
}
/** Your projects, or what breadboard is if you're not signed in. */
const Front = () => (useSession().state === 'in' ? <Home /> : <Suspense><Landing /></Suspense>);
function Root() {
  const { state } = useSession();
  if (state === 'loading') return null;
  if (state === 'broken') {
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-3 bg-background px-6 text-center text-foreground">
        <h1 className="font-heading text-xl font-medium tracking-tight">Your projects can’t be reached</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{HERE ? 'breadboard’s server isn’t answering. Start it with pnpm dev in the breadboard folder, then try again.' : 'breadboard isn’t answering. Check your connection, then try again.'}</p>
        <Button variant="secondary" onClick={() => void start()}>Try again</Button>
      </main>
    );
  }
  return <Outlet />;
}

initTheme();
void start();
const router = createBrowserRouter([{ element: <Root />, children: [
  { path: '/', element: <Front /> },
  { path: '/welcome', element: <Suspense><Landing /></Suspense> },
  { path: '/signin', element: <Auth mode="signin" /> },
  { path: '/signup', element: <Auth mode="signup" /> },
  { path: '/forgot', element: <Forgot /> },
  { path: '/reset/:token', element: <Reset /> },
  { path: '/docs/:page?', element: <Suspense><Docs /></Suspense> },
  { element: <SignedIn />, children: [
    { path: '/agents', element: <Agents /> },
    { path: '/authorize', element: <Authorize /> },
    { path: '/join/:token', element: <Join /> },
    ...['/keys', '/connect'].map((path) => ({ path, element: <Navigate to="/agents" replace /> })),
    { path: '/p/:id/:file?', element: <ProjectPage /> },
  ] },
  { path: '*', element: <Navigate to="/" replace /> },
] }]);
createRoot(document.getElementById('root')!).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
