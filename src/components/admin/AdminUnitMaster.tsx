import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Plus, ListChecks, MoveRight, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { exportRows, getIncompleteReasons, parseDateToYYYYMMDD, todayYMD } from '../../lib/utils';
import { KENDALA_OPTIONS, UNIT_STATUSES, type Unit, type UnitStatus } from '../../types';
import { Field, Modal, PageHeader } from '../ui';
import { MoveUnitModal, UnitFormModal, UnitTable } from '../units';
import IncompleteUnitsModal from './IncompleteUnitsModal';

export default function AdminUnitMaster() {
  const { data, user } = useApp();
  const ho = isHORole(user);
  const [branch, setBranch] = useState('');
  const [mekaar, setMekaar] = useState('');
  const [status, setStatus] = useState('');
  const [spk, setSpk] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<'add' | 'bulkStatus' | 'bulkExcel' | 'bulkMove' | 'incomplete' | null>(null);
  const [edit, setEdit] = useState<Unit | null>(null);

  const units = useMemo(() => data.units.filter((u) =>
    (!branch || (branch === '__none' ? !u.branchId : u.branchId === branch)) &&
    (!mekaar || (u.unitMekaar || '').toLowerCase().includes(mekaar.toLowerCase())) &&
    (!status || u.status === status) &&
    (!spk || u.spkId === spk)), [data.units, branch, mekaar, status, spk]);

  // Pruning seleksi otomatis saat filter berubah
  useEffect(() => {
    const ids = new Set(units.map((u) => u.id));
    setSelected((s) => { const n = new Set([...s].filter((id) => ids.has(id))); return n.size === s.size ? s : n; });
  }, [units]);

  const selUnits = units.filter((u) => selected.has(u.id));
  const incomplete = data.units.filter((u) => getIncompleteReasons(u).length > 0);

  return (
    <div>
      <PageHeader title="Data Kendaraan" subtitle="Master data unit motor armada Mekaar"
        actions={<>
          {incomplete.length > 0 && <button className="btn-secondary text-amber-700" onClick={() => setModal('incomplete')}><AlertTriangle size={15} />{incomplete.length} belum lengkap</button>}
          <button className="btn-secondary" onClick={() => setModal('bulkExcel')}><FileSpreadsheet size={15} />Bulk Status (Excel)</button>
          {ho && <button className="btn-primary" onClick={() => setModal('add')}><Plus size={16} />Tambah Unit</button>}
        </>} />
      <div className="card mb-3 grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4">
        {ho && (
          <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">Semua Cabang</option><option value="__none">Belum dialokasi</option>
            {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        )}
        <div>
          <input className="input" list="mekaar-filter" placeholder="Filter Unit Mekaar…" value={mekaar} onChange={(e) => setMekaar(e.target.value)} />
          <datalist id="mekaar-filter">{data.unitMekaar.map((m) => <option key={m.id} value={m.unitMekaarName} />)}</datalist>
        </div>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Semua Status</option>{UNIT_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="input" value={spk} onChange={(e) => setSpk(e.target.value)}>
          <option value="">Semua SPK</option>{data.spks.map((s) => <option key={s.id} value={s.id}>{s.nomorSPK}</option>)}
        </select>
      </div>
      {selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-brand-50 p-3 text-sm">
          <b>{selected.size} unit dipilih</b>
          <button className="btn-primary" onClick={() => setModal('bulkStatus')}><ListChecks size={15} />Update Status</button>
          <button className="btn-secondary" onClick={() => setModal('bulkMove')}><MoveRight size={15} />Pindah Unit Mekaar</button>
          <button className="text-xs font-semibold text-slate-500" onClick={() => setSelected(new Set())}>Batal pilih</button>
        </div>
      )}
      <UnitTable units={units} selectable selected={selected} onSelectedChange={setSelected}
        extraActions={ho ? (u) => <button className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold" onClick={() => setEdit(u)}>Edit</button> : undefined} />
      {modal === 'add' && <UnitFormModal onClose={() => setModal(null)} />}
      {edit && <UnitFormModal unit={edit} onClose={() => setEdit(null)} />}
      {modal === 'bulkMove' && <MoveUnitModal units={selUnits} onClose={() => { setModal(null); setSelected(new Set()); }} />}
      {modal === 'bulkStatus' && <BulkStatusFormModal units={selUnits} onClose={() => { setModal(null); setSelected(new Set()); }} />}
      {modal === 'bulkExcel' && <BulkUpdateStatusModal onClose={() => setModal(null)} />}
      {modal === 'incomplete' && <IncompleteUnitsModal units={incomplete} onClose={() => setModal(null)} />}
    </div>
  );
}

function BulkStatusFormModal({ units, onClose }: { units: Unit[]; onClose: () => void }) {
  const { run } = useApp();
  const [status, setStatus] = useState<UnitStatus>('SUDAH SERVIS');
  const [tgl, setTgl] = useState(todayYMD());
  const [alasan, setAlasan] = useState('');
  const [ket, setKet] = useState('');
  const submit = async () => {
    const items = units.map((u) => ({ id: u.id, status, tglSvc: tgl, tanggalKunjungan: tgl, alasanKendala: alasan, keterangan: ket || undefined }));
    const r = await run(() => api<{ updated: number }>('/units/bulk-status', { body: { items } }));
    if (r) { onClose(); }
  };
  return (
    <Modal open onClose={onClose} title={`Update Status ${units.length} Unit`}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" disabled={status === 'TIDAK DAPAT DISERVIS' && !alasan} onClick={submit}>Simpan</button></>}>
      <div className="space-y-3">
        <Field label="Status Baru">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as UnitStatus)}>{UNIT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        {status !== 'BELUM SERVIS' && (
          <Field label={status === 'SUDAH SERVIS' ? 'Tanggal Servis' : 'Tanggal Kunjungan'}><input type="date" className="input" value={tgl} onChange={(e) => setTgl(e.target.value)} /></Field>
        )}
        {status === 'TIDAK DAPAT DISERVIS' && (
          <Field label="Alasan Kendala *">
            <select className="input" value={alasan} onChange={(e) => setAlasan(e.target.value)}>
              <option value="">— Pilih —</option>{KENDALA_OPTIONS.map((k) => <option key={k}>{k}</option>)}
            </select>
          </Field>
        )}
        <Field label="Keterangan (opsional, menimpa)"><input className="input" value={ket} onChange={(e) => setKet(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/** Bulk update status via Excel: kecocokan No. Polisi (+ No SPK / No Mesin opsional). */
export function BulkUpdateStatusModal({ onClose }: { onClose: () => void }) {
  const { run } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [result, setResult] = useState<{ updated: number; notFound: string[]; errors: string[] } | null>(null);
  const MAP: Record<string, string> = {
    NOPOL: 'stnkNoPolisi', 'NO POLISI': 'stnkNoPolisi', 'NO SPK': 'nomorSPK', 'NO MESIN': 'noMesin', STATUS: 'status', 'STATUS SERVIS': 'status',
    'TGL SERVICE EXEC': 'tglSvc', 'TGL SERVIS': 'tglSvc', 'TANGGAL KUNJUNGAN': 'tanggalKunjungan', 'ALASAN KENDALA': 'alasanKendala', KETERANGAN: 'keterangan',
  };
  const onFile = async (f: File) => {
    setResult(null);
    const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
    const json = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    setItems(json.map((r) => {
      const o: any = {};
      for (const [k, v] of Object.entries(r)) { const key = MAP[k.trim().toUpperCase()]; if (key) o[key] = v; }
      if (o.tglSvc) o.tglSvc = parseDateToYYYYMMDD(o.tglSvc);
      if (o.tanggalKunjungan) o.tanggalKunjungan = parseDateToYYYYMMDD(o.tanggalKunjungan);
      return o;
    }).filter((o) => o.stnkNoPolisi && o.status));
  };
  const template = () => exportRows([{ NOPOL: 'B 1234 ABC', 'NO SPK': '', 'NO MESIN': '', STATUS: 'SUDAH SERVIS', 'TGL SERVICE EXEC': todayYMD(), 'TANGGAL KUNJUNGAN': '', 'ALASAN KENDALA': '', KETERANGAN: '' }], 'template-bulk-status');
  return (
    <Modal open onClose={onClose} title="Bulk Update Status via Excel"
      footer={<><button className="btn-secondary" onClick={onClose}>Tutup</button>
        <button className="btn-primary" disabled={!items.length} onClick={async () => {
          const r = await run(() => api('/units/bulk-status', { body: { items } }), 'Bulk update selesai');
          if (r) { setResult(r); setItems([]); }
        }}>Proses {items.length} baris</button></>}>
      <p className="mb-2 text-sm text-slate-600">Kolom: <b>NOPOL</b>, <b>STATUS</b> (SUDAH SERVIS / BELUM SERVIS / TIDAK DAPAT DISERVIS), NO SPK & NO MESIN (opsional untuk memperjelas), TGL SERVICE EXEC, TANGGAL KUNJUNGAN, ALASAN KENDALA, KETERANGAN.</p>
      <button className="mb-3 text-sm font-semibold text-brand-700" onClick={template}>Unduh template</button>
      <div><input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></div>
      {items.length > 0 && <p className="mt-2 text-sm font-semibold">{items.length} baris valid siap diproses.</p>}
      {result && (
        <div className="mt-3 space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
          <div>Berhasil diperbarui: <b>{result.updated}</b></div>
          {result.notFound.length > 0 && <div className="text-amber-700">Tidak ditemukan / bukan cabang Anda: {result.notFound.join(', ')}</div>}
          {result.errors.map((e, i) => <div key={i} className="text-rose-600">{e}</div>)}
        </div>
      )}
    </Modal>
  );
}
