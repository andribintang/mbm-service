import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Layers, Pencil, Plus, Power, PowerOff, Trash2, X, Car } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, exportRows, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { ConfirmModal, DataTable, Field, Modal, PageHeader, Tabs, type Column } from '../ui';
import { UnitTable } from '../units';

interface FieldDef { key: string; label: string; required?: boolean; list?: string; wide?: boolean }
interface Stat { label: string; value: ReactNode; icon: ReactNode; tone: string }
interface FilterDef<T> { label: string; allLabel: string; options: string[]; match: (r: T, v: string) => boolean }

type StatusTab = 'all' | 'active' | 'inactive';

const AVATAR_TONES = [
  'from-rose-500 to-red-600', 'from-sky-500 to-blue-600', 'from-emerald-500 to-teal-600', 'from-amber-500 to-orange-600',
  'from-violet-500 to-purple-600', 'from-fuchsia-500 to-pink-600', 'from-cyan-500 to-sky-600', 'from-lime-500 to-green-600',
];
const toneOf = (s: string) => AVATAR_TONES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length];
const initials = (s: string) =>
  s.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !/^(m|pnm|unit|cabang|bengkel|ahass)$/i.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  || s.slice(0, 2).toUpperCase();

/** Sel utama: avatar inisial + nama tebal + teks kecil di bawahnya (gaya tabel ringkas v1.1). */
export function NameCell({ name, sub }: { name: string; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className={cls('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-[11px] font-extrabold text-white shadow-sm ring-1 ring-black/5', toneOf(name))}>
        {initials(name)}
      </div>
      <div className="min-w-0 leading-tight">
        <div className="max-w-[260px] truncate font-bold text-slate-900" title={name}>{name}</div>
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
  const t = { slate: 'bg-slate-100 text-slate-700', sky: 'bg-sky-50 text-sky-700 ring-sky-200', violet: 'bg-violet-50 text-violet-700 ring-violet-200' }[tone];
  return <span className={cls('inline-flex min-w-[2rem] justify-center rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ring-1 ring-inset ring-transparent', n ? t : 'bg-slate-50 text-slate-300')}>{n.toLocaleString('id-ID')}</span>;
}

function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span className={cls('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset',
      active ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-500 ring-slate-200')}>
      <span className={cls('h-1.5 w-1.5 rounded-full', active ? 'bg-emerald-500' : 'bg-slate-400')} />
      {active ? 'Aktif' : 'Nonaktif'}
    </span>
  );
}

function IconBtn({ title, onClick, children, tone = 'slate' }: { title: string; onClick: () => void; children: ReactNode; tone?: 'slate' | 'rose' | 'sky' | 'emerald' }) {
  const t = {
    slate: 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
    rose: 'text-rose-500 hover:bg-rose-50 hover:text-rose-700',
    sky: 'text-sky-600 hover:bg-sky-50 hover:text-sky-800',
    emerald: 'text-emerald-600 hover:bg-emerald-50 hover:text-emerald-800',
  }[tone];
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      className={cls('inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white shadow-sm transition', t)}>
      {children}
    </button>
  );
}

