import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Combine, Layers, Pencil, Plus, Power, PowerOff, Trash2, Car } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, exportRows, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { ActiveBadge, BulkBar, BulkBtn, ConfirmModal, CountPill, DataTable, Field, IconBtn, Modal, NameCell, NamePreview, PageHeader, StackCell, StatTiles, Tabs, type Column, type StatTileDef } from '../ui';
import { UnitTable } from '../units';
import { ImportExcelButton, importFileName, type ImportColumn } from './ImportExcel';

interface FieldDef { key: string; label: string; required?: boolean; list?: string; wide?: boolean }
interface FilterDef<T> { label: string; allLabel: string; options: string[]; match: (r: T, v: string) => boolean }

type StatusTab = 'all' | 'active' | 'inactive';

function MasterCrud<T extends { id: string; isActive: boolean }>({
  title, subtitle, rows, endpoint, entity, fields, bulkFields, columns, nameOf, extraActions, readOnly, stats, filter,
  searchPlaceholder, deleteBlocked, importCfg, merge,
}: {
  title: string; subtitle: string; rows: T[]; endpoint: string; entity: string; fields: FieldDef[]; bulkFields: FieldDef[];
  columns: Column<T>[]; nameOf: (r: T) => string; extraActions?: (r: T) => ReactNode; readOnly?: boolean;
  stats?: StatTileDef[]; filter?: FilterDef<T>; searchPlaceholder?: string;
  /** Alasan data tidak bisa dihapus (mis. masih punya unit). Ditampilkan di konfirmasi hapus. */
  deleteBlocked?: (r: T) => string | null;
  /** Fitur gabungkan duplikat: usage = jumlah kendaraan yang memakai data ini */
  merge?: { usage: (r: T) => number; sub?: (r: T) => ReactNode };
  importCfg?: { columns: ImportColumn[]; keyField: string; guide?: string[]; references?: { sheet: string; rows: Record<string, string | number>[] }[] };
}) {
  const { run, data } = useApp();
  const [form, setForm] = useState<any | null>(null);
  const [del, setDel] = useState<T | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<StatusTab>('all');
  const [fv, setFv] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<null | 'edit' | 'delete'>(null);
  const [mergeGroups, setMergeGroups] = useState<null | 'auto' | 'manual'>(null);
  const dupGroups = useMemo(() => {
    if (!merge) return [];
    const m = new Map<string, T[]>();
    rows.forEach((r) => { const k = nameKey(nameOf(r)); if (k) m.set(k, [...(m.get(k) || []), r]); });
    return [...m.values()].filter((g) => g.length > 1);
  }, [rows, merge, nameOf]);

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
        actions={!readOnly && <>
          {dupGroups.length > 0 && <button className="btn-secondary border-amber-300 text-amber-700 hover:bg-amber-50" onClick={() => setMergeGroups('auto')}>
            <AlertTriangle size={16} />{dupGroups.length} kemungkinan duplikat</button>}
          {importCfg && <ImportExcelButton title={entity} endpoint={endpoint} columns={importCfg.columns} keyField={importCfg.keyField}
            existingKeys={rows.map((r) => String((r as any)[importCfg.keyField] ?? ''))} templateName={importFileName(endpoint)}
            guide={importCfg.guide} references={importCfg.references} />}
          <button className="btn-primary" onClick={() => { setErrors({}); setForm({}); }}><Plus size={16} />Tambah {entity}</button>
        </>} />

      {stats && <StatTiles stats={stats} />}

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
      {!readOnly && (
        <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
          <BulkBtn onClick={() => setBulk('edit')}><Pencil size={15} />Edit Massal</BulkBtn>
          {merge && selected.size > 1 && <BulkBtn onClick={() => setMergeGroups('manual')}><Combine size={15} />Gabungkan</BulkBtn>}
          <BulkBtn onClick={() => bulkStatus(true)}><Power size={15} />Aktifkan</BulkBtn>
          <BulkBtn onClick={() => bulkStatus(false)}><PowerOff size={15} />Nonaktifkan</BulkBtn>
          <BulkBtn danger onClick={() => setBulk('delete')}><Trash2 size={15} />Hapus</BulkBtn>
        </BulkBar>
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

      {mergeGroups && merge && (
        <MergeModal entity={entity} endpoint={endpoint} nameOf={nameOf} usage={merge.usage} sub={merge.sub}
          groups={mergeGroups === 'auto' ? dupGroups : [selRows]} manual={mergeGroups === 'manual'}
          onClose={() => setMergeGroups(null)} onMerged={() => { setSelected(new Set()); if (mergeGroups === 'manual') setMergeGroups(null); }} />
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
            {deleteBlocked?.(del) && <div className="mt-2 rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800">Tidak bisa dihapus: {deleteBlocked(del)}. Hapus/pindahkan unitnya di Data Kendaraan (matikan centang "Hanya SPK aktif" agar unit di SPK nonaktif/closed ikut terlihat), hapus SPK-nya, atau nonaktifkan cabang ini.</div>}</>}
          onConfirm={async () => { await run(() => api(`/${endpoint}/${del.id}`, { method: 'DELETE' }), 'Data dihapus'); setDel(null); }} />
      )}
      {/* Datalist dipakai form tunggal & edit massal */}
      <datalist id="dl-pnm">{data.cabangPnm.map((c) => <option key={c.id} value={c.cabangPNM} />)}</datalist>
    </div>
  );
}

