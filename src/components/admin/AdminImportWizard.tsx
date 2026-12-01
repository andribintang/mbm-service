import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Upload, ChevronLeft, ChevronRight, Save, Trash2, CheckCircle2, Loader2 } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, formatLicensePlate, parseDateToYYYYMMDD, plateKey } from '../../lib/utils';
import { IMPORT_FIELDS } from '../../types';
import { Field, PageHeader } from '../ui';

const STEPS = ['Upload', 'Pilih Sheet', 'Mapping Kolom', 'Validasi & SPK', 'Alokasi Cabang', 'Preview', 'Proses', 'Ringkasan'];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export default function AdminImportWizard({ onDone }: { onDone: () => void }) {
  const { data, run, toast } = useApp();
  const [step, setStep] = useState(0);
  const [fileName, setFileName] = useState('');
  const [wb, setWb] = useState<XLSX.WorkBook | null>(null);
  const [sheet, setSheet] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [templateName, setTemplateName] = useState('');
  const [spkHeader, setSpkHeader] = useState({ tanggalSPK: '', masaBerlaku: '', tanggalKunjungan: '', region: '', area: '' });
  const [spkMode, setSpkMode] = useState<'select' | 'manual'>('select');
  const [selectedSpk, setSelectedSpk] = useState('');
  const [manualSpk, setManualSpk] = useState('');
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [strategy, setStrategy] = useState<'UPDATE' | 'SKIP'>('UPDATE');
  const [result, setResult] = useState<any>(null);

  // --- data mentah dari sheet ---
  const { headers, rawRows } = useMemo(() => {
    if (!wb || !sheet) return { headers: [] as string[], rawRows: [] as any[][] };
    const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[sheet], { header: 1, defval: '', raw: true });
    const h = (aoa[headerRow - 1] || []).map((x: any, i: number) => String(x || `Kolom ${i + 1}`).trim());
    return { headers: h, rawRows: aoa.slice(headerRow).filter((r) => r.some((c: any) => String(c).trim() !== '')) };
  }, [wb, sheet, headerRow]);

  const autoMap = (hs: string[]) => {
    const m: Record<string, string> = {};
    for (const f of IMPORT_FIELDS) {
      const hit = hs.find((h) => f.aliases.some((a) => norm(h) === norm(a))) || hs.find((h) => f.aliases.some((a) => norm(h).includes(norm(a)) && norm(a).length > 3));
      if (hit) m[f.key] = hit;
    }
    setMapping(m);
  };

  // --- baris ter-mapping ---
  const mapped = useMemo(() => rawRows.map((r) => {
    const o: Record<string, any> = {};
    for (const f of IMPORT_FIELDS) {
      const col = mapping[f.key];
      if (col) { const i = headers.indexOf(col); if (i >= 0) o[f.key] = typeof r[i] === 'string' ? r[i].trim() : r[i]; }
    }
    if (o.tglLastService) o.tglLastService = parseDateToYYYYMMDD(o.tglLastService);
    if (o.stnkNoPolisi) o.stnkNoPolisi = formatLicensePlate(String(o.stnkNoPolisi));
    if (o.nomorSPK != null) o.nomorSPK = String(o.nomorSPK).trim();
    return o;
  }), [rawRows, mapping, headers]);

  const spkCounts = useMemo(() => {
    const m = new Map<string, number>();
    mapped.forEach((r) => { const k = r.nomorSPK || '(kosong)'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [mapped]);

  const targetSpk = spkMode === 'manual' ? manualSpk.trim() : selectedSpk;

  // --- validasi + dedup (Nopol sama & Mesin sama -> baris pertama saja) ---
  const validation = useMemo(() => {
    const rows = spkMode === 'manual' ? mapped : mapped.filter((r) => (r.nomorSPK || '(kosong)') === selectedSpk);
    const skippedOtherSpk = mapped.length - rows.length;
    const seen = new Set<string>();
    const valid: any[] = []; let invalid = 0; let dup = 0;
    for (const r of rows) {
      if (!r.stnkNoPolisi) { invalid++; continue; }
      const k = `${plateKey(r.stnkNoPolisi)}___${String(r.noMesin || '').toUpperCase().trim()}`;
      if (seen.has(k)) { dup++; continue; }
      seen.add(k); valid.push(r);
    }
    return { valid, invalid, dup, skippedOtherSpk };
  }, [mapped, spkMode, selectedSpk]);

  // --- alokasi cabang: kelompokkan per nilai kolom Bengkel ---
  const groups = useMemo(() => {
    const m = new Map<string, number>();
    validation.valid.forEach((r) => { const k = String(r.bengkel || '(tanpa bengkel)'); m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()];
  }, [validation.valid]);

  const guessBranch = (name: string) => {
    const n = norm(name);
    return data.branches.find((b) => norm(b.branchName) === n || norm(b.branchCode) === n)?.id
      || data.branches.find((b) => n && (n.includes(norm(b.branchName)) || norm(b.branchName).includes(n)))?.id || '';
  };
  const goAlloc = () => {
    const a: Record<string, string> = {};
    groups.forEach(([g]) => { a[g] = alloc[g] ?? guessBranch(g); });
    setAlloc(a);
    setStep(4);
  };

  const finalRows = validation.valid.map((r) => ({ ...r, nomorSPK: targetSpk, branchId: alloc[String(r.bengkel || '(tanpa bengkel)')] || null }));
  const existingKeys = useMemo(() => new Set(data.units.filter((u) => u.nomorSPK === targetSpk).map((u) => `${plateKey(u.stnkNoPolisi)}___${u.noMesin}`)), [data.units, targetSpk]);
  const existingCount = finalRows.filter((r) => existingKeys.has(`${plateKey(r.stnkNoPolisi)}___${String(r.noMesin || '').toUpperCase().trim()}`)).length;

  const process = async () => {
    setStep(6);
    const res = await run(() => api('/import', {
      body: {
        spk: { nomorSPK: targetSpk, ...spkHeader },
        rows: finalRows,
        duplicateStrategy: strategy,
      },
    }), 'Impor selesai');
    if (res) { setResult(res); setStep(7); } else setStep(5);
  };

  const onFile = async (f: File) => {
    try {
      const w = XLSX.read(await f.arrayBuffer(), { cellDates: false });
      setWb(w); setFileName(f.name); setSheet(w.SheetNames[0]); setStep(1);
    } catch { toast('File tidak dapat dibaca. Pastikan format .xlsx/.xls', 'error'); }
  };

  const reset = () => { setStep(0); setWb(null); setResult(null); setMapping({}); setSelectedSpk(''); setManualSpk(''); setAlloc({}); };

  const canNext = [
    !!wb, !!sheet && headers.length > 0, !!mapping.stnkNoPolisi,
    !!targetSpk && targetSpk !== '(kosong)' && validation.valid.length > 0, true, true, false, false,
  ][step];

  return (
    <div>
      <PageHeader title="Import SPK dari Excel" subtitle="Wizard 8 langkah: upload → mapping → validasi → alokasi cabang → sinkronisasi" />
      <div className="mb-4 flex flex-wrap gap-1">
        {STEPS.map((s, i) => (
          <div key={s} className={cls('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold', i === step ? 'bg-brand-700 text-white' : i < step ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
            <span>{i + 1}</span>{s}
          </div>
        ))}
      </div>

      <div className="card p-5">
        {step === 0 && (
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 py-16 hover:border-brand-500 hover:bg-brand-50">
            <Upload size={36} className="mb-2 text-slate-400" />
            <span className="font-semibold">Klik untuk memilih file Excel (.xlsx / .xls)</span>
            <span className="text-xs text-slate-500">File dari PNM / HO berisi daftar unit SPK</span>
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
        )}

        {step === 1 && wb && (
          <div className="space-y-4">
            <p className="text-sm">File: <b>{fileName}</b></p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Sheet">
                <select className="input" value={sheet} onChange={(e) => setSheet(e.target.value)}>{wb.SheetNames.map((s) => <option key={s}>{s}</option>)}</select>
              </Field>
              <Field label="Baris header (judul kolom)"><input type="number" min={1} className="input" value={headerRow} onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value)))} /></Field>
            </div>
            <p className="text-sm text-slate-600">{rawRows.length} baris data · Kolom: {headers.join(', ')}</p>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
              <button className="btn-secondary" onClick={() => autoMap(headers)}>Auto-mapping</button>
              {data.importMappings.length > 0 && (
                <select className="input w-auto" defaultValue="" onChange={(e) => { const t = data.importMappings.find((m) => m.id === e.target.value); if (t) setMapping(t.mapping); }}>
                  <option value="">Gunakan template tersimpan…</option>
                  {data.importMappings.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              )}
              <input className="input w-48" placeholder="Nama template" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
              <button className="btn-secondary" disabled={!templateName} onClick={() => run(() => api('/import-mappings', { body: { name: templateName, mapping } }), 'Template disimpan')}><Save size={15} />Simpan Template</button>
              {data.importMappings.map((m) => (
                <button key={m.id} title={`Hapus template ${m.name}`} className="text-xs text-slate-400 hover:text-rose-600" onClick={() => run(() => api(`/import-mappings/${m.id}`, { method: 'DELETE' }), 'Template dihapus')}>
                  <Trash2 size={12} className="inline" />{m.name}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((f) => (
                <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                  <select className={cls('input', mapping[f.key] && 'border-emerald-400')} value={mapping[f.key] || ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                    <option value="">— tidak dipakai —</option>
                    {headers.map((h) => <option key={h}>{h}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            <hr />
            <h4 className="font-bold">Informasi SPK</h4>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Field label="Tanggal SPK"><input type="date" className="input" value={spkHeader.tanggalSPK} onChange={(e) => setSpkHeader({ ...spkHeader, tanggalSPK: e.target.value })} /></Field>
              <Field label="Masa Berlaku"><input type="date" className="input" value={spkHeader.masaBerlaku} onChange={(e) => setSpkHeader({ ...spkHeader, masaBerlaku: e.target.value })} /></Field>
              <Field label="Rencana Kunjungan"><input type="date" className="input" value={spkHeader.tanggalKunjungan} onChange={(e) => setSpkHeader({ ...spkHeader, tanggalKunjungan: e.target.value })} /></Field>
              <Field label="Region"><input className="input" value={spkHeader.region} onChange={(e) => setSpkHeader({ ...spkHeader, region: e.target.value })} /></Field>
              <Field label="Area"><input className="input" value={spkHeader.area} onChange={(e) => setSpkHeader({ ...spkHeader, area: e.target.value })} /></Field>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" checked={spkMode === 'select'} onChange={() => setSpkMode('select')} />Pilih 1 SPK dari file</label>
              <label className="flex items-center gap-2"><input type="radio" checked={spkMode === 'manual'} onChange={() => setSpkMode('manual')} />Satukan semua baris ke 1 SPK manual</label>
            </div>
            {spkMode === 'select' ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {spkCounts.map(([k, n]) => (
                  <button key={k} disabled={k === '(kosong)'} onClick={() => setSelectedSpk(k)}
                    className={cls('rounded-lg border-2 p-3 text-left text-sm disabled:opacity-40', selectedSpk === k ? 'border-brand-600 bg-brand-50' : 'border-slate-200')}>
                    <b>{k}</b><div className="text-xs text-slate-500">{n} baris{data.spks.some((s) => s.nomorSPK === k) ? ' · SPK sudah ada (akan digabung)' : ' · SPK baru'}</div>
                  </button>
                ))}
                {spkCounts.length > 1 && <p className="text-xs text-slate-500 sm:col-span-full">File memuat {spkCounts.length} nomor SPK. Baris SPK lain otomatis dilewati.</p>}
              </div>
            ) : (
              <Field label="Nomor SPK"><input className="input" value={manualSpk} onChange={(e) => setManualSpk(e.target.value)} placeholder="mis. SPK/MKR/2026/001" /></Field>
            )}
            {targetSpk && (
              <div className="grid gap-2 sm:grid-cols-4">
                <Stat label="Baris valid" value={validation.valid.length} color="text-emerald-600" />
                <Stat label="Duplikat di file (Nopol+Mesin sama)" value={validation.dup} color="text-amber-600" />
                <Stat label="Tanpa No. Polisi" value={validation.invalid} color="text-rose-600" />
                <Stat label="Baris SPK lain dilewati" value={validation.skippedOtherSpk} color="text-slate-500" />
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Tentukan cabang bengkel untuk setiap kelompok baris (berdasarkan kolom Bengkel di Excel). Kosongkan untuk "belum dialokasi".</p>
            <div className="flex items-center gap-2">
              <span className="text-sm">Terapkan ke semua:</span>
              <select className="input w-auto" defaultValue="" onChange={(e) => { const v = e.target.value; setAlloc(Object.fromEntries(groups.map(([g]) => [g, v]))); }}>
                <option value="">—</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
              </select>
            </div>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {groups.map(([g, n]) => (
                <div key={g} className="flex flex-wrap items-center gap-3 p-3">
                  <div className="min-w-[200px] flex-1 text-sm"><b>{g}</b> <span className="text-slate-500">({n} unit)</span></div>
                  <select className={cls('input w-72', !alloc[g] && 'border-amber-400')} value={alloc[g] || ''} onChange={(e) => setAlloc({ ...alloc, [g]: e.target.value })}>
                    <option value="">— Belum dialokasi —</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-4">
              <Stat label="SPK" value={targetSpk} />
              <Stat label="Unit akan diproses" value={finalRows.length} color="text-emerald-600" />
              <Stat label="Sudah ada di database" value={existingCount} color="text-amber-600" />
              <Stat label="Belum dialokasi" value={finalRows.filter((r) => !r.branchId).length} color="text-rose-600" />
            </div>
            <div className="flex gap-4 text-sm">
              <span className="font-semibold">Data yang sudah ada:</span>
              <label className="flex items-center gap-1"><input type="radio" checked={strategy === 'UPDATE'} onChange={() => setStrategy('UPDATE')} />UPDATE (perbarui data, status servis tetap)</label>
              <label className="flex items-center gap-1"><input type="radio" checked={strategy === 'SKIP'} onChange={() => setStrategy('SKIP')} />SKIP (lewati)</label>
            </div>
            <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
              <table className="min-w-full text-xs">
                <thead className="sticky top-0 bg-slate-50"><tr>{['Nopol', 'No Mesin', 'No Rangka', 'Tipe', 'Tahun', 'Cabang', 'Cabang PNM', 'Unit Mekaar', 'Status DB'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {finalRows.slice(0, 200).map((r, i) => {
                    const ex = existingKeys.has(`${plateKey(r.stnkNoPolisi)}___${String(r.noMesin || '').toUpperCase().trim()}`);
                    return (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="td font-bold">{r.stnkNoPolisi}</td><td className="td">{r.noMesin}</td><td className="td">{r.noRangka}</td><td className="td">{r.namaType}</td>
                        <td className="td">{r.tahunPembuatan}</td><td className="td">{data.branches.find((b) => b.id === r.branchId)?.branchName || <span className="text-amber-600">-</span>}</td>
                        <td className="td">{r.cabangPNM}</td><td className="td">{r.unitMekaar}</td>
                        <td className="td">{ex ? <span className="font-semibold text-amber-600">{strategy}</span> : <span className="text-emerald-600">BARU</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {finalRows.length > 200 && <p className="p-2 text-center text-xs text-slate-400">Menampilkan 200 dari {finalRows.length} baris.</p>}
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="flex flex-col items-center py-16 text-slate-600"><Loader2 size={36} className="mb-3 animate-spin text-brand-700" />Menyinkronkan {finalRows.length} unit ke database…</div>
        )}

        {step === 7 && result && (
          <div className="py-6 text-center">
            <CheckCircle2 size={48} className="mx-auto mb-3 text-emerald-500" />
            <h3 className="text-lg font-bold">Impor SPK {result.nomorSPK} selesai</h3>
            <p className="text-sm text-slate-500">{result.spkCreated ? 'SPK baru dibuat.' : 'Digabung ke SPK yang sudah ada.'}</p>
            <div className="mx-auto mt-4 grid max-w-2xl gap-2 sm:grid-cols-4">
              <Stat label="Unit baru" value={result.inserted} color="text-emerald-600" />
              <Stat label="Diperbarui" value={result.updated} color="text-sky-600" />
              <Stat label="Dilewati" value={result.skipped} color="text-slate-500" />
              <Stat label="Duplikat/invalid" value={result.duplicatesInFile + result.invalid + validation.dup + validation.invalid} color="text-amber-600" />
            </div>
            <div className="mt-6 flex justify-center gap-2">
              <button className="btn-secondary" onClick={reset}>Impor file lain</button>
              <button className="btn-primary" onClick={onDone}>Lihat Master SPK</button>
            </div>
          </div>
        )}

        {step > 0 && step < 6 && (
          <div className="mt-6 flex justify-between border-t border-slate-200 pt-4">
            <button className="btn-secondary" onClick={() => (step === 1 ? reset() : setStep(step - 1))}><ChevronLeft size={16} />Kembali</button>
            {step === 5 ? (
              <button className="btn-primary" onClick={process}>Proses Sinkronisasi</button>
            ) : (
              <button className="btn-primary" disabled={!canNext} onClick={() => {
                if (step === 1) autoMap(headers);
                if (step === 3) return goAlloc();
                setStep(step + 1);
              }}>Lanjut<ChevronRight size={16} /></button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const Stat = ({ label, value, color = 'text-slate-800' }: { label: string; value: any; color?: string }) => (
  <div className="rounded-lg bg-slate-50 p-3"><div className="text-[11px] font-semibold uppercase text-slate-500">{label}</div><div className={cls('text-xl font-extrabold', color)}>{value}</div></div>
);
