import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Bike, CheckCircle2, Clock, FileText, XCircle, Gauge } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { getIncompleteReasons, isoToLocalYMD, pct, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { Modal, PageHeader, ProgressBar, SPKStatusBadge, StatCard } from '../ui';
import { UnitTable } from '../units';
import IncompleteUnitsModal from './IncompleteUnitsModal';

export function KPIDataTableModal({ title, units, onClose }: { title: string; units: Unit[]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={`${title} (${units.length})`} size="full">
      <UnitTable units={units} exportName={title.toLowerCase().replace(/\s+/g, '-')} />
    </Modal>
  );
}

export function useScopedUnits(scope: 'active' | 'all', branchId: string) {
  const { data } = useApp();
  return useMemo(() => {
    const activeSpk = new Set(data.spks.filter((s) => scope === 'all' || !['CLOSED', 'NON AKTIF'].includes(s.statusSPK)).map((s) => s.id));
    return data.units.filter((u) => activeSpk.has(u.spkId || '') && (!branchId || u.branchId === branchId));
  }, [data.units, data.spks, scope, branchId]);
}

export default function AdminDashboard() {
  const { data, user } = useApp();
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [branchId, setBranchId] = useState('');
  const [kpi, setKpi] = useState<{ title: string; units: Unit[] } | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const units = useScopedUnits(scope, branchId);
  const ho = isHORole(user);

  const sudah = units.filter((u) => u.status === 'SUDAH SERVIS');
  const belum = units.filter((u) => u.status === 'BELUM SERVIS');
  const gagal = units.filter((u) => u.status === 'TIDAK DAPAT DISERVIS');
  const unassigned = units.filter((u) => !u.branchId);
  const incomplete = units.filter((u) => getIncompleteReasons(u).length > 0);
  const spks = data.spks.filter((s) => scope === 'all' || !['CLOSED', 'NON AKTIF'].includes(s.statusSPK));

  const byBranch = useMemo(() => {
    const m = new Map<string, { name: string; sudah: number; gagal: number; belum: number; total: number }>();
    for (const u of units) {
      const k = u.branchName || 'Belum dialokasi';
      const e = m.get(k) || { name: k, sudah: 0, gagal: 0, belum: 0, total: 0 };
      e.total++;
      if (u.status === 'SUDAH SERVIS') e.sudah++; else if (u.status === 'TIDAK DAPAT DISERVIS') e.gagal++; else e.belum++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [units]);

  const byArea = useMemo(() => {
    const m = new Map<string, { name: string; total: number; done: number }>();
    for (const u of units) {
      const k = u.area || '-';
      const e = m.get(k) || { name: k, total: 0, done: 0 };
      e.total++; if (u.status !== 'BELUM SERVIS') e.done++;
      m.set(k, e);
    }
    return [...m.values()].map((e) => ({ ...e, pct: pct(e.done, e.total) })).sort((a, b) => b.total - a.total);
  }, [units]);

  const trend = useMemo(() => {
    const days: { date: string; label: string; servis: number; gagal: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const ymd = todayYMD(d);
      days.push({ date: ymd, label: `${d.getDate()}/${d.getMonth() + 1}`, servis: 0, gagal: 0 });
    }
    const idx = new Map(days.map((d, i) => [d.date, i]));
    for (const u of units) {
      if (u.status === 'SUDAH SERVIS') { const i = idx.get(u.tglSvc || isoToLocalYMD(u.serviceCompletedAt)); if (i !== undefined) days[i].servis++; }
      if (u.status === 'TIDAK DAPAT DISERVIS') { const i = idx.get(u.tanggalKunjungan); if (i !== undefined) days[i].gagal++; }
    }
    return days;
  }, [units]);

  const outstanding = [...spks].filter((s) => s.totalBelumServis > 0).sort((a, b) => b.totalBelumServis - a.totalBelumServis).slice(0, 8);
  const pie = [
    { name: 'Sudah Servis', value: sudah.length, color: '#10b981' },
    { name: 'Gagal Servis', value: gagal.length, color: '#f43f5e' },
    { name: 'Belum Servis', value: belum.length, color: '#94a3b8' },
  ];

  return (
    <div>
      <PageHeader title={ho ? 'Dashboard KPI Nasional' : `Dashboard Cabang ${user!.branchName || ''}`} subtitle="Ringkasan progres servis armada Mekaar"
        actions={<>
          <select className="input w-auto" value={scope} onChange={(e) => setScope(e.target.value as any)}>
            <option value="active">SPK Aktif</option><option value="all">Semua SPK</option>
          </select>
          {ho && (
            <select className="input w-auto" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">Semua Cabang</option>
              {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
            </select>
          )}
        </>} />

      {incomplete.length > 0 && (
        <button onClick={() => setShowIncomplete(true)} className="mb-4 flex w-full items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-800 hover:bg-amber-100">
          <AlertTriangle size={20} />
          <span><b>{incomplete.length} unit</b> memiliki data kendaraan belum lengkap (No Rangka/Mesin, Cabang PNM, Tahun, Unit Luar SPK, Motor Tambahan). Klik untuk melengkapi.</span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="SPK" value={spks.length} icon={<FileText size={20} />} color="violet" />
        <StatCard label="Total Unit" value={units.length.toLocaleString('id-ID')} icon={<Bike size={20} />} onClick={() => setKpi({ title: 'Total Unit', units })} />
        <StatCard label="Sudah Servis" value={sudah.length.toLocaleString('id-ID')} sub={`${pct(sudah.length, units.length)}%`} icon={<CheckCircle2 size={20} />} color="emerald" onClick={() => setKpi({ title: 'Sudah Servis', units: sudah })} />
        <StatCard label="Belum Servis" value={belum.length.toLocaleString('id-ID')} sub={`${pct(belum.length, units.length)}%`} icon={<Clock size={20} />} color="amber" onClick={() => setKpi({ title: 'Belum Servis', units: belum })} />
        <StatCard label="Gagal Servis" value={gagal.length.toLocaleString('id-ID')} sub={`${pct(gagal.length, units.length)}%`} icon={<XCircle size={20} />} color="rose" onClick={() => setKpi({ title: 'Gagal Servis', units: gagal })} />
        <StatCard label="Progres" value={`${pct(sudah.length + gagal.length, units.length)}%`} sub={unassigned.length ? `${unassigned.length} belum dialokasi` : 'tertangani'} icon={<Gauge size={20} />} color="sky"
          onClick={unassigned.length ? () => setKpi({ title: 'Belum Dialokasi', units: unassigned }) : undefined} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-4 xl:col-span-2">
          <h3 className="mb-2 font-bold">Progres per Cabang Bengkel</h3>
          <div style={{ height: Math.max(260, byBranch.length * 34) }}>
            <ResponsiveContainer>
              <BarChart data={byBranch} layout="vertical" margin={{ left: 30 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                <Tooltip /><Legend />
                <Bar dataKey="sudah" name="Sudah" stackId="a" fill="#10b981" />
                <Bar dataKey="gagal" name="Gagal" stackId="a" fill="#f43f5e" />
                <Bar dataKey="belum" name="Belum" stackId="a" fill="#cbd5e1" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <h3 className="mb-2 font-bold">Komposisi Status</h3>
          <div className="h-64">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={pie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
                  {pie.map((p) => <Cell key={p.name} fill={p.color} />)}
                </Pie>
                <Tooltip /><Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4 xl:col-span-2">
          <h3 className="mb-2 font-bold">Tren Harian (14 hari)</h3>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} />
                <Tooltip /><Legend />
                <Line type="monotone" dataKey="servis" name="Sudah Servis" stroke="#10b981" strokeWidth={2} />
                <Line type="monotone" dataKey="gagal" name="Gagal (kunjungan)" stroke="#f43f5e" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <h3 className="mb-2 font-bold">Progres per Area</h3>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {byArea.map((a) => (
              <div key={a.name}>
                <div className="flex justify-between text-xs"><span className="font-semibold">{a.name}</span><span>{a.done}/{a.total} · {a.pct}%</span></div>
                <ProgressBar value={a.pct} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card mt-4 p-4">
        <h3 className="mb-2 font-bold">SPK Outstanding Tertinggi</h3>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">No. SPK</th><th>Cabang</th><th>Status</th><th>Belum</th><th className="w-48">Progres</th></tr></thead>
            <tbody>
              {outstanding.map((s) => (
                <tr key={s.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                  onClick={() => setKpi({ title: `Belum Servis SPK ${s.nomorSPK}`, units: units.filter((u) => u.spkId === s.id && u.status === 'BELUM SERVIS') })}>
                  <td className="py-2 font-semibold">{s.nomorSPK}</td>
                  <td>{s.assignedBranches.map((b) => data.branches.find((x) => x.id === b)?.branchName).filter(Boolean).join(', ') || s.branchName || '-'}</td>
                  <td><SPKStatusBadge status={s.statusSPK} /></td>
                  <td className="font-bold text-amber-600">{s.totalBelumServis}</td>
                  <td><div className="flex items-center gap-2"><ProgressBar value={s.completionPercentage} /><span className="text-xs">{s.completionPercentage}%</span></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!outstanding.length && <p className="py-4 text-center text-sm text-slate-400">Tidak ada SPK outstanding.</p>}
        </div>
      </div>

      {kpi && <KPIDataTableModal title={kpi.title} units={kpi.units} onClose={() => setKpi(null)} />}
      {showIncomplete && <IncompleteUnitsModal units={incomplete} onClose={() => setShowIncomplete(false)} />}
    </div>
  );
}
