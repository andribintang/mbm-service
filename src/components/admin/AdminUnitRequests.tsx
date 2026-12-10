import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, BadgePlus, Building2, Camera, CheckCircle2, Clock3, FileText, ImageOff, Loader2, Paperclip, Pencil, RotateCcw, XCircle } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, compressImage, exportRows, formatDateTime, todayYMD } from '../../lib/utils';
import type { UnitRequest } from '../../types';
import { BulkBar, BulkBtn, DataTable, Field, IconBtn, Modal, NamePreview, PageHeader, StackCell, StatTiles, StatusBadge, Tabs } from '../ui';

type Tab = 'PENDING' | 'APPROVED' | 'REJECTED';
type Skip = { name: string; reason: string };

const REQ_STYLE: Record<Tab, string> = {
  PENDING: 'bg-amber-50 text-amber-700 ring-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-200',
};
const REQ_DOT: Record<Tab, string> = { PENDING: 'bg-amber-500', APPROVED: 'bg-emerald-500', REJECTED: 'bg-rose-500' };
const REQ_LABEL: Record<Tab, string> = { PENDING: 'Menunggu', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };

const isExtra = (r: UnitRequest) => r.reason.startsWith('SPK Tambahan');
const missingOf = (r: UnitRequest) => [!r.noMesin && 'No. Mesin', !r.unitMekaarId && 'Unit Mekaar'].filter(Boolean) as string[];
const plateOf = (r: UnitRequest) => r.stnkNoPolisi;

function ReqBadge({ s }: { s: Tab }) {
  return (
    <span className={cls('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset', REQ_STYLE[s])}>
      <span className={cls('h-1.5 w-1.5 rounded-full', REQ_DOT[s])} />{REQ_LABEL[s]}
    </span>
  );
}
function SourceBadge({ r }: { r: UnitRequest }) {
  return isExtra(r)
    ? <span className="inline-flex whitespace-nowrap rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700 ring-1 ring-inset ring-violet-200">SPK Tambahan</span>
    : <span className="inline-flex whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 ring-1 ring-inset ring-sky-200">Mekanik</span>;
}
/** Sel nopol bergaya plat nomor + no. mesin. */
function PlateCell({ r }: { r: UnitRequest }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-slate-900 text-white shadow-sm ring-1 ring-black/5 2xl:flex"><BadgePlus size={16} /></div>
      <div className="min-w-0 leading-tight">
        <div className="whitespace-nowrap font-extrabold tracking-tight text-slate-900">{r.stnkNoPolisi}</div>
        <div className="max-w-[200px] truncate font-mono text-[11px] text-slate-500">{r.noMesin || <span className="font-sans font-semibold text-amber-600">No. mesin kosong</span>}</div>
      </div>
    </div>
  );
}

/** Ringkasan hasil aksi massal: jumlah berhasil + daftar yang dilewati. */
function skipText(skipped: Skip[]) {
  if (!skipped.length) return '';
  const head = skipped.slice(0, 3).map((x) => `${x.name} (${x.reason})`).join(', ');
  return ` · ${skipped.length} dilewati: ${head}${skipped.length > 3 ? ', …' : ''}`;
}

