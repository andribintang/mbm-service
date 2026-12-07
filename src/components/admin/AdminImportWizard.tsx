import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload, ChevronLeft, Save, Trash2, CheckCircle2, Loader2, Download, FileSpreadsheet, Settings2, ChevronDown, AlertTriangle, Sparkles,
} from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { addMonthsYMD, cls, DEFAULT_MASA_BERLAKU, exportRows, formatLicensePlate, formatLocalDateID, MASA_BERLAKU_OPTIONS, parseDateToYYYYMMDD, plateKey, todayYMD } from '../../lib/utils';
import { IMPORT_FIELDS } from '../../types';
import { Field, PageHeader } from '../ui';

const norm = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const NO_SPK = '(tanpa no. SPK)';
const LAST_MAP_KEY = 'mbm_last_import_mapping';

type GroupBy = 'bengkel' | 'unitMekaar' | 'cabangPNM' | 'rata';
const GROUP_BY: { value: GroupBy; label: string; empty: string }[] = [
  { value: 'unitMekaar', label: 'Unit Mekaar', empty: '(tanpa Unit Mekaar)' },
  { value: 'cabangPNM', label: 'Cabang PNM', empty: '(tanpa Cabang PNM)' },
  { value: 'bengkel', label: 'Kolom Bengkel di file', empty: '(tanpa kolom bengkel)' },
  { value: 'rata', label: 'Rata per jumlah unit', empty: '' },
];

/** Bagi kelompok ke beberapa bengkel: kelompok terbesar ke bengkel yang bebannya paling sedikit. */
function distribute(groups: [string, number][], targets: string[]) {
  if (!targets.length) return {};
  const load = new Map(targets.map((t) => [t, 0]));
  const out: Record<string, string> = {};
  for (const [g, n] of [...groups].sort((a, b) => b[1] - a[1])) {
    const t = targets.reduce((best, x) => (load.get(x)! < load.get(best)! ? x : best), targets[0]);
    out[g] = t; load.set(t, load.get(t)! + n);
  }
  return out;
}

/** Cocokkan judul kolom Excel ke field aplikasi berdasarkan alias. */
function aliasMap(hs: string[]) {
  const m: Record<string, string> = {};
  for (const f of IMPORT_FIELDS) {
    const hit = hs.find((h) => f.aliases.some((a) => norm(h) === norm(a)))
      || hs.find((h) => f.aliases.some((a) => norm(a).length > 3 && norm(h).includes(norm(a))));
    if (hit) m[f.key] = hit;
  }
  return m;
}

