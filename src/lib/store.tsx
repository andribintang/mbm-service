import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from './api';
import { applyDelta, type DataDelta } from './delta';
import { clearCache, readCache, writeCache } from './cache';
import type { AppData, Unit, User } from '../types';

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

/** Jeda cek perubahan. Mekanik lebih jarang agar hemat kuota & baterai; aksinya sendiri tetap langsung tampil. */
const POLL_MS = 5_000;
const POLL_MECHANIC_MS = 15_000;
/** Cache perangkat ditulis paling sering sekali per jeda ini (menyalin data besar terasa di layar). */
const CACHE_EVERY_MS = 60_000;

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<AppData>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  /** Data persis seperti snapshot server terakhir (dasar untuk perubahan berikutnya). */
  const synced = useRef<{ data: AppData; snap: string }>({ data: EMPTY, snap: '' });
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const toast = useCallback((message: string, type: Toast['type'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, type, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'error' ? 6000 : 3500);
  }, []);

  // ---- Cache perangkat ----
  const cacheTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cachedSnap = useRef('');
  const saveCache = useCallback(() => {
    if (cacheTimer.current) { clearTimeout(cacheTimer.current); cacheTimer.current = null; }
    const { data: d, snap } = synced.current;
    if (!userRef.current || !getToken() || !snap || snap === cachedSnap.current) return;
    cachedSnap.current = snap;
    writeCache({ user: userRef.current, snap, data: d });
  }, []);
  const resetData = useCallback(() => {
    if (cacheTimer.current) { clearTimeout(cacheTimer.current); cacheTimer.current = null; }
    synced.current = { data: EMPTY, snap: '' };
    cachedSnap.current = '';
    setData(EMPTY);
    clearCache();
  }, []);

  // ---- Sinkronisasi ----
  const pull = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const base = synced.current.snap;
      let d = await api<(AppData & { snap: string }) | DataDelta>(`/data${base ? `?base=${base}` : ''}`);
      if (getToken() !== token) return; // sesi sudah berganti: jangan tampilkan data akun sebelumnya
      if ('delta' in d && d.base !== synced.current.snap) {
        d = await api<AppData & { snap: string }>('/data');
        if (getToken() !== token) return;
      }
      if ('delta' in d) {
        synced.current = { data: applyDelta(synced.current.data, d), snap: d.snap };
      } else {
        const { snap, ...full } = d;
        synced.current = { data: { ...EMPTY, ...full }, snap };
      }
      setData(synced.current.data);
      setLoading(false); // satu render dengan setData; halaman besar tidak digambar dua kali
      cacheTimer.current ??= setTimeout(saveCache, cachedSnap.current ? CACHE_EVERY_MS : 1_000);
    } catch { /* offline: tetap pakai data terakhir */ }
  }, [saveCache]);

  // Satu permintaan dalam satu waktu; permintaan yang datang di tengah jalan digabung menjadi satu putaran berikutnya
  const running = useRef<Promise<void> | null>(null);
  const queued = useRef<Promise<void> | null>(null);
  const sync = useCallback((): Promise<void> => {
    const start = () => (running.current = pull().finally(() => { running.current = null; }));
    if (!running.current) return start();
    return (queued.current ??= running.current.then(() => { queued.current = null; return start(); }));
  }, [pull]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try { await sync(); } finally { setLoading(false); }
  }, [sync]);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    resetData();
  }, [resetData]);

  // Boot: validasi token
  useEffect(() => {
    const onLogout = () => logout();
    window.addEventListener('mbm:logout', onLogout);
    try { localStorage.removeItem('mbm_cache_v2'); } catch { /* cache versi lama */ }
    (async () => {
      const token = getToken();
      if (token) {
        // Buka langsung dari salinan di perangkat; sesi & data diperiksa ke server di belakang layar
        const c = await readCache();
        const cached = !!c?.user && !!c.snap && getToken() === token;
        if (cached) {
          synced.current = { data: { ...EMPTY, ...c!.data }, snap: c!.snap };
          cachedSnap.current = c!.snap;
          setData(synced.current.data);
          setUser(c!.user);
          setAuthReady(true);
        }
        // Tidak menunggu /auth/me: server memeriksa token di kedua permintaan. Bila role / cabang berubah,
        // snapshot lama tidak dikenal di cakupan baru sehingga server mengirim data penuh.
        refresh();
        try {
          const { user } = await api<{ user: User }>('/auth/me');
          if (getToken() === token) {
            setUser(user);
            cacheTimer.current ??= setTimeout(saveCache, 1_000);
          }
        } catch (e: any) {
          if ((e?.status === 401 || e?.status === 403) && getToken() === token) logout();
        }
      }
      setAuthReady(true);
    })();
    return () => window.removeEventListener('mbm:logout', onLogout);
  }, [logout, refresh, saveCache]);

  // Sinkronisasi real-time: cek versi data berkala, ambil perubahannya bila ada.
  // Berhenti saat aplikasi tidak terlihat, dan langsung cek begitu dibuka kembali / sinyal kembali.
  const uid = user?.uid;
  const mechanic = user?.role === 'MEKANIK';
  useEffect(() => {
    if (!uid) return;
    let busy = false;
    const check = async () => {
      if (document.hidden || busy || running.current) return;
      busy = true;
      try {
        const { version } = await api<{ version: number }>('/version');
        if (version !== synced.current.data.version) await sync();
      } catch { /* offline */ } finally { busy = false; }
    };
    const onVisible = () => { if (document.hidden) saveCache(); else check(); };
    const t = setInterval(check, mechanic ? POLL_MECHANIC_MS : POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', check);
    };
  }, [uid, mechanic, sync, saveCache]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<{ token: string; user: User }>('/auth/login', { body: { email, password } });
    setToken(res.token);
    setUser(res.user);
    await refresh();
  }, [refresh]);

  // Ganti sesi (token + user) dan buang data/cache milik akun sebelumnya
  const switchSession = useCallback(async (res: { token: string; user: User }) => {
    setToken(res.token);
    resetData();
    setUser(res.user);
    await refresh();
  }, [refresh, resetData]);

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
      // Unit yang baru diubah langsung tampil, tanpa menunggu sinkronisasi (hanya tampilan, bukan data dasar)
      const unit = (out as { unit?: Unit } | null)?.unit;
      if (unit?.id) setData((d) => ({ ...d, units: d.units.map((u) => (u.id === unit.id ? unit : u)) }));
      sync();
      return out;
    } catch (e: any) {
      toast(e?.message || 'Terjadi kesalahan', 'error');
      return undefined;
    }
  }, [sync, toast]);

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
