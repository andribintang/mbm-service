import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp, isHORole } from '../lib/store';
import { api } from '../lib/api';
import { formatLocalDateID, formatDateTime, getUnitPerformedServiceDate, todayYMD, exportUnits, cls } from '../lib/utils';
import { Wrench, Pencil, MoveRight, CheckCircle2, XCircle, RotateCcw, History, AlertTriangle } from 'lucide-react';
import { KENDALA_OPTIONS, MOVE_UNIT_REASONS, type Unit, type UnitStatus } from '../types';
import { CopyButton, DataTable, Field, Modal, StatusBadge, type Column } from './ui';
import { ChecklistPicker, useChecklist } from './checklist';

/** Nama bengkel unit; unit tanpa cabang di SPK yang punya bengkel ditugaskan = "Bebas diambil". */
function BranchCell({ unit }: { unit: Unit }) {
  const { data } = useApp();
  if (unit.branchName) return <>{unit.branchName}</>;
  const pool = data.spks.find((s) => s.id === unit.spkId)?.poolBranches || [];
  if (!pool.length) return <span className="text-amber-600">Belum dialokasi</span>;
  const names = pool.map((id) => data.branches.find((b) => b.id === id)?.branchName).filter(Boolean).join(', ');
  return <span className="text-brand-700" title={`Bisa dikerjakan: ${names}`}>Bebas diambil</span>;
}

/** Kolom standar tabel kendaraan: Tgl Servis kosong & Tanggal Kunjungan tampil untuk Gagal Servis. */
export function unitColumns(opts: { actions?: (u: Unit) => ReactNode; showSPK?: boolean; showBranch?: boolean } = {}): Column<Unit>[] {
  // Tabel ringkas: No. Mesin digabung di bawah No. Polisi; Tipe, No. Rangka & Tahun disembunyikan
  // (tetap bisa dicari dan tetap ada di ekspor Excel).
  const cols: Column<Unit>[] = [
    {
      key: 'stnkNoPolisi', header: 'No. Polisi / Mesin',
      value: (u) => `${u.stnkNoPolisi} ${u.noMesin} ${u.noRangka} ${u.namaType || ''} ${u.tahunPembuatan || ''}`,
      render: (u) => (
        <div className="leading-tight">
          <span className="inline-flex items-center gap-1 font-bold text-slate-900">{u.stnkNoPolisi}<CopyButton text={u.stnkNoPolisi} /></span>
          <div className="flex items-center gap-1 font-mono text-[11px] text-slate-500">
            {u.noMesin || <span className="font-sans text-rose-400">No. mesin kosong</span>}<CopyButton text={u.noMesin} className="p-0.5" />
          </div>
        </div>
      ),
    },
  ];
  if (opts.showSPK !== false) cols.push({ key: 'nomorSPK', header: 'No. SPK', render: (u) => <span className="block max-w-[120px] truncate text-xs 2xl:max-w-[260px]" title={u.nomorSPK}>{u.nomorSPK}</span> });
  if (opts.showBranch !== false) cols.push({ key: 'branchName', header: 'Bengkel', render: (u) => <span className="block max-w-[120px] truncate text-xs" title={u.branchName || ''}><BranchCell unit={u} /></span> });
  cols.push(
    {
      key: 'unitMekaar', header: 'Unit Mekaar / PNM',
      value: (u) => `${u.unitMekaar || ''} ${u.cabangPNM || ''}`,
      render: (u) => (
        <div className="max-w-[170px] leading-tight 2xl:max-w-[260px]">
          <div className="truncate text-sm" title={u.unitMekaar || ''}>{u.unitMekaar || '-'}</div>
          <div className="truncate text-[11px] text-slate-500">{u.cabangPNM || '-'}</div>
        </div>
      ),
    },
    {
      key: 'status', header: 'Status',
      render: (u) => <div className="leading-tight"><StatusBadge status={u.status} />{u.updatedByName && <div className="mt-0.5 max-w-[130px] truncate text-[10px] text-slate-400" title={`Diupdate oleh ${u.updatedByName}`}>oleh {u.updatedByName}</div>}</div>,
    },
    {
      // Satu kolom tanggal: Tgl Servis untuk SUDAH SERVIS, Tgl Kunjungan untuk GAGAL SERVIS (Tgl Servis tetap kosong)
      key: 'tglSvc', header: 'Tanggal',
      value: (u) => (u.status === 'SUDAH SERVIS' ? getUnitPerformedServiceDate(u) : u.status === 'TIDAK DAPAT DISERVIS' ? u.tanggalKunjungan : ''),
      render: (u) => u.status === 'SUDAH SERVIS' ? <span className="text-xs">{formatLocalDateID(getUnitPerformedServiceDate(u))}</span>
        : u.status === 'TIDAK DAPAT DISERVIS' ? <span className="text-xs" title="Tanggal kunjungan">{formatLocalDateID(u.tanggalKunjungan)}<span className="block text-[10px] text-slate-400">kunjungan</span></span> : '',
    },
    {
      key: 'keterangan', header: 'Keterangan',
      value: (u) => [u.alasanKendala, u.keterangan].filter(Boolean).join(' - '),
      render: (u) => <span className="block max-w-[140px] truncate text-xs" title={[u.alasanKendala, u.keterangan].filter(Boolean).join(' - ')}>
        {u.status === 'TIDAK DAPAT DISERVIS' && u.alasanKendala && <b className="text-rose-600">{u.alasanKendala}. </b>}{u.keterangan}
      </span>,
    },
  );
  if (opts.actions) cols.push({ key: '_act', header: 'Aksi', sortable: false, render: (u) => <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>{opts.actions!(u)}</div> });
  return cols;
}

