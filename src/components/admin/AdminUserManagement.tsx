import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, KeyRound, LogIn, Pencil, Plus, Power, PowerOff, ShieldCheck, Trash2, UserCheck, UserX, Users } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, formatDateTime } from '../../lib/utils';
import { ROLES, ROLE_LABEL, type Role, type User } from '../../types';
import { ImportExcelButton, importFileName } from './ImportExcel';
import { BulkBar, BulkBtn, ConfirmModal, DataTable, Field, IconBtn, Modal, NameCell, NamePreview, PageHeader, StackCell, StatTiles, Tabs } from '../ui';

type Tab = 'ACTIVE' | 'PENDING_APPROVAL' | 'REJECTED' | 'INACTIVE';

const ROLE_STYLE: Record<string, string> = {
  SUPER_ADMIN: 'bg-violet-50 text-violet-700 ring-violet-200',
  ADMIN_HO: 'bg-sky-50 text-sky-700 ring-sky-200',
  ADMIN: 'bg-sky-50 text-sky-700 ring-sky-200',
  ADMIN_CABANG: 'bg-amber-50 text-amber-700 ring-amber-200',
  MEKANIK: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};
function RoleBadge({ role }: { role: Role }) {
  return <span className={cls('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset', ROLE_STYLE[role] || 'bg-slate-100 text-slate-600 ring-slate-200')}>{ROLE_LABEL[role] || role}</span>;
}

const inTab = (u: User, t: Tab) => (t === 'ACTIVE' ? u.accountStatus === 'ACTIVE' || u.accountStatus === 'APPROVED' : u.accountStatus === t);

