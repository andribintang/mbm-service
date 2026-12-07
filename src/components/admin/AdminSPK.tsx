import { useMemo, useState, type ReactNode } from 'react';
import { Plus, Lock, Unlock, Ban, Trash2, Pencil, CalendarPlus } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { addMonthsYMD, DEFAULT_MASA_BERLAKU, daysUntil, formatLocalDateID, masaBerlakuBulan, MASA_BERLAKU_OPTIONS, todayYMD, exportUnits } from '../../lib/utils';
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
          { key: 'masaBerlaku', header: 'Berlaku s/d', render: (s) => <Expiry spk={s} /> },
          { key: 'branches', header: 'Cabang', value: branchNames, render: (s) => <span className="block max-w-[220px] truncate">{branchNames(s)}</span> },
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
  const [extend, setExtend] = useState(false);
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
        <Info label="Berlaku s/d" value={<Expiry spk={spk} />} />
        <Info label="Unit" value={`${spk.totalUnit} (${spk.totalSudahServis} sudah · ${spk.totalTidakDapatDiservis} gagal · ${spk.totalBelumServis} belum)`} />
        <Info label="Progres" value={`${spk.completionPercentage}%`} />
        <Info label="Bengkel ditugaskan" value={(spk.poolBranches || []).map((id) => data.branches.find((b) => b.id === id)?.branchName).filter(Boolean).join(', ') || '-'} />
        <Info label={spk.poolBranches?.length ? 'Belum diambil' : 'Belum dialokasi'} value={String(units.filter((u) => !u.branchId).length)} />
        {spk.closedBy && <Info label="Ditutup" value={`${spk.closedBy}${spk.closeNotes ? ' · ' + spk.closeNotes : ''}`} />}
      </div>
      {ho && (
        <div className="mb-4 flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={onEdit}><Pencil size={15} />Edit Header</button>
          <button className="btn-secondary" onClick={() => setExtend(true)}><CalendarPlus size={15} />Perpanjang</button>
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
      {extend && <ExtendModal spk={spk} onClose={() => setExtend(false)} />}
      {addUnit && <UnitFormModal defaultSpkId={spk.id} onClose={() => setAddUnit(false)} />}
    </Modal>
  );
}

/** Tanggal berlaku + penanda kedaluwarsa / segera berakhir. */
function Expiry({ spk }: { spk: SPK }) {
  if (!spk.masaBerlaku) return <span className="text-slate-400">-</span>;
  const d = daysUntil(spk.masaBerlaku)!;
  const done = ['SELESAI', 'CLOSED', 'NON AKTIF'].includes(spk.statusSPK);
  return (
    <span className="whitespace-nowrap">
      {formatLocalDateID(spk.masaBerlaku)}
      {!done && d < 0 && <span className="chip ml-1.5 bg-rose-100 text-rose-700">Kedaluwarsa</span>}
      {!done && d >= 0 && d <= 14 && <span className="chip ml-1.5 bg-amber-100 text-amber-700">{d === 0 ? 'Hari ini' : `${d} hari lagi`}</span>}
    </span>
  );
}

function ExtendModal({ spk, onClose }: { spk: SPK; onClose: () => void }) {
  const { run } = useApp();
  const [months, setMonths] = useState(1);
  const base = spk.masaBerlaku || spk.tanggalSPK;
  const submit = async () => {
    if (await run(() => api(`/spks/${spk.id}/extend`, { body: { months } }), 'Masa berlaku SPK diperpanjang')) onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Perpanjang SPK ${spk.nomorSPK}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" disabled={!base} onClick={submit}><CalendarPlus size={15} />Perpanjang</button></>}>
      {!base ? <p className="text-sm text-rose-600">Isi Tanggal SPK terlebih dahulu lewat Edit Header.</p> : (
        <div className="space-y-3 text-sm">
          <Field label="Tambah masa berlaku">
            <select className="input" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
              {MASA_BERLAKU_OPTIONS.map((n) => <option key={n} value={n}>{n} bulan</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Info label="Berlaku s/d saat ini" value={formatLocalDateID(spk.masaBerlaku)} />
            <Info label="Menjadi" value={<span className="text-emerald-700">{formatLocalDateID(addMonthsYMD(base, months))}</span>} />
          </div>
        </div>
      )}
    </Modal>
  );
}

const Info = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="rounded-lg bg-slate-50 p-2"><div className="text-[11px] font-semibold uppercase text-slate-500">{label}</div><div className="font-semibold">{value}</div></div>
);

function SPKFormModal({ spk, onClose }: { spk?: SPK; onClose: () => void }) {
  const { data, run } = useApp();
  const [f, setF] = useState<any>(() => {
    if (!spk) { const t = todayYMD(); return { tanggalSPK: t, branchIds: [], bulan: DEFAULT_MASA_BERLAKU, masaBerlaku: addMonthsYMD(t, DEFAULT_MASA_BERLAKU) }; }
    // bulan = 0 berarti tanggal kedaluwarsa tidak sama dengan tgl SPK + 1–6 bulan (mis. sudah diperpanjang): pertahankan
    return { ...spk, branchIds: spk.poolBranches || [], bulan: spk.masaBerlaku ? masaBerlakuBulan(spk.tanggalSPK, spk.masaBerlaku) ?? 0 : DEFAULT_MASA_BERLAKU };
  });
  const setTgl = (tanggalSPK: string) => setF((x: any) => ({ ...x, tanggalSPK, masaBerlaku: x.bulan ? addMonthsYMD(tanggalSPK, x.bulan) : x.masaBerlaku }));
  const setBulan = (bulan: number) => setF((x: any) => ({ ...x, bulan, masaBerlaku: bulan ? addMonthsYMD(x.tanggalSPK, bulan) : spk?.masaBerlaku || '' }));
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
        <Field label="Tanggal SPK"><input type="date" className="input" value={f.tanggalSPK || ''} onChange={(e) => setTgl(e.target.value)} /></Field>
        <Field label="Masa Berlaku">
          <select className="input" value={f.bulan} onChange={(e) => setBulan(Number(e.target.value))}>
            {MASA_BERLAKU_OPTIONS.map((n) => <option key={n} value={n}>{n} bulan</option>)}
            {spk?.masaBerlaku && masaBerlakuBulan(spk.tanggalSPK, spk.masaBerlaku) == null && <option value={0}>Tetap (sudah diperpanjang)</option>}
          </select>
        </Field>
        <Field label="Berlaku s/d" className="sm:col-span-2"><div className="input flex items-center bg-slate-50 font-semibold">{f.masaBerlaku ? formatLocalDateID(f.masaBerlaku) : <span className="text-slate-400">Isi tanggal SPK</span>}</div></Field>
        <Field label="Bengkel ditugaskan (bebas diambil, servis pertama = pemilik unit)" className="sm:col-span-2">
          <div className="flex flex-wrap gap-1.5">
            {data.branches.filter((b) => b.isActive !== false || f.branchIds?.includes(b.id)).map((b) => {
              const on = (f.branchIds || []).includes(b.id);
              return (
                <button key={b.id} type="button" onClick={() => set('branchIds', on ? f.branchIds.filter((x: string) => x !== b.id) : [...(f.branchIds || []), b.id])}
                  className={'rounded-full border px-3 py-1 text-xs font-semibold ' + (on ? 'border-brand-600 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-600')}>
                  {on && '✓ '}{b.branchName}
                </button>
              );
            })}
          </div>
        </Field>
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
