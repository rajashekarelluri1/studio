import { lazy, Suspense, useEffect } from 'react';
import { LocalWorkspaceProvider, useLocalWorkspace } from './lib/localWorkspace';
import { navigate, useRoute } from './lib/router';
import { ToastProvider } from './components/ui';
import { ThemeProvider } from './components/Theme';
import Landing from './pages/Landing';

// Editors and dashboard are code-split so the landing page loads fast.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const PhotoEditor = lazy(() => import('./photo/PhotoEditor'));
const VideoEditor = lazy(() => import('./video/VideoEditor'));

function Loading() {
  return (
    <div className="grid h-full place-items-center bg-ink-950">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-400 border-t-transparent" aria-label="Loading" />
    </div>
  );
}

function Routes() {
  const route = useRoute();
  const { ready, error } = useLocalWorkspace();
  const [path] = route.split('?');
  const parts = path.split('/').filter(Boolean);

  useEffect(() => {
    if (ready && (parts[0] === 'login' || parts[0] === 'register')) navigate('/app');
  }, [ready, path]);

  if (error) return <div className="grid h-full place-items-center p-6 text-center text-red-300">Could not prepare this browser’s local workspace: {error}</div>;
  if (!ready) return <Loading />;
  if (parts[0] === 'login' || parts[0] === 'register') return <Loading />;

  let page;
  if (parts[0] === 'app') page = <Dashboard section={parts[1] || 'home'} />;
  else if (parts[0] === 'photo' && parts[1]) page = <PhotoEditor key={parts[1]} projectId={parts[1]} />;
  else if (parts[0] === 'video' && parts[1]) page = <VideoEditor key={parts[1]} projectId={parts[1]} />;
  else page = <Landing />;

  return <Suspense fallback={<Loading />}>{page}</Suspense>;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <LocalWorkspaceProvider>
          <Routes />
        </LocalWorkspaceProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