/** Tabel unit siap pakai dengan aksi admin (proses servis / kendala / pindah). */
export function UnitTable({ units, exportName = 'data-kendaraan', showSPK, toolbar, selectable, selected, onSelectedChange, extraActions }: {
  units: Unit[]; exportName?: string; showSPK?: boolean; toolbar?: ReactNode;
  selectable?: boolean; selected?: Set<string>; onSelectedChange?: (s: Set<string>) => void; extraActions?: (u: Unit) => ReactNode;
}) {
  const { user } = useApp();
  const [action, setAction] = useState<{ unit: Unit; mode: 'status' | 'move'; status?: UnitStatus } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const canAct = user?.role !== 'MEKANIK';
  const cols = useMemo(() => unitColumns({
    showSPK,
    actions: canAct ? (u) => (
      <>
        {u.status === 'BELUM SERVIS' ? (
          <button className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-xs font-bold text-white shadow-sm hover:bg-emerald-700" onClick={() => setAction({ unit: u, mode: 'status' })}><Wrench size={12} />Proses</button>
        ) : (
          <button className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200" onClick={() => setAction({ unit: u, mode: 'status' })}><Pencil size={12} />Ubah</button>
        )}
        <button title="Pindah kantor Mekaar" className="inline-flex items-center rounded-lg bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100" onClick={() => setAction({ unit: u, mode: 'move' })}><MoveRight size={12} /></button>
        {extraActions?.(u)}
      </>
    ) : undefined,
  }), [showSPK, canAct, extraActions]);
  return (
    <>
      <DataTable rows={units} columns={cols} rowKey={(u) => u.id} searchPlaceholder="Cari nopol, no mesin, tipe, mekaar…"
        toolbar={toolbar} selectable={selectable} selected={selected} onSelectedChange={onSelectedChange}
        onRowClick={(u) => setDetailId(u.id)}
        onExport={(rows, f) => exportUnits(rows, `${exportName}-${todayYMD()}`, f)} />
      {detailId && !action && <UnitDetailModal unitId={detailId} onClose={() => setDetailId(null)} extraActions={extraActions}
        onAction={(unit, mode, status) => setAction({ unit, mode, status })} />}
      {action?.mode === 'status' && <UnitStatusModal unit={action.unit} initialStatus={action.status} onClose={() => setAction(null)} />}
      {action?.mode === 'move' && <MoveUnitModal unit={action.unit} onClose={() => setAction(null)} />}
    </>
  );
}

const LOG_LABEL: Record<string, string> = { SERVICE_COMPLETED: 'Servis selesai', SERVICE_FAILED: 'Gagal servis / kendala', MOVE_UNIT: 'Pindah unit', CHANGE_BRANCH: 'Ubah cabang bengkel', UPDATE_SERVICE: 'Update data servis' };