function MasterCrud<T extends { id: string; isActive: boolean }>({
  title, subtitle, rows, endpoint, entity, fields, bulkFields, columns, nameOf, extraActions, readOnly, stats, filter,
  searchPlaceholder, deleteBlocked,
}: {
  title: string; subtitle: string; rows: T[]; endpoint: string; entity: string; fields: FieldDef[]; bulkFields: FieldDef[];
  columns: Column<T>[]; nameOf: (r: T) => string; extraActions?: (r: T) => ReactNode; readOnly?: boolean;
  stats?: Stat[]; filter?: FilterDef<T>; searchPlaceholder?: string;
  /** Alasan data tidak bisa dihapus (mis. masih punya unit). Ditampilkan di konfirmasi hapus. */
  deleteBlocked?: (r: T) => string | null;
}) {
  const { run, data } = useApp();
  const [form, setForm] = useState<any | null>(null);
  const [del, setDel] = useState<T | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<StatusTab>('all');
  const [fv, setFv] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<null | 'edit' | 'delete'>(null);

  // Buang id yang sudah tidak ada (mis. setelah dihapus)
  useEffect(() => {
    const ids = new Set(rows.map((r) => r.id));
    setSelected((s) => {
      const n = new Set([...s].filter((id) => ids.has(id)));
      return n.size === s.size ? s : n;
    });
  }, [rows]);

  const activeN = rows.filter((r) => r.isActive).length;
  const shown = useMemo(() => rows.filter((r) =>
    (tab === 'all' || (tab === 'active' ? r.isActive : !r.isActive)) && (!fv || !filter || filter.match(r, fv))), [rows, tab, fv, filter]);
  const selRows = rows.filter((r) => selected.has(r.id));

  const save = async () => {
    const errs: Record<string, string> = {};
    fields.forEach((f) => { if (f.required && !String(form[f.key] ?? '').trim()) errs[f.key] = `${f.label} wajib diisi`; });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const ok = form.id
      ? await run(() => api(`/${endpoint}/${form.id}`, { method: 'PUT', body: form }), 'Data disimpan')
      : await run(() => api(`/${endpoint}`, { body: form }), 'Data ditambahkan');
    if (ok) setForm(null);
  };

  const bulkStatus = async (isActive: boolean) => {
    const ids = selRows.filter((r) => r.isActive !== isActive).map((r) => r.id);
    if (!ids.length) return;
    const ok = await run(() => api(`/${endpoint}/bulk-update`, { body: { ids, data: { isActive } } }),
      `${ids.length} ${entity} ${isActive ? 'diaktifkan' : 'dinonaktifkan'}`);
    if (ok) setSelected(new Set());
  };

  const cols: Column<T>[] = [
    ...columns,
    { key: 'isActive', header: 'Status', value: (r) => (r.isActive ? 'Aktif' : 'Nonaktif'), render: (r) => <ActiveBadge active={r.isActive} /> },
    ...((!readOnly || extraActions) ? [{
      key: '_a', header: <span className="block text-right">Aksi</span>, sortable: false, className: 'w-px',
      render: (r: T) => (
        <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {extraActions?.(r)}
          {!readOnly && <>
            <IconBtn title="Edit" onClick={() => { setErrors({}); setForm({ ...r }); }}><Pencil size={14} /></IconBtn>
            <IconBtn title={r.isActive ? 'Nonaktifkan' : 'Aktifkan'} tone={r.isActive ? 'slate' : 'emerald'}
              onClick={() => run(() => api(`/${endpoint}/${r.id}`, { method: 'PUT', body: { isActive: !r.isActive } }), r.isActive ? 'Dinonaktifkan' : 'Diaktifkan')}>
              {r.isActive ? <PowerOff size={14} /> : <Power size={14} />}
            </IconBtn>
            <IconBtn title="Hapus" tone="rose" onClick={() => setDel(r)}><Trash2 size={14} /></IconBtn>
          </>}
        </div>
      ),
    } as Column<T>] : []),
  ];

  return (
    <div className={cls(selected.size > 0 && 'pb-20')}>
      <PageHeader title={title} subtitle={subtitle}
        actions={!readOnly && <button className="btn-primary" onClick={() => { setErrors({}); setForm({}); }}><Plus size={16} />Tambah {entity}</button>} />

      {stats && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="card flex items-center gap-3 p-3.5">
              <div className={cls('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', s.tone)}>{s.icon}</div>
              <div className="min-w-0">
                <div className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-500">{s.label}</div>
                <div className="text-xl font-extrabold tracking-tight text-slate-900 tabular-nums">{s.value}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs<StatusTab> value={tab} onChange={setTab} tabs={[
          { value: 'all', label: `Semua (${rows.length})` },
          { value: 'active', label: `Aktif (${activeN})` },
          { value: 'inactive', label: `Nonaktif (${rows.length - activeN})` },
        ]} />
        {filter && (
          <select className="input w-auto min-w-[220px]" value={fv} onChange={(e) => setFv(e.target.value)} aria-label={filter.label}>
            <option value="">{filter.allLabel}</option>
            {filter.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
      </div>

      <DataTable rows={shown} columns={cols} rowKey={(r) => r.id} searchPlaceholder={searchPlaceholder}
        selectable={!readOnly} selected={selected} onSelectedChange={setSelected}
        onRowClick={readOnly ? undefined : (r) => { setErrors({}); setForm({ ...r }); }}
        initialSort={{ key: columns[0].key, dir: 'asc' }}
        onExport={(rs, f) => exportRows(rs.map((r) => ({
          ...Object.fromEntries(fields.map((fd) => [fd.label, (r as any)[fd.key] ?? ''])),
          Status: r.isActive ? 'Aktif' : 'Nonaktif',
        })), `${endpoint}-${todayYMD()}`, f)} />

      {/* Bilah aksi massal */}
      {selected.size > 0 && !readOnly && (
        <div className="animate-in fixed inset-x-0 bottom-4 z-30 flex justify-center px-3 lg:left-64">
          <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl bg-ink-900 p-1.5 pl-4 text-sm text-white shadow-2xl ring-1 ring-white/10">
            <span className="mr-1 font-semibold tabular-nums">{selected.size} dipilih</span>
            <span className="mx-1 hidden h-5 w-px bg-white/15 sm:block" />
            <button className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 font-semibold hover:bg-white/10" onClick={() => setBulk('edit')}><Pencil size={15} />Edit Massal</button>
            <button className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 font-semibold hover:bg-white/10" onClick={() => bulkStatus(true)}><Power size={15} />Aktifkan</button>
            <button className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 font-semibold hover:bg-white/10" onClick={() => bulkStatus(false)}><PowerOff size={15} />Nonaktifkan</button>
            <button className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3 font-semibold hover:bg-rose-500" onClick={() => setBulk('delete')}><Trash2 size={15} />Hapus</button>
            <button title="Batalkan pilihan" className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white" onClick={() => setSelected(new Set())}><X size={16} /></button>
          </div>
        </div>
      )}

      {form && (
        <Modal open onClose={() => setForm(null)} title={form.id ? `Edit ${entity}` : `Tambah ${entity}`}
          footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Batal</button><button className="btn-primary" onClick={save}>Simpan</button></>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`} className={f.wide ? 'sm:col-span-2' : undefined}>
                <input className={`input ${errors[f.key] ? 'border-rose-500' : ''}`} list={f.list} value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                {errors[f.key] && <span className="text-xs text-rose-600">{errors[f.key]}</span>}
              </Field>
            ))}
          </div>
        </Modal>
      )}

      {bulk === 'edit' && (
        <BulkEditModal entity={entity} endpoint={endpoint} fields={bulkFields} rows={selRows} nameOf={nameOf}
          onClose={() => setBulk(null)} onDone={() => { setBulk(null); setSelected(new Set()); }} />
      )}
      {bulk === 'delete' && (
        <BulkDeleteModal entity={entity} endpoint={endpoint} rows={selRows} nameOf={nameOf} blocked={deleteBlocked}
          onClose={() => setBulk(null)} onDone={() => { setBulk(null); setSelected(new Set()); }} />
      )}

      {del && (
        <ConfirmModal open danger title="Konfirmasi Hapus" onClose={() => setDel(null)} confirmLabel="Hapus"
          message={<>Hapus <b>{nameOf(del)}</b>? Tindakan ini tidak dapat dibatalkan.
            {deleteBlocked?.(del) && <div className="mt-2 rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800">Tidak bisa dihapus: {deleteBlocked(del)}. Nonaktifkan saja.</div>}</>}
          onConfirm={async () => { await run(() => api(`/${endpoint}/${del.id}`, { method: 'DELETE' }), 'Data dihapus'); setDel(null); }} />
      )}
      {/* Datalist dipakai form tunggal & edit massal */}
      <datalist id="dl-pnm">{data.cabangPnm.map((c) => <option key={c.id} value={c.cabangPNM} />)}</datalist>
    </div>
  );
}

function NamePreview<T extends { id: string }>({ rows, nameOf, max = 8 }: { rows: T[]; nameOf: (r: T) => string; max?: number }) {
  return (
    <div className="flex flex-wrap gap-1">
      {rows.slice(0, max).map((r) => <span key={r.id} className="chip bg-slate-100 font-semibold text-slate-700">{nameOf(r)}</span>)}
      {rows.length > max && <span className="chip bg-slate-50 text-slate-500">+{rows.length - max} lainnya</span>}
    </div>
  );
}

function BulkEditModal<T extends { id: string }>({ entity, endpoint, fields, rows, nameOf, onClose, onDone }: {
  entity: string; endpoint: string; fields: FieldDef[]; rows: T[]; nameOf: (r: T) => string; onClose: () => void; onDone: () => void;
}) {
  const { run } = useApp();
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [vals, setVals] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'' | 'true' | 'false'>('');
  const chosen = fields.filter((f) => on[f.key]);
  const count = chosen.length + (status ? 1 : 0);

  const submit = async () => {
    const data: Record<string, any> = Object.fromEntries(chosen.map((f) => [f.key, vals[f.key] ?? '']));
    if (status) data.isActive = status === 'true';
    const ok = await run(() => api(`/${endpoint}/bulk-update`, { body: { ids: rows.map((r) => r.id), data } }), `${rows.length} ${entity} diperbarui`);
    if (ok) onDone();
  };

  return (
    <Modal open size="lg" onClose={onClose} title={<span className="inline-flex items-center gap-2"><Layers size={18} className="text-brand-600" />Edit Massal {entity}</span>}
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-primary" disabled={!count} onClick={submit}>Terapkan ke {rows.length} data</button>
      </>}>
      <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="mb-2 text-xs font-semibold text-slate-600">{rows.length} {entity} dipilih</div>
        <NamePreview rows={rows} nameOf={nameOf} />
      </div>
      <p className="mb-3 text-xs text-slate-500">Centang kolom yang ingin diubah. Kolom yang tidak dicentang tidak berubah. Kosongkan isian untuk menghapus nilai kolom tersebut.</p>
      <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
        {fields.map((f) => (
          <div key={f.key} className={cls('grid items-center gap-2 px-3 py-2.5 sm:grid-cols-[180px_1fr]', on[f.key] && 'bg-brand-50/40')}>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!on[f.key]} onChange={(e) => setOn({ ...on, [f.key]: e.target.checked })} />
              {f.label}
            </label>
            <input className="input" list={f.list} disabled={!on[f.key]} placeholder={on[f.key] ? `Nilai baru ${f.label.toLowerCase()}` : 'Tidak diubah'}
              value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
          </div>
        ))}
        <div className={cls('grid items-center gap-2 px-3 py-2.5 sm:grid-cols-[180px_1fr]', status && 'bg-brand-50/40')}>
          <span className="pl-6 text-sm font-semibold text-slate-700">Status</span>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as any)}>
            <option value="">Tidak diubah</option>
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-400">Nama/kode tidak bisa diubah massal karena harus unik. Ubah satu per satu lewat tombol Edit.</p>
    </Modal>
  );
}

function BulkDeleteModal<T extends { id: string }>({ entity, endpoint, rows, nameOf, blocked, onClose, onDone }: {
  entity: string; endpoint: string; rows: T[]; nameOf: (r: T) => string; blocked?: (r: T) => string | null; onClose: () => void; onDone: () => void;
}) {
  const { run, toast } = useApp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const blockedRows = blocked ? rows.filter((r) => blocked(r)) : [];
  const okRows = rows.filter((r) => !blockedRows.includes(r));
  const armed = text.trim().toUpperCase() === 'HAPUS' && okRows.length > 0;

  const submit = async () => {
    setBusy(true);
    const res = await run(() => api<{ deleted: number; skipped: { name: string; reason: string }[] }>(`/${endpoint}/bulk-delete`, { body: { ids: okRows.map((r) => r.id) } }));
    setBusy(false);
    if (!res) return;
    toast(`${res.deleted} ${entity} dihapus${res.skipped.length ? `, ${res.skipped.length} dilewati` : ''}`, res.skipped.length ? 'error' : undefined);
    onDone();
  };

  return (
    <Modal open size="md" onClose={onClose} title={<span className="inline-flex items-center gap-2 text-rose-700"><Trash2 size={18} />Hapus {rows.length} {entity}?</span>}
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-danger" disabled={!armed || busy} onClick={submit}>{busy ? 'Menghapus…' : `Hapus ${okRows.length} data`}</button>
      </>}>
      <div className="flex gap-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" />
        <div>Data yang dihapus <b>tidak dapat dikembalikan</b>. Jika hanya ingin menyembunyikan dari pilihan, gunakan <b>Nonaktifkan</b>.</div>
      </div>
      <div className="mt-4">
        <div className="mb-2 text-xs font-semibold text-slate-600">Akan dihapus ({okRows.length})</div>
        {okRows.length ? <NamePreview rows={okRows} nameOf={nameOf} max={12} /> : <div className="text-xs text-slate-400">Tidak ada data yang bisa dihapus.</div>}
      </div>
      {blockedRows.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div className="mb-1.5 text-xs font-bold text-amber-800">Dilewati ({blockedRows.length})</div>
          <ul className="space-y-0.5 text-xs text-amber-800">
            {blockedRows.slice(0, 8).map((r) => <li key={r.id}><b>{nameOf(r)}</b>: {blocked!(r)}</li>)}
            {blockedRows.length > 8 && <li>+{blockedRows.length - 8} lainnya</li>}
          </ul>
        </div>
      )}
      <Field label='Ketik "HAPUS" untuk konfirmasi' className="mt-4">
        <input className="input font-mono uppercase tracking-widest" value={text} onChange={(e) => setText(e.target.value)} placeholder="HAPUS" autoFocus />
      </Field>
    </Modal>
  );
}

// ---------------- Halaman ----------------
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
const statIcon = (Icon: typeof Car) => <Icon size={18} />;

export function AdminMasterCabang() {
  const { data } = useApp();
  const countMap = useMemo(() => {
    const m = new Map<string, number>();
    data.units.forEach((u) => u.branchId && m.set(u.branchId, (m.get(u.branchId) || 0) + 1));
    return m;
  }, [data.units]);
  const count = (id: string) => countMap.get(id) || 0;
  const rows = data.branches;
  const regions = uniq(rows.map((r) => r.region));
  return (
    <MasterCrud title="Master Cabang Bengkel" subtitle="Daftar bengkel AHASS / cabang PT Bintang Motor" entity="Cabang Bengkel"
      rows={rows} endpoint="branches" nameOf={(r) => r.branchName} searchPlaceholder="Cari kode, nama cabang, region, PIC…"
      deleteBlocked={(r) => (count(r.id) ? `masih memiliki ${count(r.id)} unit` : null)}
      stats={[
        { label: 'Total Cabang', value: rows.length, icon: statIcon(Layers), tone: 'bg-slate-100 text-slate-700' },
        { label: 'Aktif', value: rows.filter((r) => r.isActive).length, icon: statIcon(CheckCircle2), tone: 'bg-emerald-50 text-emerald-600' },
        { label: 'Region', value: regions.length, icon: statIcon(Layers), tone: 'bg-sky-50 text-sky-600' },
        { label: 'Total Kendaraan', value: [...countMap.values()].reduce((a, b) => a + b, 0).toLocaleString('id-ID'), icon: statIcon(Car), tone: 'bg-brand-50 text-brand-600' },
      ]}
      filter={regions.length > 1 ? { label: 'Region', allLabel: 'Semua Region', options: regions, match: (r, v) => (r.region || '') === v } : undefined}
      fields={[
        { key: 'branchCode', label: 'Kode Cabang', required: true }, { key: 'branchName', label: 'Nama Cabang', required: true },
        { key: 'region', label: 'Region' }, { key: 'area', label: 'Area' }, { key: 'address', label: 'Alamat', wide: true },
        { key: 'picName', label: 'Nama PIC' }, { key: 'picPhone', label: 'No. HP PIC' },
      ]}
      bulkFields={[
        { key: 'region', label: 'Region' }, { key: 'area', label: 'Area' }, { key: 'address', label: 'Alamat' },
        { key: 'picName', label: 'Nama PIC' }, { key: 'picPhone', label: 'No. HP PIC' },
      ]}
      columns={[
        { key: 'branchName', header: 'Cabang', value: (r) => `${r.branchName} ${r.branchCode} ${r.address || ''}`,
          render: (r) => <NameCell name={r.branchName} sub={<><span className="font-mono">{r.branchCode}</span>{r.address && <> · {r.address}</>}</>} /> },
        { key: 'region', header: 'Region / Area', value: (r) => `${r.region || ''} ${r.area || ''}`, render: (r) => <StackCell top={r.region} bottom={r.area} /> },
        { key: 'picName', header: 'PIC', value: (r) => `${r.picName || ''} ${r.picPhone || ''}`, render: (r) => <StackCell top={r.picName} bottom={r.picPhone} max="max-w-[180px]" /> },
        { key: 'units', header: 'Kendaraan', value: (r) => count(r.id), render: (r) => <CountPill n={count(r.id)} tone="sky" /> },
      ]} />
  );
}

export function AdminMasterCabangPNM() {
  const { data, user } = useApp();
  const mk = useMemo(() => {
    const m = new Map<string, number>();
    data.unitMekaar.forEach((x) => x.cabangPNM && m.set(x.cabangPNM, (m.get(x.cabangPNM) || 0) + 1));
    return m;
  }, [data.unitMekaar]);
  const un = useMemo(() => {
    const m = new Map<string, number>();
    data.units.forEach((x) => x.cabangPNM && m.set(x.cabangPNM, (m.get(x.cabangPNM) || 0) + 1));
    return m;
  }, [data.units]);
  const rows = data.cabangPnm;
  return (
    <MasterCrud title="Master Cabang PNM" subtitle="Cabang PNM pemilik unit Mekaar" entity="Cabang PNM"
      rows={rows} endpoint="cabang-pnm" nameOf={(r) => r.cabangPNM} searchPlaceholder="Cari cabang PNM, catatan…"
      readOnly={!isHORole(user)}
      stats={[
        { label: 'Total Cabang PNM', value: rows.length, icon: statIcon(Layers), tone: 'bg-slate-100 text-slate-700' },
        { label: 'Aktif', value: rows.filter((r) => r.isActive).length, icon: statIcon(CheckCircle2), tone: 'bg-emerald-50 text-emerald-600' },
        { label: 'Unit Mekaar', value: data.unitMekaar.length.toLocaleString('id-ID'), icon: statIcon(Layers), tone: 'bg-violet-50 text-violet-600' },
        { label: 'Total Kendaraan', value: data.units.filter((u) => u.cabangPNM).length.toLocaleString('id-ID'), icon: statIcon(Car), tone: 'bg-brand-50 text-brand-600' },
      ]}
      fields={[{ key: 'cabangPNM', label: 'Nama Cabang PNM', required: true }, { key: 'notes', label: 'Catatan', wide: true }]}
      bulkFields={[{ key: 'notes', label: 'Catatan' }]}
      columns={[
        { key: 'cabangPNM', header: 'Cabang PNM', value: (r) => `${r.cabangPNM} ${r.notes || ''}`, render: (r) => <NameCell name={r.cabangPNM} sub={r.notes || undefined} /> },
        { key: 'mk', header: 'Unit Mekaar', value: (r) => mk.get(r.cabangPNM) || 0, render: (r) => <CountPill n={mk.get(r.cabangPNM) || 0} tone="violet" /> },
        { key: 'un', header: 'Kendaraan', value: (r) => un.get(r.cabangPNM) || 0, render: (r) => <CountPill n={un.get(r.cabangPNM) || 0} tone="sky" /> },
        { key: 'createdByName', header: 'Dibuat oleh', render: (r) => <span className="text-xs text-slate-500">{r.createdByName || '-'}</span> },
      ]} />
  );
}

export function AdminMasterUnitMekaar() {
  const { data, user } = useApp();
  const [drill, setDrill] = useState<{ name: string; units: Unit[] } | null>(null);
  const unitsOf = (id: string, name: string) => data.units.filter((u) => u.unitMekaarId === id || (!u.unitMekaarId && u.unitMekaar === name));
  const counts = useMemo(() => {
    const byId = new Map<string, number>(); const byName = new Map<string, number>();
    data.units.forEach((u) => {
      if (u.unitMekaarId) byId.set(u.unitMekaarId, (byId.get(u.unitMekaarId) || 0) + 1);
      else if (u.unitMekaar) byName.set(u.unitMekaar, (byName.get(u.unitMekaar) || 0) + 1);
    });
    return { byId, byName };
  }, [data.units]);
  const count = (id: string, name: string) => (counts.byId.get(id) || 0) + (counts.byName.get(name) || 0);
  const rows = data.unitMekaar;
  const pnms = uniq(rows.map((r) => r.cabangPNM));
  return (
    <>
      <MasterCrud title="Master Unit Mekaar" subtitle="Kantor unit Mekaar (lokasi kendaraan)" entity="Unit Mekaar"
        rows={rows} endpoint="unit-mekaar" nameOf={(r) => r.unitMekaarName} searchPlaceholder="Cari unit mekaar, cabang PNM, area, PIC…"
        readOnly={!isHORole(user)}
        stats={[
          { label: 'Total Unit Mekaar', value: rows.length, icon: statIcon(Layers), tone: 'bg-slate-100 text-slate-700' },
          { label: 'Aktif', value: rows.filter((r) => r.isActive).length, icon: statIcon(CheckCircle2), tone: 'bg-emerald-50 text-emerald-600' },
          { label: 'Cabang PNM', value: pnms.length, icon: statIcon(Layers), tone: 'bg-violet-50 text-violet-600' },
          { label: 'Tanpa Kendaraan', value: rows.filter((r) => !count(r.id, r.unitMekaarName)).length, icon: statIcon(Car), tone: 'bg-amber-50 text-amber-600' },
        ]}
        filter={pnms.length > 1 ? { label: 'Cabang PNM', allLabel: 'Semua Cabang PNM', options: pnms, match: (r, v) => (r.cabangPNM || '') === v } : undefined}
        fields={[
          { key: 'unitMekaarName', label: 'Nama Unit Mekaar', required: true }, { key: 'cabangPNM', label: 'Cabang PNM', list: 'dl-pnm' },
          { key: 'region', label: 'Region' }, { key: 'area', label: 'Area' }, { key: 'picMekaar', label: 'PIC Mekaar' }, { key: 'contactPerson', label: 'Kontak PIC' },
        ]}
        bulkFields={[
          { key: 'cabangPNM', label: 'Cabang PNM', list: 'dl-pnm' }, { key: 'region', label: 'Region' }, { key: 'area', label: 'Area' },
          { key: 'picMekaar', label: 'PIC Mekaar' }, { key: 'contactPerson', label: 'Kontak PIC' },
        ]}
        columns={[
          { key: 'unitMekaarName', header: 'Unit Mekaar', value: (r) => `${r.unitMekaarName} ${r.cabangPNM || ''}`,
            render: (r) => <NameCell name={r.unitMekaarName} sub={r.cabangPNM || <span className="text-amber-600">Cabang PNM belum diisi</span>} /> },
          { key: 'area', header: 'Area / Region', value: (r) => `${r.area || ''} ${r.region || ''}`, render: (r) => <StackCell top={r.area} bottom={r.region} /> },
          { key: 'picMekaar', header: 'PIC', value: (r) => `${r.picMekaar || ''} ${r.contactPerson || ''}`, render: (r) => <StackCell top={r.picMekaar} bottom={r.contactPerson} max="max-w-[180px]" /> },
          { key: 'u', header: 'Kendaraan', value: (r) => count(r.id, r.unitMekaarName), render: (r) => <CountPill n={count(r.id, r.unitMekaarName)} tone="sky" /> },
        ]}
        extraActions={(r) => <IconBtn title="Lihat kendaraan" tone="sky" onClick={() => setDrill({ name: r.unitMekaarName, units: unitsOf(r.id, r.unitMekaarName) })}><Car size={14} /></IconBtn>} />
      {drill && (
        <Modal open size="full" onClose={() => setDrill(null)} title={`Kendaraan di ${drill.name} (${drill.units.length})`}>
          <UnitTable units={drill.units} exportName={`mekaar-${drill.name}`} />
        </Modal>
      )}
    </>
  );
}
