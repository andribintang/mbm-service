import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { ClipboardPaste, Download, FileSpreadsheet, CheckCircle2, AlertTriangle, XCircle, Loader2 } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, exportRows, formatDateDDMMYYYY, parseDateToYYYYMMDD, plateKey, todayYMD } from '../../lib/utils';
import { KENDALA_OPTIONS, type Unit, type UnitStatus } from '../../types';
import { Field, Modal, StatusBadge, Tabs } from '../ui';
import { useChecklist } from '../checklist';
import ProblemList, { type Problem } from './ProblemList';

type Row = { __row?: number; nopol: string; nomorSPK?: string; noMesin?: string; status?: string; tglSvc?: string; tanggalKunjungan?: string; alasanKendala?: string; keterangan?: string; mekanik?: string; bengkel?: string; unitMekaar?: string };
/** 'TETAP' = status servis tidak diubah (mis. hanya memindah cabang bengkel). */
type TargetStatus = UnitStatus | 'TETAP';
type Matched = Row & { unit?: Unit; problem?: string; finalStatus?: TargetStatus | null; branchId?: string | null; isNew?: boolean };
const normName = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const HEADER_MAP: Record<string, keyof Row> = {
  NOPOL: 'nopol', 'NO POLISI': 'nopol', 'NO. POLISI': 'nopol', 'PLAT': 'nopol', 'PLAT NOMOR': 'nopol', 'STNK NO POLISI': 'nopol',
  'NO SPK': 'nomorSPK', 'NOMOR SPK': 'nomorSPK', 'NO MESIN': 'noMesin', 'NOSIN': 'noMesin',
  STATUS: 'status', 'STATUS SERVIS': 'status',
  'TGL SERVICE EXEC': 'tglSvc', 'TGL SERVIS': 'tglSvc', 'TANGGAL SERVIS': 'tglSvc', 'TGL SVC': 'tglSvc',
  'TANGGAL KUNJUNGAN': 'tanggalKunjungan', 'TGL KUNJUNGAN': 'tanggalKunjungan',
  'ALASAN KENDALA': 'alasanKendala', KENDALA: 'alasanKendala', KETERANGAN: 'keterangan', MEKANIK: 'mekanik', 'NAMA MEKANIK': 'mekanik',
  'UNIT MEKAAR': 'unitMekaar', 'CABANG MEKAAR': 'unitMekaar', BENGKEL: 'bengkel', 'BENGKEL CABANG': 'bengkel', 'CABANG BENGKEL': 'bengkel', 'NAMA BENGKEL': 'bengkel', CABANG: 'bengkel',
};

const normStatus = (s?: string): UnitStatus | null => {
  const v = String(s || '').toUpperCase().trim();
  if (!v) return null;
  if (v.startsWith('SUDAH') || v === 'SELESAI' || v === 'OK' || v === 'DONE') return 'SUDAH SERVIS';
  if (v.startsWith('BELUM')) return 'BELUM SERVIS';
  if (v.includes('TIDAK') || v.includes('GAGAL') || v.includes('KENDALA')) return 'TIDAK DAPAT DISERVIS';
  return null;
};

/**
 * Update status massal: unggah Excel (format bebas, minimal kolom NOPOL) atau tempel daftar nopol.
 * Pencocokan dilakukan di perangkat dulu sehingga admin melihat hasilnya sebelum diproses.
 */
