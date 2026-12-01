import { useEffect, useState } from 'react';
import {
  LayoutDashboard, Radar, FileText, Bike, Upload, Building2, Landmark, Store, Users, History, Settings, MonitorPlay,
  Bell, LogOut, Menu, X, MessageCircle, DatabaseBackup, RefreshCw,
} from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, formatDateTime, waLink, downloadBlob, todayYMD } from '../../lib/utils';
import { ROLE_LABEL } from '../../types';
import { Field, Modal } from '../ui';
import AdminDashboard from './AdminDashboard';
import AdminMonitoring from './AdminMonitoring';
import AdminSPK from './AdminSPK';
import AdminUnitMaster from './AdminUnitMaster';
import AdminImportWizard from './AdminImportWizard';
import { AdminMasterCabang, AdminMasterCabangPNM, AdminMasterUnitMekaar } from './AdminMasters';
import AdminUserManagement from './AdminUserManagement';
import AdminActivityLog from './AdminActivityLog';
import CompanySettingsView from './CompanySettingsView';

type Menu = 'dashboard' | 'monitoring' | 'spk' | 'units' | 'import' | 'cabang' | 'pnm' | 'mekaar' | 'users' | 'activity' | 'settings';

const MENUS: { id: Menu; label: string; icon: any; ho?: boolean }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'monitoring', label: 'Control Tower', icon: Radar },
  { id: 'spk', label: 'Master SPK', icon: FileText },
  { id: 'units', label: 'Data Kendaraan', icon: Bike },
  { id: 'import', label: 'Import SPK Excel', icon: Upload, ho: true },
  { id: 'cabang', label: 'Master Cabang Bengkel', icon: Building2, ho: true },
  { id: 'pnm', label: 'Master Cabang PNM', icon: Landmark },
  { id: 'mekaar', label: 'Master Unit Mekaar', icon: Store },
  { id: 'users', label: 'Manajemen Pengguna', icon: Users, ho: true },
  { id: 'activity', label: 'Audit Trail', icon: History },
  { id: 'settings', label: 'Pengaturan', icon: Settings, ho: true },
];

const readHash = (): Menu => {
  const h = window.location.hash.replace('#/', '') as Menu;
  return MENUS.some((m) => m.id === h) ? h : 'dashboard';
};