const nameKey = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function MergeModal<T extends { id: string; isActive: boolean }>({ entity, endpoint, groups, nameOf, usage, sub, manual, onClose, onMerged }: {
  entity: string; endpoint: string; groups: T[][]; nameOf: (r: T) => string; usage: (r: T) => number; sub?: (r: T) => ReactNode;
  manual: boolean; onClose: () => void; onMerged: () => void;
}) {
  const { run, toast } = useApp();
  // Data utama default: yang paling banyak dipakai kendaraan
  const pickDefault = (g: T[]) => [...g].sort((a, b) => usage(b) - usage(a))[0]?.id;
  const [target, setTarget] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const doMerge = async (gi: number, g: T[]) => {
    const tid = target[gi] || pickDefault(g);
    setBusy(gi);
    const res = await run(() => api<{ merged: number; movedUnits: number }>(`/${endpoint}/merge`, { body: { targetId: tid, sourceIds: g.filter((r) => r.id !== tid).map((r) => r.id) } }));
    setBusy(null);
    if (res) { toast(`${res.merged} ${entity} digabungkan, ${res.movedUnits} kendaraan dipindahkan`); onMerged(); }
  };
  return (
    <Modal open size="lg" onClose={onClose} title={<span className="inline-flex items-center gap-2"><Combine size={18} className="text-brand-600" />Gabungkan {entity} {manual ? 'terpilih' : 'duplikat'}</span>}
      footer={<button className="btn-secondary" onClick={onClose}>Tutup</button>}>
      <p className="mb-3 text-sm text-slate-600">
        Pilih <b>data utama</b> yang dipertahankan. Kendaraan dari data lain dipindahkan ke data utama, kolom kosong data utama dilengkapi, lalu data lain dihapus.
        {!manual && ' Kelompok di bawah terdeteksi karena namanya sama jika spasi & tanda baca diabaikan.'}
      </p>
      {groups.length === 0 && <div className="rounded-2xl bg-emerald-50 p-4 text-center text-sm font-semibold text-emerald-700">Tidak ada duplikat lagi.</div>}
      <div className="space-y-3">
        {groups.map((g, gi) => {
          const tid = target[gi] || pickDefault(g);
          return (
            <div key={g.map((r) => r.id).join()} className="rounded-2xl border border-slate-200">
              <div className="divide-y divide-slate-100">
                {g.map((r) => (
                  <label key={r.id} className={cls('flex cursor-pointer items-center gap-3 px-3 py-2.5', tid === r.id && 'bg-brand-50/50')}>
                    <input type="radio" className="h-4 w-4 accent-brand-600" checked={tid === r.id} onChange={() => setTarget({ ...target, [gi]: r.id })} />
                    <div className="min-w-0 flex-1"><NameCell name={nameOf(r)} sub={sub?.(r)} /></div>
                    {!r.isActive && <span className="chip bg-slate-100 text-slate-500">Nonaktif</span>}
                    <CountPill n={usage(r)} tone="sky" />
                    {tid === r.id ? <span className="chip w-20 justify-center bg-brand-600 text-white">Utama</span> : <span className="chip w-20 justify-center bg-slate-100 text-slate-500">Dihapus</span>}
                  </label>
                ))}
              </div>
              <div className="flex justify-end rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-3 py-2">
                <button className="btn-primary h-9" disabled={busy !== null} onClick={() => doMerge(gi, g)}>
                  <Combine size={15} />{busy === gi ? 'Menggabungkan…' : `Gabungkan ${g.length} data`}</button>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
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
      deleteBlocked={(r) => {
        if (!count(r.id)) return null;
        // Sebut SPK-nya, karena unit di SPK nonaktif/closed tersembunyi oleh filter "Hanya SPK aktif" di Data Kendaraan
        const bySpk = new Map<string, number>();
        data.units.forEach((u) => u.branchId === r.id && bySpk.set(u.spkId || '', (bySpk.get(u.spkId || '') || 0) + 1));
        const list = [...bySpk].map(([sid, n]) => { const s = data.spks.find((x) => x.id === sid); return `${s?.nomorSPK || '?'} (${n}${s?.statusSPK ? `, ${s.statusSPK}` : ''})`; });
        return `masih memiliki ${count(r.id)} unit di SPK ${list.slice(0, 5).join(', ')}${list.length > 5 ? ', …' : ''}`;
      }}
      importCfg={{ keyField: 'branchCode', columns: [
        { key: 'branchCode', label: 'Kode Cabang', required: true, example: 'PTK', aliases: ['kode'], note: 'Unik. Dipakai untuk mencocokkan data lama.' },
        { key: 'branchName', label: 'Nama Cabang', required: true, example: 'Bengkel Pontianak', aliases: ['nama', 'cabang'] },
        { key: 'region', label: 'Region', example: 'Kalimantan Barat' }, { key: 'area', label: 'Area', example: 'Pontianak' },
        { key: 'address', label: 'Alamat', example: 'Jl. Gajah Mada No. 10' },
        { key: 'picName', label: 'Nama PIC', example: 'Rudi Hartono', aliases: ['pic'] }, { key: 'picPhone', label: 'No. HP PIC', example: '081234567890', aliases: ['no hp', 'hp pic', 'telepon'] },
        { key: 'isActive', label: 'Status', example: 'Aktif', note: 'Aktif / Nonaktif. Kosong = Aktif untuk data baru.' },
      ] }}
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
      merge={{ usage: (r) => un.get(r.cabangPNM) || 0, sub: (r) => `${mk.get(r.cabangPNM) || 0} unit mekaar` }}
      stats={[
        { label: 'Total Cabang PNM', value: rows.length, icon: statIcon(Layers), tone: 'bg-slate-100 text-slate-700' },
        { label: 'Aktif', value: rows.filter((r) => r.isActive).length, icon: statIcon(CheckCircle2), tone: 'bg-emerald-50 text-emerald-600' },
        { label: 'Unit Mekaar', value: data.unitMekaar.length.toLocaleString('id-ID'), icon: statIcon(Layers), tone: 'bg-violet-50 text-violet-600' },
        { label: 'Total Kendaraan', value: data.units.filter((u) => u.cabangPNM).length.toLocaleString('id-ID'), icon: statIcon(Car), tone: 'bg-brand-50 text-brand-600' },
      ]}
      fields={[{ key: 'cabangPNM', label: 'Nama Cabang PNM', required: true }, { key: 'notes', label: 'Catatan', wide: true }]}
      importCfg={{ keyField: 'cabangPNM', columns: [
        { key: 'cabangPNM', label: 'Nama Cabang PNM', required: true, example: 'PNM Pontianak', aliases: ['cabang pnm', 'pnm', 'nama'], note: 'Unik. Dipakai untuk mencocokkan data lama.' },
        { key: 'notes', label: 'Catatan', example: 'Wilayah Kalbar', aliases: ['keterangan'] },
        { key: 'isActive', label: 'Status', example: 'Aktif', note: 'Aktif / Nonaktif. Kosong = Aktif untuk data baru.' },
      ] }}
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
        merge={{ usage: (r) => count(r.id, r.unitMekaarName), sub: (r) => r.cabangPNM || 'Cabang PNM belum diisi' }}
        stats={[
          { label: 'Total Unit Mekaar', value: rows.length, icon: statIcon(Layers), tone: 'bg-slate-100 text-slate-700' },
          { label: 'Aktif', value: rows.filter((r) => r.isActive).length, icon: statIcon(CheckCircle2), tone: 'bg-emerald-50 text-emerald-600' },
          { label: 'Cabang PNM', value: pnms.length, icon: statIcon(Layers), tone: 'bg-violet-50 text-violet-600' },
          { label: 'Tanpa Kendaraan', value: rows.filter((r) => !count(r.id, r.unitMekaarName)).length, icon: statIcon(Car), tone: 'bg-amber-50 text-amber-600' },
        ]}
        filter={pnms.length > 1 ? { label: 'Cabang PNM', allLabel: 'Semua Cabang PNM', options: pnms, match: (r, v) => (r.cabangPNM || '') === v } : undefined}
        importCfg={{ keyField: 'unitMekaarName', guide: ['Cabang PNM yang belum ada di master akan ditambahkan otomatis. Daftar yang sudah ada: sheet "Cabang PNM".'],
          references: [{ sheet: 'Cabang PNM', rows: data.cabangPnm.map((c) => ({ 'Nama Cabang PNM': c.cabangPNM })) }],
          columns: [
            { key: 'unitMekaarName', label: 'Nama Unit Mekaar', required: true, example: 'M.SNMW- Siantan Mempawah', aliases: ['unit mekaar', 'mekaar', 'nama'], note: 'Unik. Dipakai untuk mencocokkan data lama.' },
            { key: 'cabangPNM', label: 'Cabang PNM', example: 'PNM Pontianak', aliases: ['pnm'] },
            { key: 'region', label: 'Region', example: 'Kalimantan Barat' }, { key: 'area', label: 'Area', example: 'Mempawah' },
            { key: 'picMekaar', label: 'PIC Mekaar', example: 'Siti Aminah', aliases: ['pic'] },
            { key: 'contactPerson', label: 'Kontak PIC', example: '081234567890', aliases: ['kontak', 'no hp', 'telepon'] },
            { key: 'isActive', label: 'Status', example: 'Aktif', note: 'Aktif / Nonaktif. Kosong = Aktif untuk data baru.' },
          ] }}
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
