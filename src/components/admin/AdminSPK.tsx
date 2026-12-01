import { useMemo, useState } from 'react';
import { Plus, Lock, Unlock, Ban, Trash2, Pencil } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { formatLocalDateID, todayYMD, exportUnits } from '../../lib/utils';
import type { SPK } from '../../types';
import { ConfirmModal, DataTable, Field, Modal, PageHeader, ProgressBar, SPKStatusBadge, Tabs } from '../ui';
import { UnitFormModal, UnitTable } from '../units';

type Tab = 'aktif' | 'selesai' | 'closed' | 'nonaktif' | 'semua';

export default function AdminSPK() {
  const { data, user } = useApp();
  const [tab, setTab] = useState<Tab>('aktif');
  const [detail, setDetail] = useState<string | null>(null);
  const [form, setForm] = useState<SPK | 'new' | null>(null);
  const ho = isHORole(user);

  const rows = useMemo(() => data.spks.filter((s) => {
    if (tab === 'aktif') return s.statusSPK === 'BELUM DIMULAI' || s.statusSPK === 'PROGRESS';
    if (tab === 'selesai') return s.statusSPK === 'SELESAI';
    if (tab === 'closed') return s.statusSPK === 'CLOSED';
    if (tab === 'nonaktif') return s.statusSPK === 'NON AKTIF';
    return true;
  }), [data.spks, tab]);
  const count = (f: (s: SPK) => boolean) => data.spks.filter(f).length;
  const branchNames = (s: SPK) => s.assignedBranches.map((b) => data.branches.find((x) => x.id === b)?.branchName).filter(Boolean).join(', ') || s.branchName || '-';
  const spk = data.spks.find((s) => s.id === detail);

  return (
    <div>
      <PageHeader title="Master SPK" subtitle="Daftar Surat Perintah Kerja servis armada Mekaar"
        actions={ho && <button className="btn-primary" onClick={() => setForm('new')}><Plus size={16} />SPK Manual</button>} />
      <div className="mb-3">
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'aktif', label: `Aktif (${count((s) => ['BELUM DIMULAI', 'PROGRESS'].includes(s.statusSPK))})` },
          { value: 'selesai', label: `Selesai (${count((s) => s.statusSPK === 'SELESAI')})` },
          { value: 'closed', label: `Closed (${count((s) => s.statusSPK === 'CLOSED')})` },
          { value: 'nonaktif', label: `Non-Aktif (${count((s) => s.statusSPK === 'NON AKTIF')})` },
          { value: 'semua', label: `Semua (${data.spks.length})` },
        ]} />
      </div>
      <DataTable rows={rows} rowKey={(s) => s.id} onRowClick={(s) => setDetail(s.id)} initialSort={{ key: 'createdAt', dir: 'desc' }}
        columns={[
          { key: 'nomorSPK', header: 'No. SPK', render: (s) => <b>{s.nomorSPK}</b> },
          { key: 'tanggalSPK', header: 'Tgl SPK', render: (s) => formatLocalDateID(s.tanggalSPK) },
          { key: 'masaBerlaku', header: 'Berlaku s/d', render: (s) => formatLocalDateID(s.masaBerlaku) },
          { key: 'branches', header: 'Cabang', value: branchNames, render: (s) => <span className="block max-w-[220px] truncate">{branchNames(s)}</span> },
          { key: 'area', header: 'Area' },
          { key: 'totalUnit', header: 'Unit' },
          { key: 'totalSudahServis', header: 'Sudah', render: (s) => <span className="font-semibold text-emerald-600">{s.totalSudahServis}</span> },
          { key: 'totalTidakDapatDiservis', header: 'Gagal', render: (s) => <span className="font-semibold text-rose-600">{s.totalTidakDapatDiservis}</span> },
          { key: 'totalBelumServis', header: 'Belum', render: (s) => <span className="font-semibold text-amber-600">{s.totalBelumServis}</span> },
          { key: 'completionPercentage', header: 'Progres', render: (s) => <div className="flex w-32 items-center gap-2"><ProgressBar value={s.completionPercentage} /><span className="text-xs">{s.completionPercentage}%</span></div> },
          { key: 'statusSPK', header: 'Status', render: (s) => <SPKStatusBadge status={s.statusSPK} /> },
          { key: 'createdAt', header: 'Dibuat', render: (s) => <span className="text-xs text-slate-500">{s.createdAt?.slice(0, 10)}</span> },
        ]} />
      {spk && <SPKDetailModal spk={spk} onClose={() => setDetail(null)} onEdit={() => setForm(spk)} />}
      {form && <SPKFormModal spk={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}

function SPKDetailModal({ spk, onClose, onEdit }: { spk: SPK; onClose: () => void; onEdit: () => void }) {
  const { data, user, run } = useApp();
  const [confirm, setConfirm] = useState<'CLOSE' | 'REOPEN' | 'NON_AKTIF' | 'DELETE' | null>(null);
  const [notes, setNotes] = useState('');
  const [addUnit, setAddUnit] = useState(false);
  const units = data.units.filter((u) => u.spkId === spk.id);
  const ho = isHORole(user);
  const isSuper = user?.role === 'SUPER_ADMIN';

  const doAction = async () => {
    const ok = confirm === 'DELETE'
      ? await run(() => api(`/spks/${spk.id}`, { method: 'DELETE' }), 'SPK dihapus')
      : await run(() => api(`/spks/${spk.id}/status`, { body: { action: confirm, notes } }), 'Status SPK diperbarui');
    setConfirm(null);
    if (ok && confirm === 'DELETE') onClose();
  };

  return (
    <Modal open onClose={onClose} size="full" title={<span className="flex items-center gap-2">SPK {spk.nomorSPK} <SPKStatusBadge status={spk.statusSPK} /></span>}>
      <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-6">
        <Info label="Tgl SPK" value={formatLocalDateID(spk.tanggalSPK)} />
        <Info label="Masa Berlaku" value={formatLocalDateID(spk.masaBerlaku)} />
        <Info label="Region / Area" value={`${spk.region || '-'} / ${spk.area || '-'}`} />
        <Info label="Unit" value={`${spk.totalUnit} (${spk.totalSudahServis} sudah · ${spk.totalTidakDapatDiservis} gagal · ${spk.totalBelumServis} belum)`} />
        <Info label="Progres" value={`${spk.completionPercentage}%`} />
        <Info label="Belum dialokasi" value={String(spk.unassignedCount)} />
        {spk.closedBy && <Info label="Ditutup" value={`${spk.closedBy}${spk.closeNotes ? ' · ' + spk.closeNotes : ''}`} />}
      </div>
      {ho && (
        <div className="mb-4 flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={onEdit}><Pencil size={15} />Edit Header</button>
          <button className="btn-secondary" onClick={() => setAddUnit(true)}><Plus size={15} />Tambah Unit</button>
          {spk.statusSPK !== 'CLOSED' && <button className="btn-warning" onClick={() => setConfirm('CLOSE')}><Lock size={15} />Close SPK</button>}
          {(spk.statusSPK === 'CLOSED' || spk.statusSPK === 'NON AKTIF') && <button className="btn-success" onClick={() => setConfirm('REOPEN')}><Unlock size={15} />Reopen</button>}
          {spk.statusSPK !== 'NON AKTIF' && <button className="btn-secondary" onClick={() => setConfirm('NON_AKTIF')}><Ban size={15} />Non-Aktifkan</button>}
          {isSuper && <button className="btn-danger" onClick={() => setConfirm('DELETE')}><Trash2 size={15} />Hapus SPK</button>}
          <button className="btn-secondary" onClick={() => exportUnits(units, `SPK-${spk.nomorSPK}-${todayYMD()}`)}>Ekspor Unit SPK</button>
        </div>
      )}
      <UnitTable units={units} showSPK={false} exportName={`SPK-${spk.nomorSPK}`} />
      {confirm && (
        <ConfirmModal open onClose={() => setConfirm(null)} onConfirm={doAction} danger={confirm === 'DELETE'}
          title={{ CLOSE: 'Close SPK', REOPEN: 'Buka Kembali SPK', NON_AKTIF: 'Non-Aktifkan SPK', DELETE: 'Hapus SPK' }[confirm]}
          message={confirm === 'DELETE'
            ? <>SPK <b>{spk.nomorSPK}</b> beserta {spk.totalUnit} unitnya akan dihapus (soft-delete). Lanjutkan?</>
            : <>Ubah status SPK <b>{spk.nomorSPK}</b>?</>}>
          {confirm !== 'DELETE' && confirm !== 'REOPEN' && <Field label="Catatan" className="mt-3"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>}
        </ConfirmModal>
      )}
      {addUnit && <UnitFormModal defaultSpkId={spk.id} onClose={() => setAddUnit(false)} />}
    </Modal>
  );
}

const Info = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-lg bg-slate-50 p-2"><div className="text-[11px] font-semibold uppercase text-slate-500">{label}</div><div className="font-semibold">{value}</div></div>
);

