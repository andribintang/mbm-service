import { AlertTriangle, Download } from 'lucide-react';
import { exportRows, todayYMD } from '../../lib/utils';

export type Problem = { row?: number | string; label: string; reason: string };

/** Daftar baris yang tidak dapat diimpor/diproses beserta penjelasannya, bisa diunduh ke Excel. */
export default function ProblemList({ problems, title = 'Data yang tidak dapat diproses', fileName = 'data-gagal', max = 300 }: {
  problems: Problem[]; title?: string; fileName?: string; max?: number;
}) {
  if (!problems.length) return null;
  const hasRow = problems.some((p) => p.row !== undefined && p.row !== '');
  const download = () => exportRows(problems.map((p) => ({ ...(hasRow ? { BARIS: p.row ?? '' } : {}), DATA: p.label, MASALAH: p.reason })), `${fileName}-${todayYMD()}`);
  return (
    <div className="overflow-hidden rounded-xl border border-rose-200 text-left">
      <div className="flex items-center justify-between gap-2 border-b border-rose-100 bg-rose-50 px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-rose-700"><AlertTriangle size={13} />{title} ({problems.length.toLocaleString('id-ID')})</span>
        <button type="button" className="flex items-center gap-1 text-xs font-bold text-rose-700 hover:underline" onClick={download}><Download size={12} />Unduh daftar</button>
      </div>
      <ul className="max-h-56 divide-y divide-rose-50 overflow-y-auto text-sm">
        {problems.slice(0, max).map((p, i) => (
          <li key={i} className="flex gap-2 px-3 py-1.5">
            {hasRow && <span className="w-16 shrink-0 font-mono text-xs text-slate-500">{p.row !== undefined && p.row !== '' ? `Baris ${p.row}` : ''}</span>}
            <b className="shrink-0">{p.label}</b>
            <span className="text-rose-700">{p.reason}</span>
          </li>
        ))}
        {problems.length > max && <li className="px-3 py-1.5 text-xs text-slate-500">…dan {problems.length - max} lainnya (lihat file unduhan).</li>}
      </ul>
    </div>
  );
}