/** Verifikasi motor baru yang didaftarkan mekanik karena plat tidak ada di SPK. */
export default function AdminUnitRequests() {
  const { data, run, toast, user } = useApp();
  const ho = isHORole(user);
  const [tab, setTab] = useState<Tab>('PENDING');
  const [srcF, setSrcF] = useState('');
  const [doneF, setDoneF] = useState('');
  const [branchF, setBranchF] = useState('');
  const [photos, setPhotos] = useState<UnitRequest | null>(null);
  const [detail, setDetail] = useState<UnitRequest | null>(null);
  const [edit, setEdit] = useState<UnitRequest | null>(null);
  const [review, setReview] = useState<null | { action: 'APPROVE' | 'REJECT'; rows: UnitRequest[] }>(null);
  const [bulkEdit, setBulkEdit] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Pilihan dikosongkan saat pindah tab agar aksi massal tidak mengenai tab lain
  useEffect(() => setSelected(new Set()), [tab]);

  const all = data.unitRequests;
  const c = (s: Tab) => all.filter((r) => r.requestStatus === s).length;
  const pendingIncomplete = all.filter((r) => r.requestStatus === 'PENDING' && missingOf(r).length).length;
  const unitOf = useMemo(() => new Map(data.units.map((u) => [u.id, u])), [data.units]);
  const rows = useMemo(() => all.filter((r) => r.requestStatus === tab
    && (!srcF || (srcF === 'EXTRA' ? isExtra(r) : !isExtra(r)))
    && (!doneF || (doneF === 'MISSING' ? missingOf(r).length > 0 : missingOf(r).length === 0))
    && (!branchF || (branchF === '-' ? !r.branchId : r.branchId === branchF))), [all, tab, srcF, doneF, branchF]);
  const selRows = all.filter((r) => selected.has(r.id));
  const clear = () => setSelected(new Set());

  const approveOne = (r: UnitRequest) => run(() => api(`/unit-requests/${r.id}/review`, { body: { action: 'APPROVE' } }), `${r.stnkNoPolisi} disetujui`);

  const toolbar = (
    <>
      <select className="input w-auto min-w-[150px]" value={srcF} onChange={(e) => setSrcF(e.target.value)} aria-label="Filter sumber">
        <option value="">Semua Sumber</option><option value="MECH">Didaftarkan Mekanik</option><option value="EXTRA">SPK Tambahan</option>
      </select>
      {tab === 'PENDING' && (
        <select className="input w-auto min-w-[150px]" value={doneF} onChange={(e) => setDoneF(e.target.value)} aria-label="Filter kelengkapan">
          <option value="">Semua Kelengkapan</option><option value="MISSING">Perlu dilengkapi</option><option value="READY">Siap disetujui</option>
        </select>
      )}
      {ho && (
        <select className="input w-auto min-w-[180px]" value={branchF} onChange={(e) => setBranchF(e.target.value)} aria-label="Filter cabang">
          <option value="">Semua Bengkel</option><option value="-">Belum dialokasi</option>
          {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
        </select>
      )}
    </>
  );

  return (
    <div className={cls(selected.size > 0 && 'pb-20')}>
      <PageHeader title="Verifikasi Motor Baru" subtitle="Motor yang didaftarkan mekanik di lapangan atau dari Update Massal (SPK Tambahan) karena nopol tidak ada di SPK. Unit langsung bisa diservis; Admin Cabang melengkapi data & memverifikasi." />

      <StatTiles stats={[
        { label: 'Menunggu Verifikasi', value: c('PENDING'), icon: <Clock3 size={18} />, tone: c('PENDING') ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500' },
        { label: 'Perlu Dilengkapi', value: pendingIncomplete, icon: <AlertTriangle size={18} />, tone: pendingIncomplete ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500' },
        { label: 'Disetujui', value: c('APPROVED'), icon: <CheckCircle2 size={18} />, tone: 'bg-emerald-50 text-emerald-600' },
        { label: 'SPK Tambahan', value: all.filter(isExtra).length, icon: <BadgePlus size={18} />, tone: 'bg-violet-50 text-violet-600' },
      ]} />

      <div className="mb-3">
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'PENDING', label: <span>Menunggu {c('PENDING') > 0 && <span className="ml-1 rounded-full bg-amber-500 px-1.5 text-[10px] text-white">{c('PENDING')}</span>}</span> },
          { value: 'APPROVED', label: `Disetujui (${c('APPROVED')})` },
          { value: 'REJECTED', label: `Ditolak (${c('REJECTED')})` },
        ]} />
      </div>

      <DataTable rows={rows} rowKey={(r) => r.id} searchPlaceholder="Cari nopol, no. mesin, SPK, Kantor Mekaar, pendaftar…" toolbar={toolbar}
        selectable selected={selected} onSelectedChange={setSelected}
        onRowClick={(r) => setDetail(r)} initialSort={{ key: 'createdAt', dir: 'desc' }}
        emptyText="Tidak ada data pada tab ini."
        onExport={(rs, f) => exportRows(rs.map((r) => ({
          'No. Polisi': r.stnkNoPolisi, 'No. Mesin': r.noMesin, 'Kantor Mekaar': r.unitMekaar || '', 'Cabang PNM': r.cabangPNM || '', SPK: r.nomorSPK || '',
          Bengkel: r.branchName || '', Sumber: isExtra(r) ? 'SPK Tambahan' : 'Mekanik', Alasan: r.reason, Catatan: r.notes || '',
          Status: REQ_LABEL[r.requestStatus], 'Didaftarkan Oleh': r.requestedByName || '', 'Tgl Daftar': formatDateTime(r.createdAt),
          'Diverifikasi Oleh': r.reviewedByName || '', 'Tgl Verifikasi': r.reviewedAt ? formatDateTime(r.reviewedAt) : '', 'Catatan Verifikasi': r.reviewNotes || '',
        })), `verifikasi-motor-baru-${todayYMD()}`, f)}
        columns={[
          { key: 'stnkNoPolisi', header: 'Kendaraan', value: (r) => `${r.stnkNoPolisi} ${r.noMesin}`, render: (r) => <PlateCell r={r} /> },
          { key: 'unitMekaar', header: 'Kantor Mekaar', value: (r) => `${r.unitMekaar || ''} ${r.cabangPNM || ''}`,
            render: (r) => r.unitMekaar ? <StackCell top={r.unitMekaar} bottom={r.cabangPNM} max="max-w-[160px]" /> : <span className="text-xs font-semibold text-amber-600">Belum diisi</span> },
          { key: 'nomorSPK', header: 'SPK / Sumber', value: (r) => `${r.nomorSPK || ''} ${isExtra(r) ? 'SPK Tambahan' : 'Mekanik'}`,
            render: (r) => <div className="space-y-1 leading-tight"><div className="whitespace-nowrap font-mono text-[11px] text-slate-700">{r.nomorSPK || '-'}</div><SourceBadge r={r} /></div> },
          { key: 'branchName', header: 'Bengkel', render: (r) => <StackCell top={r.branchName || <span className="text-slate-400">Belum dialokasi</span>} max="max-w-[140px]" /> },
          { key: '_svc', header: tab === 'PENDING' ? 'Servis / Data' : 'Servis', value: (r) => `${(r.unitId && unitOf.get(r.unitId)?.status) || ''} ${missingOf(r).length ? 'kurang' : 'siap'}`, render: (r) => {
            const u = r.unitId ? unitOf.get(r.unitId) : undefined;
            const m = missingOf(r);
            return (
              <div className="flex flex-col items-start gap-1">
                {u ? <StatusBadge status={u.status} /> : <span className="text-xs text-slate-300">-</span>}
                {tab === 'PENDING' && (m.length
                  ? <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-inset ring-rose-200" title={`Perlu dilengkapi: ${m.join(', ')}`}><AlertTriangle size={11} />Kurang {m.length} data</span>
                  : <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200"><CheckCircle2 size={11} />Data lengkap</span>)}
              </div>
            );
          } },
          { key: 'createdAt', header: 'Didaftarkan', value: (r) => `${r.createdAt} ${r.requestedByName || ''}`,
            render: (r) => <StackCell top={<span className="text-xs">{formatDateTime(r.createdAt)}</span>} bottom={r.requestedByName} max="max-w-[140px]" /> },
          ...(tab === 'PENDING' ? [] : [{ key: 'reviewedAt', header: tab === 'APPROVED' ? 'Disetujui' : 'Ditolak', value: (r: UnitRequest) => `${r.reviewedAt || ''} ${r.reviewedByName || ''} ${r.reviewNotes || ''}`,
              render: (r: UnitRequest) => <StackCell top={<span className="text-xs">{r.reviewedByName || '-'}{r.reviewedAt ? ` · ${formatDateTime(r.reviewedAt)}` : ''}</span>}
                bottom={r.reviewNotes && <span className={tab === 'REJECTED' ? 'text-rose-600' : ''} title={r.reviewNotes}>{r.reviewNotes}</span>} max="max-w-[200px]" /> }]),
          { key: '_a', header: <span className="block text-right">Aksi</span>, sortable: false, className: 'w-px', render: (r) => {
            const m = missingOf(r);
            return (
              <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                {(r.hasPhotoMotor || r.hasPhotoBeritaAcara) && <IconBtn title="Lihat lampiran" onClick={() => setPhotos(r)}><Paperclip size={14} /></IconBtn>}
                {r.requestStatus === 'PENDING' && <IconBtn title="Lengkapi data" tone={m.length ? 'sky' : 'slate'} onClick={() => setEdit(r)}><Pencil size={14} /></IconBtn>}
                {r.requestStatus !== 'APPROVED' && (m.length
                  ? <span title={`Lengkapi ${m.join(', ')} dulu`}><button disabled className="inline-flex h-8 w-8 cursor-not-allowed items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-300"><CheckCircle2 size={14} /></button></span>
                  : <IconBtn title={r.requestStatus === 'REJECTED' ? 'Pulihkan & setujui' : 'Setujui'} tone="emerald" onClick={() => approveOne(r)}>{r.requestStatus === 'REJECTED' ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}</IconBtn>)}
                {r.requestStatus !== 'REJECTED' && <IconBtn title="Tolak" tone="rose" onClick={() => setReview({ action: 'REJECT', rows: [r] })}><XCircle size={14} /></IconBtn>}
              </div>
            );
          } },
        ]} />

      <BulkBar count={selRows.length} onClear={clear}>
        {tab !== 'APPROVED' && <BulkBtn onClick={() => setReview({ action: 'APPROVE', rows: selRows })}><CheckCircle2 size={15} />{tab === 'REJECTED' ? 'Pulihkan & Setujui' : 'Setujui'}</BulkBtn>}
        {tab !== 'REJECTED' && <BulkBtn onClick={() => setBulkEdit(true)}><Pencil size={15} />{ho ? 'Ubah Bengkel / Kantor Mekaar' : 'Ubah Kantor Mekaar'}</BulkBtn>}
        {tab !== 'REJECTED' && <BulkBtn danger onClick={() => setReview({ action: 'REJECT', rows: selRows })}><XCircle size={15} />Tolak</BulkBtn>}
      </BulkBar>

      {detail && <DetailModal req={all.find((r) => r.id === detail.id) || detail} onClose={() => setDetail(null)}
        onEdit={(r) => { setDetail(null); setEdit(r); }} onPhotos={(r) => setPhotos(r)}
        onApprove={async (r) => { if (await approveOne(r)) setDetail(null); }}
        onReject={(r) => { setDetail(null); setReview({ action: 'REJECT', rows: [r] }); }} />}
      {edit && <CompleteModal req={edit} onClose={() => setEdit(null)} />}
      {photos && <PhotosModal req={photos} onClose={() => setPhotos(null)} />}
      {review && <BulkReviewModal action={review.action} rows={review.rows} onClose={() => setReview(null)}
        onDone={(n, skipped) => {
          toast(`${n} motor ${review.action === 'APPROVE' ? 'disetujui' : 'ditolak'}${skipText(skipped)}`, skipped.length ? 'info' : undefined);
          setReview(null); clear();
        }} />}
      {bulkEdit && <BulkEditModal rows={selRows} ho={ho} onClose={() => setBulkEdit(false)}
        onDone={(n, skipped) => { toast(`${n} data diperbarui${skipText(skipped)}`, skipped.length ? 'info' : undefined); setBulkEdit(false); clear(); }} />}
    </div>
  );
}

function SelectionBox({ rows, children }: { rows: UnitRequest[]; children?: ReactNode }) {
  return (
    <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="mb-2 text-xs font-semibold text-slate-600">{rows.length} motor dipilih</div>
      <NamePreview rows={rows} nameOf={plateOf} max={12} />
      {children}
    </div>
  );
}

/** Konfirmasi setujui / tolak (satu atau banyak). Yang belum lengkap dilewati saat disetujui. */
function BulkReviewModal({ action, rows, onClose, onDone }: { action: 'APPROVE' | 'REJECT'; rows: UnitRequest[]; onClose: () => void; onDone: (n: number, skipped: Skip[]) => void }) {
  const { run } = useApp();
  const [notes, setNotes] = useState('');
  const approve = action === 'APPROVE';
  const incomplete = approve ? rows.filter((r) => missingOf(r).length) : [];
  const ready = rows.length - incomplete.length;
  const single = rows.length === 1;
  const submit = async () => {
    const res = await run(() => api<{ updated: number; skipped: Skip[] }>('/unit-requests/bulk-review', { body: { action, ids: rows.map((r) => r.id), notes } }));
    if (res) onDone(res.updated, res.skipped || []);
  };
  return (
    <Modal open size="md" onClose={onClose}
      title={<span className={cls('inline-flex items-center gap-2', approve ? 'text-emerald-700' : 'text-rose-700')}>
        {approve ? <CheckCircle2 size={18} /> : <XCircle size={18} />}{approve ? 'Setujui' : 'Tolak'} {single ? rows[0].stnkNoPolisi : `${rows.length} motor baru`}</span>}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        {approve
          ? <button className="btn-success" disabled={!ready} onClick={submit}><CheckCircle2 size={15} />Setujui {ready} motor</button>
          : <button className="btn-danger" disabled={!notes.trim()} onClick={submit}><XCircle size={15} />Tolak & hapus {single ? 'unit' : `${rows.length} unit`}</button>}</>}>
      {!single && <SelectionBox rows={rows} />}
      {approve ? (
        <>
          <p className="text-sm text-slate-600">Motor yang disetujui tercatat sebagai unit resmi di SPK masing-masing.</p>
          {incomplete.length > 0 && (
            <div className="mt-3 flex gap-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div><b>{incomplete.length} motor belum lengkap</b> (No. Mesin / Unit Mekaar) dan akan dilewati: {incomplete.slice(0, 8).map(plateOf).join(', ')}{incomplete.length > 8 ? ', …' : ''}. Lengkapi lewat tombol <b>Lengkapi Data</b> atau <b>Ubah Kantor Mekaar</b> massal.</div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex gap-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div>Unit tambahan akan dihapus dari SPK-nya. Bila sudah tercatat servis, riwayatnya tetap tersimpan di log. Pendaftaran yang ditolak bisa dipulihkan dari tab <b>Ditolak</b>.</div>
          </div>
          <Field label="Alasan penolakan *" className="mt-4"><textarea className="input h-24 py-2" value={notes} onChange={(e) => setNotes(e.target.value)} autoFocus /></Field>
        </>
      )}
    </Modal>
  );
}

/** Ubah Cabang Bengkel (HO) dan/atau Kantor Mekaar banyak motor sekaligus. */
function BulkEditModal({ rows, ho, onClose, onDone }: { rows: UnitRequest[]; ho: boolean; onClose: () => void; onDone: (n: number, skipped: Skip[]) => void }) {
  const { data, run } = useApp();
  const [mekaar, setMekaar] = useState('');
  const [branch, setBranch] = useState<string | null>(null); // null = tidak diubah, '' = belum dialokasi
  const submit = async () => {
    const d: any = {};
    if (mekaar) d.unitMekaarId = mekaar;
    if (branch !== null) d.branchId = branch || null;
    const res = await run(() => api<{ updated: number; skipped: Skip[] }>('/unit-requests/bulk-update', { body: { ids: rows.map((r) => r.id), data: d } }));
    if (res) onDone(res.updated, res.skipped || []);
  };
  return (
    <Modal open onClose={onClose} title={ho ? 'Ubah Bengkel / Kantor Mekaar Massal' : 'Ubah Kantor Mekaar Massal'}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" disabled={!mekaar && branch === null} onClick={submit}>Terapkan ke {rows.length} motor</button></>}>
      <SelectionBox rows={rows} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kantor Mekaar (Unit Mekaar) baru" hint="Data PIC, Cabang PNM, Region & Area unit ikut diperbarui.">
          <select className="input" value={mekaar} onChange={(e) => setMekaar(e.target.value)}>
            <option value="">Tidak diubah</option>
            {data.unitMekaar.filter((m) => m.isActive !== false).map((m) => <option key={m.id} value={m.id}>{m.unitMekaarName}{m.cabangPNM ? ` — ${m.cabangPNM}` : ''}</option>)}
          </select>
        </Field>
        {ho && (
          <Field label="Cabang Bengkel baru">
            <select className="input" value={branch === null ? '__keep' : branch} onChange={(e) => setBranch(e.target.value === '__keep' ? null : e.target.value)}>
              <option value="__keep">Tidak diubah</option><option value="">— Belum dialokasi —</option>
              {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
            </select>
          </Field>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">No. Mesin diisi per motor lewat tombol Lengkapi Data karena nilainya berbeda tiap unit.</p>
    </Modal>
  );
}

/** Detail satu pendaftaran (klik baris). */
function DetailModal({ req: r, onClose, onEdit, onPhotos, onApprove, onReject }: {
  req: UnitRequest; onClose: () => void; onEdit: (r: UnitRequest) => void; onPhotos: (r: UnitRequest) => void;
  onApprove: (r: UnitRequest) => void; onReject: (r: UnitRequest) => void;
}) {
  const { data } = useApp();
  const unit = data.units.find((u) => u.id === r.unitId);
  const m = missingOf(r);
  const Row = ({ k, children }: { k: string; children: ReactNode }) => <><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-slate-800">{children}</dd></>;
  return (
    <Modal open onClose={onClose}
      title={<span className="inline-flex items-center gap-2">{r.stnkNoPolisi}<ReqBadge s={r.requestStatus} /><SourceBadge r={r} /></span>}
      footer={<>
        {(r.hasPhotoMotor || r.hasPhotoBeritaAcara)
          ? <button className="btn-secondary mr-auto" onClick={() => onPhotos(r)}><Camera size={15} />Lihat lampiran</button>
          : <span className="mr-auto inline-flex items-center gap-1 text-xs text-slate-400"><ImageOff size={14} />Tanpa lampiran</span>}
        {r.requestStatus === 'PENDING' && <button className="btn-secondary" onClick={() => onEdit(r)}><Pencil size={15} />Lengkapi Data</button>}
        {r.requestStatus !== 'REJECTED' && <button className="btn-secondary text-rose-600" onClick={() => onReject(r)}><XCircle size={15} />Tolak</button>}
        {r.requestStatus !== 'APPROVED' && <button className="btn-success" disabled={m.length > 0} title={m.length ? `Lengkapi ${m.join(', ')} dulu` : undefined} onClick={() => onApprove(r)}><CheckCircle2 size={15} />Setujui</button>}
      </>}>
      {m.length > 0 && r.requestStatus === 'PENDING' && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Perlu dilengkapi: {m.join(', ')}</p>
      )}
      <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-sm">
        <Row k="No. Mesin"><span className="font-mono">{r.noMesin || '-'}</span></Row>
        <Row k="Kantor Mekaar">{r.unitMekaar || '-'}{r.cabangPNM && <span className="font-normal text-slate-500"> · {r.cabangPNM}</span>}</Row>
        <Row k="Masuk SPK"><span className="font-mono">{r.nomorSPK || '-'}</span></Row>
        <Row k="Bengkel"><span className="inline-flex items-center gap-1"><Building2 size={13} className="text-slate-400" />{r.branchName || 'Belum dialokasi'}</span></Row>
        <Row k="Alasan">{r.reason}</Row>
        {r.notes && <Row k="Catatan">{r.notes}</Row>}
        <Row k="Didaftarkan">{r.requestedByName || '-'} · {formatDateTime(r.createdAt)}</Row>
        {unit && <Row k="Status servis"><StatusBadge status={unit.status} /></Row>}
        {r.reviewedByName && <Row k={r.requestStatus === 'REJECTED' ? 'Ditolak' : 'Diverifikasi'}>{r.reviewedByName} · {formatDateTime(r.reviewedAt)}{r.reviewNotes ? ` — ${r.reviewNotes}` : ''}</Row>}
      </dl>
    </Modal>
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
