import ProblemList, { type Problem } from './ProblemList';
import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { exportRows, getIncompleteReasons, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { Plate, CopyButton, DataTable, Modal } from '../ui';
import { UnitFormModal } from '../units';

const REASONS = ['No Rangka kosong', 'No Mesin kosong', 'Cabang PNM kosong', 'Tahun Null', 'Unit Luar SPK', 'Motor Tambahan'];

/** Pelacakan & perbaikan unit dengan data tidak lengkap (edit langsung atau update massal via Excel). */
export default function IncompleteUnitsModal({ units, onClose }: { units: Unit[]; onClose: () => void }) {
  const { user } = useApp();
  const [reason, setReason] = useState('');
  const [edit, setEdit] = useState<Unit | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const rows = useMemo(() => units.filter((u) => !reason || getIncompleteReasons(u).includes(reason)), [units, reason]);
  const ho = isHORole(user);

  const downloadTemplate = () => exportRows(rows.map((u) => ({
    NOPOL: u.stnkNoPolisi, 'NO SPK': u.nomorSPK, 'NO RANGKA': u.noRangka, 'NO MESIN': u.noMesin, TIPE: u.namaType || '',
    TAHUN: u.tahunPembuatan || '', 'CABANG PNM': u.cabangPNM || '', 'CABANG MEKAAR': u.unitMekaar || '', MASALAH: getIncompleteReasons(u).join(', '),
  })), `unit-belum-lengkap-${todayYMD()}`);

  return (
    <Modal open onClose={onClose} size="full" title={`Data Kendaraan Belum Lengkap (${units.length})`}>
      <DataTable rows={rows} rowKey={(u) => u.id}
        toolbar={<>
          <select className="input w-auto" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Semua masalah</option>
            {REASONS.map((r) => <option key={r}>{r}</option>)}
          </select>
          <button className="btn-secondary" onClick={downloadTemplate}><FileSpreadsheet size={15} />Unduh Daftar</button>
          {ho && <button className="btn-primary" onClick={() => setImportOpen(true)}><Upload size={15} />Update via Excel</button>}
        </>}
        columns={[
          { key: 'stnkNoPolisi', header: 'No. Polisi', render: (u) => <span className="inline-flex items-center gap-1"><Plate no={u.stnkNoPolisi} /><CopyButton text={u.stnkNoPolisi} /></span> },
          { key: 'noMesin', header: 'No. Mesin', render: (u) => <span className="inline-flex items-center gap-1">{u.noMesin || '-'}<CopyButton text={u.noMesin} /></span> },
          { key: 'noRangka', header: 'No. Rangka' },
          { key: 'nomorSPK', header: 'SPK' },
          { key: 'branchName', header: 'Bengkel' },
          { key: 'unitMekaar', header: 'Unit Mekaar' },
          { key: 'masalah', header: 'Masalah', value: (u) => getIncompleteReasons(u).join(', '),
            render: (u) => <div className="flex flex-wrap gap-1">{getIncompleteReasons(u).map((r) => <span key={r} className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">{r}</span>)}</div> },
          ...(ho ? [{ key: '_e', header: 'Aksi', sortable: false, render: (u: Unit) => <button className="text-xs font-semibold text-brand-700" onClick={() => setEdit(u)}>Edit</button> }] : []),
        ]} />
      {edit && <UnitFormModal unit={edit} onClose={() => setEdit(null)} />}
      {importOpen && <ImportUpdateIncompleteModal onClose={() => setImportOpen(false)} />}
    </Modal>
  );
}

const COLMAP: Record<string, string> = {
  NOPOL: 'stnkNoPolisi', 'NO POLISI': 'stnkNoPolisi', 'NO SPK': 'nomorSPK', 'NO RANGKA': 'noRangka', 'NO MESIN': 'noMesin', TIPE: 'namaType',
  TAHUN: 'tahunPembuatan', BENGKEL: 'branchName', 'BENGKEL CABANG': 'branchName', 'CABANG BENGKEL': 'branchName', 'CABANG PNM': 'cabangPNM', 'CABANG MEKAAR': 'unitMekaar', 'UNIT MEKAAR': 'unitMekaar', 'PIC MEKAAR': 'picMekaar',
};

export function ImportUpdateIncompleteModal({ onClose }: { onClose: () => void }) {
  const { run } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [local, setLocal] = useState<Problem[]>([]);
  const [result, setResult] = useState<{ updated: number; unchanged?: number; notFound: string[]; failed?: Problem[] } | null>(null);
  const onFile = async (f: File) => {
    const wb = XLSX.read(await f.arrayBuffer());
    const json = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    setResult(null);
    // sheet_to_json melewati baris kosong; __rowNum__ = indeks baris asli (0-based)
    const all = json.map((r: any) => {
      const o: any = { __row: (r.__rowNum__ ?? 0) + 1 };
      for (const [k, v] of Object.entries(r)) { const key = COLMAP[k.trim().toUpperCase()]; if (key) o[key] = v; }
      return o;
    });
    setLocal(all.filter((o) => !o.stnkNoPolisi && Object.keys(o).length > 1).map((o) => ({ row: o.__row, label: o.nomorSPK || o.noMesin || '-', reason: 'Kolom NOPOL kosong' })));
    setItems(all.filter((o) => o.stnkNoPolisi));
  };
  return (
    <Modal open onClose={onClose} title="Update Data Kendaraan via Excel"
      footer={<><button className="btn-secondary" onClick={onClose}>Tutup</button>
        <button className="btn-primary" disabled={!items.length} onClick={async () => {
          const r = await run(() => api('/units/bulk-update-data', { body: { items } }), 'Data kendaraan diperbarui');
          if (r) setResult(r);
        }}>Proses {items.length} baris</button></>}>
      <p className="mb-3 text-sm text-slate-600">Kolom yang dikenali: NOPOL (wajib), NO SPK, BENGKEL, NO RANGKA, NO MESIN, TIPE, TAHUN, CABANG PNM, CABANG MEKAAR, PIC MEKAAR. Kolom kosong tidak menimpa data lama.</p>
      <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      {items.length > 0 && <p className="mt-2 text-sm font-semibold">{items.length} baris siap diproses.</p>}
      {!result && local.length > 0 && <div className="mt-2"><ProblemList fileName="update-data-kendaraan-dilewati" title="Dilewati" problems={local} /></div>}
      {result && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
          <div>Diperbarui: <b>{result.updated}</b></div>
          {!!result.unchanged && <div className="text-slate-500">Tanpa perubahan (kolom kosong): {result.unchanged}</div>}
          {(result.failed || []).length + local.length > 0
            ? <div className="mt-2"><ProblemList fileName="update-data-kendaraan-gagal" problems={[...local, ...(result.failed || [])].sort((a, b) => Number(a.row || 0) - Number(b.row || 0))} /></div>
            : result.notFound.length > 0 && <div className="text-rose-600">Tidak ditemukan / ambigu: {result.notFound.join(', ')}</div>}
        </div>
      )}
    </Modal>
  );
}
