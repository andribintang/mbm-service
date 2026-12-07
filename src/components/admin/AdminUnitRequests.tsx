import { useEffect, useState } from 'react';
import { Camera, CheckCircle2, FileText, ImageOff, Loader2, Pencil, XCircle } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, compressImage, formatDateTime } from '../../lib/utils';
import type { UnitRequest } from '../../types';
import { Empty, Field, Modal, PageHeader, StatusBadge, Tabs } from '../ui';

const REQ_STYLE = { PENDING: 'bg-amber-100 text-amber-700', APPROVED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-rose-100 text-rose-700' };
const REQ_LABEL = { PENDING: 'Menunggu verifikasi', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };

/** Verifikasi motor baru yang didaftarkan mekanik karena plat tidak ada di SPK. */
export default function AdminUnitRequests() {
  const { data, run } = useApp();
  const [tab, setTab] = useState<'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [photos, setPhotos] = useState<UnitRequest | null>(null);
  const [reject, setReject] = useState<UnitRequest | null>(null);
  const [edit, setEdit] = useState<UnitRequest | null>(null);
  const [notes, setNotes] = useState('');
  const list = data.unitRequests.filter((r) => r.requestStatus === tab);
  const c = (s: string) => data.unitRequests.filter((r) => r.requestStatus === s).length;

  return (
    <div>
      <PageHeader title="Verifikasi Motor Baru" subtitle="Motor yang didaftarkan mekanik di lapangan atau dari Update Massal (SPK Tambahan) karena nopol tidak ada di SPK. Unit langsung bisa diservis; Admin Cabang melengkapi data & memverifikasi." />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'PENDING', label: `Menunggu (${c('PENDING')})` },
          { value: 'APPROVED', label: `Disetujui (${c('APPROVED')})` },
          { value: 'REJECTED', label: `Ditolak (${c('REJECTED')})` },
        ]} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((r) => {
          const unit = data.units.find((u) => u.id === r.unitId);
          const missing = [!r.noMesin && 'No. Mesin', !r.unitMekaarId && 'Unit Mekaar'].filter(Boolean) as string[];
          return (
            <div key={r.id} className="card animate-in p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xl font-extrabold tracking-tight text-slate-900">{r.stnkNoPolisi}</div>
                  <div className="font-mono text-xs text-slate-500">No. Mesin: {r.noMesin || '-'}</div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={cls('chip', REQ_STYLE[r.requestStatus])}>{REQ_LABEL[r.requestStatus]}</span>
                  {r.reason.startsWith('SPK Tambahan') && <span className="chip bg-violet-100 text-violet-700">SPK Tambahan</span>}
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-slate-500">Kantor Mekaar</dt><dd className="font-semibold">{r.unitMekaar || '-'}</dd>
                <dt className="text-slate-500">Masuk SPK</dt><dd className="font-semibold">{r.nomorSPK || '-'}</dd>
                <dt className="text-slate-500">Bengkel</dt><dd className="font-semibold">{r.branchName || '-'}</dd>
                <dt className="text-slate-500">Alasan</dt><dd className="font-semibold">{r.reason}</dd>
                {r.notes && <><dt className="text-slate-500">Catatan</dt><dd>{r.notes}</dd></>}
                <dt className="text-slate-500">Didaftarkan</dt><dd>{r.requestedByName} · {formatDateTime(r.createdAt)}</dd>
                {unit && <><dt className="text-slate-500">Status servis</dt><dd><StatusBadge status={unit.status} /></dd></>}
                {r.reviewedByName && <><dt className="text-slate-500">Diverifikasi</dt><dd>{r.reviewedByName} · {formatDateTime(r.reviewedAt)}{r.reviewNotes ? ` — ${r.reviewNotes}` : ''}</dd></>}
              </dl>
              {missing.length > 0 && r.requestStatus === 'PENDING' && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Perlu dilengkapi: {missing.join(', ')}</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {(r.hasPhotoMotor || r.hasPhotoBeritaAcara) ? (
                  <button className="btn-secondary h-9" onClick={() => setPhotos(r)}><Camera size={15} />Lihat lampiran</button>
                ) : <span className="inline-flex items-center gap-1 text-xs text-slate-400"><ImageOff size={14} />Tanpa lampiran</span>}
                <div className="ml-auto flex gap-2">
                  {r.requestStatus === 'PENDING' && <button className={cls('h-9', missing.length ? 'btn-primary' : 'btn-secondary')} onClick={() => setEdit(r)}><Pencil size={15} />Lengkapi Data</button>}
                  {r.requestStatus !== 'REJECTED' && <button className="btn-secondary h-9 text-rose-600" onClick={() => { setNotes(''); setReject(r); }}><XCircle size={15} />Tolak</button>}
                  {r.requestStatus !== 'APPROVED' && <button className="btn-success h-9" disabled={missing.length > 0} title={missing.length ? `Lengkapi ${missing.join(', ')} dulu` : undefined} onClick={() => run(() => api(`/unit-requests/${r.id}/review`, { body: { action: 'APPROVE' } }), `${r.stnkNoPolisi} disetujui`)}><CheckCircle2 size={15} />Setujui</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {!list.length && <div className="card"><Empty>Tidak ada data pada tab ini.</Empty></div>}
      {edit && <CompleteModal req={edit} onClose={() => setEdit(null)} />}
      {photos && <PhotosModal req={photos} onClose={() => setPhotos(null)} />}
      {reject && (
        <Modal open size="sm" onClose={() => setReject(null)} title={`Tolak ${reject.stnkNoPolisi}`}
          footer={<><button className="btn-secondary" onClick={() => setReject(null)}>Batal</button>
            <button className="btn-danger" disabled={!notes.trim()} onClick={async () => {
              const ok = await run(() => api(`/unit-requests/${reject.id}/review`, { body: { action: 'REJECT', notes } }), 'Pendaftaran ditolak');
              if (ok) setReject(null);
            }}>Tolak & hapus unit</button></>}>
          <p className="mb-3 text-sm text-slate-600">Unit tambahan ini akan dihapus dari SPK {reject.nomorSPK}. Bila sudah tercatat servis, riwayatnya tetap tersimpan di log.</p>
          <Field label="Alasan penolakan *"><textarea className="input h-24 py-2" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </Modal>
      )}
    </div>
  );
}

export function PhotosModal({ req, onClose }: { req: UnitRequest; onClose: () => void }) {
  const [p, setP] = useState<{ photoMotor?: string; photoBeritaAcara?: string } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api(`/unit-requests/${req.id}/photos`).then(setP).catch((e) => setErr(e.message)); }, [req.id]);
  return (
    <Modal open size="lg" onClose={onClose} title={`Lampiran ${req.stnkNoPolisi}`}>
      {!p && !err && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-400" /></div>}
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {p && (
        <div className="grid gap-4 sm:grid-cols-2">
          {([['photoMotor', 'Foto Motor', Camera], ['photoBeritaAcara', 'Berita Acara Kantor Mekaar', FileText]] as const).map(([k, label, Icon]) => (
            <div key={k}>
              <div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Icon size={15} />{label}</div>
              {p[k] ? <img src={p[k]} alt={label} className="max-h-[70vh] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain" />
                : <div className="flex h-40 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-400">Tidak dilampirkan</div>}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Lengkapi data kendaraan baru (No. Mesin, Unit Mekaar, foto) sebelum disetujui. */
function CompleteModal({ req, onClose }: { req: UnitRequest; onClose: () => void }) {
  const { data, run, user } = useApp();
  const ho = isHORole(user);
  const unit = data.units.find((u) => u.id === req.unitId);
  const [f, setF] = useState<any>({
    noMesin: req.noMesin || '', unitMekaarId: req.unitMekaarId || '', noRangka: unit?.noRangka || '', namaType: unit?.namaType || '',
    tahunPembuatan: unit?.tahunPembuatan || '', notes: (req.notes || '').startsWith('Perlu dilengkapi') ? '' : req.notes || '', branchId: req.branchId || '',
  });
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const photo = async (k: string, file?: File) => { if (file) set(k, await compressImage(file)); };
  const submit = async () => {
    const body: any = { ...f, branchId: ho ? f.branchId || null : undefined };
    if (await run(() => api(`/unit-requests/${req.id}/complete`, { body }), `Data ${req.stnkNoPolisi} disimpan`)) onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Lengkapi Data ${req.stnkNoPolisi}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" disabled={!f.noMesin.trim() || !f.unitMekaarId} onClick={submit}>Simpan</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="No. Mesin *"><input className="input font-mono uppercase" value={f.noMesin} onChange={(e) => set('noMesin', e.target.value)} /></Field>
        <Field label="Unit Mekaar *">
          <select className="input" value={f.unitMekaarId} onChange={(e) => set('unitMekaarId', e.target.value)}>
            <option value="">— Pilih —</option>
            {data.unitMekaar.filter((m) => m.isActive !== false || m.id === f.unitMekaarId).map((m) => <option key={m.id} value={m.id}>{m.unitMekaarName}</option>)}
          </select>
        </Field>
        <Field label="No. Rangka"><input className="input font-mono uppercase" value={f.noRangka} onChange={(e) => set('noRangka', e.target.value)} /></Field>
        <Field label="Tipe"><input className="input" value={f.namaType} onChange={(e) => set('namaType', e.target.value)} /></Field>
        <Field label="Tahun"><input className="input" value={f.tahunPembuatan} onChange={(e) => set('tahunPembuatan', e.target.value)} /></Field>
        {ho && (
          <Field label="Cabang Bengkel">
            <select className="input" value={f.branchId} onChange={(e) => set('branchId', e.target.value)}>
              <option value="">— Belum dialokasi —</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
            </select>
          </Field>
        )}
        <Field label="Foto Motor (opsional)"><input type="file" accept="image/*" className="input py-1.5" onChange={(e) => photo('photoMotor', e.target.files?.[0])} /></Field>
        <Field label="Berita Acara (opsional)"><input type="file" accept="image/*" className="input py-1.5" onChange={(e) => photo('photoBeritaAcara', e.target.files?.[0])} /></Field>
        <Field label="Catatan" className="sm:col-span-2"><input className="input" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
