import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { ROLES, ROLE_LABEL, type Role, type User } from '../../types';
import { ConfirmModal, DataTable, Field, Modal, PageHeader, Tabs } from '../ui';

type Tab = 'ACTIVE' | 'PENDING_APPROVAL' | 'REJECTED' | 'INACTIVE';

export default function AdminUserManagement() {
  const { data, user: me, run } = useApp();
  const [tab, setTab] = useState<Tab>('ACTIVE');
  const [form, setForm] = useState<any | null>(null);
  const [approve, setApprove] = useState<User | null>(null);
  const [reject, setReject] = useState<User | null>(null);
  const [resetPw, setResetPw] = useState<User | null>(null);
  const [del, setDel] = useState<User | null>(null);
  const isSuper = me?.role === 'SUPER_ADMIN';
  const roles = ROLES.filter((r) => isSuper || r !== 'SUPER_ADMIN');

  const rows = data.users.filter((u) => (tab === 'ACTIVE' ? u.accountStatus === 'ACTIVE' || u.accountStatus === 'APPROVED' : u.accountStatus === tab));
  const count = (s: Tab) => data.users.filter((u) => (s === 'ACTIVE' ? u.accountStatus === 'ACTIVE' || u.accountStatus === 'APPROVED' : u.accountStatus === s)).length;
  const status = (u: User, action: string, extra: any = {}) => run(() => api(`/users/${u.uid}/status`, { body: { action, ...extra } }), 'Status akun diperbarui');

  const save = async () => {
    const ok = form.uid
      ? await run(() => api(`/users/${form.uid}`, { method: 'PUT', body: form }), 'Pengguna disimpan')
      : await run(() => api('/users', { body: form }), 'Pengguna dibuat');
    if (ok) setForm(null);
  };

  return (
    <div>
      <PageHeader title="Manajemen Pengguna" subtitle="Akun, role, cabang, dan persetujuan pendaftaran"
        actions={<button className="btn-primary" onClick={() => setForm({ role: 'MEKANIK' })}><Plus size={16} />Tambah Pengguna</button>} />
      <div className="mb-3">
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'ACTIVE', label: `Aktif (${count('ACTIVE')})` },
          { value: 'PENDING_APPROVAL', label: <span>Menunggu Persetujuan {count('PENDING_APPROVAL') > 0 && <span className="ml-1 rounded-full bg-rose-600 px-1.5 text-[10px] text-white">{count('PENDING_APPROVAL')}</span>}</span> },
          { value: 'REJECTED', label: `Ditolak (${count('REJECTED')})` },
          { value: 'INACTIVE', label: `Nonaktif (${count('INACTIVE')})` },
        ]} />
      </div>
      <DataTable rows={rows} rowKey={(u) => u.uid}
        columns={[
          { key: 'displayName', header: 'Nama', render: (u) => <div><b>{u.displayName}</b><div className="text-xs text-slate-500">{u.email}</div></div> },
          { key: 'role', header: 'Role', render: (u) => ROLE_LABEL[u.role] },
          { key: 'branchName', header: 'Cabang' },
          { key: 'phone', header: 'No. HP' },
          { key: 'lastLogin', header: tab === 'PENDING_APPROVAL' ? 'Daftar' : 'Login Terakhir', render: (u) => <span className="text-xs">{formatDateTime(tab === 'PENDING_APPROVAL' ? u.createdAt : u.lastLogin)}</span> },
          ...(tab === 'REJECTED' ? [{ key: 'rejectionReason', header: 'Alasan Ditolak' }] : []),
          { key: '_a', header: 'Aksi', sortable: false, render: (u) => u.uid === me?.uid ? <span className="text-xs text-slate-400">(Anda)</span> : (
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              {tab === 'PENDING_APPROVAL' && <>
                <button className="text-emerald-700" onClick={() => setApprove(u)}>Setujui</button>
                <button className="text-rose-600" onClick={() => setReject(u)}>Tolak</button>
              </>}
              {tab === 'ACTIVE' && <>
                <button className="text-brand-700" onClick={() => setForm({ ...u })}>Edit</button>
                <button className="text-slate-600" onClick={() => setResetPw(u)}>Reset Password</button>
                <button className="text-amber-700" onClick={() => status(u, 'DEACTIVATE')}>Nonaktifkan</button>
              </>}
              {(tab === 'INACTIVE' || tab === 'REJECTED') && <button className="text-emerald-700" onClick={() => tab === 'REJECTED' ? setApprove(u) : status(u, 'ACTIVATE')}>Aktifkan</button>}
              {isSuper && <button className="text-rose-600" onClick={() => setDel(u)}>Hapus</button>}
            </div>
          ) },
        ]} />

      {form && (
        <Modal open onClose={() => setForm(null)} title={form.uid ? `Edit ${form.displayName}` : 'Tambah Pengguna'}
          footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Batal</button><button className="btn-primary" onClick={save}>Simpan</button></>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nama *"><input className="input" value={form.displayName || ''} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></Field>
            <Field label="Email *"><input className="input" type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Role">
              <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
            </Field>
            <Field label="Cabang">
              <select className="input" value={form.branchId || ''} onChange={(e) => setForm({ ...form, branchId: e.target.value || null })}>
                <option value="">— (HO / semua cabang) —</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
              </select>
            </Field>
            <Field label="No. HP"><input className="input" value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            {!form.uid && <Field label="Password awal * (min. 6)"><input className="input" type="text" value={form.password || ''} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>}
          </div>
          {(form.role === 'ADMIN_CABANG' || form.role === 'MEKANIK') && !form.branchId && <p className="mt-2 text-xs text-amber-700">Admin Cabang & Mekanik wajib memiliki cabang agar dapat melihat data.</p>}
        </Modal>
      )}
      {approve && <ApproveModal user={approve} roles={roles} onClose={() => setApprove(null)} />}
      {reject && <RejectModal user={reject} onClose={() => setReject(null)} />}
      {resetPw && <ResetPwModal user={resetPw} onClose={() => setResetPw(null)} />}
      {del && (
        <ConfirmModal open danger title="Hapus Pengguna" confirmLabel="Hapus" onClose={() => setDel(null)}
          message={<>Hapus akun <b>{del.displayName}</b> secara permanen?</>}
          onConfirm={async () => { await run(() => api(`/users/${del.uid}`, { method: 'DELETE' }), 'Pengguna dihapus'); setDel(null); }} />
      )}
    </div>
  );
}