export default function AdminUserManagement() {
  const { data, user: me, run, toast } = useApp();
  const [tab, setTab] = useState<Tab>('ACTIVE');
  const [roleF, setRoleF] = useState('');
  const [branchF, setBranchF] = useState('');
  const [form, setForm] = useState<any | null>(null);
  const [approve, setApprove] = useState<User | null>(null);
  const [reject, setReject] = useState<User | null>(null);
  const [resetPw, setResetPw] = useState<User | null>(null);
  const [del, setDel] = useState<User | null>(null);
  const [impUser, setImpUser] = useState<User | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<null | 'edit' | 'delete'>(null);
  const isSuper = me?.role === 'SUPER_ADMIN';
  const roles = ROLES.filter((r) => isSuper || r !== 'SUPER_ADMIN');

  // Pilihan dikosongkan saat pindah tab agar aksi massal tidak mengenai tab lain
  useEffect(() => setSelected(new Set()), [tab]);

  const count = (s: Tab) => data.users.filter((u) => inTab(u, s)).length;
  const rows = useMemo(() => data.users.filter((u) => inTab(u, tab)
    && (!roleF || u.role === roleF)
    && (!branchF || (branchF === '-' ? !u.branchId : u.branchId === branchF))), [data.users, tab, roleF, branchF]);
  // Akun sendiri & Super Admin (bagi non-Super) tidak bisa diproses massal
  const lockedOf = (u: User) => u.uid === me?.uid || (u.role === 'SUPER_ADMIN' && !isSuper);
  const selRows = data.users.filter((u) => selected.has(u.uid) && !lockedOf(u));

  const status = (u: User, action: string, extra: any = {}) => run(() => api(`/users/${u.uid}/status`, { body: { action, ...extra } }), 'Status akun diperbarui');
  const bulkStatus = async (action: 'APPROVE' | 'ACTIVATE' | 'DEACTIVATE', label: string) => {
    const res = await run(() => api<{ updated: number; skipped: unknown[] }>('/users/bulk-status', { body: { action, uids: selRows.map((u) => u.uid) } }));
    if (res) { toast(`${res.updated} akun ${label}`); setSelected(new Set()); }
  };

  const save = async () => {
    const ok = form.uid
      ? await run(() => api(`/users/${form.uid}`, { method: 'PUT', body: form }), 'Pengguna disimpan')
      : await run(() => api('/users', { body: form }), 'Pengguna dibuat');
    if (ok) setForm(null);
  };

  const all = data.users;
  return (
    <div className={cls(selected.size > 0 && 'pb-20')}>
      <PageHeader title="Manajemen Pengguna" subtitle="Akun, role, cabang, dan persetujuan pendaftaran"
        actions={<>
          <ImportExcelButton title="Pengguna" endpoint="users" keyField="email" existingKeys={all.map((u) => u.email)} templateName={importFileName('pengguna')}
            guide={[
              `Role: ${roles.map((r) => ROLE_LABEL[r]).join(' / ')}. Kosong = Mekanik untuk pengguna baru.`,
              'Cabang diisi Kode Cabang atau Nama Cabang (lihat sheet "Cabang"). Kosong = HO / semua cabang.',
              'Password awal hanya dipakai untuk pengguna baru (min. 6 karakter); password pengguna lama tidak diubah.',
              'Akun yang diimpor langsung aktif.',
            ]}
            references={[
              { sheet: 'Cabang', rows: data.branches.map((b) => ({ 'Kode Cabang': b.branchCode, 'Nama Cabang': b.branchName })) },
              { sheet: 'Role', rows: roles.map((r) => ({ Role: ROLE_LABEL[r] })) },
            ]}
            validate={(d, isNew) => {
              if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return 'Email tidak valid';
              if (isNew && d.password && d.password.length < 6) return 'Password minimal 6 karakter';
              if (d.role && !roles.some((r) => [r.toLowerCase(), ROLE_LABEL[r].toLowerCase()].includes(d.role.trim().toLowerCase()))) return `Role "${d.role}" tidak dikenal`;
              if (d.branch && !data.branches.some((b) => [b.branchCode.toLowerCase(), b.branchName.toLowerCase()].includes(d.branch.trim().toLowerCase()))) return `Cabang "${d.branch}" tidak ditemukan`;
              return null;
            }}
            columns={[
              { key: 'displayName', label: 'Nama', required: true, example: 'Budi Santoso', aliases: ['nama lengkap'] },
              { key: 'email', label: 'Email', required: true, example: 'budi@contoh.com', note: 'Unik. Dipakai untuk mencocokkan data lama.' },
              { key: 'role', label: 'Role', example: 'Mekanik', aliases: ['jabatan'] },
              { key: 'branch', label: 'Cabang', example: data.branches[0]?.branchCode || 'PTK', aliases: ['kode cabang', 'nama cabang', 'bengkel'], note: 'Kode atau nama cabang bengkel.' },
              { key: 'phone', label: 'No. HP', example: '081234567890', aliases: ['hp', 'telepon', 'no hp'] },
              { key: 'password', label: 'Password Awal', requiredNew: true, example: 'mbm12345', aliases: ['password'], note: 'Wajib untuk pengguna baru, min. 6 karakter.' },
            ]} />
          <button className="btn-primary" onClick={() => setForm({ role: 'MEKANIK' })}><Plus size={16} />Tambah Pengguna</button>
        </>} />

      <StatTiles stats={[
        { label: 'Total Pengguna', value: all.length, icon: <Users size={18} />, tone: 'bg-slate-100 text-slate-700' },
        { label: 'Aktif', value: count('ACTIVE'), icon: <CheckCircle2 size={18} />, tone: 'bg-emerald-50 text-emerald-600' },
        { label: 'Menunggu Persetujuan', value: count('PENDING_APPROVAL'), icon: <Clock3 size={18} />, tone: count('PENDING_APPROVAL') ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500' },
        { label: 'Mekanik', value: all.filter((u) => u.role === 'MEKANIK' && inTab(u, 'ACTIVE')).length, icon: <ShieldCheck size={18} />, tone: 'bg-sky-50 text-sky-600' },
      ]} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'ACTIVE', label: `Aktif (${count('ACTIVE')})` },
          { value: 'PENDING_APPROVAL', label: <span>Menunggu Persetujuan {count('PENDING_APPROVAL') > 0 && <span className="ml-1 rounded-full bg-rose-600 px-1.5 text-[10px] text-white">{count('PENDING_APPROVAL')}</span>}</span> },
          { value: 'REJECTED', label: `Ditolak (${count('REJECTED')})` },
          { value: 'INACTIVE', label: `Nonaktif (${count('INACTIVE')})` },
        ]} />
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto min-w-[160px]" value={roleF} onChange={(e) => setRoleF(e.target.value)} aria-label="Filter role">
            <option value="">Semua Role</option>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <select className="input w-auto min-w-[200px]" value={branchF} onChange={(e) => setBranchF(e.target.value)} aria-label="Filter cabang">
            <option value="">Semua Cabang</option><option value="-">HO / tanpa cabang</option>
            {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        </div>
      </div>

      <DataTable rows={rows} rowKey={(u) => u.uid} searchPlaceholder="Cari nama, email, cabang, no. HP…"
        selectable selected={selected} onSelectedChange={setSelected} canSelect={(u) => !lockedOf(u)}
        onRowClick={(u) => { if (lockedOf(u)) return; tab === 'PENDING_APPROVAL' ? setApprove(u) : setForm({ ...u }); }}
        initialSort={{ key: 'displayName', dir: 'asc' }}
        columns={[
          { key: 'displayName', header: 'Pengguna', value: (u) => `${u.displayName} ${u.email}`,
            render: (u) => <NameCell name={u.displayName} sub={<>{u.email}{u.uid === me?.uid && <b className="ml-1 text-brand-600">(Anda)</b>}</>} /> },
          { key: 'role', header: 'Role', value: (u) => ROLE_LABEL[u.role], render: (u) => <RoleBadge role={u.role} /> },
          { key: 'branchName', header: 'Cabang', value: (u) => `${u.branchName || ''} ${u.area || ''}`,
            render: (u) => <StackCell top={u.branchName || <span className="text-slate-400">HO / semua cabang</span>} bottom={u.area} /> },
          { key: 'phone', header: 'No. HP', render: (u) => <span className="text-sm text-slate-700">{u.phone || <span className="text-slate-300">-</span>}</span> },
          { key: 'lastLogin', header: tab === 'PENDING_APPROVAL' ? 'Daftar' : 'Login Terakhir', value: (u) => (tab === 'PENDING_APPROVAL' ? u.createdAt : u.lastLogin) || '',
            render: (u) => { const v = tab === 'PENDING_APPROVAL' ? u.createdAt : u.lastLogin; return v ? <span className="text-xs text-slate-600">{formatDateTime(v)}</span> : <span className="text-xs text-slate-300">Belum pernah</span>; } },
          ...(tab === 'REJECTED' ? [{ key: 'rejectionReason', header: 'Alasan Ditolak', render: (u: User) => <span className="block max-w-[200px] truncate text-xs text-rose-600" title={u.rejectionReason || ''}>{u.rejectionReason || '-'}</span> }] : []),
          { key: '_a', header: <span className="block text-right">Aksi</span>, sortable: false, className: 'w-px', render: (u) => lockedOf(u) ? <span className="block text-right text-xs text-slate-400">{u.uid === me?.uid ? 'Akun Anda' : 'Terkunci'}</span> : (
            <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
              {tab === 'PENDING_APPROVAL' && <>
                <IconBtn title="Setujui" tone="emerald" onClick={() => setApprove(u)}><UserCheck size={14} /></IconBtn>
                <IconBtn title="Tolak" tone="rose" onClick={() => setReject(u)}><UserX size={14} /></IconBtn>
              </>}
              {tab === 'ACTIVE' && <>
                {isSuper && u.role !== 'SUPER_ADMIN' && <IconBtn title="Login sebagai pengguna ini" tone="violet" onClick={() => setImpUser(u)}><LogIn size={14} /></IconBtn>}
                <IconBtn title="Edit" onClick={() => setForm({ ...u })}><Pencil size={14} /></IconBtn>
                <IconBtn title="Reset password" onClick={() => setResetPw(u)}><KeyRound size={14} /></IconBtn>
                <IconBtn title="Nonaktifkan" onClick={() => status(u, 'DEACTIVATE')}><PowerOff size={14} /></IconBtn>
              </>}
              {(tab === 'INACTIVE' || tab === 'REJECTED') && <IconBtn title="Aktifkan" tone="emerald" onClick={() => tab === 'REJECTED' ? setApprove(u) : status(u, 'ACTIVATE')}><Power size={14} /></IconBtn>}
              {isSuper && <IconBtn title="Hapus" tone="rose" onClick={() => setDel(u)}><Trash2 size={14} /></IconBtn>}
            </div>
          ) },
        ]} />

      <BulkBar count={selRows.length} onClear={() => setSelected(new Set())}>
        {tab === 'PENDING_APPROVAL' && <BulkBtn onClick={() => bulkStatus('APPROVE', 'disetujui')}><UserCheck size={15} />Setujui</BulkBtn>}
        {tab !== 'PENDING_APPROVAL' && tab !== 'REJECTED' && <BulkBtn onClick={() => setBulk('edit')}><Pencil size={15} />Ubah Role / Cabang</BulkBtn>}
        {tab === 'ACTIVE' && <BulkBtn onClick={() => bulkStatus('DEACTIVATE', 'dinonaktifkan')}><PowerOff size={15} />Nonaktifkan</BulkBtn>}
        {(tab === 'INACTIVE' || tab === 'REJECTED') && <BulkBtn onClick={() => bulkStatus('ACTIVATE', 'diaktifkan')}><Power size={15} />Aktifkan</BulkBtn>}
        {isSuper && <BulkBtn danger onClick={() => setBulk('delete')}><Trash2 size={15} />Hapus</BulkBtn>}
      </BulkBar>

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
      {bulk === 'edit' && <BulkUserEditModal users={selRows} roles={roles} onClose={() => setBulk(null)} onDone={() => { setBulk(null); setSelected(new Set()); }} />}
      {bulk === 'delete' && <BulkUserDeleteModal users={selRows} onClose={() => setBulk(null)} onDone={() => { setBulk(null); setSelected(new Set()); }} />}
      {approve && <ApproveModal user={approve} roles={roles} onClose={() => setApprove(null)} />}
      {reject && <RejectModal user={reject} onClose={() => setReject(null)} />}
      {resetPw && <ResetPwModal user={resetPw} onClose={() => setResetPw(null)} />}
      {impUser && <ImpersonateModal user={impUser} onClose={() => setImpUser(null)} />}
      {del && (
        <ConfirmModal open danger title="Hapus Pengguna" confirmLabel="Hapus" onClose={() => setDel(null)}
          message={<>Hapus akun <b>{del.displayName}</b> secara permanen?</>}
          onConfirm={async () => { await run(() => api(`/users/${del.uid}`, { method: 'DELETE' }), 'Pengguna dihapus'); setDel(null); }} />
      )}
    </div>
  );
}

