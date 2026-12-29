import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, Copy, Download, Search, X, ArrowUpDown } from 'lucide-react';
import { cls } from '../../lib/utils';
import type { SPKStatus, UnitStatus } from '../../types';

export function Modal({
  open, onClose, title, children, footer, size = 'md',
}: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' | 'full' }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-6xl', full: 'max-w-[96vw]' }[size];
  // Dirender ke <body> agar selalu di tengah layar, tidak terpengaruh kontainer halaman
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div className={cls('animate-in flex max-h-[95vh] w-full flex-col rounded-t-3xl bg-white shadow-xl sm:rounded-3xl', w)} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h3 className="min-w-0 text-base font-semibold text-slate-900">{title}</h3>
          <button onClick={onClose} aria-label="Tutup" className="-mr-1.5 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 rounded-b-3xl border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmModal({
  open, onClose, onConfirm, title, message, confirmLabel = 'Ya, Lanjutkan', danger, children,
}: { open: boolean; onClose: () => void; onConfirm: () => void | Promise<void>; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy}
          onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>
          {busy ? 'Memproses…' : confirmLabel}
        </button>
      </>}>
      <div className="text-sm text-slate-600">{message}</div>
      {children}
    </Modal>
  );
}

export function Field({ label, children, className, hint }: { label: string; children: ReactNode; className?: string; hint?: string }) {
  return (
    <label className={cls('block', className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

const UNIT_STATUS_STYLE: Record<string, string> = {
  'BELUM SERVIS': 'bg-amber-50 text-amber-700',
  'SUDAH SERVIS': 'bg-emerald-50 text-emerald-700',
  'TIDAK DAPAT DISERVIS': 'bg-rose-50 text-rose-700',
};
const UNIT_STATUS_DOT: Record<string, string> = { 'BELUM SERVIS': 'bg-amber-500', 'SUDAH SERVIS': 'bg-emerald-500', 'TIDAK DAPAT DISERVIS': 'bg-rose-500' };
const UNIT_STATUS_LABEL: Record<string, string> = { 'BELUM SERVIS': 'Belum servis', 'SUDAH SERVIS': 'Sudah servis', 'TIDAK DAPAT DISERVIS': 'Gagal servis' };
export function StatusBadge({ status }: { status: UnitStatus | string }) {
  return (
    <span className={cls('inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium', UNIT_STATUS_STYLE[status] || 'bg-slate-100')}>
      <span className={cls('h-1.5 w-1.5 rounded-full', UNIT_STATUS_DOT[status] || 'bg-slate-400')} />
      {UNIT_STATUS_LABEL[status] || status}
    </span>
  );
}

const SPK_STYLE: Record<string, string> = {
  'BELUM DIMULAI': 'bg-slate-100 text-slate-700',
  PROGRESS: 'bg-sky-50 text-sky-700',
  SELESAI: 'bg-emerald-50 text-emerald-700',
  CLOSED: 'bg-slate-200 text-slate-700',
  'NON AKTIF': 'bg-slate-100 text-slate-500',
};
const SPK_LABEL: Record<string, string> = { 'BELUM DIMULAI': 'Belum dimulai', PROGRESS: 'Progress', SELESAI: 'Selesai', CLOSED: 'Closed', 'NON AKTIF': 'Non-aktif' };
export function SPKStatusBadge({ status }: { status: SPKStatus | string }) {
  return <span className={cls('inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium', SPK_STYLE[status])}>{SPK_LABEL[status] || status}</span>;
}

/** No. Polisi bergaya plat kendaraan, dipakai di seluruh aplikasi agar unit cepat dikenali. */
export function Plate({ no, size = 'sm' }: { no?: string | null; size?: 'sm' | 'md' | 'lg' }) {
  if (!no) return <span className="text-slate-400">-</span>;
  return <span className={cls('plate', { sm: 'text-sm', md: 'text-lg', lg: 'text-3xl' }[size])}>{no}</span>;
}

/** "SPK X", tanpa mengulang kata SPK bila nomornya sudah diawali SPK. */
export const spkTitle = (no?: string | null) => (/^spk/i.test(no || '') ? no! : `SPK ${no || ''}`);

export function CopyButton({ text, className }: { text?: string | null; className?: string }) {
  const [ok, setOk] = useState(false);
  if (!text) return null;
  return (
    <button
      type="button"
      title={ok ? 'Disalin!' : 'Salin'}
      className={cls('inline-flex items-center rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700', ok && 'text-emerald-600', className)}
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        }
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
    >
      {ok ? <><Check size={14} /><span className="ml-0.5 text-[10px] font-semibold">Disalin!</span></> : <Copy size={14} />}
    </button>
  );
}

export function StatCard({ label, value, sub, icon, color = 'slate', onClick }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; color?: 'slate' | 'emerald' | 'rose' | 'sky' | 'amber' | 'violet' | 'brand'; onClick?: () => void }) {
  const c = {
    slate: 'text-slate-400', emerald: 'text-emerald-600', rose: 'text-rose-600', sky: 'text-sky-600', amber: 'text-amber-600', violet: 'text-slate-400', brand: 'text-brand-600',
  }[color];
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className="card p-4 text-left transition-colors enabled:hover:border-slate-300 enabled:hover:bg-slate-50 disabled:cursor-default">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-slate-600">{label}</span>
        {icon && <span className={cls('shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px]', c)}>{icon}</span>}
      </div>
      <div className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">{value}</div>
      {sub && <div className="truncate text-[13px] text-slate-500">{sub}</div>}
    </button>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value || 0));
  return (
    <div className={cls('h-2 w-full overflow-hidden rounded-full bg-slate-200', className)}>
      <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex max-w-full gap-5 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <button key={t.value} onClick={() => onChange(t.value)}
          className={cls('-mb-px shrink-0 whitespace-nowrap border-b-2 px-0.5 pb-2.5 pt-1 text-sm transition-colors', value === t.value ? 'border-brand-600 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-500 hover:text-slate-900')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 max-w-[100ch] text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ children = 'Tidak ada data.' }: { children?: ReactNode }) {
  return <div className="px-4 py-12 text-center text-sm text-slate-500">{children}</div>;
}

// ---------------- DataTable ----------------
export interface Column<T> {
  key: string;
  header: ReactNode;
  render?: (row: T, index: number) => ReactNode;
  value?: (row: T) => string | number | null | undefined;
  className?: string;
  sortable?: boolean;
}

export function DataTable<T>({
  rows, columns, rowKey, pageSize = 25, searchable = true, searchPlaceholder = 'Cari…', toolbar, onExport,
  selectable, selected, onSelectedChange, onRowClick, emptyText, initialSort, canSelect,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  pageSize?: number;
  searchable?: boolean;
  searchPlaceholder?: string;
  toolbar?: ReactNode;
  onExport?: (rows: T[], format: 'xlsx' | 'csv') => void;
  selectable?: boolean;
  selected?: Set<string>;
  onSelectedChange?: (s: Set<string>) => void;
  onRowClick?: (r: T) => void;
  emptyText?: string;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  /** Baris yang boleh dipilih (default semua) */
  canSelect?: (r: T) => boolean;
}) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(pageSize);
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(initialSort || null);

  const getVal = (c: Column<T>, r: T) => (c.value ? c.value(r) : (r as any)[c.key]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    let out = rows;
    if (term) {
      const terms = term.split(/\s+/);
      out = rows.filter((r) => {
        const hay = columns.map((c) => String(getVal(c, r) ?? '')).join(' ').toLowerCase();
        const hayNoSpace = hay.replace(/\s/g, '');
        return terms.every((t) => hay.includes(t) || hayNoSpace.includes(t));
      });
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col) {
        out = [...out].sort((a, b) => {
          const va = getVal(col, a) ?? '';
          const vb = getVal(col, b) ?? '';
          const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'id', { numeric: true });
          return sort.dir === 'asc' ? r : -r;
        });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, sort, columns]);

  const pages = Math.max(1, Math.ceil(filtered.length / size));
  // Clamp halaman saat filter berubah
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  const cur = Math.min(page, pages);
  const view = filtered.slice((cur - 1) * size, cur * size);

  const pickable = canSelect ? filtered.filter(canSelect) : filtered;
  const allSelected = selectable && pickable.length > 0 && pickable.every((r) => selected?.has(rowKey(r)));
  const toggleAll = () => {
    const s = new Set(selected);
    if (allSelected) pickable.forEach((r) => s.delete(rowKey(r)));
    else pickable.forEach((r) => s.add(rowKey(r)));
    onSelectedChange?.(s);
  };

  return (
    <div className="card overflow-hidden">
      {(searchable || toolbar || onExport) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          {searchable && (
            <div className="relative min-w-[200px] flex-1">
              <Search size={16} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input className="input pl-8" placeholder={searchPlaceholder} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
            </div>
          )}
          {toolbar}
          {onExport && (
            <div className="flex gap-1">
              <button className="btn-secondary" onClick={() => onExport(filtered, 'xlsx')}><Download size={15} />Excel</button>
              <button className="btn-secondary" onClick={() => onExport(filtered, 'csv')}>CSV</button>
            </div>
          )}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50/80">
            <tr>
              {selectable && (
                <th className="th w-8"><input type="checkbox" aria-label="Pilih semua" className="h-4 w-4 cursor-pointer accent-brand-600 align-middle" checked={!!allSelected}
                  ref={(el) => { if (el) el.indeterminate = !allSelected && pickable.some((r) => selected?.has(rowKey(r))); }} onChange={toggleAll} /></th>
              )}
              {columns.map((c) => (
                <th key={c.key} className={cls('th', c.className)}>
                  {c.sortable !== false ? (
                    <button className="inline-flex items-center gap-1 hover:text-slate-900" onClick={() =>
                      setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'asc' }))}>
                      {c.header}<ArrowUpDown size={11} className={sort?.key === c.key ? 'text-brand-700' : 'text-slate-300'} />
                    </button>
                  ) : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {view.map((r, i) => {
              const k = rowKey(r);
              return (
                <tr key={k} className={cls('transition-colors hover:bg-slate-50/80', onRowClick && 'cursor-pointer', selected?.has(k) && 'bg-brand-50/60')} onClick={() => onRowClick?.(r)}>
                  {selectable && (
                    <td className="td" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label="Pilih baris" className="h-4 w-4 cursor-pointer accent-brand-600 align-middle disabled:cursor-not-allowed disabled:opacity-30" disabled={canSelect ? !canSelect(r) : false} checked={!!selected?.has(k)} onChange={() => {
                        const s = new Set(selected);
                        s.has(k) ? s.delete(k) : s.add(k);
                        onSelectedChange?.(s);
                      }} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} className={cls('td', c.className)}>{c.render ? c.render(r, (cur - 1) * size + i) : String(getVal(c, r) ?? '')}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {view.length === 0 && <Empty>{emptyText}</Empty>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs text-slate-500">
        <div>
          {filtered.length.toLocaleString('id-ID')} data{selectable && selected?.size ? ` · ${selected.size} dipilih` : ''}
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Baris per halaman" className="h-8 rounded border border-slate-300 bg-white px-1.5" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>
            {[10, 25, 50, 100, 500].map((n) => <option key={n} value={n}>{n}/hal</option>)}
          </select>
          <button aria-label="Halaman sebelumnya" className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30" disabled={cur <= 1} onClick={() => setPage(cur - 1)}><ChevronLeft size={16} /></button>
          <span>Hal {cur} / {pages}</span>
          <button aria-label="Halaman berikutnya" className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30" disabled={cur >= pages} onClick={() => setPage(cur + 1)}><ChevronRight size={16} /></button>
        </div>
      </div>
    </div>
  );
}

// ---------------- Komponen tabel SaaS (Master Data, Pengguna) ----------------
const initials = (s: string) =>
  s.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !/^(m|pnm|unit|cabang|bengkel|ahass)$/i.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  || s.slice(0, 2).toUpperCase();

/** Sel utama: avatar inisial + nama tebal + teks kecil di bawahnya (gaya tabel ringkas v1.1). */
export function NameCell({ name, sub }: { name: string; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-600">
        {initials(name)}
      </div>
      <div className="min-w-0 leading-tight">
        <div className="max-w-[260px] truncate font-semibold text-slate-900" title={name}>{name}</div>
        {sub && <div className="max-w-[260px] truncate text-[11px] text-slate-500">{sub}</div>}
      </div>
    </div>
  );
}

/** Dua baris teks ringkas: utama + keterangan kecil. */
export function StackCell({ top, bottom, max = 'max-w-[200px]' }: { top?: ReactNode; bottom?: ReactNode; max?: string }) {
  return (
    <div className={cls('leading-tight', max)}>
      <div className="truncate text-sm text-slate-700">{top || <span className="text-slate-300">-</span>}</div>
      {bottom && <div className="truncate text-[11px] text-slate-500">{bottom}</div>}
    </div>
  );
}

export function CountPill({ n, tone = 'slate' }: { n: number; tone?: 'slate' | 'sky' | 'violet' }) {
  const t = { slate: 'bg-slate-100 text-slate-700', sky: 'bg-slate-100 text-slate-700', violet: 'bg-slate-100 text-slate-700' }[tone];
  return <span className={cls('inline-flex min-w-[2rem] justify-center rounded px-1.5 py-0.5 text-xs font-medium tabular-nums', n ? t : 'bg-slate-50 text-slate-300')}>{n.toLocaleString('id-ID')}</span>;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span className={cls('inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium',
      active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
      <span className={cls('h-1.5 w-1.5 rounded-full', active ? 'bg-emerald-500' : 'bg-slate-400')} />
      {active ? 'Aktif' : 'Nonaktif'}
    </span>
  );
}

export function IconBtn({ title, onClick, children, tone = 'slate' }: { title: string; onClick: () => void; children: ReactNode; tone?: 'slate' | 'rose' | 'sky' | 'emerald' | 'violet' }) {
  const t = {
    slate: 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
    rose: 'text-rose-500 hover:bg-rose-50 hover:text-rose-700',
    sky: 'text-sky-600 hover:bg-sky-50 hover:text-sky-800',
    emerald: 'text-emerald-600 hover:bg-emerald-50 hover:text-emerald-800',
    violet: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  }[tone];
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      className={cls('inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white transition-colors', t)}>
      {children}
    </button>
  );
}

export function NamePreview<T extends { id: string }>({ rows, nameOf, max = 8 }: { rows: T[]; nameOf: (r: T) => string; max?: number }) {
  return (
    <div className="flex flex-wrap gap-1">
      {rows.slice(0, max).map((r) => <span key={r.id} className="chip bg-slate-100 font-semibold text-slate-700">{nameOf(r)}</span>)}
      {rows.length > max && <span className="chip bg-slate-50 text-slate-500">+{rows.length - max} lainnya</span>}
    </div>
  );
}


export interface StatTileDef { label: string; value: ReactNode; icon: ReactNode; tone: string }
/** Ringkasan angka di atas tabel: satu panel dengan sekat tipis. */
export function StatTiles({ stats }: { stats: StatTileDef[] }) {
  return (
    <dl className="card mb-5 grid grid-cols-2 gap-px overflow-hidden bg-slate-200 lg:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="bg-white px-4 py-3">
          <dt className="truncate text-[13px] text-slate-600">{s.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-900 tabular-nums">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Bilah aksi massal melayang di bawah layar saat ada baris dipilih. */
export function BulkBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  if (!count) return null;
  return (
    <div className="animate-in fixed inset-x-0 bottom-4 z-30 flex justify-center px-3 lg:left-64">
      <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl bg-ink-900 p-1.5 pl-4 text-sm text-white shadow-lg">
        <span className="mr-1 font-semibold tabular-nums">{count} dipilih</span>
        <span className="mx-1 hidden h-5 w-px bg-white/15 sm:block" />
        {children}
        <button title="Batalkan pilihan" className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white" onClick={onClear}><X size={16} /></button>
      </div>
    </div>
  );
}
export function BulkBtn({ onClick, children, danger }: { onClick: () => void; children: ReactNode; danger?: boolean }) {
  return <button className={cls('inline-flex h-9 items-center gap-1.5 rounded-xl px-3 font-semibold', danger ? 'bg-rose-600 hover:bg-rose-500' : 'hover:bg-white/10')} onClick={onClick}>{children}</button>;
}