/** Baris header = baris (dari 20 teratas) yang paling banyak cocok dengan alias kolom. */
function detectHeaderRow(aoa: any[][]) {
  let best = 0, bestScore = -1;
  aoa.slice(0, 20).forEach((r, i) => {
    const score = Object.keys(aliasMap(r.map((x) => String(x || '').trim()).filter(Boolean))).length;
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best + 1;
}

type Result = { nomorSPK: string; spkCreated: boolean; inserted: number; updated: number; skipped: number; duplicatesInFile: number; invalid: number; error?: string };

export default function AdminImportWizard({ onDone }: { onDone: () => void }) {
  const { data, run, toast, refresh } = useApp();
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [fileName, setFileName] = useState('');
  const [wb, setWb] = useState<XLSX.WorkBook | null>(null);
  const [sheet, setSheet] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [showMap, setShowMap] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [spkHeader, setSpkHeader] = useState({ tanggalSPK: todayYMD(), masaBerlakuBulan: DEFAULT_MASA_BERLAKU, tanggalKunjungan: '' });
  const [fallbackSpk, setFallbackSpk] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState<string[]>([]);
  const [groupByPick, setGroupByPick] = useState<GroupBy | ''>('');
  const [strategy, setStrategy] = useState<'UPDATE' | 'SKIP'>('UPDATE');
  const [results, setResults] = useState<Result[]>([]);
  const [progress, setProgress] = useState('');

  const aoaOf = (w: XLSX.WorkBook, sh: string) => XLSX.utils.sheet_to_json<any[]>(w.Sheets[sh], { header: 1, defval: '', raw: true });

  const { headers, rawRows } = useMemo(() => {
    if (!wb || !sheet) return { headers: [] as string[], rawRows: [] as any[][] };
    const aoa = aoaOf(wb, sheet);
    const h = (aoa[headerRow - 1] || []).map((x: any, i: number) => String(x || `Kolom ${i + 1}`).trim());
    return { headers: h, rawRows: aoa.slice(headerRow).filter((r) => r.some((c: any) => String(c).trim() !== '')) };
  }, [wb, sheet, headerRow]);

  /** Mapping otomatis: alias → template tersimpan yang cocok → mapping terakhir yang dipakai. */
  const smartMap = (hs: string[]) => {
    let m = aliasMap(hs);
    const fits = (t: Record<string, string>) => Object.values(t).length > 0 && Object.values(t).every((c) => !c || hs.includes(c));
    const tpl = [...data.importMappings].sort((a, b) => Object.keys(b.mapping).length - Object.keys(a.mapping).length).find((t) => fits(t.mapping));
    let last: Record<string, string> | null = null;
    try { last = JSON.parse(localStorage.getItem(LAST_MAP_KEY) || 'null'); } catch { /* ignore */ }
    if (tpl) m = { ...m, ...tpl.mapping };
    else if (last && fits(last)) m = { ...m, ...last };
    setMapping(m);
    return m;
  };

  const loadSheet = (w: XLSX.WorkBook, sh: string) => {
    const aoa = aoaOf(w, sh);
    const hr = detectHeaderRow(aoa);
    setSheet(sh); setHeaderRow(hr);
    const hs = (aoa[hr - 1] || []).map((x: any, i: number) => String(x || `Kolom ${i + 1}`).trim());
    const m = smartMap(hs);
    if (!m.stnkNoPolisi) setShowMap(true);
    setPicked(new Set()); setAlloc({}); setTargets([]); setGroupByPick('');
  };

  const onFile = async (f: File) => {
    try {
      const w = XLSX.read(await f.arrayBuffer(), { cellDates: false });
      // Pilih sheet yang paling banyak barisnya
      const sh = [...w.SheetNames].sort((a, b) => aoaOf(w, b).length - aoaOf(w, a).length)[0];
      setWb(w); setFileName(f.name); loadSheet(w, sh); setStep(1);
    } catch { toast('File tidak dapat dibaca. Pastikan format .xlsx / .xls / .csv', 'error'); }
  };

  const mapped = useMemo(() => rawRows.map((r) => {
    const o: Record<string, any> = {};
    for (const f of IMPORT_FIELDS) {
      const col = mapping[f.key];
      if (col) { const i = headers.indexOf(col); if (i >= 0) o[f.key] = typeof r[i] === 'string' ? r[i].trim() : r[i]; }
    }
    if (o.tglLastService) o.tglLastService = parseDateToYYYYMMDD(o.tglLastService);
    if (o.stnkNoPolisi) o.stnkNoPolisi = formatLicensePlate(String(o.stnkNoPolisi));
    o.nomorSPK = o.nomorSPK != null && String(o.nomorSPK).trim() ? String(o.nomorSPK).trim() : '';
    return o;
  }), [rawRows, mapping, headers]);

  // Kelompok per nomor SPK di file
  const spkGroups = useMemo(() => {
    const m = new Map<string, number>();
    mapped.forEach((r) => { const k = r.nomorSPK || NO_SPK; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [mapped]);
  const spkName = (k: string) => (k === NO_SPK ? fallbackSpk.trim() : k);
  const selected = picked.size ? picked : new Set(spkGroups.map(([k]) => k)); // default: semua dipilih
  const togglePick = (k: string) => { const s = new Set(selected); s.has(k) ? s.delete(k) : s.add(k); setPicked(s.size ? s : new Set(['__none__'])); };

  const validation = useMemo(() => {
    const seen = new Set<string>();
    const valid: any[] = []; let invalid = 0; let dup = 0;
    for (const r of mapped) {
      const k0 = r.nomorSPK || NO_SPK;
      if (!selected.has(k0)) continue;
      const spk = spkName(k0);
      if (!r.stnkNoPolisi || !spk) { invalid++; continue; }
      const k = `${spk}___${plateKey(r.stnkNoPolisi)}___${String(r.noMesin || '').toUpperCase().trim()}`;
      if (seen.has(k)) { dup++; continue; }
      seen.add(k); valid.push({ ...r, nomorSPK: spk });
    }
    return { valid, invalid, dup };
  }, [mapped, selected, fallbackSpk]); // eslint-disable-line react-hooks/exhaustive-deps

  // Default pembagian: kolom Bengkel bila ada, selain itu Unit Mekaar, selain itu rata
  const groupBy: GroupBy = groupByPick || (mapping.bengkel ? 'bengkel' : mapping.unitMekaar ? 'unitMekaar' : mapping.cabangPNM ? 'cabangPNM' : 'rata');
  const groupKeysFor = (mode: GroupBy, nTargets: number) => {
    const rows = validation.valid;
    if (mode === 'rata') {
      // Urutkan per Cabang PNM/Unit Mekaar agar unit yang berdekatan masuk ke bengkel yang sama
      const n = Math.max(1, nTargets);
      const order = rows.map((r, i) => [i, `${r.cabangPNM || ''}|${r.unitMekaar || ''}`] as const).sort((a, b) => a[1].localeCompare(b[1]));
      const keys: string[] = new Array(rows.length);
      order.forEach(([i], pos) => { keys[i] = `Bagian ${Math.floor((pos * n) / rows.length) + 1}`; });
      return keys;
    }
    const empty = GROUP_BY.find((g) => g.value === mode)!.empty;
    return rows.map((r) => String(r[mode] || '').trim() || empty);
  };
  const countGroups = (keys: string[]) => {
    const m = new Map<string, number>();
    keys.forEach((k) => m.set(k, (m.get(k) || 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'id', { numeric: true }));
  };
  const rowKeys = useMemo(() => groupKeysFor(groupBy, targets.length), [validation.valid, groupBy, targets.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => countGroups(rowKeys), [rowKeys]);

  const guessBranch = (name: string) => {
    if (groupBy !== 'bengkel') return '';
    const n = norm(name);
    if (!n) return '';
    return data.branches.find((b) => norm(b.branchName) === n || norm(b.branchCode) === n)?.id
      || data.branches.find((b) => n.includes(norm(b.branchName)) || norm(b.branchName).includes(n))?.id || '';
  };
  const allocOf = (g: string) => (g in alloc ? alloc[g] : guessBranch(g));
  /** Ubah bengkel tujuan / dasar pembagian, lalu bagi ulang otomatis. */
  const redistribute = (nextTargets: string[], mode: GroupBy) => {
    setTargets(nextTargets); setGroupByPick(mode);
    setAlloc(distribute(countGroups(groupKeysFor(mode, nextTargets.length)), nextTargets));
  };
  const toggleTarget = (id: string) => redistribute(targets.includes(id) ? targets.filter((x) => x !== id) : [...targets, id], groupBy);

  const finalRows = validation.valid.map((r, i) => ({ ...r, branchId: allocOf(rowKeys[i]) || null }));
  const existingKeys = useMemo(() => new Set(data.units.map((u) => `${u.nomorSPK}___${plateKey(u.stnkNoPolisi)}___${u.noMesin}`)), [data.units]);
  const isExisting = (r: any) => existingKeys.has(`${r.nomorSPK}___${plateKey(r.stnkNoPolisi)}___${String(r.noMesin || '').toUpperCase().trim()}`);
  const existingCount = finalRows.filter(isExisting).length;
  const unalloc = finalRows.filter((r) => !r.branchId).length;
  const perBranch = useMemo(() => {
    const m = new Map<string, number>();
    finalRows.forEach((r) => { if (r.branchId) m.set(r.branchId, (m.get(r.branchId) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [finalRows]);
  const masaBerlaku = addMonthsYMD(spkHeader.tanggalSPK, spkHeader.masaBerlakuBulan);
  const bySpk = useMemo(() => {
    const m = new Map<string, any[]>();
    finalRows.forEach((r) => m.set(r.nomorSPK, [...(m.get(r.nomorSPK) || []), r]));
    return [...m.entries()];
  }, [finalRows]);

  const process = async () => {
    try { localStorage.setItem(LAST_MAP_KEY, JSON.stringify(mapping)); } catch { /* ignore */ }
    setStep(2);
    const out: Result[] = [];
    for (const [i, [nomorSPK, rows]] of bySpk.entries()) {
      setProgress(`SPK ${i + 1}/${bySpk.length}: ${nomorSPK} (${rows.length} unit)`);
      try {
        out.push(await api<Result>('/import', { body: { spk: { nomorSPK, ...spkHeader, masaBerlaku }, rows, duplicateStrategy: strategy } }));
      } catch (e: any) {
        out.push({ nomorSPK, spkCreated: false, inserted: 0, updated: 0, skipped: 0, duplicatesInFile: 0, invalid: 0, error: e.message });
      }
    }
    setResults(out); setStep(3); refresh();
    const failed = out.filter((r) => r.error).length;
    toast(failed ? `${failed} SPK gagal diimpor` : 'Impor selesai', failed ? 'error' : 'success');
  };

  const template = () => exportRows(
    [Object.fromEntries(IMPORT_FIELDS.map((f) => [f.label, f.key === 'stnkNoPolisi' ? 'B 1234 ABC' : f.key === 'nomorSPK' ? 'SPK/001/2026' : '']))],
    'template-import-spk',
  );
  const reset = () => { setStep(0); setWb(null); setResults([]); setMapping({}); setPicked(new Set()); setAlloc({}); setTargets([]); setGroupByPick(''); setFallbackSpk(''); };
  const mappedCount = Object.values(mapping).filter(Boolean).length;
  const canImport = !!mapping.stnkNoPolisi && finalRows.length > 0;

  return (
    <div>
      <PageHeader title="Import SPK" subtitle="Unggah file Excel dari PNM/HO — kolom, SPK, dan cabang dikenali otomatis. Periksa sekali, lalu impor."
        actions={<button className="btn-secondary" onClick={template}><Download size={15} />Template Excel</button>} />
      <div className="mb-4 flex items-center gap-2 text-xs font-semibold">
        {['Unggah file', 'Periksa', 'Selesai'].map((s, i) => {
          const idx = step === 3 ? 2 : step === 2 ? 1 : step;
          return (
            <div key={s} className="flex items-center gap-2">
              <span className={cls('flex h-6 w-6 items-center justify-center rounded-full', i < idx ? 'bg-emerald-500 text-white' : i === idx ? 'bg-brand-700 text-white' : 'bg-slate-200 text-slate-500')}>{i < idx ? '✓' : i + 1}</span>
              <span className={i === idx ? 'text-slate-900' : 'text-slate-500'}>{s}</span>
              {i < 2 && <span className="mx-1 h-px w-8 bg-slate-300" />}
            </div>
          );
        })}
      </div>

      {step === 0 && (
        <label className="card flex cursor-pointer flex-col items-center justify-center border-2 border-dashed border-slate-300 py-20 text-center transition hover:border-brand-400 hover:bg-brand-50/30"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
          <div className="mb-3 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 p-4 text-white shadow-lg shadow-brand-900/20"><Upload size={28} /></div>
          <span className="text-base font-bold">Tarik & lepas file Excel di sini, atau klik untuk memilih</span>
          <span className="mt-1 text-sm text-slate-500">.xlsx / .xls / .csv · boleh berisi beberapa nomor SPK sekaligus</span>
          <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.target.value = ''; }} />
        </label>
      )}

      {step === 1 && wb && (
        <div className="space-y-4">
          {/* File & kolom */}
          <div className="card p-4">
            <div className="flex flex-wrap items-center gap-3">
              <FileSpreadsheet className="text-emerald-600" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{fileName}</div>
                <div className="text-xs text-slate-500">{rawRows.length.toLocaleString('id-ID')} baris data · header di baris {headerRow} · {mappedCount} kolom dikenali</div>
              </div>
              {wb.SheetNames.length > 1 && (
                <select className="input w-auto" value={sheet} onChange={(e) => loadSheet(wb, e.target.value)}>{wb.SheetNames.map((s) => <option key={s}>{s}</option>)}</select>
              )}
              <button className="btn-secondary" onClick={() => setShowMap(!showMap)}><Settings2 size={15} />Atur kolom<ChevronDown size={14} className={cls('transition', showMap && 'rotate-180')} /></button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {IMPORT_FIELDS.filter((f) => mapping[f.key]).map((f) => (
                <span key={f.key} className="chip bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200">{f.label} ← {mapping[f.key]}</span>
              ))}
              {!mapping.stnkNoPolisi && <span className="chip bg-rose-100 text-rose-700"><AlertTriangle size={12} />Kolom No. Polisi belum ditemukan — atur manual</span>}
            </div>
            {showMap && (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Baris header"><input type="number" min={1} className="input w-24" value={headerRow} onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value)))} /></Field>
                  <button className="btn-secondary" onClick={() => smartMap(headers)}><Sparkles size={15} />Deteksi ulang</button>
                  {data.importMappings.length > 0 && (
                    <select className="input w-auto" defaultValue="" onChange={(e) => { const t = data.importMappings.find((m) => m.id === e.target.value); if (t) setMapping(t.mapping); }}>
                      <option value="">Pakai template tersimpan…</option>
                      {data.importMappings.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  )}
                  <input className="input w-44" placeholder="Nama template" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
                  <button className="btn-secondary" disabled={!templateName} onClick={() => run(() => api('/import-mappings', { body: { name: templateName, mapping } }), 'Template disimpan')}><Save size={15} />Simpan</button>
                  {data.importMappings.map((m) => (
                    <button key={m.id} title={`Hapus template ${m.name}`} className="text-xs text-slate-400 hover:text-rose-600" onClick={() => run(() => api(`/import-mappings/${m.id}`, { method: 'DELETE' }), 'Template dihapus')}>
                      <Trash2 size={12} className="inline" /> {m.name}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {IMPORT_FIELDS.map((f) => (
                    <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                      <select className={cls('input', mapping[f.key] && 'border-emerald-300 bg-emerald-50/40')} value={mapping[f.key] || ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                        <option value="">— tidak dipakai —</option>
                        {headers.map((h) => <option key={h}>{h}</option>)}
                      </select>
                    </Field>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* SPK */}
            <div className="card p-4">
              <h3 className="mb-1 font-bold">Nomor SPK di file</h3>
              <p className="mb-3 text-xs text-slate-500">Semua SPK diimpor sekaligus. Hapus centang untuk melewati.</p>
              <div className="max-h-64 space-y-1.5 overflow-y-auto">
                {spkGroups.map(([k, n]) => (
                  <label key={k} className={cls('flex items-center gap-3 rounded-xl border p-2.5 text-sm', selected.has(k) ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200')}>
                    <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={selected.has(k)} onChange={() => togglePick(k)} />
                    <div className="min-w-0 flex-1">
                      <b className="block truncate">{k}</b>
                      <span className="text-xs text-slate-500">{n} baris{k !== NO_SPK && (data.spks.some((s) => s.nomorSPK === k) ? ' · sudah ada, akan digabung' : ' · SPK baru')}</span>
                    </div>
                  </label>
                ))}
              </div>
              {selected.has(NO_SPK) && (
                <Field label={`Nomor SPK untuk baris ${spkGroups.some(([k]) => k !== NO_SPK) ? 'tanpa no. SPK' : 'di file ini'} *`} className="mt-3">
                  <input className={cls('input', !fallbackSpk.trim() && 'border-amber-400')} list="spk-list" value={fallbackSpk} onChange={(e) => setFallbackSpk(e.target.value)} placeholder="Ketik baru atau pilih SPK yang ada" />
                  <datalist id="spk-list">{data.spks.map((s) => <option key={s.id} value={s.nomorSPK} />)}</datalist>
                </Field>
              )}
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Tanggal SPK"><input type="date" className="input" value={spkHeader.tanggalSPK} onChange={(e) => setSpkHeader({ ...spkHeader, tanggalSPK: e.target.value })} /></Field>
                  <Field label="Masa Berlaku">
                    <select className="input" value={spkHeader.masaBerlakuBulan} onChange={(e) => setSpkHeader({ ...spkHeader, masaBerlakuBulan: Number(e.target.value) })}>
                      {MASA_BERLAKU_OPTIONS.map((n) => <option key={n} value={n}>{n} bulan</option>)}
                    </select>
                  </Field>
                  <Field label="Berlaku s/d"><div className="input flex items-center bg-slate-50 font-semibold">{masaBerlaku ? formatLocalDateID(masaBerlaku) : <span className="text-slate-400">Isi tanggal SPK</span>}</div></Field>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">Tanggal kedaluwarsa dihitung otomatis. SPK yang sudah ada tetap memakai tanggalnya; perpanjang lewat tombol <b>Perpanjang</b> di Master SPK.</p>
                <button className="mt-2 flex items-center gap-1 text-xs font-bold text-brand-700" onClick={() => setShowInfo(!showInfo)}>
                  <ChevronDown size={14} className={cls('transition', showInfo && 'rotate-180')} />Rencana kunjungan — opsional
                </button>
                {showInfo && (
                  <div className="mt-2 grid gap-3 sm:grid-cols-3">
                    <Field label="Rencana Kunjungan"><input type="date" className="input" value={spkHeader.tanggalKunjungan} onChange={(e) => setSpkHeader({ ...spkHeader, tanggalKunjungan: e.target.value })} /></Field>
                  </div>
                )}
              </div>
            </div>

            {/* Alokasi cabang */}
            <div className="card p-4">
              <h3 className="font-bold">Cabang bengkel</h3>
              <p className="mb-2 text-xs text-slate-500">Pilih satu atau beberapa bengkel. Unit dibagi otomatis dan masih bisa diubah per kelompok di bawah.</p>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {data.branches.filter((b) => b.isActive !== false).map((b) => {
                  const on = targets.includes(b.id);
                  return (
                    <button key={b.id} type="button" onClick={() => toggleTarget(b.id)}
                      className={cls('rounded-full border px-3 py-1 text-xs font-semibold transition', on ? 'border-brand-600 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-brand-300')}>
                      {on && '✓ '}{b.branchName}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600">Bagi berdasarkan</span>
                <select className="input h-9 w-auto text-xs" value={groupBy} onChange={(e) => redistribute(targets, e.target.value as GroupBy)}>
                  {GROUP_BY.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                </select>
                {targets.length > 0 && <button type="button" className="font-bold text-brand-700" onClick={() => redistribute(targets, groupBy)}>Bagi ulang</button>}
              </div>
              {perBranch.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {perBranch.map(([id, n]) => <span key={id} className="chip bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200">{data.branches.find((b) => b.id === id)?.branchName || '?'}: {n} unit</span>)}
                </div>
              )}
              <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto">
                {groups.map(([g, n]) => (
                  <div key={g} className="flex items-center gap-2 rounded-xl border border-slate-200 p-2">
                    <div className="min-w-0 flex-1 text-sm"><b className="block truncate">{g}</b><span className="text-xs text-slate-500">{n} unit</span></div>
                    <select className={cls('input h-9 w-48 text-xs', !allocOf(g) && 'border-amber-400 bg-amber-50/50')} value={allocOf(g)} onChange={(e) => setAlloc({ ...alloc, [g]: e.target.value })}>
                      <option value="">— Belum dialokasi —</option>
                      {targets.length > 0 && <optgroup label="Bengkel dipilih">{targets.map((id) => <option key={id} value={id}>{data.branches.find((b) => b.id === id)?.branchName}</option>)}</optgroup>}
                      <optgroup label="Semua bengkel">{data.branches.filter((b) => !targets.includes(b.id)).map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}</optgroup>
                    </select>
                  </div>
                ))}
                {!groups.length && <p className="py-6 text-center text-sm text-slate-400">Belum ada baris valid.</p>}
              </div>
            </div>
          </div>

          {/* Ringkasan & preview */}
          <div className="card p-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label="Akan diimpor" value={finalRows.length} color="text-emerald-600" />
              <Stat label="SPK" value={bySpk.length} />
              <Stat label="Sudah ada di sistem" value={existingCount} color="text-sky-600" />
              <Stat label="Belum dialokasi" value={unalloc} color={unalloc ? 'text-amber-600' : 'text-slate-400'} />
              <Stat label="Duplikat di file" value={validation.dup} color={validation.dup ? 'text-amber-600' : 'text-slate-400'} />
              <Stat label="Tanpa nopol / SPK" value={validation.invalid} color={validation.invalid ? 'text-rose-600' : 'text-slate-400'} />
            </div>
            {existingCount > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl bg-slate-50 p-3 text-sm">
                <span className="font-semibold">Unit yang sudah ada:</span>
                <label className="flex items-center gap-1.5"><input type="radio" className="accent-brand-700" checked={strategy === 'UPDATE'} onChange={() => setStrategy('UPDATE')} />Perbarui data (status servis tetap)</label>
                <label className="flex items-center gap-1.5"><input type="radio" className="accent-brand-700" checked={strategy === 'SKIP'} onChange={() => setStrategy('SKIP')} />Lewati</label>
              </div>
            )}
            <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-xs">
                <thead className="sticky top-0 bg-slate-50"><tr>{['No. SPK', 'Nopol', 'No Mesin', 'No Rangka', 'Tipe', 'Tahun', 'Cabang', 'Unit Mekaar', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {finalRows.slice(0, 100).map((r, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="td">{r.nomorSPK}</td><td className="td font-bold">{r.stnkNoPolisi}</td><td className="td font-mono">{r.noMesin}</td><td className="td font-mono">{r.noRangka}</td>
                      <td className="td">{r.namaType}</td><td className="td">{r.tahunPembuatan}</td>
                      <td className="td">{data.branches.find((b) => b.id === r.branchId)?.branchName || <span className="text-amber-600">-</span>}</td>
                      <td className="td">{r.unitMekaar}</td>
                      <td className="td">{isExisting(r) ? <span className="chip bg-sky-50 text-sky-700">{strategy === 'UPDATE' ? 'PERBARUI' : 'LEWATI'}</span> : <span className="chip bg-emerald-50 text-emerald-700">BARU</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {finalRows.length > 100 && <p className="p-2 text-center text-xs text-slate-400">Menampilkan 100 dari {finalRows.length.toLocaleString('id-ID')} baris.</p>}
            </div>
          </div>

          <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-2 border-t border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
            <button className="btn-secondary" onClick={reset}><ChevronLeft size={16} />Ganti file</button>
            <button className="btn-primary h-11 px-5" disabled={!canImport} onClick={process}><Upload size={16} />Import {finalRows.length.toLocaleString('id-ID')} unit{bySpk.length > 1 ? ` ke ${bySpk.length} SPK` : ''}</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="card flex flex-col items-center py-20 text-slate-600"><Loader2 size={36} className="mb-3 animate-spin text-brand-700" />Menyimpan ke database…<span className="mt-1 text-xs text-slate-400">{progress}</span></div>
      )}

      {step === 3 && (
        <div className="card p-6">
          <div className="text-center">
            <CheckCircle2 size={48} className="mx-auto mb-2 text-emerald-500" />
            <h3 className="text-lg font-bold">Impor selesai</h3>
            <p className="text-sm text-slate-500">{results.reduce((a, r) => a + r.inserted, 0)} unit baru · {results.reduce((a, r) => a + r.updated, 0)} diperbarui · {results.reduce((a, r) => a + r.skipped, 0)} dilewati</p>
          </div>
          <div className="mx-auto mt-4 max-w-2xl divide-y divide-slate-100 rounded-xl border border-slate-200">
            {results.map((r) => (
              <div key={r.nomorSPK} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div><b>{r.nomorSPK}</b> <span className="text-xs text-slate-500">{r.error ? '' : r.spkCreated ? 'SPK baru' : 'digabung'}</span></div>
                {r.error ? <span className="text-rose-600">{r.error}</span> : <span className="text-slate-600">{r.inserted} baru · {r.updated} diperbarui · {r.skipped} dilewati</span>}
              </div>
            ))}
          </div>
          <div className="mt-6 flex justify-center gap-2">
            <button className="btn-secondary" onClick={reset}>Impor file lain</button>
            <button className="btn-primary" onClick={onDone}>Lihat Master SPK</button>
          </div>
        </div>
      )}
    </div>
  );
}

const Stat = ({ label, value, color = 'text-slate-900' }: { label: string; value: any; color?: string }) => (
  <div className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div><div className={cls('text-xl font-extrabold tabular-nums', color)}>{typeof value === 'number' ? value.toLocaleString('id-ID') : value}</div></div>
);
