import { lazy, Suspense, useEffect, useState } from 'react';
import {
  LayoutDashboard, Radar, FileText, Bike, Upload, Building2, Landmark, Store, Users, History, Settings, MonitorPlay,
  Bell, LogOut, Menu, X, MessageCircle, DatabaseBackup, RefreshCw, ListChecks, BadgePlus, Loader2,
} from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, formatDateTime, waLink, downloadBlob, todayYMD } from '../../lib/utils';
import { ROLE_LABEL } from '../../types';
import { ProfileModal } from '../ProfileModal';

// Halaman dimuat sesuai kebutuhan agar aplikasi tetap ringan
const AdminDashboard = lazy(() => import('./AdminDashboard'));
const AdminMonitoring = lazy(() => import('./AdminMonitoring'));
const AdminSPK = lazy(() => import('./AdminSPK'));
const AdminUnitMaster = lazy(() => import('./AdminUnitMaster'));
const AdminImportWizard = lazy(() => import('./AdminImportWizard'));
const AdminMasterCabang = lazy(() => import('./AdminMasters').then((m) => ({ default: m.AdminMasterCabang })));
const AdminMasterCabangPNM = lazy(() => import('./AdminMasters').then((m) => ({ default: m.AdminMasterCabangPNM })));
const AdminMasterUnitMekaar = lazy(() => import('./AdminMasters').then((m) => ({ default: m.AdminMasterUnitMekaar })));
const AdminUserManagement = lazy(() => import('./AdminUserManagement'));
const AdminActivityLog = lazy(() => import('./AdminActivityLog'));
const CompanySettingsView = lazy(() => import('./CompanySettingsView'));
const AdminChecklist = lazy(() => import('./AdminChecklist'));
const AdminUnitRequests = lazy(() => import('./AdminUnitRequests'));

type Menu = 'dashboard' | 'monitoring' | 'spk' | 'units' | 'requests' | 'import' | 'checklist' | 'cabang' | 'pnm' | 'mekaar' | 'users' | 'activity' | 'settings';

