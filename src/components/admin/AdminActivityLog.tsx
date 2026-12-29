import { useEffect, useState } from 'react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { exportRows, formatDateTime, todayYMD } from '../../lib/utils';
import type { ActivityLog, MovementLog } from '../../types';
import { Plate, CopyButton, DataTable, PageHeader, Tabs } from '../ui';

export default function AdminActivityLog() {
  const { data, toast } = useApp();
  const [tab, setTab] = useState<'activity' | 'movement'>('activity');
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [movement, setMovement] = useState<MovementLog[]>([]);

  useEffect(() => {
    api<ActivityLog[]>('/logs/activity').then(setActivity).catch((e) => toast(e.message, 'error'));
    api<MovementLog[]>('/logs/movement').then(setMovement).catch((e) => toast(e.message, 'error'));
  }, [data.version, toast]);

  return (
    <div>
      <PageHeader title="Audit Trail" subtitle="Riwayat aktivitas pengguna dan pergerakan unit antar kantor Mekaar" />
      <div className="mb-3"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'activity', label: `Aktivitas (${activity.length})` }, { value: 'movement', label: `Perpindahan Unit (${movement.length})` }]} /></div>
      {tab === 'activity' ? (
        <DataTable rows={activity} rowKey={(r) => r.id}
          onExport={(rs, f) => exportRows(rs.map((r) => ({ Waktu: formatDateTime(r.timestamp), Pengguna: r.userName, Role: r.role, Aksi: r.action, Entitas: r.entity, Detail: r.details })), `audit-trail-${todayYMD()}`, f)}
          columns={[
            { key: 'timestamp', header: 'Waktu', render: (r) => <span className="text-xs">{formatDateTime(r.timestamp)}</span> },
            { key: 'userName', header: 'Pengguna' },
            { key: 'role', header: 'Role' },
            { key: 'action', header: 'Aksi', render: (r) => <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${String(r.action).startsWith('IMPERSONATE') || String(r.details || '').includes('[via Super Admin') ? 'bg-amber-100 text-amber-800' : 'bg-slate-100'}`}>{r.action}</span> },
            { key: 'entity', header: 'Entitas' },
            { key: 'details', header: 'Detail', render: (r) => <span className="block max-w-[420px] truncate" title={r.details || ''}>{r.details}</span> },
          ]} />
      ) : (
        <DataTable rows={movement} rowKey={(r) => r.id}
          onExport={(rs, f) => exportRows(rs.map((r) => ({ Waktu: formatDateTime(r.changedAt), NOPOL: r.stnkNoPolisi, SPK: r.nomorSPK, Dari: r.oldUnitMekaar, Ke: r.newUnitMekaar, Alasan: r.reason, Catatan: r.notes, Oleh: r.changedByName })), `perpindahan-unit-${todayYMD()}`, f)}
          columns={[
            { key: 'changedAt', header: 'Waktu', render: (r) => <span className="text-xs">{formatDateTime(r.changedAt)}</span> },
            { key: 'stnkNoPolisi', header: 'No. Polisi', render: (r) => <span className="inline-flex items-center gap-1"><Plate no={r.stnkNoPolisi} /><CopyButton text={r.stnkNoPolisi} /></span> },
            { key: 'nomorSPK', header: 'SPK' },
            { key: 'oldUnitMekaar', header: 'Dari' },
            { key: 'newUnitMekaar', header: 'Ke' },
            { key: 'reason', header: 'Alasan' },
            { key: 'notes', header: 'Catatan' },
            { key: 'changedByName', header: 'Oleh' },
          ]} />
      )}
    </div>
  );
}
