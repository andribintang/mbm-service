import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from './api';
import type { AppData, User } from '../types';

const EMPTY: AppData = {
  spks: [], units: [], branches: [], cabangPnm: [], unitMekaar: [], users: [], notifications: [], serviceLogs: [],
  settings: { publicDashboardAutoRefreshInterval: 30 }, importMappings: [], checklistItems: [], unitRequests: [], version: -1,
};

type Toast = { id: number; type: 'success' | 'error' | 'info'; message: string };

interface Ctx {
  user: User | null;
  authReady: boolean;
  data: AppData;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  setUser: (u: User) => void;
  /** Super Admin: masuk sebagai pengguna lain. */
  impersonate: (uid: string) => Promise<boolean>;
  /** Kembali ke akun Super Admin dari sesi "Login sebagai". */
  stopImpersonate: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Jalankan aksi API + toast + refresh data. Mengembalikan hasil atau undefined bila gagal. */
  run: <T>(fn: () => Promise<T>, success?: string) => Promise<T | undefined>;
  toast: (message: string, type?: Toast['type']) => void;
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

const CACHE_KEY = 'mbm_cache_v2';

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<AppData>(() => {
    // Local-first: tampilkan cache terakhir seketika
    try {
      const c = localStorage.getItem(CACHE_KEY);
      return c ? { ...EMPTY, ...JSON.parse(c) } : EMPTY;
    } catch { return EMPTY; }
  });
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const versionRef = useRef<number>(-1);

  const toast = useCallback((message: string, type: Toast['type'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, type, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'error' ? 6000 : 3500);
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    setLoading(true);
    try {
      const d = await api<AppData>('/data');
      versionRef.current = d.version;
      setData(d);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* kuota penuh: abaikan */ }
    } catch { /* offline: tetap pakai cache */ } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setData(EMPTY);
    try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
  }, []);

  // Boot: validasi token
  useEffect(() => {
    const onLogout = () => logout();
    window.addEventListener('mbm:logout', onLogout);
    (async () => {
      if (getToken()) {
        try {
          const { user } = await api<{ user: User }>('/auth/me');
          setUser(user);
          refresh();
        } catch (e: any) {
          if (e?.status === 401 || e?.status === 403) logout();
        }
      }
      setAuthReady(true);
    })();
    return () => window.removeEventListener('mbm:logout', onLogout);
  }, [logout, refresh]);

  // Sinkronisasi real-time: cek versi data tiap 5 detik, muat ulang bila berubah
  useEffect(() => {
    if (!user) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        const { version } = await api<{ version: number }>('/version');
        if (version !== versionRef.current) refresh();
      } catch { /* offline */ }
    }, 5000);
    return () => clearInterval(t);
  }, [user, refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<{ token: string; user: User }>('/auth/login', { body: { email, password } });
    setToken(res.token);
    setUser(res.user);
    await refresh();
  }, [refresh]);

  // Ganti sesi (token + user) dan buang data/cache milik akun sebelumnya
  const switchSession = useCallback(async (res: { token: string; user: User }) => {
    setToken(res.token);
    setData(EMPTY);
    versionRef.current = -1;
    try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
    setUser(res.user);
    await refresh();
  }, [refresh]);

  const impersonate = useCallback(async (uid: string) => {
    try {
      const res = await api<{ token: string; user: User }>(`/auth/impersonate/${uid}`, { method: 'POST' });
      await switchSession(res);
      toast(`Anda sekarang masuk sebagai ${res.user.displayName}`, 'info');
      return true;
    } catch (e: any) {
      toast(e?.message || 'Gagal masuk sebagai pengguna', 'error');
      return false;
    }
  }, [switchSession, toast]);

  const stopImpersonate = useCallback(async () => {
    try {
      const res = await api<{ token: string; user: User }>('/auth/impersonate/stop', { method: 'POST' });
      await switchSession(res);
      toast('Kembali ke akun Super Admin');
    } catch (e: any) {
      // Sesi impersonasi kedaluwarsa / tidak sah: keluar total agar aman
      toast(e?.message || 'Sesi berakhir, silakan login ulang', 'error');
      logout();
    }
  }, [switchSession, toast, logout]);

  const run = useCallback(async <T,>(fn: () => Promise<T>, success?: string) => {
    try {
      const out = await fn();
      if (success) toast(success);
      refresh();
      return out;
    } catch (e: any) {
      toast(e?.message || 'Terjadi kesalahan', 'error');
      return undefined;
    }
  }, [refresh, toast]);

  const value = useMemo(
    () => ({ user, authReady, data, loading, login, logout, setUser, impersonate, stopImpersonate, refresh, run, toast }),
    [user, authReady, data, loading, login, logout, impersonate, stopImpersonate, refresh, run, toast],
  );

  return (
    <AppCtx.Provider value={value}>
      {children}
      <div className={`pointer-events-none fixed inset-x-0 ${user?.impersonatedBy ? "top-16" : "top-3"} z-[100] flex flex-col items-center gap-2 px-4`}>
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto max-w-md rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-lg ${
              t.type === 'error' ? 'bg-rose-600' : t.type === 'info' ? 'bg-slate-800' : 'bg-emerald-600'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}

export const isHORole = (u?: User | null) => !!u && ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN'].includes(u.role);
