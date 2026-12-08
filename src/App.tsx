import { lazy, Suspense, useEffect, useState } from 'react';
import { useApp } from './lib/store';
import LoginScreen from './components/LoginScreen';
import ImpersonationBanner from './components/ImpersonationBanner';

// Dipisah per peran: mekanik tidak perlu mengunduh kode halaman admin, dan sebaliknya
const PublicDashboard = lazy(() => import('./components/PublicDashboard'));
const AdminApp = lazy(() => import('./components/admin/AdminApp'));
const MechanicApp = lazy(() => import('./components/mechanic/MechanicApp'));
const InstallPage = lazy(() => import('./components/InstallApp'));

const Splash = () => (
  <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-400">
    <div className="flex h-12 w-12 animate-pulse items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-xs font-black text-white">MBM</div>
    <span className="text-sm">Memuat…</span>
  </div>
);

const isPublicRoute = () => {
  const p = new URLSearchParams(window.location.search);
  return window.location.pathname.startsWith('/dashboard/public') || p.get('page') === 'public-dashboard' || p.get('mode') === 'public';
};

// Link yang dibagikan ke mekanik: https://<domain>/install
const isInstallRoute = () => window.location.pathname.replace(/\/+$/, '') === '/install';

export default function App() {
  const { user, authReady } = useApp();
  const [publicMode, setPublicMode] = useState(isPublicRoute());
  const [installMode, setInstallMode] = useState(isInstallRoute());

  useEffect(() => {
    const h = () => { setPublicMode(isPublicRoute()); setInstallMode(isInstallRoute()); };
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);

  const go = (path: string) => {
    window.history.pushState({}, '', path);
    setPublicMode(isPublicRoute());
    setInstallMode(isInstallRoute());
  };

  // Dashboard publik selalu dibuka di tab baru agar aplikasi tetap terbuka
  const openPublic = () => window.open('/dashboard/public', '_blank', 'noopener');

  if (installMode) return <Suspense fallback={<Splash />}><InstallPage onLogin={() => go('/')} /></Suspense>;
  if (publicMode) return <Suspense fallback={<Splash />}><PublicDashboard onExit={() => go('/')} /></Suspense>;
  if (!authReady) return <Splash />;
  if (!user) return <LoginScreen onOpenPublic={openPublic} />;
  const app = (
    <Suspense fallback={<Splash />}>
      {user.role === 'MEKANIK' ? <MechanicApp /> : <AdminApp onOpenPublic={openPublic} />}
    </Suspense>
  );
  if (!user.impersonatedBy) return app;
  // key: paksa tampilan dimuat ulang bersih saat berganti akun
  return (
    <div className="flex h-full flex-col">
      <ImpersonationBanner />
      <div key={user.uid} className="min-h-0 flex-1 overflow-auto">{app}</div>
    </div>
  );
}
