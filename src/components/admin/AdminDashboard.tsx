import { useMemo, useState, type ReactNode } from 'react';
import { Area, AreaChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Bike, CheckCircle2, Clock, FileText, XCircle } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { cls, formatLocalDateID, getIncompleteReasons, isoToLocalYMD, pct, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { Modal, PageHeader, ProgressBar, SPKStatusBadge, StatCard } from '../ui';
import { UnitTable } from '../units';
import IncompleteUnitsModal from './IncompleteUnitsModal';

export type KpiGroup = { key: string; label: string; units: Unit[]; note?: ReactNode };

/** Modal tabel unit. `groups` opsional: tampilkan filter segmen (mis. milik cabang vs bebas diambil). */
export function KPIDataTableModal({ title, units, groups, note, onClose }: { title: string; units: Unit[]; groups?: KpiGroup[]; note?: ReactNode; onClose: () => void }) {
  const [tab, setTab] = useState('all');
  const active = groups?.find((g) => g.key === tab);
  const rows = active ? active.units : units;
  return (
    <Modal open onClose={onClose} title={`${title} (${units.length})`} size="full">
      {note && <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">{note}</div>}
      {groups && groups.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {[{ key: 'all', label: 'Semua', units } as KpiGroup, ...groups].map((g) => (
            <button key={g.key} type="button" onClick={() => setTab(g.key)}
              className={cls('rounded-full px-3 py-1 text-xs font-semibold ring-1 transition',
                tab === g.key ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
              {g.label} <span className="tabular-nums opacity-80">({g.units.length.toLocaleString('id-ID')})</span>
            </button>
          ))}
        </div>
      )}
      {active?.note && <p className="mb-2 text-xs text-slate-500">{active.note}</p>}
      <UnitTable units={rows} exportName={`${title}${active ? `-${active.label}` : ''}`.toLowerCase().replace(/\s+/g, '-')} />
    </Modal>
  );
}

export function useScopedUnits(scope: 'active' | 'all', branchId: string) {
  const { data } = useApp();
  return useMemo(() => {
    const activeSpk = new Set(data.spks.filter((s) => scope === 'all' || !['CLOSED', 'NON AKTIF'].includes(s.statusSPK)).map((s) => s.id));
    // Filter cabang: unit milik cabang + unit "bebas diambil" (belum servis, tanpa cabang) dari SPK yang menugaskan cabang itu
    const poolSpk = new Set(branchId ? data.spks.filter((s) => (s.poolBranches || []).includes(branchId)).map((s) => s.id) : []);
    return data.units.filter((u) => activeSpk.has(u.spkId || '') && (!branchId || u.branchId === branchId
      || (!u.branchId && u.status === 'BELUM SERVIS' && poolSpk.has(u.spkId || ''))));
  }, [data.units, data.spks, scope, branchId]);
}

export default function AdminDashboard() {
  const { data, user } = useApp();
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [branchId, setBranchId] = useState('');
  const [kpi, setKpi] = useState<{ title: string; units: Unit[]; groups?: KpiGroup[]; note?: ReactNode } | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const units = useScopedUnits(scope, branchId);
  const ho = isHORole(user);
  const today = todayYMD();
  const yest = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return todayYMD(d); })();
  const month = today.slice(0, 7);

  const sudah = units.filter((u) => u.status === 'SUDAH SERVIS');
  const belum = units.filter((u) => u.status === 'BELUM SERVIS');
  const gagal = units.filter((u) => u.status === 'TIDAK DAPAT DISERVIS');
  // Unit tanpa cabang di SPK yang punya bengkel ditugaskan = "bebas diambil", bukan belum dialokasi
  const pooled = new Set(data.spks.filter((s) => (s.poolBranches || []).length).map((s) => s.id));
  const freeUnits = units.filter((u) => !u.branchId && pooled.has(u.spkId || ''));
  const unassigned = units.filter((u) => !u.branchId && !pooled.has(u.spkId || ''));
  const incomplete = units.filter((u) => getIncompleteReasons(u).length > 0);
  const spks = data.spks.filter((s) => scope === 'all' || !['CLOSED', 'NON AKTIF'].includes(s.statusSPK));
  const svcDate = (u: Unit) => u.tglSvc || isoToLocalYMD(u.serviceCompletedAt);
  const servisToday = sudah.filter((u) => svcDate(u) === today);
  const servisYest = sudah.filter((u) => svcDate(u) === yest);
  const gagalToday = gagal.filter((u) => u.tanggalKunjungan === today);
  const progress = pct(sudah.length + gagal.length, units.length);


  // Target vs Actual per cabang: unit milik cabang = target penuh; unit "bebas diambil" dibagi rata
  // ke bengkel yang ditugaskan di SPK-nya. Actual = unit SUDAH SERVIS milik cabang.
  const targets = useMemo(() => {
    const poolOf = new Map(data.spks.map((s) => [s.id, s.poolBranches || []]));
    const m = new Map<string, { id: string; name: string; target: number; actual: number; gagal: number }>();
    const row = (id: string) => {
      if (!m.has(id)) m.set(id, { id, name: data.branches.find((b) => b.id === id)?.branchName || '?', target: 0, actual: 0, gagal: 0 });
      return m.get(id)!;
    };
    for (const u of units) {
      if (u.branchId) {
        const e = row(u.branchId);
        e.target++;
        if (u.status === 'SUDAH SERVIS') e.actual++; else if (u.status === 'TIDAK DAPAT DISERVIS') e.gagal++;
      } else if (u.status === 'BELUM SERVIS') {
        // Unit tanpa cabang yang sudah diproses (mis. Admin HO tanpa kolom bengkel) tidak lagi bisa diambil
        const pool = poolOf.get(u.spkId || '') || [];
        pool.forEach((b) => { row(b).target += 1 / pool.length; });
      }
    }
    // Dengan filter cabang, unit bebas diambil juga dibagi ke bengkel lain: tampilkan baris cabang terpilih saja
    return [...m.values()].filter((e) => !branchId || e.id === branchId).map((e) => ({ ...e, target: Math.round(e.target * 10) / 10, pct: pct(e.actual, e.target) }))
      .sort((a, b) => b.target - a.target);
  }, [units, data.spks, data.branches]);
  // Klik baris target: unit milik cabang + unit "bebas diambil" dari SPK yang menugaskan cabang ini,
  // agar cabang yang targetnya seluruhnya dari pool (mis. belum ambil unit) tetap menampilkan datanya.
  const openBranchTarget = (e: { id: string; name: string; target: number }) => {
    const poolOf = new Map(data.spks.map((s) => [s.id, s.poolBranches || []]));
    const own = units.filter((u) => u.branchId === e.id);
    const free = units.filter((u) => !u.branchId && u.status === 'BELUM SERVIS' && (poolOf.get(u.spkId || '') || []).includes(e.id));
    const share = Math.round(free.reduce((a, u) => a + 1 / (poolOf.get(u.spkId || '') || [1]).length, 0) * 10) / 10;
    const n = (x: number) => x.toLocaleString('id-ID');
    setKpi({
      title: `Target ${e.name}`,
      units: [...own, ...free],
      note: <>Target <b>{n(e.target)}</b> = <b>{n(own.length)}</b> unit milik cabang + bagian rata <b>{n(share)}</b> dari <b>{n(free.length)}</b> unit “bebas diambil”.
        Unit bebas diambil belum dikerjakan bengkel mana pun dan juga bisa diambil bengkel lain yang ditugaskan di SPK yang sama; begitu diservis, unit pindah ke cabang yang mengerjakannya.</>,
      groups: [
        { key: 'own', label: 'Milik cabang', units: own },
        { key: 'free', label: 'Bebas diambil', units: free, note: 'Unit di SPK multi-bengkel yang belum diambil. Kolom Bengkel menampilkan “Bebas diambil”; arahkan kursor untuk melihat bengkel yang bisa mengerjakan.' },
      ],
    });
  };
  const totalTarget = targets.reduce((a, e) => a + e.target, 0);
  const totalActual = targets.reduce((a, e) => a + e.actual, 0);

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
      days.push({ date: todayYMD(d), label: `${d.getDate()}/${d.getMonth() + 1}`, servis: 0, gagal: 0 });
    }
    const idx = new Map(days.map((d, i) => [d.date, i]));
    for (const u of units) {
      if (u.status === 'SUDAH SERVIS') { const i = idx.get(svcDate(u)); if (i !== undefined) days[i].servis++; }
      if (u.status === 'TIDAK DAPAT DISERVIS') { const i = idx.get(u.tanggalKunjungan); if (i !== undefined) days[i].gagal++; }
    }
    return days;
  }, [units]); // eslint-disable-line react-hooks/exhaustive-deps
  const avg7 = Math.round(trend.slice(-7).reduce((a, d) => a + d.servis, 0) / 7 * 10) / 10;
  const etaDays = avg7 > 0 ? Math.ceil(belum.length / avg7) : null;

  // Target berbasis deadline SPK: tiap unit belum servis harus selesai sebelum SPK-nya kedaluwarsa.
  // Laju dibutuhkan = nilai terbesar dari (unit dgn deadline ≤ D) / sisa hari ke D, untuk setiap deadline D.
  const deadline = useMemo(() => {
    const spkEnd = new Map(data.spks.map((s) => [s.id, s.masaBerlaku || '']));
    const byDate = new Map<string, number>();
    let noDate = 0;
    for (const u of belum) {
      const d = spkEnd.get(u.spkId || '') || '';
      if (d) byDate.set(d, (byDate.get(d) || 0) + 1); else noDate++;
    }
    const dates = [...byDate.keys()].sort();
    if (!dates.length) return null;
    let cum = 0, need = 0, overdue = 0;
    for (const d of dates) {
      cum += byDate.get(d)!;
      const left = daysBetween(today, d) + 1; // hari ini ikut dihitung
      if (left <= 0) { overdue += byDate.get(d)!; continue; }
      need = Math.max(need, (cum - overdue) / left);
    }
    const last = dates[dates.length - 1];
    return { last, daysLeft: daysBetween(today, last), need: Math.ceil(need * 10) / 10, overdue, noDate };
  }, [belum, data.spks, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const onTrack = deadline ? deadline.overdue === 0 && avg7 >= deadline.need : true;

  const topMechanics = useMemo(() => {
    const m = new Map<string, number>();
    sudah.filter((u) => svcDate(u).startsWith(month)).forEach((u) => { const k = u.serviceCompletedBy || u.updatedByName || '-'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [sudah, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const topKendala = useMemo(() => {
    const m = new Map<string, Unit[]>();
    gagal.forEach((u) => { const k = u.alasanKendala || 'Lainnya'; m.set(k, [...(m.get(k) || []), u]); });
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  }, [gagal]);

  // SPK yang hampir habis masa berlaku (≤ 7 hari) & masih ada unit belum servis
  const expiring = spks.filter((s) => s.masaBerlaku && s.totalBelumServis > 0 && daysBetween(today, s.masaBerlaku) <= 7)
    .sort((a, b) => String(a.masaBerlaku).localeCompare(String(b.masaBerlaku)));
  const pendingReq = data.unitRequests.filter((r) => r.requestStatus === 'PENDING').length;
  const pendingUsers = ho ? data.users.filter((u) => u.accountStatus === 'PENDING_APPROVAL').length : 0;

  const outstanding = [...spks].filter((s) => s.totalBelumServis > 0).sort((a, b) => b.totalBelumServis - a.totalBelumServis).slice(0, 8);
  const pie = [
    { name: 'Sudah Servis', value: sudah.length, color: '#10b981' },
    { name: 'Gagal Servis', value: gagal.length, color: '#f43f5e' },
    { name: 'Belum Servis', value: belum.length, color: '#f59e0b' },
  ];
  const delta = servisToday.length - servisYest.length;

  const alerts: { tone: 'amber' | 'rose' | 'sky'; text: ReactNode; onClick?: () => void; href?: string }[] = [];
  expiring.forEach((s) => alerts.push({
    tone: daysBetween(today, s.masaBerlaku!) < 0 ? 'rose' : 'amber',
    text: <>SPK <b>{s.nomorSPK}</b> {daysBetween(today, s.masaBerlaku!) < 0 ? 'sudah lewat masa berlaku' : `berakhir ${daysBetween(today, s.masaBerlaku!) === 0 ? 'hari ini' : `dalam ${daysBetween(today, s.masaBerlaku!)} hari`}`} — <b>{s.totalBelumServis}</b> unit belum servis</>,
    onClick: () => setKpi({ title: `Belum Servis SPK ${s.nomorSPK}`, units: units.filter((u) => u.spkId === s.id && u.status === 'BELUM SERVIS') }),
  }));
  if (pendingReq) alerts.push({ tone: 'sky', text: <><b>{pendingReq}</b> motor baru dari mekanik menunggu verifikasi</>, href: '#/requests' });
  if (pendingUsers) alerts.push({ tone: 'sky', text: <><b>{pendingUsers}</b> akun baru menunggu persetujuan</>, href: '#/users' });
  if (unassigned.length) alerts.push({ tone: 'amber', text: <><b>{unassigned.length}</b> unit belum dialokasi ke cabang bengkel</>, onClick: () => setKpi({ title: 'Belum Dialokasi', units: unassigned }) });
  if (incomplete.length) alerts.push({ tone: 'amber', text: <><b>{incomplete.length}</b> unit datanya belum lengkap</>, onClick: () => setShowIncomplete(true) });

  return (
    <div>
      <PageHeader title={ho ? 'Dashboard Nasional' : `Dashboard ${user!.branchName || 'Cabang'}`} subtitle={`${formatLocalDateID(today)} · ringkasan progres servis armada Mekaar`}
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

      {/* Hero ringkas */}
      <div className="relative mb-4 overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-ink-800 to-brand-900 p-5 text-white shadow-[var(--shadow-lift)] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="relative grid items-center gap-6 md:grid-cols-[auto_1fr]">
          <Ring value={progress} />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <HeroStat label="Servis hari ini" value={servisToday.length} sub={delta === 0 ? 'sama dgn kemarin' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} vs kemarin`} subTone={delta >= 0 ? 'text-emerald-300' : 'text-rose-300'} onClick={() => setKpi({ title: 'Servis Hari Ini', units: servisToday })} />
            <HeroStat label="Kendala hari ini" value={gagalToday.length} sub="kunjungan gagal" onClick={() => setKpi({ title: 'Gagal Servis Hari Ini', units: gagalToday })} />
            <HeroStat label="Rata-rata 7 hari" value={avg7} sub="unit / hari" />
            {deadline ? (
              <HeroStat label="Deadline SPK"
                value={deadline.daysLeft < 0 ? `Lewat ${-deadline.daysLeft} hari` : deadline.daysLeft === 0 ? 'Hari ini' : `${deadline.daysLeft} hari lagi`}
                sub={deadline.overdue
                  ? `${deadline.overdue.toLocaleString('id-ID')} unit lewat masa berlaku SPK`
                  : `butuh ${deadline.need.toLocaleString('id-ID')} unit/hari · ${onTrack ? 'laju cukup' : 'laju kurang'}`}
                subTone={onTrack ? 'text-emerald-300' : 'text-rose-300'}
                title={`SPK aktif terakhir berakhir ${formatLocalDateID(deadline.last)}. ${belum.length.toLocaleString('id-ID')} unit belum servis.${etaDays != null ? ` Dengan laju 7 hari terakhir (${avg7}/hari) perkiraan selesai ${etaDays} hari lagi.` : ''}${deadline.noDate ? ` ${deadline.noDate} unit di SPK tanpa masa berlaku.` : ''}`}
                onClick={() => setKpi({ title: 'Belum Servis', units: belum })} />
            ) : (
              <HeroStat label="Estimasi selesai" value={etaDays == null ? '—' : `${etaDays} hari`} sub={`${belum.length.toLocaleString('id-ID')} unit tersisa · laju 7 hari`} />
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Total Unit" value={units.length.toLocaleString('id-ID')} sub={`${spks.length} SPK`} icon={<Bike size={20} />} color="violet" onClick={() => setKpi({ title: 'Total Unit', units })} />
        <StatCard label="Sudah Servis" value={sudah.length.toLocaleString('id-ID')} sub={`${pct(sudah.length, units.length)}% dari total`} icon={<CheckCircle2 size={20} />} color="emerald" onClick={() => setKpi({ title: 'Sudah Servis', units: sudah })} />
        <StatCard label="Belum Servis" value={belum.length.toLocaleString('id-ID')} sub={`${pct(belum.length, units.length)}% dari total`} icon={<Clock size={20} />} color="amber" onClick={() => setKpi({ title: 'Belum Servis', units: belum })} />
        <StatCard label="Gagal Servis" value={gagal.length.toLocaleString('id-ID')} sub={`${pct(gagal.length, units.length)}% dari total`} icon={<XCircle size={20} />} color="rose" onClick={() => setKpi({ title: 'Gagal Servis', units: gagal })} />
        {unassigned.length > 0 || !freeUnits.length ? (
          <StatCard label="Belum Dialokasi" value={unassigned.length.toLocaleString('id-ID')} sub={freeUnits.length ? `+ ${freeUnits.length.toLocaleString('id-ID')} bebas diambil` : 'tanpa cabang bengkel'} icon={<FileText size={20} />} color="sky"
            onClick={unassigned.length ? () => setKpi({ title: 'Belum Dialokasi', units: unassigned }) : undefined} />
        ) : (
          <StatCard label="Bebas Diambil" value={freeUnits.length.toLocaleString('id-ID')} sub="belum diambil bengkel" icon={<FileText size={20} />} color="sky"
            onClick={() => setKpi({ title: 'Bebas Diambil', units: freeUnits })} />
        )}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="card p-4 xl:col-span-2">
          <SectionTitle title="Tren servis 14 hari" sub="Jumlah unit selesai & gagal per hari" />
          <div className="h-64">
            <ResponsiveContainer>
              <AreaChart data={trend} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="gSvc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.35} /><stop offset="100%" stopColor="#10b981" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gFail" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f43f5e" stopOpacity={0.25} /><stop offset="100%" stopColor="#f43f5e" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="servis" name="Sudah Servis" stroke="#10b981" strokeWidth={2.5} fill="url(#gSvc)" />
                <Area type="monotone" dataKey="gagal" name="Gagal (kunjungan)" stroke="#f43f5e" strokeWidth={2} fill="url(#gFail)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <SectionTitle title="Perlu perhatian" sub={alerts.length ? `${alerts.length} hal` : 'Semua aman'} />
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {alerts.map((a, i) => {
              const tone = { amber: 'border-amber-200 bg-amber-50 text-amber-900', rose: 'border-rose-200 bg-rose-50 text-rose-900', sky: 'border-sky-200 bg-sky-50 text-sky-900' }[a.tone];
              const inner = <><AlertTriangle size={15} className="mt-0.5 shrink-0" /><span>{a.text}</span></>;
              return a.href
                ? <a key={i} href={a.href} className={`flex gap-2 rounded-xl border p-2.5 text-sm transition hover:brightness-[0.98] ${tone}`}>{inner}</a>
                : <button key={i} onClick={a.onClick} className={`flex w-full gap-2 rounded-xl border p-2.5 text-left text-sm transition hover:brightness-[0.98] ${tone}`}>{inner}</button>;
            })}
            {!alerts.length && <div className="flex flex-col items-center py-10 text-sm text-slate-400"><CheckCircle2 className="mb-2 text-emerald-400" />Tidak ada yang perlu ditindaklanjuti.</div>}
          </div>
        </div>

        <div className="card p-4 xl:col-span-2">
          <SectionTitle title="Target vs Actual per cabang bengkel" />
          <p className="-mt-2 mb-3 text-xs text-slate-500">Target = unit SPK milik cabang + bagian rata unit “bebas diambil” dari SPK yang ditugaskan ke cabang. Actual = unit sudah servis.</p>
          {targets.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Cabang</th><th className="px-3 text-right">Target</th><th className="px-3 text-right">Actual</th>
                  <th className="px-3 text-right">Gagal</th><th className="px-3 text-right">Sisa</th><th className="w-1/3 pl-3">Pencapaian</th>
                </tr></thead>
                <tbody>
                  {targets.map((e) => (
                    <tr key={e.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                      onClick={() => openBranchTarget(e)}>
                      <td className="py-2 pr-3 font-semibold">{e.name}</td>
                      <td className="px-3 text-right tabular-nums">{e.target.toLocaleString('id-ID')}</td>
                      <td className="px-3 text-right font-bold tabular-nums text-emerald-600">{e.actual.toLocaleString('id-ID')}</td>
                      <td className="px-3 text-right tabular-nums text-rose-600">{e.gagal.toLocaleString('id-ID')}</td>
                      <td className="px-3 text-right tabular-nums text-amber-600">{Math.max(0, Math.round((e.target - e.actual - e.gagal) * 10) / 10).toLocaleString('id-ID')}</td>
                      <td className="pl-3"><div className="flex items-center gap-2"><ProgressBar value={e.pct} /><span className="w-12 text-right text-xs font-bold tabular-nums">{e.pct}%</span></div></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t-2 border-slate-200 font-bold">
                  <td className="py-2 pr-3">Total</td>
                  <td className="px-3 text-right tabular-nums">{Math.round(totalTarget).toLocaleString('id-ID')}</td>
                  <td className="px-3 text-right tabular-nums text-emerald-600">{totalActual.toLocaleString('id-ID')}</td>
                  <td colSpan={2} />
                  <td className="pl-3"><div className="flex items-center gap-2"><ProgressBar value={pct(totalActual, totalTarget)} /><span className="w-12 text-right text-xs tabular-nums">{pct(totalActual, totalTarget)}%</span></div></td>
                </tr></tfoot>
              </table>
              {unassigned.length > 0 && <p className="mt-2 text-xs text-amber-700">{unassigned.length.toLocaleString('id-ID')} unit belum dialokasi ke bengkel mana pun (belum masuk target cabang).</p>}
            </div>
          ) : <p className="py-8 text-center text-sm text-slate-400">Belum ada unit yang ditugaskan ke cabang.</p>}
        </div>
        <div className="card p-4">
          <SectionTitle title="Komposisi status" />
          <div className="relative h-56">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={pie} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} paddingAngle={2} stroke="none">
                  {pie.map((p) => <Cell key={p.name} fill={p.color} />)}
                </Pie>
                <Tooltip contentStyle={TOOLTIP} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-extrabold tabular-nums">{units.length.toLocaleString('id-ID')}</span><span className="text-xs text-slate-500">unit</span>
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            {pie.map((p) => (
              <div key={p.name} className="flex items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} /><span className="flex-1 text-slate-600">{p.name}</span>
                <b className="tabular-nums">{p.value.toLocaleString('id-ID')}</b><span className="w-12 text-right text-xs text-slate-400">{pct(p.value, units.length)}%</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-4">
          <SectionTitle title="Mekanik teraktif bulan ini" sub="Unit selesai servis" />
          <div className="space-y-2.5">
            {topMechanics.map(([name, n], i) => (
              <div key={name} className="flex items-center gap-3">
                <span className={cls('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold', i === 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500')}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between text-sm"><span className="truncate font-semibold">{name}</span><b className="tabular-nums">{n}</b></div>
                  <ProgressBar value={pct(n, topMechanics[0][1])} className="mt-1 h-1.5" />
                </div>
              </div>
            ))}
            {!topMechanics.length && <p className="py-6 text-center text-sm text-slate-400">Belum ada servis bulan ini.</p>}
          </div>
        </div>
        <div className="card p-4">
          <SectionTitle title="Kendala terbanyak" sub="Alasan gagal servis" />
          <div className="space-y-2.5">
            {topKendala.map(([k, list]) => (
              <button key={k} className="block w-full text-left" onClick={() => setKpi({ title: `Kendala: ${k}`, units: list })}>
                <div className="flex justify-between text-sm"><span className="truncate">{k}</span><b className="tabular-nums text-rose-600">{list.length}</b></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-rose-400" style={{ width: `${pct(list.length, topKendala[0][1].length)}%` }} /></div>
              </button>
            ))}
            {!topKendala.length && <p className="py-6 text-center text-sm text-slate-400">Tidak ada kendala tercatat.</p>}
          </div>
        </div>
        <div className="card p-4">
          <SectionTitle title="Progres per area" />
          <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {byArea.map((a) => (
              <div key={a.name}>
                <div className="flex justify-between text-xs"><span className="font-semibold">{a.name}</span><span className="tabular-nums text-slate-500">{a.done}/{a.total} · {a.pct}%</span></div>
                <ProgressBar value={a.pct} className="mt-1" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card mt-4 p-4">
        <SectionTitle title="SPK dengan sisa unit terbanyak" sub="Klik baris untuk melihat unit yang belum servis" />
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr className="text-left"><th className="th pl-0">No. SPK</th><th className="th">Cabang</th><th className="th">Berlaku s/d</th><th className="th">Status</th><th className="th">Belum</th><th className="th w-48">Progres</th></tr></thead>
            <tbody>
              {outstanding.map((s) => (
                <tr key={s.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                  onClick={() => setKpi({ title: `Belum Servis SPK ${s.nomorSPK}`, units: units.filter((u) => u.spkId === s.id && u.status === 'BELUM SERVIS') })}>
                  <td className="py-2.5 font-semibold">{s.nomorSPK}</td>
                  <td className="td max-w-[220px] truncate">{s.assignedBranches.map((b) => data.branches.find((x) => x.id === b)?.branchName).filter(Boolean).join(', ') || s.branchName || '-'}</td>
                  <td className="td">{formatLocalDateID(s.masaBerlaku)}</td>
                  <td className="td"><SPKStatusBadge status={s.statusSPK} /></td>
                  <td className="td font-bold text-amber-600">{s.totalBelumServis}</td>
                  <td className="td"><div className="flex items-center gap-2"><ProgressBar value={s.completionPercentage} /><span className="text-xs tabular-nums">{s.completionPercentage}%</span></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!outstanding.length && <p className="py-4 text-center text-sm text-slate-400">Tidak ada SPK outstanding.</p>}
        </div>
      </div>

      {kpi && <KPIDataTableModal title={kpi.title} units={kpi.units} groups={kpi.groups} note={kpi.note} onClose={() => setKpi(null)} />}
      {showIncomplete && <IncompleteUnitsModal units={incomplete} onClose={() => setShowIncomplete(false)} />}
    </div>
  );
}

const TOOLTIP = { borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px -12px rgb(15 23 42 / .2)', fontSize: 12 };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return <div className="mb-3"><h3 className="font-bold text-slate-900">{title}</h3>{sub && <p className="text-xs text-slate-500">{sub}</p>}</div>;
}

function HeroStat({ label, value, sub, subTone = 'text-slate-400', onClick, title }: { label: string; value: ReactNode; sub?: string; subTone?: string; onClick?: () => void; title?: string }) {
  return (
    <button type="button" title={title} disabled={!onClick} onClick={onClick} className="rounded-2xl bg-white/[0.06] p-3 text-left ring-1 ring-white/10 transition enabled:hover:bg-white/10 disabled:cursor-default">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-0.5 text-2xl font-extrabold tabular-nums">{value}</div>
      {sub && <div className={cls('text-xs font-medium', subTone)}>{sub}</div>}
    </button>
  );
}

/** Cincin progres SVG ringan (tanpa library chart). */
function Ring({ value }: { value: number }) {
  const r = 42, c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4">
      <svg width="110" height="110" viewBox="0 0 110 110" className="-rotate-90">
        <circle cx="55" cy="55" r={r} fill="none" stroke="rgb(255 255 255 / .12)" strokeWidth="10" />
        <circle cx="55" cy="55" r={r} fill="none" stroke="url(#ringG)" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, value) / 100)} style={{ transition: 'stroke-dashoffset .6s ease' }} />
        <defs><linearGradient id="ringG"><stop offset="0%" stopColor="#34d399" /><stop offset="100%" stopColor="#10b981" /></linearGradient></defs>
      </svg>
      <div>
        <div className="text-4xl font-extrabold tabular-nums">{value}%</div>
        <div className="text-sm text-slate-400">unit tertangani</div>
      </div>
    </div>
  );
}
