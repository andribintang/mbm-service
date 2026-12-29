import { InstallAppButton } from './InstallApp';
import { useEffect, useState } from 'react';
import { MonitorPlay, LogIn, UserPlus } from 'lucide-react';
import { useApp } from '../lib/store';
import { api } from '../lib/api';
import { Field, Tabs } from './ui';
import type { CompanySettings } from '../types';

export default function LoginScreen({ onOpenPublic }: { onOpenPublic: () => void }) {
  const { login, toast } = useApp();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [branches, setBranches] = useState<{ id: string; branchName: string }[]>([]);
  const [reg, setReg] = useState({ displayName: '', email: '', phone: '', password: '', role: 'MEKANIK', branchId: '' });

  useEffect(() => {
    api<CompanySettings>('/settings').then(setSettings).catch(() => {});
    api('/branches/public').then(setBranches).catch(() => {});
  }, []);

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await login(email, password); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const doRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await api<{ message: string }>('/auth/register', { body: reg });
      toast(r.message);
      setTab('login'); setEmail(reg.email);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-ink-900 p-4">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-brand-700/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-brand-900/50 blur-3xl" />
      <div className="relative grid w-full max-w-5xl items-center gap-10 lg:grid-cols-2">
        <div className="hidden text-white lg:block">
          {settings?.logoUrl ? <img src={settings.logoUrl} alt="logo" className="mb-6 h-14 object-contain" /> :
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-lg font-black shadow-xl shadow-brand-900/40">MBM</div>}
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">Servis armada Mekaar,<br /><span className="bg-gradient-to-r from-brand-400 to-amber-300 bg-clip-text text-transparent">terpantau real-time.</span></h1>
          <p className="mt-4 max-w-md text-slate-400">{settings?.companyName || 'PT Bintang Motor'} · {settings?.shortName || 'MBM Service'} — kelola SPK, pantau progres bengkel, dan catat servis langsung dari lapangan.</p>
          <div className="mt-8 grid max-w-md grid-cols-3 gap-3 text-sm">
            {['Scan plat AI', 'Checklist servis', 'Dashboard live'].map((t) => <div key={t} className="rounded-xl bg-white/5 px-3 py-2.5 text-center font-semibold text-slate-300 ring-1 ring-white/10">{t}</div>)}
          </div>
        </div>
        <div className="mx-auto w-full max-w-md">
        <div className="mb-6 text-center text-white lg:hidden">
          {settings?.logoUrl ? <img src={settings.logoUrl} alt="logo" className="mx-auto mb-3 h-14 object-contain" /> :
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-lg font-black">MBM</div>}
          <h1 className="text-2xl font-extrabold">{settings?.shortName || 'MBM Service'}</h1>
          <p className="text-sm text-slate-400">{settings?.companyName || 'PT Bintang Motor'} · Monitoring Servis Armada Mekaar</p>
        </div>
        <div className="card p-6 shadow-2xl sm:p-8">
          <h2 className="mb-1 hidden text-xl font-extrabold text-slate-900 lg:block">{tab === 'login' ? 'Selamat datang kembali' : 'Buat akun baru'}</h2>
          <p className="mb-5 hidden text-sm text-slate-500 lg:block">{tab === 'login' ? 'Masuk untuk melanjutkan.' : 'Akun aktif setelah disetujui Admin HO.'}</p>
          <div className="mb-4"><Tabs value={tab} onChange={(v) => { setTab(v); setErr(''); }} tabs={[{ value: 'login', label: 'Masuk' }, { value: 'register', label: 'Daftar Akun' }]} /></div>
          {err && <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
          {tab === 'login' ? (
            <form onSubmit={doLogin} className="space-y-3">
              <Field label="Email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>
              <Field label="Password"><input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
              <button className="btn-primary h-11 w-full" disabled={busy}><LogIn size={16} />{busy ? 'Memproses…' : 'Masuk'}</button>
            </form>
          ) : (
            <form onSubmit={doRegister} className="space-y-3">
              <Field label="Nama Lengkap"><input className="input" required value={reg.displayName} onChange={(e) => setReg({ ...reg, displayName: e.target.value })} /></Field>
              <Field label="Email"><input className="input" type="email" required value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} /></Field>
              <Field label="No. HP / WhatsApp"><input className="input" value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Daftar sebagai">
                  <select className="input" value={reg.role} onChange={(e) => setReg({ ...reg, role: e.target.value })}>
                    <option value="MEKANIK">Mekanik</option><option value="ADMIN_CABANG">Admin Cabang</option>
                  </select>
                </Field>
                <Field label="Cabang Bengkel">
                  <select className="input" required value={reg.branchId} onChange={(e) => setReg({ ...reg, branchId: e.target.value })}>
                    <option value="">— Pilih —</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Password (min. 6)"><input className="input" type="password" required minLength={6} value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} /></Field>
              <button className="btn-primary w-full py-2.5" disabled={busy}><UserPlus size={16} />{busy ? 'Mengirim…' : 'Kirim Pendaftaran'}</button>
              <p className="text-center text-xs text-slate-500">Akun aktif setelah disetujui Admin HO.</p>
            </form>
          )}
        </div>
        <button onClick={onOpenPublic} className="mx-auto mt-4 flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2 text-sm font-semibold text-slate-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white">
          <MonitorPlay size={16} />Buka Public Dashboard (Layar TV)
        </button>
        <div className="mt-4 lg:hidden"><InstallAppButton dark secondary /></div>
        </div>
      </div>
    </div>
  );
}