function SPKFormModal({ spk, onClose }: { spk?: SPK; onClose: () => void }) {
  const { data, run } = useApp();
  const [f, setF] = useState<any>(spk ? { ...spk } : { tanggalSPK: todayYMD() });
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const submit = async () => {
    const ok = spk
      ? await run(() => api(`/spks/${spk.id}`, { method: 'PUT', body: f }), 'SPK disimpan')
      : await run(() => api('/spks', { body: f }), 'SPK dibuat');
    if (ok) onClose();
  };
  return (
    <Modal open onClose={onClose} title={spk ? `Edit SPK ${spk.nomorSPK}` : 'Buat SPK Manual'}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" onClick={submit}>Simpan</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nomor SPK *" className="sm:col-span-2"><input className="input" disabled={!!spk} value={f.nomorSPK || ''} onChange={(e) => set('nomorSPK', e.target.value)} /></Field>
        <Field label="Tanggal SPK"><input type="date" className="input" value={f.tanggalSPK || ''} onChange={(e) => set('tanggalSPK', e.target.value)} /></Field>
        <Field label="Masa Berlaku"><input type="date" className="input" value={f.masaBerlaku || ''} onChange={(e) => set('masaBerlaku', e.target.value)} /></Field>
        <Field label="Region"><input className="input" value={f.region || ''} onChange={(e) => set('region', e.target.value)} /></Field>
        <Field label="Area"><input className="input" value={f.area || ''} onChange={(e) => set('area', e.target.value)} /></Field>
        <Field label="Cabang Utama">
          <select className="input" value={f.branchId || ''} onChange={(e) => set('branchId', e.target.value || null)}>
            <option value="">—</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        </Field>
        <Field label="PIC Bengkel"><input className="input" value={f.picBengkel || ''} onChange={(e) => set('picBengkel', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