function ApproveModal({ user, roles, onClose }: { user: User; roles: Role[]; onClose: () => void }) {
  const { data, run } = useApp();
  const [role, setRole] = useState<Role>(user.role);
  const [branchId, setBranchId] = useState(user.branchId || '');
  return (
    <Modal open onClose={onClose} title={`Setujui ${user.displayName}`} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-success" onClick={async () => { if (await run(() => api(`/users/${user.uid}/status`, { body: { action: 'APPROVE', role, branchId: branchId || null } }), 'Akun disetujui')) onClose(); }}>Setujui</button></>}>
      <p className="mb-3 text-sm text-slate-600">{user.email} · {user.phone || '-'}</p>
      <Field label="Role"><select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
      <Field label="Cabang" className="mt-3">
        <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">—</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
        </select>
      </Field>
    </Modal>
  );
}

function RejectModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { run } = useApp();
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title={`Tolak ${user.displayName}`} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-danger" onClick={async () => { if (await run(() => api(`/users/${user.uid}/status`, { body: { action: 'REJECT', reason } }), 'Pendaftaran ditolak')) onClose(); }}>Tolak</button></>}>
      <Field label="Alasan penolakan"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

function ResetPwModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { run } = useApp();
  const [pw, setPw] = useState('');
  return (
    <Modal open onClose={onClose} title={`Reset Password ${user.displayName}`} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-primary" disabled={pw.length < 6} onClick={async () => { if (await run(() => api(`/users/${user.uid}/reset-password`, { body: { password: pw } }), 'Password direset')) onClose(); }}>Simpan</button></>}>
      <Field label="Password baru (min. 6)" hint="Sampaikan password baru ke pengguna, lalu minta mereka menggantinya dari menu Profil.">
        <input className="input" value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
    </Modal>
  );
}
