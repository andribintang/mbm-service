import type { AppData } from '../types';

/** Balasan GET /data?base=<snap> bila server masih mengenal snapshot dasar: hanya baris yang berubah. */
export interface DataDelta {
  delta: true;
  base: string;
  snap: string;
  version: number;
  sections: Record<string, { set: any[]; del: string[]; order?: string[] }>;
  values: Record<string, unknown>;
}

/** Bagian yang baris barunya muncul di depan. Harus sama dengan server/snapshot.ts. */
const FRONT = new Set(['spks', 'users', 'notifications', 'serviceLogs', 'unitRequests']);

/**
 * Terapkan perubahan ke data lama. Bagian & baris yang tidak berubah memakai objek yang sama,
 * sehingga useMemo di halaman tidak menghitung ulang.
 */
export function applyDelta(prev: AppData, d: DataDelta): AppData {
  const next: any = { ...prev, ...d.values, version: d.version };
  for (const [name, ch] of Object.entries(d.sections)) {
    const k = name === 'users' ? 'uid' : 'id';
    const del = new Set(ch.del);
    const set = new Map<string, any>(ch.set.map((r) => [r[k], r]));
    const kept: any[] = [];
    for (const r of ((prev as any)[name] || []) as any[]) {
      if (del.has(r[k])) continue;
      const upd = set.get(r[k]);
      if (upd) set.delete(r[k]);
      kept.push(upd || r);
    }
    const added = [...set.values()];
    let rows = FRONT.has(name) ? [...added, ...kept] : [...kept, ...added];
    if (ch.order) {
      const byId = new Map(rows.map((r) => [r[k], r]));
      rows = ch.order.map((id) => byId.get(id)).filter(Boolean);
    }
    next[name] = rows;
  }
  return next;
}
