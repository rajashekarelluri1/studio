import { lazy, Suspense, useEffect } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { navigate, useRoute } from './lib/router';
import { ToastProvider } from './components/ui';
import { ThemeProvider } from './components/Theme';
import Landing from './pages/Landing';
import AuthPage from './pages/AuthPage';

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
  const { user, ready } = useAuth();
  const isPrivate = route.startsWith('/app') || route.startsWith('/photo') || route.startsWith('/video');

  useEffect(() => {
    if (ready && isPrivate && !user) navigate('/login?next=' + encodeURIComponent(route));
    if (ready && user && (route.startsWith('/login') || route.startsWith('/register'))) {
      const next = new URLSearchParams(route.split('?')[1] || '').get('next');
      navigate(next || '/app');
    }
  }, [ready, user, route, isPrivate]);

  if (!ready) return <Loading />;
  if (isPrivate && !user) return <Loading />;

  const [path] = route.split('?');
  const parts = path.split('/').filter(Boolean);

  let page;
  if (parts[0] === 'login' || parts[0] === 'register') page = <AuthPage mode={parts[0]} />;
  else if (parts[0] === 'app') page = <Dashboard section={parts[1] || 'home'} />;
  else if (parts[0] === 'photo' && parts[1]) page = <PhotoEditor key={parts[1]} projectId={parts[1]} />;
  else if (parts[0] === 'video' && parts[1]) page = <VideoEditor key={parts[1]} projectId={parts[1]} />;
  else page = <Landing />;

  return <Suspense fallback={<Loading />}>{page}</Suspense>;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <Routes />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
