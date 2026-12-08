import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Moon, Sun, Maximize, LogIn, RefreshCw, Search, X, Bike, CheckCircle2, Clock3, AlertTriangle, Zap, Gauge, Trophy,
  Building2, Activity, CalendarClock, Hourglass,
} from 'lucide-react';
import { api } from '../lib/api';
import { cls, daysUntil, formatLocalDateID, isoToLocalYMD, pct, todayYMD } from '../lib/utils';
import type { CompanySettings, SPK } from '../types';

type PubUnit = {
  id: string; spkId: string; nomorSPK: string; stnkNoPolisi: string; namaType: string; branchId: string | null; branchName: string | null; cabangPNM: string;
  unitMekaar: string; area: string; status: string; tglSvc: string; tanggalKunjungan: string; alasanKendala: string; serviceCompletedAt: string | null;
};
type Payload = { spks: SPK[]; units: PubUnit[]; branches: { id: string; branchName: string }[]; settings: CompanySettings; serverTime: string };

const STATUS_FILTERS = ['SEMUA', 'AKTIF', 'PROGRESS', 'BELUM DIMULAI', 'SELESAI', 'CLOSED', 'NON AKTIF'] as const;
const SUDAH = 'SUDAH SERVIS', GAGAL = 'TIDAK DAPAT DISERVIS', BELUM = 'BELUM SERVIS';
const nf = (n: number) => n.toLocaleString('id-ID');
const svcDate = (u: PubUnit) => u.tglSvc || isoToLocalYMD(u.serviceCompletedAt);
const ymdShift = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return todayYMD(d); };

function timeAgo(iso: string | null, now: number) {
  if (!iso) return '';
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
}

type Theme = ReturnType<typeof themeOf>;
function themeOf(dark: boolean) {
  return dark
    ? {
      bg: 'bg-[#070b14] text-slate-100', card: 'bg-slate-900/70 border-white/[0.07] shadow-[0_1px_0_rgb(255_255_255/0.04)_inset]', muted: 'text-slate-400', faint: 'text-slate-500',
      input: 'bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800', row: 'border-white/[0.06]', track: 'bg-white/[0.07]', hover: 'hover:bg-white/[0.03]', strong: 'text-white',
    }
    : {
      bg: 'bg-[#f4f6fb] text-slate-800', card: 'bg-white border-slate-200/80 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.08)]', muted: 'text-slate-500', faint: 'text-slate-400',
      input: 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50', row: 'border-slate-100', track: 'bg-slate-100', hover: 'hover:bg-slate-50', strong: 'text-slate-900',
    };
}

function Card({ T, dark, title, icon, right, children, className }: { T: Theme; dark: boolean; title: string; icon: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cls('flex min-h-0 flex-col rounded-2xl border p-4', T.card, className)}>
      <header className="mb-3 flex items-center gap-2">
        <span className={cls('flex h-7 w-7 items-center justify-center rounded-lg', dark ? 'bg-white/[0.06] text-slate-300' : 'bg-slate-100 text-slate-600')}>{icon}</span>
        <h3 className={cls('text-[15px] font-bold tracking-tight', T.strong)}>{title}</h3>
        <div className="ml-auto">{right}</div>
      </header>
      {children}
    </section>
  );
}

