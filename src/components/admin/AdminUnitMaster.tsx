import { useEffect, useMemo, useState } from 'react';
import { Plus, ListChecks, MoveRight, FileSpreadsheet, AlertTriangle, Pencil, Bike, Building2 } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { getIncompleteReasons, todayYMD } from '../../lib/utils';
import { KENDALA_OPTIONS, UNIT_STATUSES, type Unit, type UnitStatus } from '../../types';
import { Field, Modal, PageHeader, Tabs } from '../ui';
import { useChecklist } from '../checklist';
import BulkStatusUpdate from './BulkStatusUpdate';
import { MoveUnitModal, UnitFormModal, UnitTable } from '../units';
import IncompleteUnitsModal from './IncompleteUnitsModal';

export default function AdminUnitMaster() {
  const { data, user } = useApp();
  const ho = isHORole(user);
  const [branch, setBranch] = useState('');
  const [mekaar, setMekaar] = useState('');
  const [status, setStatus] = useState('');
  const [spk, setSpk] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<'add' | 'bulkStatus' | 'bulkExcel' | 'bulkMove' | 'bulkBranch' | 'incomplete' | null>(null);
  const [edit, setEdit] = useState<Unit | null>(null);

  const activeSpk = useMemo(() => new Set(data.spks.filter((s) => !['CLOSED', 'NON AKTIF'].includes(s.statusSPK)).map((s) => s.id)), [data.spks]);
  // Filter dasar (tanpa status) dipakai untuk hitungan per status
  const base = useMemo(() => data.units.filter((u) =>
    (!onlyActive || spk || activeSpk.has(u.spkId || '')) &&
    (!branch || (branch === '__none' ? !u.branchId : u.branchId === branch)) &&
    (!mekaar || (u.unitMekaar || '').toLowerCase().includes(mekaar.toLowerCase())) &&
    (!spk || u.spkId === spk)), [data.units, branch, mekaar, spk, onlyActive, activeSpk]);
  const units = useMemo(() => base.filter((u) => !status || u.status === status), [base, status]);
  const count = (s: string) => base.filter((u) => u.status === s).length;

  // Pruning seleksi otomatis saat filter berubah
  useEffect(() => {
    const ids = new Set(units.map((u) => u.id));
    setSelected((s) => { const n = new Set([...s].filter((id) => ids.has(id))); return n.size === s.size ? s : n; });
  }, [units]);

  const selUnits = units.filter((u) => selected.has(u.id));
  const incomplete = data.units.filter((u) => getIncompleteReasons(u).length > 0);
  const pendingReq = data.unitRequests.filter((r) => r.requestStatus === 'PENDING').length;

  return (
    <div>
      <PageHeader title="Data Kendaraan" subtitle="Klik “Proses Servis” pada baris untuk mencatat servis yang tidak diinput mekanik, atau gunakan Update Massal."
        actions={<>
          {incomplete.length > 0 && <button className="btn-secondary text-amber-700" onClick={() => setModal('incomplete')}><AlertTriangle size={15} />{incomplete.length} belum lengkap</button>}
          {pendingReq > 0 && <a href="#/requests" className="btn-secondary text-sky-700"><Bike size={15} />{pendingReq} motor baru perlu verifikasi</a>}
          <button className="btn-secondary" onClick={() => setModal('bulkExcel')}><FileSpreadsheet size={15} />Update Massal</button>
          {ho && <button className="btn-primary" onClick={() => setModal('add')}><Plus size={16} />Tambah Unit</button>}
        </>} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={status} onChange={setStatus} tabs={[
          { value: '', label: `Semua (${base.length.toLocaleString('id-ID')})` },
          { value: 'BELUM SERVIS', label: `Belum (${count('BELUM SERVIS').toLocaleString('id-ID')})` },
          { value: 'SUDAH SERVIS', label: `Sudah (${count('SUDAH SERVIS').toLocaleString('id-ID')})` },
          { value: 'TIDAK DAPAT DISERVIS', label: `Gagal (${count('TIDAK DAPAT DISERVIS').toLocaleString('id-ID')})` },
        ]} />
        <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />Hanya SPK aktif
        </label>
      </div>
      <div className="card mb-3 grid gap-2 p-3 sm:grid-cols-3">
        {ho && (
          <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">Semua Cabang Bengkel</option><option value="__none">Belum dialokasi</option>
            {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        )}
        <div>
          <input className="input" list="mekaar-filter" placeholder="Filter Unit Mekaar…" value={mekaar} onChange={(e) => setMekaar(e.target.value)} />
          <datalist id="mekaar-filter">{data.unitMekaar.map((m) => <option key={m.id} value={m.unitMekaarName} />)}</datalist>
        </div>
        <select className="input" value={spk} onChange={(e) => setSpk(e.target.value)}>
          <option value="">Semua SPK</option>{data.spks.map((s) => <option key={s.id} value={s.id}>{s.nomorSPK}</option>)}
        </select>
      </div>
      {selected.size > 0 && (
        <div className="animate-in sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-ink-900 p-2.5 pl-4 text-sm text-white shadow-lg">
          <b>{selected.size} unit dipilih</b>
          <button className="btn-success h-9" onClick={() => setModal('bulkStatus')}><ListChecks size={15} />Update Status</button>
          {ho && <button className="btn h-9 bg-white/10 text-white hover:bg-white/20" onClick={() => setModal('bulkBranch')}><Building2 size={15} />Ubah Cabang Bengkel</button>}
          <button className="btn h-9 bg-white/10 text-white hover:bg-white/20" onClick={() => setModal('bulkMove')}><MoveRight size={15} />Pindah Unit Mekaar</button>
          <button className="ml-auto px-2 text-xs font-semibold text-slate-300 hover:text-white" onClick={() => setSelected(new Set())}>Batal pilih</button>
        </div>
      )}
      <UnitTable units={units} selectable selected={selected} onSelectedChange={setSelected}
        extraActions={ho ? (u) => <button title="Edit data unit" className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-200" onClick={() => setEdit(u)}><Pencil size={12} /></button> : undefined} />
      {modal === 'add' && <UnitFormModal onClose={() => setModal(null)} />}
      {edit && <UnitFormModal unit={edit} onClose={() => setEdit(null)} />}
      {modal === 'bulkMove' && <MoveUnitModal units={selUnits} onClose={() => { setModal(null); setSelected(new Set()); }} />}
      {modal === 'bulkBranch' && <BulkBranchModal units={selUnits} onClose={() => { setModal(null); setSelected(new Set()); }} />}
      {modal === 'bulkStatus' && <BulkStatusFormModal units={selUnits} onClose={() => { setModal(null); setSelected(new Set()); }} />}
      {modal === 'bulkExcel' && <BulkStatusUpdate scopeUnits={base} onClose={() => setModal(null)} />}
      {modal === 'incomplete' && <IncompleteUnitsModal units={incomplete} onClose={() => setModal(null)} />}
    </div>
  );
}

function BulkBranchModal({ units, onClose }: { units: Unit[]; onClose: () => void }) {
  const { run, data } = useApp();
  const [branchId, setBranchId] = useState('');
  const [notes, setNotes] = useState('');
  const target = data.branches.find((b) => b.id === branchId);
  const changing = units.filter((u) => (u.branchId || '') !== branchId);
  // Unit yang sudah dikerjakan bengkel lain: pindah tetap boleh (koreksi Admin HO), tapi diberi peringatan
  const serviced = changing.filter((u) => u.status !== 'BELUM SERVIS' && u.branchId);
  const from = useMemo(() => {
    const m = new Map<string, number>();
    units.forEach((u) => { const k = u.branchName || 'Belum dialokasi / bebas diambil'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [units]);
  const submit = async () => {
    const r = await run(() => api<{ updated: number }>('/units/bulk-branch', { body: { ids: changing.map((u) => u.id), branchId: branchId || null, notes } }),
      `${changing.length} unit dipindah ke ${target?.branchName || 'belum dialokasi'}`);
    if (r) onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Ubah Cabang Bengkel ${units.length} Unit`}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" disabled={!changing.length} onClick={submit}><Building2 size={15} />Simpan ({changing.length} unit)</button></>}>
      <div className="space-y-3 text-sm">
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Cabang saat ini</div>
          <div className="flex flex-wrap gap-1.5">{from.map(([k, n]) => <span key={k} className="chip bg-white text-slate-700 ring-1 ring-inset ring-slate-200">{k}: {n}</span>)}</div>
        </div>
        <Field label="Cabang Bengkel tujuan">
          <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">— Belum dialokasi / bebas diambil —</option>
            {data.branches.filter((b) => b.isActive !== false).map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        </Field>
        {!branchId && <p className="text-xs text-slate-500">Unit tanpa cabang di SPK yang punya bengkel ditugaskan kembali bisa diambil bengkel-bengkel tersebut.</p>}
        <Field label="Catatan (opsional)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="mis. koreksi alokasi" /></Field>
        {units.length !== changing.length && <p className="text-xs text-slate-500">{units.length - changing.length} unit sudah di cabang ini, dilewati.</p>}
        {serviced.length > 0 && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            {serviced.length} unit sudah dikerjakan bengkel lain (status Sudah/Gagal Servis). Riwayat servisnya tetap tercatat atas nama bengkel lama; unit akan pindah ke cabang baru.
          </p>
        )}
      </div>
    </Modal>
  );
}

function BulkStatusFormModal({ units, onClose }: { units: Unit[]; onClose: () => void }) {
  const { run, data } = useApp();
  const items = useChecklist();
  const [mekanik, setMekanik] = useState('');
  const [status, setStatus] = useState<UnitStatus>('SUDAH SERVIS');
  const [tgl, setTgl] = useState(todayYMD());
  const [alasan, setAlasan] = useState('');
  const [ket, setKet] = useState('');
  const submit = async () => {
    const body = units.map((u) => ({
      id: u.id, status, tglSvc: tgl, tanggalKunjungan: tgl, alasanKendala: alasan, keterangan: ket || undefined,
      mechanicName: mekanik || undefined, checklist: status === 'SUDAH SERVIS' ? items.map((c) => c.itemName) : undefined,
    }));
    const r = await run(() => api<{ updated: number }>('/units/bulk-status', { body: { items: body } }), `${units.length} unit diperbarui`);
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
          <Field label={status === 'SUDAH SERVIS' ? 'Tanggal Servis' : 'Tanggal Kunjungan'}><input type="date" className="input" value={tgl} max={todayYMD()} onChange={(e) => setTgl(e.target.value)} /></Field>
        )}
        {status === 'SUDAH SERVIS' && (
          <Field label="Dikerjakan oleh (mekanik, opsional)" hint="Seluruh item checklist servis otomatis tercatat dikerjakan.">
            <input className="input" list="bsf-mek" value={mekanik} onChange={(e) => setMekanik(e.target.value)} />
            <datalist id="bsf-mek">{data.users.filter((x) => x.role === 'MEKANIK' && x.isActive).map((m) => <option key={m.uid} value={m.displayName} />)}</datalist>
          </Field>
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

