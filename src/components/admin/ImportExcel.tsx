import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, RefreshCw, Upload } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, todayYMD } from '../../lib/utils';
import { Modal } from '../ui';

export interface ImportColumn {
  key: string;
  label: string;
  required?: boolean;
  /** Wajib hanya untuk data baru (mis. password) */
  requiredNew?: boolean;
  example?: string;
  aliases?: string[];
  note?: string;
}

type RowStatus = 'new' | 'update' | 'skip' | 'error';
interface ParsedRow { __row: number; data: Record<string, string>; status: RowStatus; error?: string }
interface ImportResult { created: number; updated: number; skipped: number; errors: { row: number; error: string }[] }

const norm = (s: string) => s.toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]/g, '');

export function ImportExcelButton(props: Omit<Parameters<typeof ImportExcelModal>[0], 'onClose'>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn-secondary" onClick={() => setOpen(true)}><FileSpreadsheet size={16} className="text-emerald-600" />Import Excel</button>
      {open && <ImportExcelModal {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ImportExcelModal({
  title, endpoint, columns, keyField, existingKeys, templateName, guide = [], references = [], validate, onClose,
}: {
  title: string;
  endpoint: string;
  columns: ImportColumn[];
  /** Kolom pencocok data lama (kode/nama/email) */
  keyField: string;
  existingKeys: string[];
  templateName: string;
  guide?: string[];
  /** Sheet referensi tambahan di template, mis. daftar kode cabang */
  references?: { sheet: string; rows: Record<string, string | number>[] }[];
  validate?: (d: Record<string, string>, isNew: boolean) => string | null;
  onClose: () => void;
}) {
  const { run } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [raw, setRaw] = useState<{ __row: number; data: Record<string, string> }[] | null>(null);
  const [missingCols, setMissingCols] = useState<string[]>([]);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [drag, setDrag] = useState(false);
  const keyCol = columns.find((c) => c.key === keyField)!;
  const existing = useMemo(() => new Set(existingKeys.map((k) => k.trim().toLowerCase())), [existingKeys]);

  const rows: ParsedRow[] | null = useMemo(() => {
    if (!raw) return null;
    const seen = new Set<string>();
    return raw.map(({ __row, data }) => {
      const key = (data[keyField] || '').trim().toLowerCase();
      const isNew = !existing.has(key);
      const miss = columns.filter((c) => (c.required || (c.requiredNew && isNew)) && !data[c.key]).map((c) => c.label);
      let error: string | undefined;
      if (miss.length) error = `${miss.join(', ')} wajib diisi`;
      else if (seen.has(key)) error = `${keyCol.label} duplikat di file`;
      else error = validate?.(data, isNew) || undefined;
      if (key) seen.add(key);
      const status: RowStatus = error ? 'error' : isNew ? 'new' : updateExisting ? 'update' : 'skip';
      return { __row, data, status, error };
    });
  }, [raw, existing, columns, keyField, keyCol.label, validate, updateExisting]);

  const counts = useMemo(() => {
    const c = { new: 0, update: 0, skip: 0, error: 0 };
    rows?.forEach((r) => c[r.status]++);
    return c;
  }, [rows]);

  const downloadTemplate = async () => {
    const XLSX = await import('xlsx');
    const header = columns.map((c) => (c.required ? `${c.label} *` : c.label));
    const ex = columns.map((c) => c.example ?? '');
    // Sheet Data hanya berisi judul kolom agar baris contoh tidak ikut terimpor
    const ws = XLSX.utils.aoa_to_sheet([header]);
    ws['!cols'] = columns.map((c) => ({ wch: Math.max(14, c.label.length + 4, (c.example || '').length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data');
    const help = [
      [`Template Import ${title} - MBM Service`], [],
      ['Petunjuk:'],
      ['1. Isi data mulai baris ke-2 pada sheet "Data". Contoh pengisian ada di bagian bawah sheet ini.'],
      ['2. Jangan ubah judul kolom di baris pertama. Kolom bertanda * wajib diisi.'],
      [`3. Data dicocokkan lewat kolom "${keyCol.label}". Jika sudah ada, data akan diperbarui; sel kosong tidak mengubah nilai lama.`],
      ...guide.map((g, i) => [`${i + 4}. ${g}`]),
      [], ['Kolom', 'Wajib', 'Keterangan'],
      ...columns.map((c) => [c.label, c.required ? 'Ya' : c.requiredNew ? 'Ya (data baru)' : 'Tidak', c.note || '']),
      [], ['Contoh pengisian (salin ke sheet "Data" bila perlu):'], header, ex,
    ];
    const hs = XLSX.utils.aoa_to_sheet(help);
    hs['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 80 }];
    XLSX.utils.book_append_sheet(wb, hs, 'Petunjuk');
    references.forEach((r) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.rows), r.sheet));
    XLSX.writeFile(wb, `${templateName}.xlsx`);
  };

  const readFile = async (f: File) => {
    setResult(null);
    setFileName(f.name);
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await f.arrayBuffer());
    const sh = wb.SheetNames.includes('Data') ? 'Data' : wb.SheetNames[0];
    const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[sh], { header: 1, defval: '', raw: false });
    // Baris header = baris pertama yang memuat kolom kunci
    const hIdx = aoa.findIndex((r) => r.some((c) => { const n = norm(String(c)); return [keyCol.label, keyCol.key, ...(keyCol.aliases || [])].some((a) => norm(a) === n); }));
    if (hIdx < 0) { setMissingCols([keyCol.label]); setRaw([]); return; }
    const head = aoa[hIdx].map((c) => norm(String(c)));
    const idx: Record<string, number> = {};
    columns.forEach((c) => {
      const i = head.findIndex((h) => [c.label, c.key, ...(c.aliases || [])].some((a) => norm(a) === h));
      if (i >= 0) idx[c.key] = i;
    });
    setMissingCols(columns.filter((c) => c.required && idx[c.key] === undefined).map((c) => c.label));
    const out: { __row: number; data: Record<string, string> }[] = [];
    aoa.slice(hIdx + 1).forEach((r, i) => {
      const data: Record<string, string> = {};
      Object.entries(idx).forEach(([k, j]) => { const v = String(r[j] ?? '').trim(); if (v) data[k] = v; });
      if (Object.keys(data).length) out.push({ __row: hIdx + i + 2, data });
    });
    setRaw(out);
  };

  const submit = async () => {
    if (!rows) return;
    const send = rows.filter((r) => r.status === 'new' || r.status === 'update' || r.status === 'skip').map((r) => ({ __row: r.__row, ...r.data }));
    setBusy(true);
    const res = await run(() => api<ImportResult>(`/${endpoint}/import`, { body: { rows: send, updateExisting } }));
    setBusy(false);
    if (res) {
      // gabungkan error validasi lokal agar user tahu baris mana yang tidak dikirim
      const local = rows.filter((r) => r.status === 'error').map((r) => ({ row: r.__row, error: r.error! }));
      setResult({ ...res, errors: [...local, ...res.errors].sort((a, b) => a.row - b.row) });
    }
  };

  const sendable = counts.new + counts.update;
  const badge: Record<RowStatus, string> = {
    new: 'bg-emerald-50 text-emerald-700 ring-emerald-200', update: 'bg-sky-50 text-sky-700 ring-sky-200',
    skip: 'bg-slate-100 text-slate-500 ring-slate-200', error: 'bg-rose-50 text-rose-700 ring-rose-200',
  };
  const badgeText: Record<RowStatus, string> = { new: 'Baru', update: 'Diperbarui', skip: 'Dilewati', error: 'Error' };

  return (
    <Modal open size="xl" onClose={onClose} title={<span className="inline-flex items-center gap-2"><FileSpreadsheet size={18} className="text-emerald-600" />Import Excel {title}</span>}
      footer={result ? <button className="btn-primary" onClick={onClose}>Selesai</button> : <>
        <button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-primary" disabled={!sendable || busy || missingCols.length > 0} onClick={submit}>{busy ? 'Mengimpor…' : `Impor ${sendable} baris`}</button>
      </>}>
      {result ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 ring-1 ring-inset ring-emerald-200">
            <CheckCircle2 size={22} />
            <div className="text-sm"><b>Impor selesai.</b> {result.created} data baru, {result.updated} diperbarui, {result.skipped} dilewati{result.errors.length ? `, ${result.errors.length} gagal` : ''}.</div>
          </div>
          {result.errors.length > 0 && (
            <div className="rounded-2xl border border-rose-200">
              <div className="border-b border-rose-100 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">Baris yang gagal ({result.errors.length})</div>
              <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
                {result.errors.map((e, i) => <li key={i} className="px-3 py-1.5"><span className="mr-2 font-mono text-xs text-slate-500">Baris {e.row}</span>{e.error}</li>)}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[1fr_1.4fr]">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-sm font-bold text-slate-800">1. Unduh template</div>
              <p className="mt-1 text-xs text-slate-500">Isi data di sheet <b>Data</b>. Petunjuk dan daftar referensi ada di sheet lain.</p>
              <button className="btn-secondary mt-3" onClick={downloadTemplate}><Download size={15} />Template {title}.xlsx</button>
            </div>
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) readFile(f); }}
              onClick={() => fileRef.current?.click()}
              className={cls('flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-4 text-center transition',
                drag ? 'border-brand-500 bg-brand-50' : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50')}>
              <Upload size={22} className="text-slate-400" />
              <div className="mt-1 text-sm font-bold text-slate-800">2. {fileName ? fileName : 'Pilih atau seret file Excel'}</div>
              <div className="text-xs text-slate-500">{fileName ? 'Klik untuk ganti file' : '.xlsx, .xls, atau .csv'}</div>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ''; }} />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
            Perbarui data yang sudah ada (dicocokkan lewat <b>{keyCol.label}</b>)
          </label>

          {missingCols.length > 0 && (
            <div className="flex gap-2 rounded-2xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
              <AlertTriangle size={18} className="shrink-0" />Kolom wajib tidak ditemukan: <b>{missingCols.join(', ')}</b>. Gunakan template yang disediakan.
            </div>
          )}

          {rows && rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600">{rows.length} baris terbaca:</span>
                {(['new', 'update', 'skip', 'error'] as RowStatus[]).filter((s) => counts[s]).map((s) =>
                  <span key={s} className={cls('rounded-full px-2 py-0.5 font-bold ring-1 ring-inset', badge[s])}>{counts[s]} {badgeText[s]}</span>)}
                <button className="ml-auto inline-flex items-center gap-1 text-slate-500 hover:text-slate-800" onClick={() => fileRef.current?.click()}><RefreshCw size={12} />Ganti file</button>
              </div>
              <div className="max-h-[45vh] overflow-auto rounded-2xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr><th className="th">Baris</th><th className="th">Status</th>{columns.filter((c) => c.key !== 'password').map((c) => <th key={c.key} className="th">{c.label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.slice(0, 300).map((r) => (
                      <tr key={r.__row} className={r.status === 'error' ? 'bg-rose-50/40' : ''}>
                        <td className="td font-mono text-xs text-slate-400">{r.__row}</td>
                        <td className="td">
                          <span className={cls('rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset', badge[r.status])}>{badgeText[r.status]}</span>
                          {r.error && <div className="mt-0.5 max-w-[220px] truncate text-[11px] text-rose-600" title={r.error}>{r.error}</div>}
                        </td>
                        {columns.filter((c) => c.key !== 'password').map((c) => <td key={c.key} className="td max-w-[200px] truncate text-xs">{r.data[c.key] || <span className="text-slate-300">-</span>}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 300 && <div className="p-2 text-center text-xs text-slate-400">Menampilkan 300 dari {rows.length} baris. Semua baris tetap diimpor.</div>}
              </div>
            </>
          )}
          {rows && rows.length === 0 && missingCols.length === 0 && <div className="text-center text-sm text-slate-400">File tidak berisi data.</div>}
        </div>
      )}
    </Modal>
  );
}

export const importFileName = (name: string) => `template-import-${name}-${todayYMD()}`;