export default function BulkStatusUpdate({ onClose, scopeUnits }: { onClose: () => void; scopeUnits?: Unit[] }) {
  const { data, run, user, toast } = useApp();
  const ho = isHORole(user);
  const checklistItems = useChecklist();
  const [src, setSrc] = useState<'paste' | 'excel'>('paste');
  const [paste, setPaste] = useState('');
  const [fileRows, setFileRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState('');
  const [defStatus, setDefStatus] = useState<TargetStatus>('SUDAH SERVIS');
  const [defDate, setDefDate] = useState(todayYMD());
  const [defAlasan, setDefAlasan] = useState('');
  const [defMekanik, setDefMekanik] = useState('');
  const [busy, setBusy] = useState(false);
  const [registerNew, setRegisterNew] = useState(true);
  type Res = { updated: number; created?: number; notFound: string[]; errors: string[]; failed?: { row?: number; label: string; reason: string }[] };
  const [result, setResult] = useState<Res | null>(null);

  const activeSpk = useMemo(() => new Set(data.spks.filter((s) => !['CLOSED', 'NON AKTIF'].includes(s.statusSPK)).map((s) => s.id)), [data.spks]);
  const allByPlate = useMemo(() => {
    const m = new Map<string, Unit[]>();
    for (const u of data.units) { const k = plateKey(u.stnkNoPolisi); m.set(k, [...(m.get(k) || []), u]); }
    return m;
  }, [data.units]);
  const byPlate = useMemo(() => {
    const m = new Map<string, Unit[]>();
    for (const u of scopeUnits || data.units) { const k = plateKey(u.stnkNoPolisi); m.set(k, [...(m.get(k) || []), u]); }
    return m;
  }, [data.units, scopeUnits]);

  const rows: Row[] = useMemo(() => {
    if (src === 'excel') return fileRows;
    return paste.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l, i) => {
      // Baris boleh berisi "B 1234 ABC" saja atau "B 1234 ABC <tab> status" dari Excel/WhatsApp
      const parts = l.split(/\t|;|,/).map((x) => x.trim());
      return { __row: i + 1, nopol: parts[0], status: parts[1] || undefined };
    });
  }, [src, paste, fileRows]);

  const matched: Matched[] = useMemo(() => rows.map((r) => {
    let cands = byPlate.get(plateKey(r.nopol)) || [];
    if (r.nomorSPK) cands = cands.filter((u) => u.nomorSPK === String(r.nomorSPK).trim());
    if (r.noMesin) cands = cands.filter((u) => plateKey(u.noMesin) === plateKey(r.noMesin));
    if (cands.length > 1) { const a = cands.filter((u) => activeSpk.has(u.spkId || '')); if (a.length) cands = a; }
    if (cands.length > 1) { const b = cands.filter((u) => u.status === 'BELUM SERVIS'); if (b.length === 1) cands = b; }
    const finalStatus: TargetStatus | null = r.status ? normStatus(r.status) : defStatus;
    if (!cands.length) {
      const all = allByPlate.get(plateKey(r.nopol)) || [];
      // Nopol tidak ada di SPK mana pun → kendaraan baru (SPK Tambahan), diverifikasi di Verifikasi Motor Baru
      if (registerNew && plateKey(r.nopol).length >= 3 && !all.length && finalStatus) {
        let branchId: string | null | undefined;
        if (ho && r.bengkel) {
          const k = normName(r.bengkel);
          const b = data.branches.find((x) => normName(x.branchName) === k || normName(x.branchCode) === k);
          if (!b) return { ...r, problem: `Bengkel "${r.bengkel}" tidak ada di master Cabang Bengkel`, finalStatus };
          branchId = b.id;
        }
        if (r.nomorSPK && !data.spks.some((x) => x.nomorSPK === String(r.nomorSPK).trim() && activeSpk.has(x.id))) {
          return { ...r, problem: `Kendaraan baru, tapi SPK ${r.nomorSPK} tidak ada / tidak aktif`, finalStatus };
        }
        return { ...r, isNew: true, finalStatus, branchId };
      }
      const problem = !plateKey(r.nopol) ? 'Nopol kosong'
        : all.length && scopeUnits ? 'Ada di data, tapi tersaring filter halaman (mis. SPK tidak aktif / cabang lain) — ubah filter lalu ulangi'
        : r.nomorSPK && all.length ? `Nopol ada, tapi tidak di SPK ${r.nomorSPK}`
        : r.noMesin && all.length ? `Nopol ada, tapi No. Mesin ${r.noMesin} tidak cocok`
        : 'Nopol tidak ditemukan di data kendaraan (cek penulisan)';
      return { ...r, problem, finalStatus };
    }
    if (cands.length > 1) return { ...r, problem: `${cands.length} unit dengan nopol ini di SPK berbeda — isi kolom NO SPK`, finalStatus };
    if (!finalStatus) return { ...r, unit: cands[0], problem: `Status "${r.status}" tidak dikenal (pakai SUDAH / BELUM / GAGAL)`, finalStatus };
    // Kolom BENGKEL (Admin HO): nama/kode cabang dicocokkan longgar
    let branchId: string | null | undefined;
    if (ho && r.bengkel) {
      const k = normName(r.bengkel);
      const b = data.branches.find((x) => normName(x.branchName) === k || normName(x.branchCode) === k);
      if (!b) return { ...r, unit: cands[0], problem: `Bengkel "${r.bengkel}" tidak ada di master Cabang Bengkel`, finalStatus };
      if (b.id !== cands[0].branchId) branchId = b.id;
    }
    return { ...r, unit: cands[0], finalStatus, branchId };
  }), [rows, byPlate, allByPlate, activeSpk, defStatus, ho, data.branches, data.spks, scopeUnits, registerNew]);

  const ok = matched.filter((m) => m.unit && !m.problem);
  const fresh = matched.filter((m) => m.isNew && !m.problem);
  const bad = matched.filter((m) => m.problem);
  const unchanged = ok.filter((m) => (m.finalStatus === 'TETAP' || m.unit!.status === m.finalStatus) && m.branchId === undefined).length;
  const branchChanges = ok.filter((m) => m.branchId !== undefined).length;
  const toSend = ok.filter((m) => m.finalStatus !== 'TETAP' || m.branchId !== undefined);
  const needAlasan = ok.some((m) => m.finalStatus === 'TIDAK DAPAT DISERVIS' && !m.alasanKendala) && !defAlasan;

  const onFile = async (f: File) => {
    setResult(null);
    const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
    const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
    // Cari baris header (baris pertama yang memuat kolom nopol)
    const hIdx = aoa.slice(0, 15).findIndex((r) => r.some((c: any) => HEADER_MAP[String(c).trim().toUpperCase()] === 'nopol'));
    if (hIdx < 0) { setFileRows([]); setFileName(`${f.name} — kolom NOPOL tidak ditemukan`); return; }
    const head = aoa[hIdx].map((c: any) => HEADER_MAP[String(c).trim().toUpperCase()]);
    const out: Row[] = [];
    for (const [i, r] of aoa.slice(hIdx + 1).entries()) {
      const o: any = { __row: hIdx + 2 + i };
      head.forEach((k: keyof Row | undefined, i: number) => { if (k && String(r[i] ?? '').trim() !== '') o[k] = r[i] instanceof Date ? r[i] : String(r[i]).trim(); });
      if (!o.nopol) continue;
      if (o.tglSvc) o.tglSvc = parseDateToYYYYMMDD(o.tglSvc);
      if (o.tanggalKunjungan) o.tanggalKunjungan = parseDateToYYYYMMDD(o.tanggalKunjungan);
      out.push(o);
    }
    // File tanpa kolom STATUS (mis. hanya memperbaiki BENGKEL): status default tidak diubah
    if (!head.includes('status')) setDefStatus('TETAP');
    setFileRows(out); setFileName(f.name);
  };

  /** Template = daftar unit BELUM SERVIS (sesuai filter halaman), tinggal isi kolom STATUS & tanggal. */
  const template = () => {
    const list = (scopeUnits || data.units).filter((u) => u.status === 'BELUM SERVIS' && activeSpk.has(u.spkId || ''));
    const src = list.length ? list : [{ stnkNoPolisi: 'B 1234 ABC', nomorSPK: '', noMesin: '', unitMekaar: '', branchName: '' } as any];
    exportRows(src.map((u: Unit) => ({
      NOPOL: u.stnkNoPolisi, 'NO SPK': u.nomorSPK, 'NO MESIN': u.noMesin, 'UNIT MEKAAR': u.unitMekaar || '', BENGKEL: u.branchName || '',
      STATUS: '', 'TGL SERVIS': '', 'TANGGAL KUNJUNGAN': '', 'ALASAN KENDALA': '', MEKANIK: '', KETERANGAN: '',
    })), `template-update-status-${todayYMD()}`);
  };

  const process = async () => {
    setBusy(true);
    const allChecklist = checklistItems.map((c) => c.itemName);
    const items = toSend.map((m) => ({
      id: m.unit!.id,
      ...(m.branchId !== undefined ? { branchId: m.branchId } : {}),
      status: m.finalStatus === 'TETAP' ? undefined : m.finalStatus,
      tglSvc: m.tglSvc || defDate,
      tanggalKunjungan: m.tanggalKunjungan || defDate,
      alasanKendala: m.alasanKendala || defAlasan || undefined,
      keterangan: m.keterangan || undefined,
      mechanicName: m.mekanik || defMekanik || undefined,
      checklist: m.finalStatus === 'SUDAH SERVIS' ? allChecklist : undefined,
    }));
    const r = items.length ? await run(() => api<Res>('/units/bulk-status', { body: { items } })) : { updated: 0, notFound: [], errors: [], failed: [] };
    let n: { created: number; failed: { row?: number; label: string; reason: string }[] } | null = null;
    if (r && fresh.length) {
      n = (await run(() => api<{ created: number; failed: { row?: number; label: string; reason: string }[] }>('/units/bulk-new', { body: { items: fresh.map((m) => ({
        __row: m.__row, stnkNoPolisi: m.nopol, noMesin: m.noMesin, nomorSPK: m.nomorSPK, unitMekaar: m.unitMekaar,
        ...(m.branchId ? { branchId: m.branchId } : {}),
        status: m.finalStatus === 'TETAP' ? undefined : m.finalStatus,
        tglSvc: m.tglSvc || defDate, tanggalKunjungan: m.tanggalKunjungan || defDate,
        alasanKendala: m.alasanKendala || defAlasan || undefined, keterangan: m.keterangan || undefined,
        mechanicName: m.mekanik || defMekanik || undefined, checklist: m.finalStatus === 'SUDAH SERVIS' ? allChecklist : undefined,
      })) } }))) ?? null;
    }
    setBusy(false);
    if (r) {
      toast(`Update massal selesai${n?.created ? ` · ${n.created} kendaraan baru didaftarkan` : ''}`, 'success');
      setResult({ ...r, created: n?.created || 0, failed: [...(r.failed || []), ...(n?.failed || [])] });
    }
  };

  const mechanics = data.users.filter((u) => u.role === 'MEKANIK' && u.isActive);

  return (
    <Modal open onClose={onClose} size="lg" title="Update Status Massal"
      footer={result ? <button className="btn-primary" onClick={onClose}>Selesai</button> : <>
        <button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-success" disabled={!(toSend.length + fresh.length) || busy || needAlasan} onClick={process}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}Proses {toSend.length + fresh.length} unit
        </button>
      </>}>
      {result ? (
        <div className="py-4 text-center">
          <CheckCircle2 size={48} className="mx-auto text-emerald-500" />
          <h3 className="mt-2 text-lg font-bold">{result.updated} unit berhasil diperbarui</h3>
          {!!result.created && (
            <p className="mt-1 text-sm text-violet-700">
              <b>{result.created}</b> kendaraan baru (SPK Tambahan) didaftarkan dan menunggu dilengkapi & diverifikasi Admin Cabang di <a href="#/requests" className="font-bold underline">Verifikasi Motor Baru</a>.
            </p>
          )}
          {(bad.length > 0 || (result.failed || []).length > 0) && (
            <div className="mx-auto mt-4 max-w-2xl">
              <ProblemList fileName="update-massal-gagal" title="Tidak diproses" problems={[
                ...bad.map((m) => ({ row: m.__row, label: m.nopol, reason: m.problem! })),
                ...(result.failed || []).map((f) => ({ row: f.row ?? ok.find((m) => m.unit?.stnkNoPolisi === f.label)?.__row, label: f.label, reason: f.reason })),
              ] as Problem[]} />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs value={src} onChange={setSrc} tabs={[
              { value: 'paste', label: <span className="inline-flex items-center gap-1.5"><ClipboardPaste size={14} />Tempel Nopol</span> },
              { value: 'excel', label: <span className="inline-flex items-center gap-1.5"><FileSpreadsheet size={14} />Upload Excel</span> },
            ]} />
            <button className="btn-ghost h-9 text-xs" onClick={template}><Download size={14} />Unduh daftar unit belum servis</button>
          </div>

          {src === 'paste' ? (
            <Field label="Daftar No. Polisi (satu per baris)" hint="Bisa langsung copy dari WhatsApp / Excel. Opsional: tambahkan status setelah tab atau koma, mis. “B 1234 ABC, gagal”.">
              <textarea className="input h-36 py-2 font-mono" value={paste} onChange={(e) => { setPaste(e.target.value); setResult(null); }} placeholder={'B 1234 ABC\nB 5678 DEF\nF 4321 GH'} />
            </Field>
          ) : (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 py-8 text-center transition hover:border-brand-400 hover:bg-brand-50/40">
              <FileSpreadsheet size={28} className="mb-1 text-slate-400" />
              <span className="text-sm font-semibold">{fileName || 'Pilih file Excel (.xlsx / .xls / .csv)'}</span>
              <span className="text-xs text-slate-500">Minimal kolom NOPOL. Opsional: STATUS, BENGKEL (pindah cabang, khusus Admin HO), NO SPK, NO MESIN, UNIT MEKAAR, TGL SERVIS, TANGGAL KUNJUNGAN, ALASAN KENDALA, MEKANIK, KETERANGAN. File ekspor aplikasi juga bisa langsung dipakai.</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.target.value = ''; }} />
            </label>
          )}

          <div className="grid gap-3 rounded-2xl bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Status (bila kolom STATUS kosong)">
              <select className="input" value={defStatus} onChange={(e) => setDefStatus(e.target.value as TargetStatus)}>
                <option value="TETAP">— Tidak diubah —</option>
                <option value="SUDAH SERVIS">SUDAH SERVIS</option><option value="TIDAK DAPAT DISERVIS">GAGAL SERVIS</option><option value="BELUM SERVIS">BELUM SERVIS (reset)</option>
              </select>
            </Field>
            <Field label="Tanggal (bila kosong)"><input type="date" className="input" value={defDate} max={todayYMD()} onChange={(e) => setDefDate(e.target.value)} /></Field>
            <Field label="Mekanik (opsional)">
              <input className="input" list="bulk-mek" value={defMekanik} onChange={(e) => setDefMekanik(e.target.value)} placeholder="Nama mekanik" />
              <datalist id="bulk-mek">{mechanics.map((m) => <option key={m.uid} value={m.displayName} />)}</datalist>
            </Field>
            <Field label={`Alasan kendala${needAlasan ? ' *' : ''}`}>
              <select className={cls('input', needAlasan && 'border-rose-400')} value={defAlasan} onChange={(e) => setDefAlasan(e.target.value)}>
                <option value="">— untuk status gagal —</option>{KENDALA_OPTIONS.map((k) => <option key={k}>{k}</option>)}
              </select>
            </Field>
          </div>

          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-700" checked={registerNew} onChange={(e) => setRegisterNew(e.target.checked)} />
            <span>Nopol yang tidak ada di SPK mana pun didaftarkan sebagai <b>kendaraan baru (SPK Tambahan)</b> → Verifikasi Motor Baru</span>
          </label>

          {rows.length > 0 && (
            <div>
              <div className="mb-2 flex flex-wrap gap-2 text-xs font-bold">
                <span className="chip bg-emerald-100 text-emerald-700"><CheckCircle2 size={12} />{ok.length} siap diproses</span>
                {fresh.length > 0 && <span className="chip bg-violet-100 text-violet-700">{fresh.length} kendaraan baru (SPK Tambahan)</span>}
                {branchChanges > 0 && <span className="chip bg-sky-100 text-sky-700">{branchChanges} pindah cabang bengkel</span>}
                {unchanged > 0 && <span className="chip bg-slate-100 text-slate-600">{unchanged} tidak ada perubahan</span>}
                {bad.length > 0 && <span className="chip bg-rose-100 text-rose-700"><AlertTriangle size={12} />{bad.length} bermasalah (dilewati)</span>}
              </div>
              {fresh.length > 0 && (
                <p className="mb-2 rounded-xl bg-violet-50 p-3 text-xs text-violet-800">
                  <b>{fresh.length}</b> nopol tidak ada di SPK mana pun. Akan didaftarkan sebagai <b>kendaraan baru (SPK Tambahan)</b> dan muncul di <b>Verifikasi Motor Baru</b> untuk dilengkapi (No. Mesin, Unit Mekaar) & diverifikasi Admin Cabang.
                </p>
              )}
              {bad.length > 0 && <div className="mb-2"><ProblemList fileName="update-massal-bermasalah" title="Tidak bisa diproses" problems={bad.map((m) => ({ row: m.__row, label: m.nopol, reason: m.problem! }))} max={50} /></div>}
              <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
                <table className="min-w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50"><tr>{['Nopol', 'SPK', 'Unit Mekaar', 'Bengkel', 'Status saat ini', 'Menjadi', 'Tanggal', 'Catatan'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                  <tbody>
                    {[...bad, ...fresh, ...ok].slice(0, 500).map((m, i) => (
                      <tr key={i} className={cls('border-t border-slate-100', m.problem && 'bg-rose-50/50', m.isNew && !m.problem && 'bg-violet-50/50')}>
                        <td className="td font-bold">{m.unit?.stnkNoPolisi || m.nopol}{m.isNew && !m.problem && <span className="chip ml-1.5 bg-violet-100 text-violet-700">BARU · SPK Tambahan</span>}</td>
                        <td className="td">{m.unit?.nomorSPK || m.nomorSPK || '-'}</td>
                        <td className="td">{m.unit?.unitMekaar || m.unitMekaar || '-'}</td>
                        <td className="td">{m.isNew ? (data.branches.find((b) => b.id === m.branchId)?.branchName || (ho ? 'otomatis' : user?.branchName) || '-') : m.branchId !== undefined
                          ? <span><span className="text-slate-400 line-through">{m.unit?.branchName || '-'}</span> → <b className="text-sky-700">{data.branches.find((b) => b.id === m.branchId)?.branchName}</b></span>
                          : m.unit?.branchName || '-'}</td>
                        <td className="td">{m.unit ? <StatusBadge status={m.unit.status} /> : '-'}</td>
                        <td className="td">{m.finalStatus && m.finalStatus !== 'TETAP' ? <StatusBadge status={m.finalStatus} /> : <span className="text-slate-400">tetap</span>}</td>
                        <td className="td">{m.finalStatus === 'SUDAH SERVIS' ? formatDateDDMMYYYY(m.tglSvc || defDate) : m.finalStatus === 'TIDAK DAPAT DISERVIS' ? formatDateDDMMYYYY(m.tanggalKunjungan || defDate) : ''}</td>
                        <td className="td">{m.problem ? <span className="inline-flex items-center gap-1 font-semibold text-rose-600"><XCircle size={12} />{m.problem}</span> : m.mekanik || m.keterangan || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
