import { useEffect, useState } from 'react';
import { Camera, CheckCircle2, FileText, ImageOff, Loader2, XCircle } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, formatDateTime } from '../../lib/utils';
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
  const [notes, setNotes] = useState('');
  const list = data.unitRequests.filter((r) => r.requestStatus === tab);
  const c = (s: string) => data.unitRequests.filter((r) => r.requestStatus === s).length;

  return (
    <div>
      <PageHeader title="Verifikasi Motor Baru" subtitle="Motor yang didaftarkan mekanik di lapangan karena plat nomor tidak ada di SPK. Unit langsung bisa diservis; Admin memverifikasi kebenarannya." />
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
          return (
            <div key={r.id} className="card animate-in p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xl font-extrabold tracking-tight text-slate-900">{r.stnkNoPolisi}</div>
                  <div className="font-mono text-xs text-slate-500">No. Mesin: {r.noMesin || '-'}</div>
                </div>
                <span className={cls('chip', REQ_STYLE[r.requestStatus])}>{REQ_LABEL[r.requestStatus]}</span>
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
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {(r.hasPhotoMotor || r.hasPhotoBeritaAcara) ? (
                  <button className="btn-secondary h-9" onClick={() => setPhotos(r)}><Camera size={15} />Lihat lampiran</button>
                ) : <span className="inline-flex items-center gap-1 text-xs text-slate-400"><ImageOff size={14} />Tanpa lampiran</span>}
                <div className="ml-auto flex gap-2">
                  {r.requestStatus !== 'REJECTED' && <button className="btn-secondary h-9 text-rose-600" onClick={() => { setNotes(''); setReject(r); }}><XCircle size={15} />Tolak</button>}
                  {r.requestStatus !== 'APPROVED' && <button className="btn-success h-9" onClick={() => run(() => api(`/unit-requests/${r.id}/review`, { body: { action: 'APPROVE' } }), `${r.stnkNoPolisi} disetujui`)}><CheckCircle2 size={15} />Setujui</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {!list.length && <div className="card"><Empty>Tidak ada data pada tab ini.</Empty></div>}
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
