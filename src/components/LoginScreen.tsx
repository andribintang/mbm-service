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
    <div className="grid min-h-full bg-white lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-brand-700 p-12 text-white lg:flex xl:p-16">
        <div className="flex items-center gap-3">
          {settings?.logoIconUrl && <img src={settings.logoIconUrl} alt="" className="h-11 w-11 rounded-xl bg-white object-contain p-1" />}
          <div className="leading-tight"><div className="text-lg font-semibold">{settings?.shortName || 'MBM Service'}</div><div className="text-sm text-brand-100">{settings?.companyName || 'PT Bintang Motor'}</div></div>
        </div>
        <div>
          <div aria-hidden className="mb-10 text-[clamp(2.5rem,5vw,4.5rem)]"><span className="plate border-[3px]">B 1234 MBM</span></div>
          <h1 className="max-w-[16ch] text-4xl font-semibold leading-tight">Servis armada Mekaar, dari SPK sampai selesai.</h1>
          <p className="mt-4 max-w-[48ch] text-brand-100">Kelola SPK, bagi unit ke bengkel, dan catat hasil servis langsung dari lapangan.</p>
        </div>
        <button onClick={onOpenPublic} className="inline-flex items-center gap-2 self-start text-sm font-medium text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">
          <MonitorPlay size={16} />Buka dashboard publik (layar TV)
        </button>
      </aside>
      <main className="flex flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            {settings?.logoUrl ? <img src={settings.logoUrl} alt={settings.companyName || ''} className="mb-3 h-12 object-contain" /> :
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white">MBM</div>}
            <div className="text-lg font-semibold leading-tight text-slate-900">{settings?.shortName || 'MBM Service'}</div>
            <div className="text-sm text-slate-500">{settings?.companyName || 'PT Bintang Motor'}</div>
          </div>
          {settings?.logoUrl && <img src={settings.logoUrl} alt={settings.companyName || ''} className="mb-8 hidden h-12 object-contain lg:block" />}
          <h2 className="text-2xl font-semibold text-slate-900">{tab === 'login' ? 'Masuk ke akun Anda' : 'Daftar akun baru'}</h2>
          <div className="mb-6 mt-5"><Tabs value={tab} onChange={(v) => { setTab(v); setErr(''); }} tabs={[{ value: 'login', label: 'Masuk' }, { value: 'register', label: 'Daftar Akun' }]} /></div>
          {err && <div role="alert" className="mb-4 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{err}</div>}
          {tab === 'login' ? (
            <form onSubmit={doLogin} className="space-y-4">
              <Field label="Email"><input className="input h-11" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>
              <Field label="Password"><input className="input h-11" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
              <button className="btn-primary h-12 w-full" disabled={busy}><LogIn size={16} />{busy ? 'Memproses…' : 'Masuk'}</button>
            </form>
          ) : (
            <form onSubmit={doRegister} className="space-y-4">
              <Field label="Nama Lengkap"><input className="input h-11" required value={reg.displayName} onChange={(e) => setReg({ ...reg, displayName: e.target.value })} /></Field>
              <Field label="Email"><input className="input h-11" type="email" required value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} /></Field>
              <Field label="No. HP / WhatsApp"><input className="input h-11" value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Daftar sebagai">
                  <select className="input h-11" value={reg.role} onChange={(e) => setReg({ ...reg, role: e.target.value })}>
                    <option value="MEKANIK">Mekanik</option><option value="ADMIN_CABANG">Admin Cabang</option>
                  </select>
                </Field>
                <Field label="Cabang Bengkel">
                  <select className="input h-11" required value={reg.branchId} onChange={(e) => setReg({ ...reg, branchId: e.target.value })}>
                    <option value="">— Pilih —</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Password (min. 6)"><input className="input h-11" type="password" required minLength={6} value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} /></Field>
              <button className="btn-primary h-12 w-full" disabled={busy}><UserPlus size={16} />{busy ? 'Mengirim…' : 'Kirim Pendaftaran'}</button>
              <p className="text-center text-xs text-slate-500">Akun aktif setelah disetujui Admin HO.</p>
            </form>
          )}
          <div className="mt-6 space-y-3 lg:hidden">
            <InstallAppButton secondary />
            <button onClick={onOpenPublic} className="btn-ghost h-11 w-full"><MonitorPlay size={16} />Buka dashboard publik</button>
          </div>
        </div>
      </main>
    </div>
  );
}
