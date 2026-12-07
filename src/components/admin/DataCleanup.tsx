import { useState } from 'react';
import { AlertTriangle, Eraser, Search } from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, downloadBlob, todayYMD } from '../../lib/utils';
import { Field } from '../ui';

const LABEL: Record<string, string> = {
  spks: 'SPK terhapus', units: 'Kendaraan terhapus', service_logs: 'Log servis (Aktivitas / Control Tower)',
  unit_movement_logs: 'Riwayat pindah kantor Mekaar', activity_logs: 'Audit trail',
};

/** Kartu "Bersihkan Data Uji" untuk Super Admin di halaman Pengaturan. */
export default function DataCleanup() {
  const { run, toast } = useApp();
  const [o, setO] = useState({ purgeDeleted: true, logs: true, movement: false, activity: false });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [backupFirst, setBackupFirst] = useState(true);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  // Tanggal lokal → ISO (to = awal hari berikutnya agar inklusif)
  const body = () => ({
    ...o,
    from: from ? new Date(`${from}T00:00:00`).toISOString() : null,
    to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86400000).toISOString() : null,
  });
  const change = (fn: () => void) => { fn(); setCounts(null); setConfirm(''); };
  const preview = async () => {
    const r = await run(() => api<{ counts: Record<string, number> }>('/maintenance/cleanup/preview', { body: body() }));
    if (r) setCounts(r.counts);
  };
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;

  const execute = async () => {
    setBusy(true);
    try {
      if (backupFirst) {
        const d = await api('/backup');
        downloadBlob(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }), `mbm-backup-sebelum-bersih-${todayYMD()}.json`);
      }
      const r = await run(() => api<{ counts: Record<string, number>; backupFile: string }>('/maintenance/cleanup', { body: { ...body(), confirm } }));
      if (r) {
        toast(`Data dibersihkan (${Object.values(r.counts).reduce((a, b) => a + b, 0)} baris). Backup server: ${r.backupFile}`);
        setCounts(null); setConfirm('');
      }
    } catch (e: any) {
      toast(e?.message || 'Gagal membuat backup', 'error');
    } finally { setBusy(false); }
  };

  const opt = (k: keyof typeof o, label: string, hint: string) => (
    <label className={cls('flex cursor-pointer gap-3 rounded-xl border p-3 transition', o[k] ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200 hover:bg-slate-50')}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={o[k]} onChange={(e) => change(() => setO({ ...o, [k]: e.target.checked }))} />
      <div><div className="text-sm font-semibold text-slate-800">{label}</div><div className="text-xs text-slate-500">{hint}</div></div>
    </label>
  );

  return (
    <div className="card mt-6 space-y-4 border-rose-200 p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-rose-50 p-2.5 text-rose-600"><Eraser size={20} /></div>
        <div>
          <h2 className="text-base font-bold text-slate-900">Bersihkan Data Uji</h2>
          <p className="text-sm text-slate-500">Khusus Super Admin. Untuk mengosongkan Control Tower, Dashboard, dan riwayat setelah uji coba. Data yang dihapus disimpan dulu ke file backup di server.</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {opt('purgeDeleted', 'SPK & kendaraan yang sudah dihapus', 'Dihapus permanen beserta log servis & riwayat pindahnya. Data aktif tidak tersentuh.')}
        {opt('logs', 'Log servis', 'Sumber Aktivitas Hari Ini, mekanik aktif & peringkat di Control Tower. Status kendaraan tidak berubah.')}
        {opt('movement', 'Riwayat pindah kantor Mekaar', 'Log perpindahan unit antar kantor Mekaar.')}
        {opt('activity', 'Audit trail', 'Catatan aktivitas pengguna (login, edit data, dll).')}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dari tanggal" hint="Kosong = sejak awal. Berlaku untuk log & riwayat."><input type="date" className="input" value={from} onChange={(e) => change(() => setFrom(e.target.value))} /></Field>
        <Field label="Sampai tanggal" hint="Kosong = sampai hari ini."><input type="date" className="input" value={to} onChange={(e) => change(() => setTo(e.target.value))} /></Field>
      </div>
      <button className="btn-secondary" onClick={preview} disabled={!Object.values(o).some(Boolean)}><Search size={15} />Cek jumlah data</button>

      {counts && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-slate-200">
            {Object.entries(counts).map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-slate-100 px-3 py-2 text-sm last:border-0">
                <span className="text-slate-600">{LABEL[k] || k}</span><b className="tabular-nums">{v.toLocaleString('id-ID')}</b>
              </div>
            ))}
          </div>
          {total === 0 ? <div className="text-sm text-emerald-700">Tidak ada data yang perlu dibersihkan.</div> : (
            <>
              <div className="flex gap-2 rounded-2xl bg-rose-50 p-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
                <AlertTriangle size={18} className="shrink-0" /><div><b>{total.toLocaleString('id-ID')} baris</b> akan dihapus permanen dan tidak bisa dikembalikan dari aplikasi.</div>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={backupFirst} onChange={(e) => setBackupFirst(e.target.checked)} />
                Unduh backup lengkap (JSON) ke komputer ini sebelum menghapus
              </label>
              <div className="flex flex-wrap items-end gap-2">
                <Field label='Ketik "HAPUS" untuk konfirmasi' className="min-w-[220px] flex-1">
                  <input className="input font-mono uppercase tracking-widest" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="HAPUS" />
                </Field>
                <button className="btn-danger" disabled={busy || confirm.trim().toUpperCase() !== 'HAPUS'} onClick={execute}>
                  <Eraser size={15} />{busy ? 'Membersihkan…' : `Bersihkan ${total.toLocaleString('id-ID')} baris`}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
