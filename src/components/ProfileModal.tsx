import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useApp } from '../lib/store';
import { api, setToken } from '../lib/api';
import { ROLE_LABEL } from '../types';
import { Field, Modal } from './ui';

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const { user, setUser, run, logout } = useApp();
  const [name, setName] = useState(user!.displayName);
  const [phone, setPhone] = useState(user!.phone || '');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const save = async () => {
    const r = await run(() => api<{ user: any }>('/auth/profile', { method: 'PUT', body: { displayName: name, phone } }), 'Profil disimpan');
    if (r) setUser(r.user);
  };
  const changePw = async () => {
    const r = await run(async () => {
      const out = await api<{ token?: string }>('/auth/change-password', { body: { oldPassword: oldPw, newPassword: newPw } });
      if (out.token) setToken(out.token); // token lama tidak berlaku lagi setelah password diganti
      return out;
    }, 'Password diubah. Perangkat lain otomatis keluar.');
    if (r) { setOldPw(''); setNewPw(''); }
  };
  return (
    <Modal open onClose={onClose} title="Profil Saya" size="sm" footer={<button className="btn-danger" onClick={logout}><LogOut size={15} />Keluar</button>}>
      <div className="mb-4 rounded-lg bg-slate-50 p-3 text-sm">
        <div><b>{user!.email}</b></div>
        <div className="text-slate-500">{ROLE_LABEL[user!.role]}{user!.branchName ? ` · ${user!.branchName}` : ''}</div>
      </div>
      <div className="space-y-3">
        <Field label="Nama"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="No. HP"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <button className="btn-primary w-full" onClick={save}>Simpan Profil</button>
        <hr />
        <Field label="Password lama"><input type="password" className="input" value={oldPw} onChange={(e) => setOldPw(e.target.value)} /></Field>
        <Field label="Password baru (min. 6)"><input type="password" className="input" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></Field>
        <button className="btn-secondary w-full" disabled={!oldPw || newPw.length < 6} onClick={changePw}>Ganti Password</button>
      </div>
    </Modal>
  );
}