const userName = (u: User) => u.displayName;
const asRow = (u: User) => ({ ...u, id: u.uid });

function BulkUserEditModal({ users, roles, onClose, onDone }: { users: User[]; roles: Role[]; onClose: () => void; onDone: () => void }) {
  const { data, run } = useApp();
  const [role, setRole] = useState('');
  const [branch, setBranch] = useState<string | null>(null); // null = tidak diubah, '' = HO
  const submit = async () => {
    const d: any = {};
    if (role) d.role = role;
    if (branch !== null) d.branchId = branch || null;
    const ok = await run(() => api('/users/bulk-update', { body: { uids: users.map((u) => u.uid), data: d } }), `${users.length} pengguna diperbarui`);
    if (ok) onDone();
  };
  const needsBranch = (role === 'ADMIN_CABANG' || role === 'MEKANIK') && branch === '';
  return (
    <Modal open onClose={onClose} title="Ubah Role / Cabang Massal"
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button><button className="btn-primary" disabled={!role && branch === null} onClick={submit}>Terapkan ke {users.length} pengguna</button></>}>
      <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="mb-2 text-xs font-semibold text-slate-600">{users.length} pengguna dipilih</div>
        <NamePreview rows={users.map(asRow)} nameOf={userName} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Role baru">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Tidak diubah</option>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </Field>
        <Field label="Cabang baru">
          <select className="input" value={branch === null ? '__keep' : branch} onChange={(e) => setBranch(e.target.value === '__keep' ? null : e.target.value)}>
            <option value="__keep">Tidak diubah</option><option value="">— (HO / semua cabang) —</option>
            {data.branches.map((b) => <option key={b.id} value={b.id}>{b.branchName}</option>)}
          </select>
        </Field>
      </div>
      {needsBranch && <p className="mt-2 text-xs text-amber-700">Admin Cabang & Mekanik wajib memiliki cabang agar dapat melihat data.</p>}
    </Modal>
  );
}

