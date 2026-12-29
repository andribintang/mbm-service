const TOKEN_KEY = 'mbm_token';

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setToken = (t: string | null) => {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
};

export class ApiError extends Error {
  constructor(message: string, public status: number, public body?: any) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* non json */ }
  if (!res.ok) {
    // Hanya bila token yang ditolak masih dipakai (bisa sudah diganti saat permintaan berjalan)
    if (res.status === 401 && token && token === getToken()) {
      setToken(null);
      window.dispatchEvent(new Event('mbm:logout'));
    }
    throw new ApiError(data?.error || `Gagal (${res.status})`, res.status, data);
  }
  return data as T;
}
