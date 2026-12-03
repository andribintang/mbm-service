import { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2, ListChecks } from 'lucide-react';
import { useApp, isHORole } from '../../lib/store';
import { api } from '../../lib/api';
import { cls } from '../../lib/utils';
import type { ChecklistItem } from '../../types';
import { ConfirmModal, Field, Modal, PageHeader } from '../ui';
import { ChecklistPicker } from '../checklist';

/** Master checklist servis: daftar pekerjaan yang dicentang mekanik saat servis. */
export default function AdminChecklist() {
  const { data, run, user } = useApp();
  const ho = isHORole(user);
  const items = [...data.checklistItems].sort((a, b) => a.sortOrder - b.sortOrder);
  const [form, setForm] = useState<Partial<ChecklistItem> | null>(null);
  const [del, setDel] = useState<ChecklistItem | null>(null);
  const [preview, setPreview] = useState<string[]>([]);

  const move = (i: number, dir: -1 | 1) => {
    const ids = items.map((x) => x.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run(() => api('/checklist/reorder', { body: { ids } }));
  };
  const save = async () => {
    if (!form?.itemName?.trim()) return;
    const body = { itemName: form.itemName, description: form.description || '', isRequired: !!form.isRequired };
    const ok = form.id
      ? await run(() => api(`/checklist/${form.id}`, { method: 'PUT', body }), 'Item disimpan')
      : await run(() => api('/checklist', { body }), 'Item ditambahkan');
    if (ok) setForm(null);
  };

  return (
    <div>
      <PageHeader title="Checklist Servis" subtitle="Daftar pekerjaan yang dicentang mekanik saat proses servis. Item WAJIB harus dicentang sebelum servis dapat disimpan."
        actions={ho && <button className="btn-primary" onClick={() => setForm({ isRequired: false })}><Plus size={16} />Tambah Item</button>} />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="card overflow-hidden lg:col-span-3">
          <div className="divide-y divide-slate-100">
            {items.map((it, i) => (
              <div key={it.id} className={cls('flex items-center gap-3 px-4 py-3', !it.isActive && 'bg-slate-50 opacity-60')}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-500">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                    {it.itemName}
                    {it.isRequired && <span className="chip bg-rose-100 text-rose-700">WAJIB</span>}
                    {!it.isActive && <span className="chip bg-slate-200 text-slate-600">NONAKTIF</span>}
                  </div>
                  {it.description && <div className="text-xs text-slate-500">{it.description}</div>}
                </div>
                {ho && (
                  <div className="flex shrink-0 items-center gap-0.5 text-slate-400">
                    <button title="Naik" disabled={i === 0} className="rounded-lg p-1.5 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30" onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                    <button title="Turun" disabled={i === items.length - 1} className="rounded-lg p-1.5 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30" onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
                    <button title={it.isActive ? 'Nonaktifkan' : 'Aktifkan'} className="rounded-lg p-1.5 hover:bg-slate-100 hover:text-slate-700"
                      onClick={() => run(() => api(`/checklist/${it.id}`, { method: 'PUT', body: { isActive: !it.isActive } }), it.isActive ? 'Item dinonaktifkan' : 'Item diaktifkan')}>
                      {it.isActive ? <Eye size={15} /> : <EyeOff size={15} />}
                    </button>
                    <button title="Edit" className="rounded-lg p-1.5 hover:bg-slate-100 hover:text-slate-700" onClick={() => setForm({ ...it })}><Pencil size={15} /></button>
                    <button title="Hapus" className="rounded-lg p-1.5 hover:bg-rose-50 hover:text-rose-600" onClick={() => setDel(it)}><Trash2 size={15} /></button>
                  </div>
                )}
              </div>
            ))}
            {!items.length && <div className="p-10 text-center text-sm text-slate-400">Belum ada item checklist.</div>}
          </div>
        </div>
        <div className="card p-4 lg:col-span-2">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><ListChecks size={16} className="text-brand-700" />Pratinjau tampilan mekanik</h3>
          <p className="mb-3 text-xs text-slate-500">Seperti inilah checklist yang muncul di HP mekanik saat menekan “Proses Servis”.</p>
          <ChecklistPicker large items={items.filter((x) => x.isActive)} value={preview} onChange={setPreview} />
        </div>
      </div>

      {form && (
        <Modal open size="sm" onClose={() => setForm(null)} title={form.id ? 'Edit Item Checklist' : 'Tambah Item Checklist'}
          footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Batal</button><button className="btn-primary" disabled={!form.itemName?.trim()} onClick={save}>Simpan</button></>}>
          <div className="space-y-3">
            <Field label="Nama pekerjaan *"><input autoFocus className="input" value={form.itemName || ''} onChange={(e) => setForm({ ...form, itemName: e.target.value })} placeholder="mis. Ganti oli mesin" /></Field>
            <Field label="Keterangan (opsional)"><input className="input" value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="mis. Oli MPX2 0.8L" /></Field>
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!form.isRequired} onChange={(e) => setForm({ ...form, isRequired: e.target.checked })} />
              <span><b>Wajib dicentang</b><span className="block text-xs text-slate-500">Mekanik tidak bisa menyimpan servis sebelum item ini dicentang.</span></span>
            </label>
          </div>
        </Modal>
      )}
      {del && (
        <ConfirmModal open danger title="Hapus item checklist" confirmLabel="Hapus" onClose={() => setDel(null)}
          message={<>Hapus <b>{del.itemName}</b>? Riwayat servis lama tetap menyimpan nama item ini. Gunakan “nonaktifkan” bila hanya ingin menyembunyikan.</>}
          onConfirm={async () => { await run(() => api(`/checklist/${del.id}`, { method: 'DELETE' }), 'Item dihapus'); setDel(null); }} />
      )}
    </div>
  );
}
