import { useEffect, useState } from 'react';
import { ExternalLink, Save } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { compressImage, formatDateTime, waLink } from '../../lib/utils';
import type { CompanySettings } from '../../types';
import { CopyButton, Field, PageHeader } from '../ui';
import DataCleanup from './DataCleanup';

export default function CompanySettingsView() {
  const { data, run, user } = useApp();
  const [f, setF] = useState<CompanySettings>(data.settings);
  useEffect(() => setF(data.settings), [data.settings.updatedAt]); // eslint-disable-line
  const set = (k: keyof CompanySettings, v: any) => setF((x) => ({ ...x, [k]: v }));
  const publicUrl = `${window.location.origin}/dashboard/public`;

  const upload = async (k: 'logoUrl' | 'logoIconUrl', file?: File) => {
    if (!file) return;
    set(k, await compressImage(file, k === 'logoUrl' ? 600 : 256, 0.9));
  };

  const inp = (k: keyof CompanySettings, label: string) => (
    <Field label={label}><input className="input" value={(f[k] as any) ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
  );

  return (
    <div className="max-w-4xl">
      <PageHeader title="Pengaturan Perusahaan" subtitle={f.updatedAt ? `Terakhir diubah ${formatDateTime(f.updatedAt)} oleh ${f.updatedByName || '-'}` : undefined}
        actions={<button className="btn-primary" onClick={() => run(() => api('/settings', { method: 'PUT', body: f }), 'Pengaturan disimpan')}><Save size={16} />Simpan</button>} />
      <div className="card space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {inp('companyName', 'Nama Perusahaan')}{inp('shortName', 'Nama Singkat Aplikasi')}
          {inp('phone', 'Telepon')}{inp('email', 'Email')}{inp('website', 'Website')}{inp('address', 'Alamat')}
        </div>
        <Field label="Deskripsi"><textarea className="input" rows={2} value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="label">Logo Landscape</span>
            {f.logoUrl && <img src={f.logoUrl} className="mb-2 h-14 rounded border object-contain p-1" />}
            <input type="file" accept="image/*" onChange={(e) => upload('logoUrl', e.target.files?.[0])} />
            {f.logoUrl && <button className="ml-2 text-xs text-rose-600" onClick={() => set('logoUrl', null)}>Hapus</button>}
          </div>
          <div>
            <span className="label">Logo Icon (persegi)</span>
            {f.logoIconUrl && <img src={f.logoIconUrl} className="mb-2 h-14 w-14 rounded border object-contain p-1" />}
            <input type="file" accept="image/*" onChange={(e) => upload('logoIconUrl', e.target.files?.[0])} />
            {f.logoIconUrl && <button className="ml-2 text-xs text-rose-600" onClick={() => set('logoIconUrl', null)}>Hapus</button>}
          </div>
        </div>
        <hr />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="No. WhatsApp Admin HO" hint="Format 08xx atau 628xx">
            <div className="flex gap-2">
              <input className="input" value={f.adminHoWhatsapp ?? ''} onChange={(e) => set('adminHoWhatsapp', e.target.value)} />
              {f.adminHoWhatsapp && <a className="btn-secondary" href={waLink(f.adminHoWhatsapp, 'Tes tautan bantuan MBM Service')} target="_blank" rel="noreferrer"><ExternalLink size={14} />Uji</a>}
            </div>
          </Field>
          <Field label="Interval auto-refresh Public Dashboard (detik)">
            <input type="number" min={5} className="input" value={f.publicDashboardAutoRefreshInterval} onChange={(e) => set('publicDashboardAutoRefreshInterval', Number(e.target.value))} />
          </Field>
        </div>
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <span className="label">Tautan Public Dashboard (Layar TV)</span>
          <div className="flex items-center gap-2 font-mono text-brand-700"><a href={publicUrl} target="_blank" rel="noopener" className="hover:underline">{publicUrl}</a><CopyButton text={publicUrl} /></div>
        </div>
      </div>
      {user?.role === 'SUPER_ADMIN' && <DataCleanup />}
    </div>
  );
}
