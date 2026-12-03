import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useApp } from '../lib/store';
import { cls } from '../lib/utils';
import { SERVICE_CHECKLIST, type ChecklistItem } from '../types';

/** Item checklist aktif dari master (fallback ke daftar bawaan bila master kosong). */
export function useChecklist(): ChecklistItem[] {
  const { data } = useApp();
  return useMemo(() => {
    const active = (data.checklistItems || []).filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
    if (active.length || (data.checklistItems || []).length) return active;
    return SERVICE_CHECKLIST.map((n, i) => ({ id: `fallback-${i}`, itemName: n, sortOrder: i, isRequired: false, isActive: true, createdAt: '', updatedAt: '' }));
  }, [data.checklistItems]);
}

export function missingRequired(items: ChecklistItem[], checked: string[]) {
  return items.filter((i) => i.isRequired && !checked.includes(i.itemName)).map((i) => i.itemName);
}

/** Daftar centang pekerjaan servis. `large` untuk layar mekanik (target sentuh besar). */
export function ChecklistPicker({ items, value, onChange, large }: { items: ChecklistItem[]; value: string[]; onChange: (v: string[]) => void; large?: boolean }) {
  const toggle = (n: string) => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n]);
  const all = items.length > 0 && items.every((i) => value.includes(i.itemName));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500">{items.filter((i) => value.includes(i.itemName)).length}/{items.length} dikerjakan</span>
        <button type="button" className="text-xs font-bold text-brand-700 hover:underline"
          onClick={() => onChange(all ? [] : items.map((i) => i.itemName))}>{all ? 'Kosongkan' : 'Centang semua'}</button>
      </div>
      <div className={cls('grid gap-1.5', !large && 'sm:grid-cols-2')}>
        {items.map((i) => {
          const on = value.includes(i.itemName);
          return (
            <button type="button" key={i.id} onClick={() => toggle(i.itemName)}
              className={cls('flex items-center gap-3 rounded-xl border text-left transition', large ? 'p-3 text-sm' : 'px-2.5 py-2 text-sm',
                on ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white hover:border-slate-300')}>
              <span className={cls('flex shrink-0 items-center justify-center rounded-md border-2 transition', large ? 'h-6 w-6' : 'h-5 w-5',
                on ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300')}>{on && <Check size={large ? 16 : 13} strokeWidth={3} />}</span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{i.itemName}</span>
                {i.isRequired && <span className="ml-1.5 rounded bg-rose-100 px-1 py-px text-[10px] font-bold text-rose-700">WAJIB</span>}
                {i.description && <span className="block text-xs font-normal text-slate-500">{i.description}</span>}
              </span>
            </button>
          );
        })}
        {!items.length && <p className="text-sm text-slate-400">Belum ada item checklist. Admin HO dapat menambahkannya di menu Checklist Servis.</p>}
      </div>
    </div>
  );
}