/** Detail kendaraan saat baris tabel diklik; admin bisa langsung mengubah status dari sini. */
export function UnitDetailModal({ unitId, onClose, onAction, extraActions }: {
  unitId: string; onClose: () => void;
  onAction: (u: Unit, mode: 'status' | 'move', status?: UnitStatus) => void; extraActions?: (u: Unit) => ReactNode;
}) {
  const { data, user } = useApp();
  const unit = data.units.find((x) => x.id === unitId);
  const logs = useMemo(() => data.serviceLogs.filter((l) => l.unitId === unitId)
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))).slice(0, 8), [data.serviceLogs, unitId]);
  if (!unit) return null;
  const canAct = user?.role !== 'MEKANIK';
  const row = (label: string, v: ReactNode) => (
    <><dt className="text-slate-500">{label}</dt><dd className="min-w-0 break-words font-medium text-slate-800">{v || <span className="text-slate-300">-</span>}</dd></>
  );
  const date = unit.status === 'SUDAH SERVIS' ? formatLocalDateID(getUnitPerformedServiceDate(unit))
    : unit.status === 'TIDAK DAPAT DISERVIS' ? `${formatLocalDateID(unit.tanggalKunjungan)} (kunjungan)` : '';
  const quick: { s: UnitStatus; label: string; icon: ReactNode; cls: string }[] = [
    { s: 'SUDAH SERVIS', label: 'Sudah Servis', icon: <CheckCircle2 size={15} />, cls: 'btn-success' },
    { s: 'TIDAK DAPAT DISERVIS', label: 'Gagal / Kendala', icon: <XCircle size={15} />, cls: 'btn-secondary text-rose-600' },
    { s: 'BELUM SERVIS', label: 'Reset ke Belum', icon: <RotateCcw size={15} />, cls: 'btn-secondary' },
  ];
  return (
    <Modal open size="lg" onClose={onClose} title={<span className="inline-flex items-center gap-2">{unit.stnkNoPolisi}<CopyButton text={unit.stnkNoPolisi} /></span>}
      footer={canAct ? (
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="mr-auto text-xs font-semibold text-slate-500">Ubah status:</span>
          {quick.filter((q) => q.s !== unit.status || q.s === 'SUDAH SERVIS').map((q) => (
            <button key={q.s} className={cls(q.cls, 'h-9')} onClick={() => onAction(unit, 'status', q.s)}>{q.icon}{unit.status === q.s ? 'Edit Data Servis' : q.label}</button>
          ))}
        </div>
      ) : undefined}>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
        <StatusBadge status={unit.status} />
        {date && <span className="text-sm text-slate-600">{date}</span>}
        {unit.isAdditional && <span className="chip bg-amber-100 text-amber-700">Unit tambahan</span>}
        {canAct && (
          <div className="ml-auto flex items-center gap-1">
            <button className="btn-secondary h-8 px-2.5 text-xs" onClick={() => onAction(unit, 'move')}><MoveRight size={14} />Pindah Mekaar</button>
            {extraActions?.(unit)}
          </div>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Kendaraan</h4>
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-sm">
            {row('No. Mesin', unit.noMesin && <span className="inline-flex items-center gap-1 font-mono text-xs">{unit.noMesin}<CopyButton text={unit.noMesin} className="p-0.5" /></span>)}
            {row('No. Rangka', unit.noRangka && <span className="inline-flex items-center gap-1 font-mono text-xs">{unit.noRangka}<CopyButton text={unit.noRangka} className="p-0.5" /></span>)}
            {row('Tipe', unit.namaType)}
            {row('Tahun', unit.tahunPembuatan)}
            {row('Servis terakhir', unit.tglLastService && formatLocalDateID(unit.tglLastService))}
          </dl>
        </section>
        <section>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Penugasan</h4>
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-sm">
            {row('No. SPK', unit.nomorSPK)}
            {row('Bengkel', <BranchCell unit={unit} />)}
            {row('Unit Mekaar', unit.unitMekaar)}
            {row('Cabang PNM', unit.cabangPNM)}
            {row('Area / Region', [unit.area, unit.region].filter(Boolean).join(' · '))}
            {row('PIC / Kontak', [unit.picMekaar, unit.contactPerson].filter(Boolean).join(' · '))}
            {row('Alamat', unit.alamat)}
          </dl>
        </section>
      </div>
      <section className="mt-4 border-t border-slate-100 pt-4">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Hasil Servis</h4>
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-sm">
          {unit.status === 'TIDAK DAPAT DISERVIS' && row('Kendala', <span className="text-rose-600">{unit.alasanKendala}</span>)}
          {row('Dikerjakan', unit.status === 'SUDAH SERVIS' ? unit.serviceCompletedBy : '')}
          {row('Keterangan', unit.keterangan)}
          {row('Diupdate', unit.updatedByName && `${unit.updatedByName} · ${formatDateTime(unit.updatedAt)}`)}
        </dl>
        {!!unit.checklist?.length && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {unit.checklist.map((c) => <span key={c} className="chip bg-emerald-50 text-emerald-700"><CheckCircle2 size={12} />{c}</span>)}
          </div>
        )}
      </section>
      {!!logs.length && (
        <section className="mt-4 border-t border-slate-100 pt-4">
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-400"><History size={13} />Riwayat</h4>
          <ol className="space-y-2">
            {logs.map((l) => (
              <li key={l.id} className="flex gap-3 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800">{LOG_LABEL[l.action] || l.action}{l.statusAfter && l.statusBefore !== l.statusAfter ? <span className="font-normal text-slate-500"> · {l.statusBefore || '-'} → {l.statusAfter}</span> : null}</div>
                  <div className="text-xs text-slate-500">{[l.updatedByName, formatDateTime(l.timestamp)].filter(Boolean).join(' · ')}{l.keterangan ? ` — ${l.keterangan}` : ''}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </Modal>
  );
}

/** Modal admin: Proses Servis / Lapor Kendala (dengan Tanggal Kunjungan) / Reset. */
export function UnitStatusModal({ unit, onClose, initialStatus }: { unit: Unit; onClose: () => void; initialStatus?: UnitStatus }) {
  const { run, data, user } = useApp();
  const items = useChecklist();
  const [status, setStatus] = useState<UnitStatus>(initialStatus || (unit.status === 'BELUM SERVIS' ? 'SUDAH SERVIS' : unit.status));
  const ho = isHORole(user);
  // Admin HO / Super Admin dapat menetapkan cabang bengkel unit sekaligus saat update status
  const [branchId, setBranchId] = useState(unit.branchId || '');
  const branchChanged = ho && branchId !== (unit.branchId || '');
  const mechanics = data.users.filter((x) => x.role === 'MEKANIK' && x.isActive && (!branchId || x.branchId === branchId));
  const [mechanic, setMechanic] = useState(unit.status === 'SUDAH SERVIS' ? unit.serviceCompletedBy || '' : '');
  const [tglSvc, setTglSvc] = useState(unit.tglSvc || todayYMD());
  const [tglKunjungan, setTglKunjungan] = useState(unit.tanggalKunjungan || todayYMD());
  const [alasan, setAlasan] = useState(unit.alasanKendala || '');
  const [ket, setKet] = useState(unit.keterangan || '');
  // Input manual admin: default seluruh checklist tercentang (servis lengkap)
  const [checklist, setChecklist] = useState<string[]>(unit.checklist?.length ? unit.checklist : items.map((i) => i.itemName));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const ok = await run(() => api(`/units/${unit.id}/status`, {
      body: { status, tglSvc, tanggalKunjungan: tglKunjungan, alasanKendala: alasan, keterangan: ket, checklist, mechanicName: user?.role !== 'MEKANIK' ? mechanic : undefined,
        ...(branchChanged ? { branchId: branchId || null } : {}) },
    }), 'Status unit diperbarui');
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal open onClose={onClose} title={<>Update Status · {unit.stnkNoPolisi}</>}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-primary" disabled={busy || (status === 'TIDAK DAPAT DISERVIS' && !alasan)} onClick={submit}>{busy ? 'Menyimpan…' : 'Simpan'}</button></>}>
      <div className="mb-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        {[unit.namaType, unit.nomorSPK, unit.unitMekaar].filter(Boolean).join(' · ')} · Status sekarang: <StatusBadge status={unit.status} />
      </div>
      {ho && (
        <div className="mb-4">
          <Field label="Cabang Bengkel" hint="Unit akan ditetapkan ke cabang ini saat status disimpan.">
            <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">— Belum dialokasi / bebas diambil —</option>
              {data.branches.filter((b) => b.isActive !== false || b.id === unit.branchId).map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
            </select>
          </Field>
          {branchChanged && unit.branchId && unit.status !== 'BELUM SERVIS' && (
            <p className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              Unit ini sudah dikerjakan {unit.branchName || 'bengkel lain'}. Riwayat servis lama tetap tercatat atas nama bengkel tersebut; unit akan pindah ke cabang baru.
            </p>
          )}
          {branchChanged && <p className="mt-1 text-xs text-slate-500">Perpindahan cabang dicatat di riwayat unit.</p>}
        </div>
      )}
      <div className="mb-4 grid grid-cols-3 gap-2">
        {(['SUDAH SERVIS', 'TIDAK DAPAT DISERVIS', 'BELUM SERVIS'] as UnitStatus[]).map((s) => (
          <button key={s} onClick={() => setStatus(s)}
            className={cls('rounded-lg border-2 px-2 py-2 text-xs font-bold', status === s
              ? s === 'SUDAH SERVIS' ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : s === 'BELUM SERVIS' ? 'border-slate-500 bg-slate-50' : 'border-rose-500 bg-rose-50 text-rose-700'
              : 'border-slate-200 text-slate-500')}>
            {s === 'TIDAK DAPAT DISERVIS' ? 'GAGAL SERVIS / KENDALA' : s === 'BELUM SERVIS' ? 'RESET (BELUM)' : s}
          </button>
        ))}
      </div>
      {status === 'SUDAH SERVIS' && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tanggal Servis"><input type="date" className="input" value={tglSvc} max={todayYMD()} onChange={(e) => setTglSvc(e.target.value)} /></Field>
            <Field label="Dikerjakan oleh (mekanik)" hint="Kosongkan bila tidak tahu">
              <input className="input" list={`mek-${unit.id}`} value={mechanic} onChange={(e) => setMechanic(e.target.value)} placeholder="Pilih / ketik nama mekanik" />
              <datalist id={`mek-${unit.id}`}>{mechanics.map((m) => <option key={m.uid} value={m.displayName} />)}</datalist>
            </Field>
          </div>
          <div>
            <span className="label">Checklist Pekerjaan</span>
            <ChecklistPicker items={items} value={checklist} onChange={setChecklist} />
          </div>
        </div>
      )}
      {status === 'TIDAK DAPAT DISERVIS' && (
        <div className="space-y-3">
          <Field label="Alasan Kendala *">
            <select className="input" value={alasan} onChange={(e) => setAlasan(e.target.value)}>
              <option value="">— Pilih alasan —</option>
              {KENDALA_OPTIONS.map((k) => <option key={k}>{k}</option>)}
            </select>
          </Field>
          <Field label="Tanggal Kunjungan" hint="Tgl Servis otomatis dikosongkan untuk status Gagal Servis.">
            <input type="date" className="input" value={tglKunjungan} onChange={(e) => setTglKunjungan(e.target.value)} />
          </Field>
        </div>
      )}
      {status === 'BELUM SERVIS' && <p className="text-sm text-amber-700">Unit akan dikembalikan ke status BELUM SERVIS dan tanggal servis/kunjungan dikosongkan.</p>}
      <Field label="Keterangan" className="mt-3"><textarea className="input" rows={2} value={ket} onChange={(e) => setKet(e.target.value)} /></Field>
    </Modal>
  );
}

export function MoveUnitModal({ unit, units, onClose }: { unit?: Unit; units?: Unit[]; onClose: () => void }) {
  const { data, run } = useApp();
  const [target, setTarget] = useState('');
  const [q, setQ] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const options = data.unitMekaar.filter((m) => m.isActive && m.id !== unit?.unitMekaarId && m.unitMekaarName.toLowerCase().includes(q.toLowerCase())).slice(0, 100);
  const submit = async () => {
    const ok = units
      ? await run(() => api('/units/bulk-move', { body: { ids: units.map((u) => u.id), unitMekaarId: target, reason, notes } }), `${units.length} unit dipindahkan`)
      : await run(() => api(`/units/${unit!.id}/move`, { body: { unitMekaarId: target, reason, notes } }), 'Unit dipindahkan');
    if (ok) onClose();
  };
  return (
    <Modal open onClose={onClose} title={units ? `Pindah ${units.length} Unit ke Kantor Mekaar` : `Pindah Unit ${unit?.stnkNoPolisi}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-primary" disabled={!target || !reason} onClick={submit}>Pindahkan</button></>}>
      {unit && <p className="mb-3 text-sm text-slate-600">Kantor Mekaar saat ini: <b>{unit.unitMekaar || '-'}</b></p>}
      <Field label="Cari Unit Mekaar tujuan"><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ketik nama unit Mekaar…" /></Field>
      <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200">
        {options.map((m) => (
          <button key={m.id} onClick={() => setTarget(m.id)} className={cls('block w-full px-3 py-2 text-left text-sm hover:bg-slate-50', target === m.id && 'bg-brand-50 font-semibold text-brand-700')}>
            {m.unitMekaarName} <span className="text-xs text-slate-400">{m.cabangPNM}</span>
          </button>
        ))}
        {!options.length && <p className="p-3 text-sm text-slate-400">Tidak ditemukan.</p>}
      </div>
      <Field label="Alasan *" className="mt-3">
        <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">— Pilih alasan —</option>
          {MOVE_UNIT_REASONS.map((r) => <option key={r}>{r}</option>)}
        </select>
      </Field>
      <Field label="Catatan" className="mt-3"><textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

/** Tambah / Edit data kendaraan (khusus HO). */
export function UnitFormModal({ unit, defaultSpkId, onClose }: { unit?: Unit; defaultSpkId?: string; onClose: () => void }) {
  const { data, run, user } = useApp();
  const [f, setF] = useState<any>(() => unit ? { ...unit } : { spkId: defaultSpkId || '', isOutsideSpk: false, isAdditional: false });
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  useEffect(() => {
    if (!unit && f.unitMekaarId) {
      const m = data.unitMekaar.find((x) => x.id === f.unitMekaarId);
      if (m) setF((x: any) => ({ ...x, cabangPNM: x.cabangPNM || m.cabangPNM, picMekaar: x.picMekaar || m.picMekaar, contactPerson: x.contactPerson || m.contactPerson, area: x.area || m.area, region: x.region || m.region }));
    }
  }, [f.unitMekaarId]); // eslint-disable-line
  if (!isHORole(user)) return null;
  const submit = async () => {
    const ok = unit
      ? await run(() => api(`/units/${unit.id}`, { method: 'PUT', body: f }), 'Data unit disimpan')
      : await run(() => api('/units', { body: f }), 'Unit ditambahkan');
    if (ok) onClose();
  };
  const inp = (k: string, label: string, type = 'text') => (
    <Field label={label}><input type={type} className="input" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  return (
    <Modal open onClose={onClose} size="lg" title={unit ? `Edit Unit ${unit.stnkNoPolisi}` : 'Tambah Unit Kendaraan'}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" onClick={submit}>Simpan</button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        {!unit && (
          <Field label="SPK *" className="sm:col-span-3">
            <select className="input" value={f.spkId} onChange={(e) => set('spkId', e.target.value)}>
              <option value="">— Pilih SPK —</option>
              {data.spks.map((s) => <option key={s.id} value={s.id}>{s.nomorSPK}</option>)}
            </select>
          </Field>
        )}
        {inp('stnkNoPolisi', 'No. Polisi *')}{inp('noMesin', 'No. Mesin')}{inp('noRangka', 'No. Rangka')}
        {inp('namaType', 'Tipe')}{inp('tahunPembuatan', 'Tahun')}{inp('tglLastService', 'Last Service', 'date')}
        <Field label="Bengkel Cabang">
          <select className="input" value={f.branchId || ''} onChange={(e) => set('branchId', e.target.value || null)}>
            <option value="">— Belum dialokasi —</option>
            {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        </Field>
        {inp('picBengkel', 'PIC Bengkel')}{inp('noTelp', 'No. Telp PIC')}
        {!unit && (
          <Field label="Unit Mekaar">
            <select className="input" value={f.unitMekaarId || ''} onChange={(e) => set('unitMekaarId', e.target.value)}>
              <option value="">— Pilih —</option>
              {data.unitMekaar.map((m) => <option key={m.id} value={m.id}>{m.unitMekaarName}</option>)}
            </select>
          </Field>
        )}
        <Field label="Cabang PNM">
          <input className="input" list="pnm-list" value={f.cabangPNM ?? ''} onChange={(e) => set('cabangPNM', e.target.value)} />
          <datalist id="pnm-list">{data.cabangPnm.map((c) => <option key={c.id} value={c.cabangPNM} />)}</datalist>
        </Field>
        {inp('picMekaar', 'PIC Mekaar')}{inp('contactPerson', 'Kontak PIC Mekaar')}{inp('region', 'Region')}{inp('area', 'Area')}
        <Field label="Alamat" className="sm:col-span-3"><input className="input" value={f.alamat ?? ''} onChange={(e) => set('alamat', e.target.value)} /></Field>
        <Field label="Keterangan" className="sm:col-span-3"><textarea className="input" rows={2} value={f.keterangan ?? ''} onChange={(e) => set('keterangan', e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.isOutsideSpk} onChange={(e) => set('isOutsideSpk', e.target.checked)} />Unit Luar SPK</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.isAdditional} onChange={(e) => set('isAdditional', e.target.checked)} />Motor Tambahan</label>
      </div>
    </Modal>
  );
}