function BulkUserDeleteModal({ users, onClose, onDone }: { users: User[]; onClose: () => void; onDone: () => void }) {
  const { run } = useApp();
  const [text, setText] = useState('');
  return (
    <Modal open size="md" onClose={onClose} title={<span className="inline-flex items-center gap-2 text-rose-700"><Trash2 size={18} />Hapus {users.length} pengguna?</span>}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-danger" disabled={text.trim().toUpperCase() !== 'HAPUS'}
          onClick={async () => { if (await run(() => api('/users/bulk-delete', { body: { uids: users.map((u) => u.uid) } }), `${users.length} pengguna dihapus`)) onDone(); }}>Hapus {users.length} akun</button></>}>
      <div className="flex gap-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" />
        <div>Akun yang dihapus <b>tidak dapat dikembalikan</b> dan tidak bisa login lagi. Untuk menahan akses sementara, gunakan <b>Nonaktifkan</b>.</div>
      </div>
      <div className="mt-4"><NamePreview rows={users.map(asRow)} nameOf={userName} max={12} /></div>
      <Field label='Ketik "HAPUS" untuk konfirmasi' className="mt-4">
        <input className="input font-mono uppercase tracking-widest" value={text} onChange={(e) => setText(e.target.value)} placeholder="HAPUS" autoFocus />
      </Field>
    </Modal>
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

function ImpersonateModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { impersonate } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <Modal open size="sm" onClose={onClose} title={<span className="inline-flex items-center gap-2"><LogIn size={18} className="text-violet-600" />Login sebagai {user.displayName}?</span>}
      footer={<><button className="btn-secondary" onClick={onClose}>Batal</button>
        <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); if (!(await impersonate(user.uid))) setBusy(false); }}>
          <LogIn size={15} />{busy ? 'Memproses…' : 'Login sebagai pengguna ini'}</button></>}>
      <div className="space-y-3 text-sm text-slate-600">
        <div className="flex items-center gap-2"><RoleBadge role={user.role} /><span>{user.branchName || 'HO / semua cabang'}</span></div>
        <p>Anda akan melihat dan memakai aplikasi persis seperti <b>{user.displayName}</b>. Gunanya untuk mengecek masalah yang dilaporkan pengguna tanpa meminta password mereka.</p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>Masuk & keluar dicatat di Audit Trail, dan setiap aksi diberi tanda "via Super Admin".</li>
          <li>Banner kuning di atas layar berisi tombol <b>Kembali ke akun Super Admin</b>.</li>
          <li>Sesi berakhir otomatis setelah 2 jam.</li>
        </ul>
      </div>
    </Modal>
  );
}