const MENUS: { id: Menu; label: string; icon: any; ho?: boolean; group: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Ringkasan' },
  { id: 'monitoring', label: 'Control Tower', icon: Radar, group: 'Ringkasan' },
  { id: 'units', label: 'Data Kendaraan', icon: Bike, group: 'Operasional' },
  { id: 'spk', label: 'Master SPK', icon: FileText, group: 'Operasional' },
  { id: 'import', label: 'Import SPK', icon: Upload, ho: true, group: 'Operasional' },
  { id: 'requests', label: 'Verifikasi Motor Baru', icon: BadgePlus, group: 'Operasional' },
  { id: 'checklist', label: 'Checklist Servis', icon: ListChecks, group: 'Master Data' },
  { id: 'cabang', label: 'Cabang Bengkel', icon: Building2, ho: true, group: 'Master Data' },
  { id: 'pnm', label: 'Cabang PNM', icon: Landmark, group: 'Master Data' },
  { id: 'mekaar', label: 'Unit Mekaar', icon: Store, group: 'Master Data' },
  { id: 'users', label: 'Pengguna', icon: Users, ho: true, group: 'Sistem' },
  { id: 'activity', label: 'Audit Trail', icon: History, group: 'Sistem' },
  { id: 'settings', label: 'Pengaturan', icon: Settings, ho: true, group: 'Sistem' },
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
  const groups = [...new Set(menus.map((m) => m.group))];
  const badge: Partial<Record<Menu, number>> = {
    requests: data.unitRequests.filter((r) => r.requestStatus === 'PENDING').length,
    users: ho ? data.users.filter((u) => u.accountStatus === 'PENDING_APPROVAL').length : 0,
  };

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
      <aside className={cls('fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white text-slate-600 transition-transform lg:static lg:translate-x-0', sideOpen ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center gap-3 px-4 pb-4 pt-5">
          {s.logoIconUrl ? <img src={s.logoIconUrl} className="h-10 w-10 rounded-xl object-contain" /> :
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-xs font-bold text-white">MBM</div>}
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900">{s.shortName || 'MBM Service'}</div>
            <div className="truncate text-xs text-slate-500">{s.companyName || 'PT Bintang Motor'}</div>
          </div>
          <button aria-label="Tutup menu" className="ml-auto rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setSideOpen(false)}><X size={20} /></button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-3">
          {groups.map((g) => (
            <div key={g} className="mb-3">
              <div className="px-3 pb-1 pt-2 text-xs font-medium text-slate-500">{g}</div>
              {menus.filter((m) => m.group === g).map((m) => (
                <button key={m.id} onClick={() => setMenu(m.id)}
                  className={cls('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    active === m.id ? 'bg-brand-50 font-semibold text-brand-700' : 'font-medium hover:bg-slate-100 hover:text-slate-900')}>
                  <m.icon size={17} className={active === m.id ? 'text-brand-600' : 'text-slate-400'} />
                  <span className="truncate">{m.label}</span>
                  {!!badge[m.id] && <span className="ml-auto rounded bg-brand-600 px-1.5 py-px text-[11px] font-semibold tabular-nums text-white">{badge[m.id]}</span>}
                </button>
              ))}
            </div>
          ))}
          <button onClick={onOpenPublic} className="mt-1 flex w-full items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium hover:bg-slate-100 hover:text-slate-900">
            <MonitorPlay size={17} className="text-slate-400" />Dashboard Publik
          </button>
          {s.adminHoWhatsapp && (
            <a href={waLink(s.adminHoWhatsapp, 'Halo Admin HO MBM Service, saya butuh bantuan.')} target="_blank" rel="noreferrer"
              className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-slate-100">
              <MessageCircle size={17} />Bantuan Admin HO
            </a>
          )}
        </nav>
        <button onClick={() => setProfileOpen(true)} className="flex items-center gap-3 border-t border-slate-200 px-5 py-3 text-left transition-colors hover:bg-slate-50">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700">{user!.displayName[0]?.toUpperCase()}</div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900">{user!.displayName}</div>
            <div className="truncate text-xs text-slate-500">{ROLE_LABEL[user!.role]}{user!.branchName ? ` · ${user!.branchName}` : ''}</div>
          </div>
        </button>
      </aside>
      {sideOpen && <div className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden" onClick={() => setSideOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-slate-200 bg-white px-4 lg:px-6">
          <button aria-label="Buka menu" className="-ml-1 rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={() => setSideOpen(true)}><Menu size={22} /></button>
          <nav aria-label="Lokasi" className="flex min-w-0 items-center gap-2 text-sm">
            <span className="hidden text-slate-500 sm:inline">{menus.find((m) => m.id === active)?.group}</span>
            <span className="hidden text-slate-300 sm:inline">/</span>
            <span className="truncate font-medium text-slate-900">{menus.find((m) => m.id === active)?.label}</span>
          </nav>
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
          <div key={active} className="animate-page mx-auto max-w-[1600px]">
            <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-300" size={28} /></div>}>
              {active === 'dashboard' && <AdminDashboard />}
              {active === 'monitoring' && <AdminMonitoring />}
              {active === 'spk' && <AdminSPK />}
              {active === 'units' && <AdminUnitMaster />}
              {active === 'requests' && <AdminUnitRequests />}
              {active === 'import' && <AdminImportWizard onDone={() => setMenu('spk')} />}
              {active === 'checklist' && <AdminChecklist />}
              {active === 'cabang' && <AdminMasterCabang />}
              {active === 'pnm' && <AdminMasterCabangPNM />}
              {active === 'mekaar' && <AdminMasterUnitMekaar />}
              {active === 'users' && <AdminUserManagement />}
              {active === 'activity' && <AdminActivityLog />}
              {active === 'settings' && <CompanySettingsView />}
            </Suspense>
          </div>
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
      <button title="Notifikasi" aria-label="Notifikasi" onClick={() => setOpen(!open)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100">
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
