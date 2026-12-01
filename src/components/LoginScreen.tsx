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
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand-800 via-brand-700 to-slate-900 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center text-white">
          {settings?.logoUrl ? <img src={settings.logoUrl} alt="logo" className="mx-auto mb-3 h-14 object-contain" /> :
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-lg font-black text-brand-700">MBM</div>}
          <h1 className="text-2xl font-extrabold">{settings?.shortName || 'MBM Service'}</h1>
          <p className="text-sm text-brand-100">{settings?.companyName || 'PT Bintang Motor'} · Monitoring Servis Armada Mekaar</p>
        </div>
        <div className="card p-6">
          <div className="mb-4"><Tabs value={tab} onChange={(v) => { setTab(v); setErr(''); }} tabs={[{ value: 'login', label: 'Masuk' }, { value: 'register', label: 'Daftar Akun' }]} /></div>
          {err && <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
          {tab === 'login' ? (
            <form onSubmit={doLogin} className="space-y-3">
              <Field label="Email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>
              <Field label="Password"><input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
              <button className="btn-primary w-full py-2.5" disabled={busy}><LogIn size={16} />{busy ? 'Memproses…' : 'Masuk'}</button>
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
        <button onClick={onOpenPublic} className="mx-auto mt-4 flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20">
          <MonitorPlay size={16} />Buka Public Dashboard (Layar TV)
        </button>
      </div>
    </div>
  );
}
