import { useCallback, useEffect, useMemo, useState } from 'react';
import { Moon, Sun, Maximize, LogIn, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import { cls, formatLocalDateID, isoToLocalYMD, pct, todayYMD } from '../lib/utils';
import type { CompanySettings, SPK } from '../types';

type PubUnit = {
  id: string; spkId: string; nomorSPK: string; stnkNoPolisi: string; namaType: string; branchId: string; branchName: string; cabangPNM: string;
  unitMekaar: string; area: string; status: string; tglSvc: string; tanggalKunjungan: string; alasanKendala: string; updatedByName: string; serviceCompletedAt: string;
};
type Payload = { spks: SPK[]; units: PubUnit[]; branches: { id: string; branchName: string }[]; settings: CompanySettings; serverTime: string };

const STATUS_FILTERS = ['SEMUA', 'AKTIF', 'PROGRESS', 'BELUM DIMULAI', 'SELESAI', 'CLOSED', 'NON AKTIF'] as const;

export default function PublicDashboard({ onExit }: { onExit: () => void }) {
  const [d, setD] = useState<Payload | null>(null);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('mbm_tv_dark') !== '0'; } catch { return true; } });
  const [branch, setBranch] = useState('');
  const [pnm, setPnm] = useState('');
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('AKTIF');
  const [q, setQ] = useState('');
  const [countdown, setCountdown] = useState(30);
  const [drill, setDrill] = useState<{ title: string; units: PubUnit[] } | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { setD(await api<Payload>('/public/dashboard')); setErr(''); } catch (e: any) { setErr(e.message); }
  }, []);
  const interval = Math.max(5, d?.settings.publicDashboardAutoRefreshInterval || 30);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setCountdown(interval); }, [interval, d]);
  useEffect(() => {
    const t = setInterval(() => setCountdown((c) => { if (c <= 1) { load(); return interval; } return c - 1; }), 1000);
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

  const spks = useMemo(() => (d?.spks || []).filter((s) =>
    status === 'SEMUA' ? true : status === 'AKTIF' ? ['BELUM DIMULAI', 'PROGRESS'].includes(s.statusSPK) : s.statusSPK === status), [d?.spks, status]);
  const spkIds = new Set(spks.map((s) => s.id));
  const term = q.trim().toUpperCase().replace(/\s/g, '');
  const units = useMemo(() => (d?.units || []).filter((u) =>
    spkIds.has(u.spkId) && (!branch || u.branchId === branch) && (!pnm || u.cabangPNM === pnm) &&
    (!term || `${u.stnkNoPolisi}${u.nomorSPK}${u.unitMekaar}${u.namaType}`.toUpperCase().replace(/\s/g, '').includes(term))),
  [d?.units, spks, branch, pnm, term]); // eslint-disable-line

  const sudah = units.filter((u) => u.status === 'SUDAH SERVIS');
  const gagal = units.filter((u) => u.status === 'TIDAK DAPAT DISERVIS');
  const belum = units.filter((u) => u.status === 'BELUM SERVIS');
  const today = todayYMD();
  const todayUnits = sudah.filter((u) => u.tglSvc === today || isoToLocalYMD(u.serviceCompletedAt) === today);

  const byBranch = useMemo(() => {
    const m = new Map<string, { name: string; total: number; sudah: number; gagal: number }>();
    for (const u of units) {
      const k = u.branchName || 'Belum dialokasi';
      const e = m.get(k) || { name: k, total: 0, sudah: 0, gagal: 0 };
      e.total++; if (u.status === 'SUDAH SERVIS') e.sudah++; if (u.status === 'TIDAK DAPAT DISERVIS') e.gagal++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => pct(b.sudah + b.gagal, b.total) - pct(a.sudah + a.gagal, a.total));
  }, [units]);

  const mechanics = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of sudah) if (u.updatedByName) m.set(u.updatedByName, (m.get(u.updatedByName) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  }, [sudah]);

  const T = dark
    ? { bg: 'bg-slate-950 text-slate-100', card: 'bg-slate-900 border-slate-800', muted: 'text-slate-400', input: 'bg-slate-900 border-slate-700 text-slate-100', row: 'border-slate-800' }
    : { bg: 'bg-slate-100 text-slate-800', card: 'bg-white border-slate-200', muted: 'text-slate-500', input: 'bg-white border-slate-300', row: 'border-slate-100' };
  const sel = `rounded-lg border px-2 py-1.5 text-sm ${T.input}`;
  const s = d?.settings;

  const Metric = ({ label, value, sub, color, onClick }: { label: string; value: any; sub?: string; color: string; onClick?: () => void }) => (
    <button onClick={onClick} className={cls('rounded-2xl border p-4 text-left', T.card)}>
      <div className={cls('text-xs font-bold uppercase tracking-wider', T.muted)}>{label}</div>
      <div className={cls('text-4xl font-black', color)}>{value}</div>
      {sub && <div className={cls('text-sm', T.muted)}>{sub}</div>}
    </button>
  );

  return (
    <div className={cls('min-h-full p-4 lg:p-6', T.bg)}>
      <header className="mb-4 flex flex-wrap items-center gap-3">
        {s?.logoIconUrl ? <img src={s.logoIconUrl} className="h-11 w-11 rounded-xl object-contain" /> :
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-700 text-sm font-black text-white">MBM</div>}
        <div>
          <h1 className="text-xl font-black lg:text-2xl">{s?.shortName || 'MBM Service'} · Monitoring Servis Armada Mekaar</h1>
          <p className={cls('text-sm', T.muted)}>{s?.companyName || 'PT Bintang Motor'} · {formatLocalDateID(today)} · refresh dalam {countdown} dtk</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select className={sel} value={status} onChange={(e) => setStatus(e.target.value as any)}>
            {STATUS_FILTERS.map((f) => <option key={f} value={f}>{f === 'SEMUA' ? 'Semua SPK' : f === 'AKTIF' ? 'SPK Aktif' : f} ({statusCounts[f] ?? 0})</option>)}
          </select>
          <select className={sel} value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">Semua Cabang</option>{d?.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
          <select className={sel} value={pnm} onChange={(e) => setPnm(e.target.value)}>
            <option value="">Semua Cabang PNM</option>{pnmOptions.map((p) => <option key={p}>{p}</option>)}
          </select>
          <div className="relative">
            <Search size={14} className={cls('absolute left-2 top-2.5', T.muted)} />
            <input className={cls(sel, 'w-44 pl-7')} placeholder="Cari nopol / SPK…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button title="Muat ulang" className={cls('rounded-lg border p-2', T.input)} onClick={() => { load(); setCountdown(interval); }}><RefreshCw size={16} /></button>
          <button title="Mode terang/gelap" className={cls('rounded-lg border p-2', T.input)} onClick={() => setDark(!dark)}>{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button title="Layar penuh" className={cls('rounded-lg border p-2', T.input)} onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}><Maximize size={16} /></button>
          <button title="Masuk" className={cls('rounded-lg border p-2', T.input)} onClick={onExit}><LogIn size={16} /></button>
        </div>
      </header>
      {err && <div className="mb-3 rounded-lg bg-rose-600/20 p-2 text-sm text-rose-300">Gagal memuat data: {err}</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Metric label="SPK" value={spks.length} color="text-violet-400" />
        <Metric label="Total Unit" value={units.length.toLocaleString('id-ID')} color={dark ? 'text-white' : 'text-slate-800'} onClick={() => setDrill({ title: 'Total Unit', units })} />
        <Metric label="Sudah Servis" value={sudah.length.toLocaleString('id-ID')} sub={`${pct(sudah.length, units.length)}%`} color="text-emerald-400" onClick={() => setDrill({ title: 'Sudah Servis', units: sudah })} />
        <Metric label="Belum Servis" value={belum.length.toLocaleString('id-ID')} sub={`${pct(belum.length, units.length)}%`} color="text-amber-400" onClick={() => setDrill({ title: 'Belum Servis', units: belum })} />
        <Metric label="Gagal Servis" value={gagal.length.toLocaleString('id-ID')} sub={`${pct(gagal.length, units.length)}%`} color="text-rose-400" onClick={() => setDrill({ title: 'Gagal Servis', units: gagal })} />
        <Metric label="Servis Hari Ini" value={todayUnits.length} sub={`Progres total ${pct(sudah.length + gagal.length, units.length)}%`} color="text-sky-400" onClick={() => setDrill({ title: 'Servis Hari Ini', units: todayUnits })} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className={cls('rounded-2xl border p-4 xl:col-span-2', T.card)}>
          <h3 className="mb-3 text-lg font-bold">Progres SPK</h3>
          <div className="max-h-[52vh] overflow-auto">
            <table className="min-w-full text-sm">
              <thead><tr className={cls('text-left text-xs uppercase', T.muted)}><th className="py-1">No. SPK</th><th>Status</th><th className="text-right">Unit</th><th className="text-right">Sudah</th><th className="text-right">Gagal</th><th className="text-right">Belum</th><th className="w-1/3 pl-4">Progres</th></tr></thead>
              <tbody>
                {spks.map((sp) => {
                  const us = units.filter((u) => u.spkId === sp.id);
                  const sd = us.filter((u) => u.status === 'SUDAH SERVIS').length;
                  const gg = us.filter((u) => u.status === 'TIDAK DAPAT DISERVIS').length;
                  if (!us.length && (branch || pnm || term)) return null;
                  const p = pct(sd + gg, us.length);
                  return (
                    <tr key={sp.id} className={cls('cursor-pointer border-t', T.row)} onClick={() => setDrill({ title: `SPK ${sp.nomorSPK}`, units: us })}>
                      <td className="py-2 font-bold">{sp.nomorSPK}</td><td className="text-xs">{sp.statusSPK}</td>
                      <td className="text-right">{us.length}</td><td className="text-right text-emerald-400">{sd}</td><td className="text-right text-rose-400">{gg}</td><td className="text-right text-amber-400">{us.length - sd - gg}</td>
                      <td className="pl-4"><div className="flex items-center gap-2"><div className={cls('h-3 flex-1 overflow-hidden rounded-full', dark ? 'bg-slate-800' : 'bg-slate-200')}><div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-500" style={{ width: `${p}%` }} /></div><span className="w-12 text-right font-bold">{p}%</span></div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!spks.length && <p className={cls('py-6 text-center', T.muted)}>Tidak ada SPK.</p>}
          </div>
        </div>
        <div className="space-y-4">
          <div className={cls('rounded-2xl border p-4', T.card)}>
            <h3 className="mb-2 text-lg font-bold">Leaderboard Cabang</h3>
            <div className="max-h-[28vh] space-y-2 overflow-y-auto">
              {byBranch.map((b, i) => (
                <div key={b.name}>
                  <div className="flex justify-between text-sm"><span><b className={T.muted}>{i + 1}.</b> {b.name}</span><span className="font-bold">{pct(b.sudah + b.gagal, b.total)}%</span></div>
                  <div className={cls('h-2 overflow-hidden rounded-full', dark ? 'bg-slate-800' : 'bg-slate-200')}><div className="h-full bg-emerald-500" style={{ width: `${pct(b.sudah + b.gagal, b.total)}%` }} /></div>
                </div>
              ))}
            </div>
          </div>
          <div className={cls('rounded-2xl border p-4', T.card)}>
            <h3 className="mb-2 text-lg font-bold">Top Mekanik</h3>
            {mechanics.map(([n, c], i) => (
              <div key={n} className={cls('flex justify-between border-t py-1 text-sm', T.row)}><span><b className={T.muted}>{i + 1}.</b> {n}</span><b className="text-emerald-400">{c}</b></div>
            ))}
            {!mechanics.length && <p className={cls('text-sm', T.muted)}>Belum ada data.</p>}
          </div>
        </div>
      </div>

      {drill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setDrill(null)}>
          <div className={cls('flex max-h-[90vh] w-full max-w-6xl flex-col rounded-2xl border', T.card)} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-inherit p-4"><b>{drill.title} ({drill.units.length})</b><button onClick={() => setDrill(null)}><X /></button></div>
            <div className="overflow-auto p-4">
              <table className="min-w-full text-sm">
                <thead><tr className={cls('text-left text-xs uppercase', T.muted)}><th>No. Polisi</th><th>Tipe</th><th>SPK</th><th>Cabang</th><th>Unit Mekaar</th><th>Status</th><th>Tgl Servis</th><th>Tgl Kunjungan</th></tr></thead>
                <tbody>
                  {drill.units.slice(0, 1000).map((u) => (
                    <tr key={u.id} className={cls('border-t', T.row)}>
                      <td className="py-1.5 font-bold">{u.stnkNoPolisi}</td><td>{u.namaType}</td><td>{u.nomorSPK}</td><td>{u.branchName}</td><td>{u.unitMekaar}</td>
                      <td className={u.status === 'SUDAH SERVIS' ? 'text-emerald-400' : u.status === 'BELUM SERVIS' ? 'text-amber-400' : 'text-rose-400'}>{u.status === 'TIDAK DAPAT DISERVIS' ? 'GAGAL SERVIS' : u.status}</td>
                      <td>{u.status === 'SUDAH SERVIS' ? formatLocalDateID(u.tglSvc) : ''}</td><td>{u.status === 'TIDAK DAPAT DISERVIS' ? formatLocalDateID(u.tanggalKunjungan) : ''}</td>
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
