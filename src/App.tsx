import { useEffect, useState } from 'react';
import { useApp } from './lib/store';
import LoginScreen from './components/LoginScreen';
import PublicDashboard from './components/PublicDashboard';
import AdminApp from './components/admin/AdminApp';
import MechanicApp from './components/mechanic/MechanicApp';

const isPublicRoute = () => {
  const p = new URLSearchParams(window.location.search);
  return window.location.pathname.startsWith('/dashboard/public') || p.get('page') === 'public-dashboard' || p.get('mode') === 'public';
};

export default function App() {
  const { user, authReady } = useApp();
  const [publicMode, setPublicMode] = useState(isPublicRoute());

  useEffect(() => {
    const h = () => setPublicMode(isPublicRoute());
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);

  const go = (path: string) => {
    window.history.pushState({}, '', path);
    setPublicMode(isPublicRoute());
  };

  if (publicMode) return <PublicDashboard onExit={() => go('/')} />;
  if (!authReady) return <div className="flex h-full items-center justify-center text-slate-400">Memuat…</div>;
  if (!user) return <LoginScreen onOpenPublic={() => go('/dashboard/public')} />;
  if (user.role === 'MEKANIK') return <MechanicApp />;
  return <AdminApp onOpenPublic={() => go('/dashboard/public')} />;
}
