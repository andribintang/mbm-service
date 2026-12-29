import { useMemo, useState } from 'react';
import { Activity, CheckCircle2, Users, XCircle, Clock } from 'lucide-react';
import { useApp } from '../../lib/store';
import { formatDateTime, isoToLocalYMD, pct, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { PageHeader, ProgressBar, SPKStatusBadge, StatCard, StatusBadge } from '../ui';
import { KPIDataTableModal, useScopedUnits } from './AdminDashboard';

/** Control Tower: pemantauan real-time aktivitas servis hari ini. */
export default function AdminMonitoring() {
  const { data } = useApp();
  const today = todayYMD();
  const units = useScopedUnits('active', '');
  const [kpi, setKpi] = useState<{ title: string; units: Unit[] } | null>(null);

  const servisToday = units.filter((u) => u.status === 'SUDAH SERVIS' && (u.tglSvc === today || isoToLocalYMD(u.serviceCompletedAt) === today));
  const gagalToday = units.filter((u) => u.status === 'TIDAK DAPAT DISERVIS' && u.tanggalKunjungan === today);
  const logsToday = data.serviceLogs.filter((l) => isoToLocalYMD(l.timestamp) === today);
  const activeMech = new Set(logsToday.map((l) => l.updatedBy)).size;

  const leaderboard = useMemo(() => {
    const m = new Map<string, { name: string; branch: string; done: number; fail: number }>();
    for (const l of logsToday) {
      if (l.action !== 'SERVICE_COMPLETED' && l.action !== 'SERVICE_FAILED') continue;
      const k = l.updatedBy || '-';
      const e = m.get(k) || { name: l.updatedByName || '-', branch: l.branchName || '-', done: 0, fail: 0 };
      if (l.action === 'SERVICE_COMPLETED') e.done++; else e.fail++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.done + b.fail - (a.done + a.fail));
  }, [logsToday]);

  const branchProgress = useMemo(() => {
    const m = new Map<string, { name: string; total: number; done: number; today: number }>();
    const todaySet = new Set(servisToday);
    for (const u of units) {
      const k = u.branchName || 'Belum dialokasi';
      const e = m.get(k) || { name: k, total: 0, done: 0, today: 0 };
      e.total++;
      if (u.status !== 'BELUM SERVIS') e.done++;
      if (todaySet.has(u)) e.today++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => pct(b.done, b.total) - pct(a.done, a.total));
  }, [units, servisToday]);

  const activeSpks = data.spks.filter((s) => !['CLOSED', 'NON AKTIF'].includes(s.statusSPK));

  return (
    <div>
      <PageHeader title="Control Tower Monitoring" subtitle={`Pemantauan real-time · ${formatDateTime(new Date().toISOString())} · data otomatis diperbarui`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Servis Hari Ini" value={servisToday.length} icon={<CheckCircle2 size={20} />} color="emerald" onClick={() => setKpi({ title: 'Servis Hari Ini', units: servisToday })} />
        <StatCard label="Gagal Hari Ini" value={gagalToday.length} icon={<XCircle size={20} />} color="rose" onClick={() => setKpi({ title: 'Gagal Servis Hari Ini', units: gagalToday })} />
        <StatCard label="Aktivitas Hari Ini" value={logsToday.length} icon={<Activity size={20} />} color="sky" />
        <StatCard label="Mekanik Aktif" value={activeMech} icon={<Users size={20} />} color="violet" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-4 xl:col-span-2">
          <h3 className="mb-3 flex items-center gap-2 font-bold"><Clock size={16} />Antrian Aktivitas Terbaru</h3>
          <div className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
            {data.serviceLogs.slice(0, 60).map((l) => (
              <div key={l.id} className="flex items-start gap-3 py-2 text-sm">
                <div className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${l.action === 'SERVICE_COMPLETED' ? 'bg-emerald-500' : l.action === 'SERVICE_FAILED' ? 'bg-rose-500' : l.action === 'MOVE_UNIT' || l.action === 'CHANGE_BRANCH' ? 'bg-sky-500' : 'bg-slate-400'}`} />
                <div className="min-w-0 flex-1">
                  <div><b>{l.stnkNoPolisi}</b> <span className="text-slate-500">{l.namaType}</span> {l.statusAfter && l.action !== 'MOVE_UNIT' && l.action !== 'CHANGE_BRANCH' && <StatusBadge status={l.statusAfter} />}
                    {l.action === 'MOVE_UNIT' && <span className="rounded bg-sky-100 px-1.5 text-[11px] font-bold text-sky-700">PINDAH UNIT</span>}
                    {l.action === 'CHANGE_BRANCH' && <span className="rounded bg-sky-100 px-1.5 text-[11px] font-bold text-sky-700">UBAH CABANG</span>}</div>
                  <div className="text-xs text-slate-500">{l.updatedByName} · {l.branchName || '-'} · {l.unitMekaar || '-'} · SPK {l.nomorSPK}</div>
                  {l.keterangan && <div className="text-xs text-slate-600">{l.keterangan}</div>}
                </div>
                <div className="shrink-0 text-xs text-slate-400">{formatDateTime(l.timestamp)}</div>
              </div>
            ))}
            {!data.serviceLogs.length && <p className="py-6 text-center text-sm text-slate-400">Belum ada aktivitas.</p>}
          </div>
        </div>
        <div className="space-y-4">
          <div className="card p-4">
            <h3 className="mb-2 font-bold">Leaderboard Mekanik Hari Ini</h3>
            {leaderboard.map((m, i) => (
              <div key={i} className="flex items-center gap-2 border-t border-slate-100 py-1.5 text-sm">
                <span className="w-5 font-bold text-slate-400">{i + 1}</span>
                <div className="min-w-0 flex-1"><div className="truncate font-semibold">{m.name}</div><div className="truncate text-xs text-slate-500">{m.branch}</div></div>
                <span className="font-bold text-emerald-600">{m.done}</span>/<span className="font-bold text-rose-600">{m.fail}</span>
              </div>
            ))}
            {!leaderboard.length && <p className="text-sm text-slate-400">Belum ada eksekusi hari ini.</p>}
          </div>
          <div className="card p-4">
            <h3 className="mb-2 font-bold">Progres Cabang</h3>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {branchProgress.map((b) => (
                <div key={b.name}>
                  <div className="flex justify-between text-xs"><span className="font-semibold">{b.name}</span><span>{b.done}/{b.total} · +{b.today} hari ini</span></div>
                  <ProgressBar value={pct(b.done, b.total)} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="card mt-4 p-4">
        <h3 className="mb-2 font-bold">Progres SPK Aktif</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {activeSpks.map((s) => (
            <button key={s.id} className="rounded-lg border border-slate-200 p-3 text-left hover:bg-slate-50" onClick={() => setKpi({ title: `SPK ${s.nomorSPK}`, units: units.filter((u) => u.spkId === s.id) })}>
              <div className="flex items-center justify-between"><b className="text-sm">{s.nomorSPK}</b><SPKStatusBadge status={s.statusSPK} /></div>
              <div className="my-1 text-xs text-slate-500">{s.totalSudahServis} sudah · {s.totalTidakDapatDiservis} gagal · {s.totalBelumServis} belum · {s.totalUnit} unit</div>
              <ProgressBar value={s.completionPercentage} />
            </button>
          ))}
        </div>
      </div>
      {kpi && <KPIDataTableModal title={kpi.title} units={kpi.units} onClose={() => setKpi(null)} />}
    </div>
  );
}