function Kpi({ T, dark, label, value, sub, icon, tone, onClick }: { T: Theme; dark: boolean; label: string; value: ReactNode; sub?: ReactNode; icon: ReactNode; tone: 'slate' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet'; onClick?: () => void }) {
    const tones = {
      slate: dark ? 'bg-white/[0.06] text-slate-200' : 'bg-slate-100 text-slate-600',
      emerald: 'bg-emerald-500/12 text-emerald-500', amber: 'bg-amber-500/12 text-amber-500', rose: 'bg-rose-500/12 text-rose-500',
      sky: 'bg-sky-500/12 text-sky-500', violet: 'bg-violet-500/12 text-violet-500',
    };
    return (
      <button onClick={onClick} disabled={!onClick} className={cls('group flex flex-col rounded-2xl border p-4 text-left transition', T.card, onClick && 'hover:-translate-y-0.5 hover:shadow-lg')}>
        <div className="flex items-center justify-between">
          <span className={cls('text-[11px] font-bold uppercase tracking-[0.08em]', T.muted)}>{label}</span>
          <span className={cls('flex h-8 w-8 items-center justify-center rounded-xl', tones[tone])}>{icon}</span>
        </div>
        <div className={cls('mt-2 text-[2.1rem] font-extrabold leading-none tabular-nums tracking-tight', T.strong)}>{value}</div>
        {sub && <div className={cls('mt-2 text-xs font-medium', T.muted)}>{sub}</div>}
      </button>
    );
}

// Batang bertumpuk: sudah | gagal | belum (celah 2px antar segmen)
function Stack({ T, a, b, total, h = 'h-2.5' }: { T: Theme; a: number; b: number; total: number; h?: string }) {
  return (
    <div className={cls('flex w-full gap-[2px] overflow-hidden rounded-full', h, T.track)}>
      {a > 0 && <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(a / Math.max(1, total)) * 100}%` }} />}
      {b > 0 && <div className="h-full rounded-full bg-rose-500" style={{ width: `${(b / Math.max(1, total)) * 100}%` }} />}
    </div>
  );
}

export default function PublicDashboard({ onExit }: { onExit: () => void }) {
  const [d, setD] = useState<Payload | null>(null);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('mbm_tv_dark') === '1'; } catch { return false; } });
  const [branch, setBranch] = useState('');
  const [pnm, setPnm] = useState('');
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('AKTIF');
  const [q, setQ] = useState('');
  const [countdown, setCountdown] = useState(30);
  const [clock, setClock] = useState(() => new Date());
  const [drill, setDrill] = useState<{ title: string; units: PubUnit[] } | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setD(await api<Payload>('/public/dashboard')); setErr(''); } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  }, []);
  const interval = Math.max(5, d?.settings.publicDashboardAutoRefreshInterval || 30);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setCountdown(interval); }, [interval, d]);
  useEffect(() => {
    const t = setInterval(() => {
      setClock(new Date());
      setCountdown((c) => { if (c <= 1) { load(); return interval; } return c - 1; });
    }, 1000);
    return () => clearInterval(t);
  }, [interval, load]);
  useEffect(() => { try { localStorage.setItem('mbm_tv_dark', dark ? '1' : '0'); } catch { /* */ } }, [dark]);

  // Opsi & jumlah filter Status SPK selalu dihitung dari SELURUH SPK non-deleted
  const statusCounts = useMemo(() => {
    const all = d?.spks || [];
    const c: Record<string, number> = { SEMUA: all.length, AKTIF: all.filter((s) => s.statusSPK === 'BELUM DIMULAI' || s.statusSPK === 'PROGRESS').length };
    for (const s of ['PROGRESS', 'BELUM DIMULAI', 'SELESAI', 'CLOSED', 'NON AKTIF']) c[s] = all.filter((x) => x.statusSPK === s).length;
    return c;
  }, [d?.spks]);

  const pnmOptions = useMemo(() => [...new Set((d?.units || []).map((u) => u.cabangPNM).filter(Boolean))].sort(), [d?.units]);
  const branchName = useMemo(() => new Map((d?.branches || []).map((b) => [b.id, b.branchName])), [d?.branches]);
  const poolOf = useMemo(() => new Map((d?.spks || []).map((s) => [s.id, s.poolBranches || []])), [d?.spks]);

  const spks = useMemo(() => (d?.spks || []).filter((s) =>
    status === 'SEMUA' ? true : status === 'AKTIF' ? ['BELUM DIMULAI', 'PROGRESS'].includes(s.statusSPK) : s.statusSPK === status), [d?.spks, status]);
  const term = q.trim().toUpperCase().replace(/\s/g, '');
  const units = useMemo(() => {
    const ids = new Set(spks.map((s) => s.id));
    return (d?.units || []).filter((u) =>
      ids.has(u.spkId) &&
      // Filter cabang: unit milik cabang + unit "bebas diambil" di SPK yang ditugaskan ke cabang tsb
      (!branch || u.branchId === branch || (!u.branchId && (poolOf.get(u.spkId) || []).includes(branch))) &&
      (!pnm || u.cabangPNM === pnm) &&
      (!term || `${u.stnkNoPolisi}${u.nomorSPK}${u.unitMekaar}${u.namaType}`.toUpperCase().replace(/\s/g, '').includes(term)));
  }, [d?.units, spks, branch, pnm, term, poolOf]);

  const today = todayYMD();
  const yest = ymdShift(-1);
  const sudah = units.filter((u) => u.status === SUDAH);
  const gagal = units.filter((u) => u.status === GAGAL);
  const belum = units.filter((u) => u.status === BELUM);
  const todayUnits = sudah.filter((u) => svcDate(u) === today);
  const yestCount = sudah.filter((u) => svcDate(u) === yest).length;
  const free = units.filter((u) => !u.branchId && (poolOf.get(u.spkId) || []).length && u.status === BELUM);
  const unassigned = units.filter((u) => !u.branchId && !(poolOf.get(u.spkId) || []).length);
  const progress = pct(sudah.length + gagal.length, units.length);

  // Tren 14 hari
  const trend = useMemo(() => {
    const days = Array.from({ length: 14 }, (_, i) => {
      const dt = new Date(); dt.setDate(dt.getDate() - (13 - i));
      return { date: todayYMD(dt), label: `${dt.getDate()}/${dt.getMonth() + 1}`, n: 0 };
    });
    const idx = new Map(days.map((x, i) => [x.date, i]));
    for (const u of units) if (u.status === SUDAH) { const i = idx.get(svcDate(u)); if (i !== undefined) days[i].n++; }
    return days;
  }, [units]);
  const avg7 = Math.round((trend.slice(-7).reduce((a, x) => a + x.n, 0) / 7) * 10) / 10;
  const etaDays = avg7 > 0 && belum.length ? Math.ceil(belum.length / avg7) : null;

  // Target vs Actual per cabang (sama dengan dashboard admin):
  // unit milik cabang = target penuh; unit "bebas diambil" dibagi rata ke bengkel yang ditugaskan.
  const leaderboard = useMemo(() => {
    const m = new Map<string, { id: string; name: string; target: number; actual: number; gagal: number; today: number }>();
    const row = (id: string) => {
      if (!m.has(id)) m.set(id, { id, name: branchName.get(id) || '?', target: 0, actual: 0, gagal: 0, today: 0 });
      return m.get(id)!;
    };
    for (const u of units) {
      if (u.branchId) {
        const e = row(u.branchId);
        e.target++;
        if (u.status === SUDAH) { e.actual++; if (svcDate(u) === today) e.today++; } else if (u.status === GAGAL) e.gagal++;
      } else if (u.status === BELUM) {
        // Unit tanpa cabang yang sudah diproses (mis. Admin HO tanpa kolom bengkel) tidak lagi bisa diambil
        const pool = poolOf.get(u.spkId) || [];
        pool.forEach((b) => { row(b).target += 1 / pool.length; });
      }
    }
    return [...m.values()]
      .filter((e) => !branch || e.id === branch)
      .map((e) => ({ ...e, target: Math.round(e.target), pct: Math.min(100, pct(e.actual, e.target)) }))
      .sort((a, b) => b.pct - a.pct || b.actual - a.actual);
  }, [units, branchName, poolOf, branch, today]);

  // Progres per Cabang PNM (wilayah Mekaar), urut jumlah unit terbanyak
  const byPnm = useMemo(() => {
    const m = new Map<string, { name: string; total: number; sudah: number; gagal: number }>();
    for (const u of units) {
      const k = u.cabangPNM || 'Tanpa Cabang PNM';
      const e = m.get(k) || { name: k, total: 0, sudah: 0, gagal: 0 };
      e.total++; if (u.status === SUDAH) e.sudah++; else if (u.status === GAGAL) e.gagal++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [units]);

  const kendala = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of gagal) { const k = u.alasanKendala || 'Lainnya'; m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [gagal]);

  const recent = useMemo(() => sudah.filter((u) => u.serviceCompletedAt)
    .sort((a, b) => (b.serviceCompletedAt || '').localeCompare(a.serviceCompletedAt || '')).slice(0, 6), [sudah]);

  const T = themeOf(dark);
  const sel = cls('h-9 rounded-xl border px-2.5 text-sm font-medium outline-none transition', T.input);
  const iconBtn = cls('flex h-9 w-9 items-center justify-center rounded-xl border transition', T.input);
  const s = d?.settings;

  const R = 54, C = 2 * Math.PI * R;
  const maxTrend = Math.max(1, ...trend.map((x) => x.n));
  const medal = ['bg-amber-400 text-amber-950', 'bg-slate-300 text-slate-800', 'bg-orange-300 text-orange-950'];

  return (
    <div className={cls('min-h-full', T.bg)}>
      <div className="h-1 w-full bg-gradient-to-r from-brand-700 via-brand-500 to-amber-400" />
      <div className="mx-auto max-w-[2200px] p-4 lg:p-6">
        <header className="mb-5 flex flex-wrap items-center gap-4">
          {s?.logoIconUrl ? <img src={s.logoIconUrl} className="h-12 w-12 rounded-2xl bg-white object-contain p-1 shadow-sm ring-1 ring-black/5" /> :
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 text-sm font-black text-white shadow-lg shadow-brand-900/20">MBM</div>}
          <div className="min-w-0">
            <h1 className={cls('text-xl font-extrabold tracking-tight lg:text-[1.65rem]', T.strong)}>
              {s?.shortName || 'MBM Service'} <span className={cls('font-semibold', T.faint)}>·</span> Monitoring Servis Armada Mekaar
            </h1>
            <div className={cls('mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', T.muted)}>
              <span>{s?.companyName || 'PT Bintang Motor'}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-bold text-emerald-600">
                <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>
                LIVE
              </span>
              <span className="tabular-nums">{formatLocalDateID(today)} · {clock.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span className={T.faint}>Pembaruan dalam {countdown} dtk</span>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select className={sel} value={status} onChange={(e) => setStatus(e.target.value as any)}>
              {STATUS_FILTERS.map((f) => <option key={f} value={f}>{f === 'SEMUA' ? 'Semua SPK' : f === 'AKTIF' ? 'SPK Aktif' : f} ({statusCounts[f] ?? 0})</option>)}
            </select>
            <select className={sel} value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">Semua Cabang Bengkel</option>{d?.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
            </select>
            <select className={sel} value={pnm} onChange={(e) => setPnm(e.target.value)}>
              <option value="">Semua Cabang PNM</option>{pnmOptions.map((p) => <option key={p}>{p}</option>)}
            </select>
            <div className="relative">
              <Search size={15} className={cls('absolute left-2.5 top-2.5', T.faint)} />
              <input className={cls(sel, 'w-48 pl-8')} placeholder="Cari nopol / SPK…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button title="Muat ulang" className={iconBtn} onClick={() => { load(); setCountdown(interval); }}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></button>
            <button title="Mode terang/gelap" className={iconBtn} onClick={() => setDark(!dark)}>{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
            <button title="Layar penuh" className={iconBtn} onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}><Maximize size={16} /></button>
            <button title="Masuk ke aplikasi" className={iconBtn} onClick={onExit}><LogIn size={16} /></button>
          </div>
        </header>
        {err && <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-600">Gagal memuat data: {err}</div>}

        {/* Ringkasan */}
        <div className="grid gap-4 lg:grid-cols-12">
          <section className={cls('relative overflow-hidden rounded-2xl border p-5 lg:col-span-4', T.card)}>
            <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-emerald-500/10 blur-3xl" />
            <div className="flex items-center gap-5">
              <div className="relative h-36 w-36 shrink-0">
                <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
                  <circle cx="64" cy="64" r={R} fill="none" strokeWidth="12" className={dark ? 'stroke-white/[0.07]' : 'stroke-slate-100'} />
                  <circle cx="64" cy="64" r={R} fill="none" strokeWidth="12" strokeLinecap="round" stroke="url(#g1)"
                    strokeDasharray={`${(progress / 100) * C} ${C}`} className="transition-all duration-700" />
                  <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#10b981" /><stop offset="100%" stopColor="#0ea5e9" /></linearGradient></defs>
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className={cls('text-3xl font-extrabold tabular-nums tracking-tight', T.strong)}>{progress}%</span>
                  <span className={cls('text-[11px] font-semibold uppercase tracking-wider', T.muted)}>Progres</span>
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <div className={cls('text-[11px] font-bold uppercase tracking-[0.08em]', T.muted)}>Total unit dalam SPK</div>
                  <button className={cls('text-4xl font-extrabold tabular-nums tracking-tight', T.strong)} onClick={() => setDrill({ title: 'Total Unit', units })}>{nf(units.length)}</button>
                  <div className={cls('text-xs', T.muted)}>dari {nf(spks.length)} SPK {status === 'AKTIF' ? 'aktif' : ''}</div>
                </div>
                <Stack T={T} a={sudah.length} b={gagal.length} total={units.length} h="h-3" />
                <div className={cls('flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium', T.muted)}>
                  <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-500" />Sudah {pct(sudah.length, units.length)}%</span>
                  <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-rose-500" />Gagal {pct(gagal.length, units.length)}%</span>
                  <span className="inline-flex items-center gap-1.5"><i className={cls('h-2 w-2 rounded-full', dark ? 'bg-white/20' : 'bg-slate-300')} />Belum {pct(belum.length, units.length)}%</span>
                </div>
              </div>
            </div>
          </section>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:col-span-8 xl:grid-cols-6">
            <Kpi T={T} dark={dark} label="Sudah Servis" value={nf(sudah.length)} sub={`${pct(sudah.length, units.length)}% dari total`} icon={<CheckCircle2 size={17} />} tone="emerald" onClick={() => setDrill({ title: 'Sudah Servis', units: sudah })} />
            <Kpi T={T} dark={dark} label="Belum Servis" value={nf(belum.length)} sub={free.length ? `${nf(free.length)} bebas diambil` : `${pct(belum.length, units.length)}% dari total`} icon={<Clock3 size={17} />} tone="amber" onClick={() => setDrill({ title: 'Belum Servis', units: belum })} />
            <Kpi T={T} dark={dark} label="Gagal Servis" value={nf(gagal.length)} sub={`${pct(gagal.length, units.length)}% · ada kendala`} icon={<AlertTriangle size={17} />} tone="rose" onClick={() => setDrill({ title: 'Gagal Servis', units: gagal })} />
            <Kpi T={T} dark={dark} label="Servis Hari Ini" value={nf(todayUnits.length)}
              sub={<span className={todayUnits.length >= yestCount ? 'text-emerald-600' : 'text-rose-500'}>{todayUnits.length >= yestCount ? '▲' : '▼'} kemarin {nf(yestCount)}</span>}
              icon={<Zap size={17} />} tone="sky" onClick={() => setDrill({ title: 'Servis Hari Ini', units: todayUnits })} />
            <Kpi T={T} dark={dark} label="Rata-rata / Hari" value={avg7.toLocaleString('id-ID')} sub="7 hari terakhir" icon={<Gauge size={17} />} tone="violet" />
            <Kpi T={T} dark={dark} label="Estimasi Selesai" value={etaDays === null ? (belum.length ? '—' : 'Selesai') : `${nf(etaDays)} hari`}
              sub={etaDays === null ? (belum.length ? 'belum ada laju servis' : 'semua unit tertangani') : `± ${formatLocalDateID(ymdShift(etaDays))}`} icon={<Hourglass size={17} />} tone="slate" />
          </div>
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-12">
          {/* Kolom kiri */}
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-8">
            <Card T={T} dark={dark} title="Progres SPK" icon={<Bike size={15} />} right={<span className={cls('text-xs', T.muted)}>Klik baris untuk detail unit</span>}>
              <div className="max-h-[46vh] overflow-auto">
                <table className="min-w-full text-sm">
                  <thead className={cls('sticky top-0 z-10', dark ? 'bg-slate-900' : 'bg-white')}>
                    <tr className={cls('text-left text-[11px] font-bold uppercase tracking-wider', T.muted)}>
                      <th className="py-2 pr-3">No. SPK</th><th className="pr-3">Masa berlaku</th>
                      <th className="pr-3 text-right">Unit</th><th className="pr-3 text-right">Sudah</th><th className="pr-3 text-right">Gagal</th><th className="pr-3 text-right">Belum</th>
                      <th className="w-[28%] pl-2">Progres</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spks.map((sp) => {
                      const us = units.filter((u) => u.spkId === sp.id);
                      if (!us.length && (branch || pnm || term)) return null;
                      const sd = us.filter((u) => u.status === SUDAH).length;
                      const gg = us.filter((u) => u.status === GAGAL).length;
                      const p = pct(sd + gg, us.length);
                      const left = daysUntil(sp.masaBerlaku);
                      const pool = (sp.poolBranches || []).map((id) => branchName.get(id)).filter(Boolean);
                      return (
                        <tr key={sp.id} className={cls('cursor-pointer border-t transition', T.row, T.hover)} onClick={() => setDrill({ title: `SPK ${sp.nomorSPK}`, units: us })}>
                          <td className="py-2.5 pr-3">
                            <div className={cls('font-bold', T.strong)}>{sp.nomorSPK}</div>
                            <div className={cls('max-w-[340px] truncate text-xs', T.muted)}>
                              <span className={cls('mr-1.5 rounded px-1.5 py-px text-[10px] font-bold', sp.statusSPK === 'PROGRESS' ? 'bg-sky-500/12 text-sky-600' : sp.statusSPK === 'SELESAI' ? 'bg-emerald-500/12 text-emerald-600' : dark ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-600')}>{sp.statusSPK}</span>
                              {pool.length ? pool.join(', ') : sp.branchName || ''}
                            </div>
                          </td>
                          <td className="whitespace-nowrap pr-3 text-xs">
                            {left === null ? <span className={T.faint}>-</span> : (
                              <span className={cls('rounded-full px-2 py-0.5 font-bold', left < 0 ? 'bg-rose-500/12 text-rose-600' : left <= 14 ? 'bg-amber-500/15 text-amber-600' : 'bg-emerald-500/10 text-emerald-600')}>
                                {left < 0 ? `lewat ${-left} hr` : `${left} hari lagi`}
                              </span>
                            )}
                          </td>
                          <td className="pr-3 text-right font-semibold tabular-nums">{nf(us.length)}</td>
                          <td className="pr-3 text-right font-semibold tabular-nums text-emerald-600">{nf(sd)}</td>
                          <td className="pr-3 text-right font-semibold tabular-nums text-rose-500">{nf(gg)}</td>
                          <td className="pr-3 text-right font-semibold tabular-nums text-amber-600">{nf(us.length - sd - gg)}</td>
                          <td className="pl-2"><div className="flex items-center gap-3"><Stack T={T} a={sd} b={gg} total={us.length} /><span className={cls('w-12 text-right font-bold tabular-nums', T.strong)}>{p}%</span></div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!spks.length && <p className={cls('py-10 text-center', T.muted)}>Tidak ada SPK.</p>}
              </div>
            </Card>

            <div className="grid gap-4 lg:grid-cols-5">
              <Card T={T} dark={dark} title="Tren Servis 14 Hari" icon={<Activity size={15} />} className="lg:col-span-3"
                right={<span className={cls('text-xs', T.muted)}>unit sudah servis / hari</span>}>
                <div className="flex h-40 items-end gap-1.5">
                  {trend.map((x) => (
                    <div key={x.date} className="group relative flex h-full flex-1 flex-col items-center justify-end" title={`${formatLocalDateID(x.date)}: ${x.n} unit`}>
                      <span className={cls('mb-1 text-[10px] font-bold tabular-nums opacity-0 transition group-hover:opacity-100', T.strong, x.date === today && 'opacity-100')}>{x.n}</span>
                      <div className={cls('w-full max-w-[28px] rounded-t-[4px] transition-all', x.date === today ? 'bg-sky-500' : 'bg-emerald-500/80 group-hover:bg-emerald-500')}
                        style={{ height: `${Math.max(x.n ? 3 : 1, (x.n / maxTrend) * 100)}%` }} />
                      <span className={cls('mt-1 text-[10px] tabular-nums', x.date === today ? 'font-bold text-sky-600' : T.faint)}>{x.label}</span>
                    </div>
                  ))}
                </div>
              </Card>
              <Card T={T} dark={dark} title="Kendala Gagal Servis" icon={<AlertTriangle size={15} />} className="lg:col-span-2"
                right={<span className={cls('text-xs font-bold tabular-nums', T.muted)}>{nf(gagal.length)} unit</span>}>
                {kendala.length ? (
                  <div className="space-y-2.5">
                    {kendala.map(([k, n]) => (
                      <button key={k} className="block w-full text-left" onClick={() => setDrill({ title: `Kendala: ${k}`, units: gagal.filter((u) => (u.alasanKendala || 'Lainnya') === k) })}>
                        <div className="flex justify-between text-sm"><span className="truncate pr-2">{k}</span><b className="tabular-nums">{nf(n)}</b></div>
                        <div className={cls('mt-1 h-1.5 overflow-hidden rounded-full', T.track)}><div className="h-full rounded-full bg-rose-500" style={{ width: `${(n / kendala[0][1]) * 100}%` }} /></div>
                      </button>
                    ))}
                  </div>
                ) : <p className={cls('py-6 text-center text-sm', T.muted)}>Tidak ada kendala tercatat.</p>}
              </Card>
            </div>
            <Card T={T} dark={dark} title="Servis Terbaru" icon={<CalendarClock size={15} />} right={<span className={cls('text-xs', T.muted)}>6 unit terakhir</span>}>
              <div className="grid gap-x-6 md:grid-cols-2">
                {recent.map((u) => (
                  <div key={u.id} className={cls('flex items-center gap-3 border-t py-2 text-sm md:[&:nth-child(-n+2)]:border-t-0 first:border-t-0', T.row)}>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                    <div className="min-w-0 flex-1">
                      <div className={cls('font-bold', T.strong)}>{u.stnkNoPolisi} <span className={cls('font-normal', T.muted)}>· {u.namaType}</span></div>
                      <div className={cls('truncate text-xs', T.muted)}><Building2 size={11} className="mr-1 inline" />{u.branchName || '-'}{u.cabangPNM ? ` · ${u.cabangPNM}` : ''}</div>
                    </div>
                    <span className={cls('shrink-0 text-xs tabular-nums', T.faint)}>{timeAgo(u.serviceCompletedAt, clock.getTime())}</span>
                  </div>
                ))}
                {!recent.length && <p className={cls('py-4 text-center text-sm', T.muted)}>Belum ada servis.</p>}
              </div>
            </Card>
          </div>

          {/* Kolom kanan */}
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
            <Card T={T} dark={dark} title="Leaderboard Cabang Bengkel" icon={<Trophy size={15} />} right={<span className={cls('text-xs', T.muted)}>Target vs Actual</span>}>
              <div className="max-h-[40vh] space-y-3 overflow-y-auto pr-1">
                {leaderboard.map((b, i) => (
                  <div key={b.id}>
                    <div className="flex items-center gap-2 text-sm">
                      <span className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold', medal[i] || (dark ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-500'))}>{i + 1}</span>
                      <span className={cls('min-w-0 flex-1 truncate font-semibold', T.strong)}>{b.name}{b.today > 0 && <span className="ml-2 rounded-full bg-sky-500/10 px-1.5 py-px text-[10px] font-bold text-sky-600">+{nf(b.today)} hari ini</span>}</span>
                      <span className={cls('text-xs tabular-nums', T.muted)}>{nf(b.actual)}/{nf(b.target)}</span>
                      <span className={cls('w-14 text-right font-extrabold tabular-nums', T.strong)}>{b.pct}%</span>
                    </div>
                    <div className="mt-1.5 pl-8"><Stack T={T} a={b.actual} b={b.gagal} total={Math.max(b.target, b.actual + b.gagal)} h="h-2" /></div>
                  </div>
                ))}
                {!leaderboard.length && <p className={cls('py-4 text-center text-sm', T.muted)}>Belum ada cabang bengkel ditugaskan.</p>}
              </div>
              <p className={cls('mt-3 border-t pt-2 text-[11px] leading-relaxed', T.row, T.faint)}>
                Target = unit milik cabang + bagian rata unit “bebas diambil” dari SPK yang ditugaskan. Actual = unit sudah servis (merah = gagal servis).
                {unassigned.length > 0 && <> <b className="text-amber-600">{nf(unassigned.length)} unit belum dialokasi</b> ke bengkel mana pun.</>}
              </p>
            </Card>

            <Card T={T} dark={dark} title="Progres per Cabang PNM" icon={<Building2 size={15} />} right={<span className={cls('text-xs', T.muted)}>{nf(byPnm.length)} cabang</span>}>
              <div className="max-h-[30vh] space-y-2.5 overflow-y-auto pr-1">
                {byPnm.map((x) => (
                  <button key={x.name} className="block w-full text-left" onClick={() => setDrill({ title: `Cabang PNM ${x.name}`, units: units.filter((u) => (u.cabangPNM || 'Tanpa Cabang PNM') === x.name) })}>
                    <div className="flex items-center gap-2 text-sm">
                      <span className={cls('min-w-0 flex-1 truncate font-semibold', T.strong)}>{x.name}</span>
                      <span className={cls('text-xs tabular-nums', T.muted)}>{nf(x.sudah + x.gagal)}/{nf(x.total)}</span>
                      <span className={cls('w-14 text-right font-bold tabular-nums', T.strong)}>{pct(x.sudah + x.gagal, x.total)}%</span>
                    </div>
                    <div className="mt-1"><Stack T={T} a={x.sudah} b={x.gagal} total={x.total} h="h-1.5" /></div>
                  </button>
                ))}
                {!byPnm.length && <p className={cls('py-4 text-center text-sm', T.muted)}>Belum ada data.</p>}
              </div>
            </Card>

          </div>
        </div>

        <footer className={cls('mt-6 text-center text-xs', T.faint)}>
          {s?.companyName || 'PT Bintang Motor'} · Data diperbarui otomatis setiap {interval} detik
        </footer>
      </div>

      {drill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={() => setDrill(null)}>
          <div className={cls('flex max-h-[90vh] w-full max-w-6xl flex-col rounded-2xl border', dark ? 'border-white/10 bg-slate-900' : 'border-slate-200 bg-white')} onClick={(e) => e.stopPropagation()}>
            <div className={cls('flex items-center justify-between border-b p-4', T.row)}>
              <b className={T.strong}>{drill.title} <span className={T.muted}>({nf(drill.units.length)})</span></b>
              <button className={iconBtn} onClick={() => setDrill(null)}><X size={16} /></button>
            </div>
            <div className="overflow-auto p-4">
              <table className="min-w-full text-sm">
                <thead><tr className={cls('text-left text-[11px] font-bold uppercase tracking-wider', T.muted)}><th className="py-1.5">No. Polisi</th><th>Tipe</th><th>SPK</th><th>Cabang Bengkel</th><th>Unit Mekaar</th><th>Status</th><th>Tanggal</th></tr></thead>
                <tbody>
                  {drill.units.slice(0, 1000).map((u) => (
                    <tr key={u.id} className={cls('border-t', T.row)}>
                      <td className={cls('py-1.5 font-bold', T.strong)}>{u.stnkNoPolisi}</td><td>{u.namaType}</td><td>{u.nomorSPK}</td>
                      <td>{u.branchName || ((poolOf.get(u.spkId) || []).length ? <span className="text-sky-600">Bebas diambil</span> : <span className="text-amber-600">Belum dialokasi</span>)}</td>
                      <td>{u.unitMekaar}</td>
                      <td className={u.status === SUDAH ? 'text-emerald-600' : u.status === BELUM ? 'text-amber-600' : 'text-rose-500'}>{u.status === GAGAL ? `GAGAL · ${u.alasanKendala || '-'}` : u.status}</td>
                      <td>{u.status === SUDAH ? formatLocalDateID(svcDate(u)) : u.status === GAGAL ? formatLocalDateID(u.tanggalKunjungan) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {drill.units.length > 1000 && <p className={cls('py-2 text-center text-xs', T.muted)}>Menampilkan 1000 data pertama.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
