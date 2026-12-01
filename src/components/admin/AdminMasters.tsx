import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { exportRows, todayYMD } from '../../lib/utils';
import type { Unit } from '../../types';
import { ConfirmModal, DataTable, Field, Modal, PageHeader, type Column } from '../ui';
import { UnitTable } from '../units';

interface FieldDef { key: string; label: string; required?: boolean; list?: string }

function MasterCrud<T extends { id: string; isActive: boolean }>({
  title, subtitle, rows, endpoint, fields, columns, nameOf, extraActions, readOnly,
}: {
  title: string; subtitle: string; rows: T[]; endpoint: string; fields: FieldDef[]; columns: Column<T>[];
  nameOf: (r: T) => string; extraActions?: (r: T) => ReactNode; readOnly?: boolean;
}) {
  const { run, data } = useApp();
  const [form, setForm] = useState<any | null>(null);
  const [del, setDel] = useState<T | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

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

  const cols: Column<T>[] = [
    ...columns,
    { key: 'isActive', header: 'Status', value: (r) => (r.isActive ? 'Aktif' : 'Nonaktif'),
      render: (r) => <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}`}>{r.isActive ? 'Aktif' : 'Nonaktif'}</span> },
    { key: '_a', header: 'Aksi', sortable: false, render: (r) => (
      <div className="flex gap-2 text-xs font-semibold" onClick={(e) => e.stopPropagation()}>
        {extraActions?.(r)}
        {!readOnly && <>
          <button className="text-brand-700" onClick={() => { setErrors({}); setForm({ ...r }); }}>Edit</button>
          <button className="text-slate-600" onClick={() => run(() => api(`/${endpoint}/${r.id}`, { method: 'PUT', body: { isActive: !r.isActive } }), r.isActive ? 'Dinonaktifkan' : 'Diaktifkan')}>{r.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button className="text-rose-600" onClick={() => setDel(r)}>Hapus</button>
        </>}
      </div>
    ) },
  ];

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={!readOnly && <button className="btn-primary" onClick={() => { setErrors({}); setForm({}); }}><Plus size={16} />Tambah</button>} />
      <DataTable rows={rows} columns={cols} rowKey={(r) => r.id}
        onExport={(rs) => exportRows(rs.map((r) => Object.fromEntries(fields.map((f) => [f.label, (r as any)[f.key] ?? '']))), `${endpoint}-${todayYMD()}`)} />
      {form && (
        <Modal open onClose={() => setForm(null)} title={form.id ? `Edit ${title.replace('Master ', '')}` : `Tambah ${title.replace('Master ', '')}`}
          footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Batal</button><button className="btn-primary" onClick={save}>Simpan</button></>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                <input className={`input ${errors[f.key] ? 'border-rose-500' : ''}`} list={f.list} value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                {errors[f.key] && <span className="text-xs text-rose-600">{errors[f.key]}</span>}
              </Field>
            ))}
          </div>
          <datalist id="dl-pnm">{data.cabangPnm.map((c) => <option key={c.id} value={c.cabangPNM} />)}</datalist>
        </Modal>
      )}
      {del && (
        <ConfirmModal open danger title="Konfirmasi Hapus" onClose={() => setDel(null)} confirmLabel="Hapus"
          message={<>Hapus <b>{nameOf(del)}</b>? Tindakan ini tidak dapat dibatalkan.</>}
          onConfirm={async () => { await run(() => api(`/${endpoint}/${del.id}`, { method: 'DELETE' }), 'Data dihapus'); setDel(null); }} />
      )}
    </div>
  );
}

export function AdminMasterCabang() {
  const { data } = useApp();
  const count = (id: string) => data.units.filter((u) => u.branchId === id).length;
  return (
    <MasterCrud title="Master Cabang Bengkel" subtitle="Daftar bengkel AHASS / cabang PT Bintang Motor" rows={data.branches} endpoint="branches" nameOf={(r) => r.branchName}
      fields={[
        { key: 'branchCode', label: 'Kode Cabang', required: true }, { key: 'branchName', label: 'Nama Cabang', required: true },
        { key: 'region', label: 'Region' }, { key: 'area', label: 'Area' }, { key: 'address', label: 'Alamat' },
        { key: 'picName', label: 'Nama PIC' }, { key: 'picPhone', label: 'No. HP PIC' },
      ]}
      columns={[
        { key: 'branchCode', header: 'Kode' }, { key: 'branchName', header: 'Nama Cabang', render: (r) => <b>{r.branchName}</b> },
        { key: 'region', header: 'Region' }, { key: 'area', header: 'Area' }, { key: 'picName', header: 'PIC' }, { key: 'picPhone', header: 'No. HP' },
        { key: 'units', header: 'Unit', value: (r) => count(r.id) },
      ]} />
  );
}

export function AdminMasterCabangPNM() {
  const { data, user } = useApp();
  const mekaarCount = (n: string) => data.unitMekaar.filter((m) => m.cabangPNM === n).length;
  const unitCount = (n: string) => data.units.filter((u) => u.cabangPNM === n).length;
  return (
    <MasterCrud title="Master Cabang PNM" subtitle="Cabang PNM pemilik unit Mekaar" rows={data.cabangPnm} endpoint="cabang-pnm" nameOf={(r) => r.cabangPNM}
      readOnly={!isHORole(user)}
      fields={[{ key: 'cabangPNM', label: 'Nama Cabang PNM', required: true }, { key: 'notes', label: 'Catatan' }]}
      columns={[
        { key: 'cabangPNM', header: 'Cabang PNM', render: (r) => <b>{r.cabangPNM}</b> }, { key: 'notes', header: 'Catatan' },
        { key: 'mk', header: 'Unit Mekaar', value: (r) => mekaarCount(r.cabangPNM) }, { key: 'un', header: 'Kendaraan', value: (r) => unitCount(r.cabangPNM) },
        { key: 'createdByName', header: 'Dibuat oleh' },
      ]} />
  );
}

export function AdminMasterUnitMekaar() {
  const { data, user } = useApp();
  const [drill, setDrill] = useState<{ name: string; units: Unit[] } | null>(null);
  const unitsOf = (id: string, name: string) => data.units.filter((u) => u.unitMekaarId === id || (!u.unitMekaarId && u.unitMekaar === name));
  return (
    <>
      <MasterCrud title="Master Unit Mekaar" subtitle="Kantor unit Mekaar (lokasi kendaraan)" rows={data.unitMekaar} endpoint="unit-mekaar" nameOf={(r) => r.unitMekaarName}
        readOnly={!isHORole(user)}
        fields={[
          { key: 'unitMekaarName', label: 'Nama Unit Mekaar', required: true }, { key: 'cabangPNM', label: 'Cabang PNM', list: 'dl-pnm' },
          { key: 'region', label: 'Region' }, { key: 'area', label: 'Area' }, { key: 'picMekaar', label: 'PIC Mekaar' }, { key: 'contactPerson', label: 'Kontak PIC' },
        ]}
        columns={[
          { key: 'unitMekaarName', header: 'Unit Mekaar', render: (r) => <b>{r.unitMekaarName}</b> }, { key: 'cabangPNM', header: 'Cabang PNM' },
          { key: 'area', header: 'Area' }, { key: 'picMekaar', header: 'PIC' }, { key: 'contactPerson', header: 'Kontak' },
          { key: 'u', header: 'Kendaraan', value: (r) => unitsOf(r.id, r.unitMekaarName).length },
        ]}
        extraActions={(r) => <button className="text-sky-700" onClick={() => setDrill({ name: r.unitMekaarName, units: unitsOf(r.id, r.unitMekaarName) })}>Kendaraan</button>} />
      {drill && (
        <Modal open size="full" onClose={() => setDrill(null)} title={`Kendaraan di ${drill.name} (${drill.units.length})`}>
          <UnitTable units={drill.units} exportName={`mekaar-${drill.name}`} />
        </Modal>
      )}
    </>
  );
}