export default function AdminApp({ onOpenPublic }: { onOpenPublic: () => void }) {
  const { user, data, logout, loading, refresh } = useApp();
  const [menu, setMenuState] = useState<Menu>(readHash());
  const [sideOpen, setSideOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const ho = isHORole(user);
  const menus = MENUS.filter((m) => !m.ho || ho);

  useEffect(() => {
    const h = () => setMenuState(readHash());
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  const setMenu = (m: Menu) => { window.location.hash = `/${m}`; setSideOpen(false); };
  const active = menus.some((m) => m.id === menu) ? menu : 'dashboard';
  const s = data.settings;

  return (
    <div className="flex h-full">
      {/* Sidebar */}
      <aside className={cls('fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-slate-900 text-slate-300 transition-transform lg:static lg:translate-x-0', sideOpen ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-4">
          {s.logoIconUrl ? <img src={s.logoIconUrl} className="h-9 w-9 rounded-lg object-contain" /> :
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-xs font-black text-white">MBM</div>}
          <div className="min-w-0">
            <div className="truncate font-bold text-white">{s.shortName || 'MBM Service'}</div>
            <div className="truncate text-[11px] text-slate-400">{s.companyName || 'PT Bintang Motor'}</div>
          </div>
          <button className="ml-auto lg:hidden" onClick={() => setSideOpen(false)}><X size={20} /></button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {menus.map((m) => (
            <button key={m.id} onClick={() => setMenu(m.id)}
              className={cls('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', active === m.id ? 'bg-brand-700 text-white' : 'hover:bg-slate-800 hover:text-white')}>
              <m.icon size={17} />{m.label}
            </button>
          ))}
          <button onClick={onOpenPublic} className="mt-2 flex w-full items-center gap-3 rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium hover:bg-slate-800 hover:text-white">
            <MonitorPlay size={17} />Public Dashboard
          </button>
          {s.adminHoWhatsapp && (
            <a href={waLink(s.adminHoWhatsapp, 'Halo Admin HO MBM Service, saya butuh bantuan.')} target="_blank" rel="noreferrer"
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-emerald-400 hover:bg-slate-800">
              <MessageCircle size={17} />Bantuan Admin HO
            </a>
          )}
        </nav>
        <button onClick={() => setProfileOpen(true)} className="flex items-center gap-3 border-t border-slate-800 p-3 text-left hover:bg-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-700 font-bold text-white">{user!.displayName[0]?.toUpperCase()}</div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{user!.displayName}</div>
            <div className="truncate text-[11px] text-slate-400">{ROLE_LABEL[user!.role]}{user!.branchName ? ` · ${user!.branchName}` : ''}</div>
          </div>
        </button>
      </aside>
      {sideOpen && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setSideOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
          <button className="lg:hidden" onClick={() => setSideOpen(true)}><Menu size={22} /></button>
          <div className="font-bold text-slate-700">{menus.find((m) => m.id === active)?.label}</div>
          <div className="ml-auto flex items-center gap-1">
            <button title="Muat ulang data" onClick={() => refresh()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
              <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
            </button>
            {ho && <BackupButton />}
            <NotificationBell onNavigate={(m) => setMenu(m as Menu)} />
            <button onClick={logout} title="Keluar" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><LogOut size={18} /></button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          {active === 'dashboard' && <AdminDashboard />}
          {active === 'monitoring' && <AdminMonitoring />}
          {active === 'spk' && <AdminSPK />}
          {active === 'units' && <AdminUnitMaster />}
          {active === 'import' && <AdminImportWizard onDone={() => setMenu('spk')} />}
          {active === 'cabang' && <AdminMasterCabang />}
          {active === 'pnm' && <AdminMasterCabangPNM />}
          {active === 'mekaar' && <AdminMasterUnitMekaar />}
          {active === 'users' && <AdminUserManagement />}
          {active === 'activity' && <AdminActivityLog />}
          {active === 'settings' && <CompanySettingsView />}
        </main>
      </div>
      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
    </div>
  );
}

function BackupButton() {
  const { toast } = useApp();
  const download = async () => {
    try {
      const d = await api('/backup');
      downloadBlob(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }), `mbm-backup-${todayYMD()}.json`);
      toast('Backup JSON diunduh');
    } catch (e: any) { toast(e.message, 'error'); }
  };
  return <button title="Unduh backup data (JSON)" onClick={download} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><DatabaseBackup size={18} /></button>;
}

function NotificationBell({ onNavigate }: { onNavigate: (menu: string) => void }) {
  const { data, user, run } = useApp();
  const [open, setOpen] = useState(false);
  const list = data.notifications;
  const unread = list.filter((n) => !n.readBy.includes(user!.uid));
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100">
        <Bell size={18} />
        {unread.length > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unread.length > 99 ? '99+' : unread.length}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <b className="text-sm">Notifikasi</b>
              {unread.length > 0 && <button className="text-xs font-semibold text-brand-700" onClick={() => run(() => api('/notifications/read', { body: { ids: unread.map((n) => n.id) } }))}>Tandai semua dibaca</button>}
            </div>
            <div className="max-h-96 overflow-y-auto">
              {list.length === 0 && <p className="p-4 text-center text-sm text-slate-400">Belum ada notifikasi.</p>}
              {list.map((n) => (
                <button key={n.id} className={cls('block w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-slate-50', !n.readBy.includes(user!.uid) && 'bg-brand-50/50')}
                  onClick={() => { run(() => api('/notifications/read', { body: { ids: [n.id] } })); if (n.targetMenu) onNavigate(n.targetMenu === 'units' ? 'units' : n.targetMenu); setOpen(false); }}>
                  <div className="text-sm font-semibold text-slate-800">{n.title}</div>
                  <div className="text-xs text-slate-600">{n.message}</div>
                  <div className="mt-0.5 text-[10px] text-slate-400">{formatDateTime(n.createdAt)}</div>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const { user, setUser, run, logout } = useApp();
  const [name, setName] = useState(user!.displayName);
  const [phone, setPhone] = useState(user!.phone || '');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const save = async () => {
    const r = await run(() => api<{ user: any }>('/auth/profile', { method: 'PUT', body: { displayName: name, phone } }), 'Profil disimpan');
    if (r) setUser(r.user);
  };
  const changePw = async () => {
    const r = await run(() => api('/auth/change-password', { body: { oldPassword: oldPw, newPassword: newPw } }), 'Password diubah');
    if (r) { setOldPw(''); setNewPw(''); }
  };
  return (
    <Modal open onClose={onClose} title="Profil Saya" size="sm" footer={<button className="btn-danger" onClick={logout}><LogOut size={15} />Keluar</button>}>
      <div className="mb-4 rounded-lg bg-slate-50 p-3 text-sm">
        <div><b>{user!.email}</b></div>
        <div className="text-slate-500">{ROLE_LABEL[user!.role]}{user!.branchName ? ` · ${user!.branchName}` : ''}</div>
      </div>
      <div className="space-y-3">
        <Field label="Nama"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="No. HP"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <button className="btn-primary w-full" onClick={save}>Simpan Profil</button>
        <hr />
        <Field label="Password lama"><input type="password" className="input" value={oldPw} onChange={(e) => setOldPw(e.target.value)} /></Field>
        <Field label="Password baru (min. 6)"><input type="password" className="input" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></Field>
        <button className="btn-secondary w-full" disabled={!oldPw || newPw.length < 6} onClick={changePw}>Ganti Password</button>
      </div>
    </Modal>
  );
}
