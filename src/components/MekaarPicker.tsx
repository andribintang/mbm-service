import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Building2, Check, ChevronsUpDown, Search, X } from 'lucide-react';
import { useApp } from '../lib/store';
import { cls } from '../lib/utils';
import type { UnitMekaar } from '../types';

// ---------------- Pencarian fuzzy ----------------
// Kata umum yang tidak membedakan kantor (diabaikan saat mencocokkan)
const STOP = new Set(['mekaar', 'unit', 'kantor', 'pnm', 'cabang', 'kc', 'ulamm']);
const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Jarak edit maksimal 1 (salah ketik satu huruf / tertukar). */
function nearlyEqual(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; } // huruf tertukar
    else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}
/** Huruf token muncul berurutan di teks (mis. "pntk" → "pontianak"). */
function subsequence(t: string, s: string) {
  let i = 0;
  for (const ch of s) if (ch === t[i] && ++i === t.length) return true;
  return false;
}

/** Skor satu token terhadap kata-kata teks: makin besar makin cocok, 0 = tidak cocok. */
function tokenScore(t: string, words: string[], joined: string) {
  let best = 0;
  for (const w of words) {
    if (w === t) return 100;
    if (w.startsWith(t)) best = Math.max(best, 80);
    else if (w.includes(t)) best = Math.max(best, 55);
    else if (t.length >= 4 && nearlyEqual(t, w.slice(0, t.length + 1))) best = Math.max(best, 40);
    else if (t.length >= 4 && nearlyEqual(t, w)) best = Math.max(best, 40);
  }
  if (!best && joined.replace(/ /g, '').includes(t)) best = 45; // "sungairaya" → "sungai raya"
  // Singkatan: huruf berurutan di dalam satu kata yang diawali huruf yang sama ("pntk" → "pontianak")
  if (!best && t.length >= 3 && words.some((w) => w[0] === t[0] && subsequence(t, w))) best = 15;
  return best;
}

export interface MekaarHit { m: UnitMekaar; score: number }

/**
 * Cari Unit Mekaar secara fuzzy berdasarkan nama, Cabang PNM, area, region & PIC.
 * Semua kata yang diketik harus cocok (awal kata, bagian kata, salah ketik 1 huruf, atau singkatan berurutan).
 * Nama kantor diberi bobot lebih tinggi daripada kolom lain.
 */
export function searchMekaar(list: UnitMekaar[], q: string, limit = 50): MekaarHit[] {
  const qn = norm(q);
  let tokens = qn.split(' ').filter(Boolean);
  const meaningful = tokens.filter((t) => !STOP.has(t));
  if (meaningful.length) tokens = meaningful;
  if (!tokens.length) return list.slice(0, limit).map((m) => ({ m, score: 0 }));
  const out: MekaarHit[] = [];
  for (const m of list) {
    const name = norm(m.unitMekaarName);
    const nameWords = name.split(' ');
    const other = norm([m.cabangPNM, m.area, m.region, m.picMekaar].filter(Boolean).join(' '));
    const otherWords = other.split(' ').filter(Boolean);
    let total = 0;
    let ok = true;
    for (const t of tokens) {
      const s = Math.max(tokenScore(t, nameWords, name) * 1.0, tokenScore(t, otherWords, other) * 0.6);
      if (!s) { ok = false; break; }
      total += s;
    }
    if (!ok) continue;
    if (name.startsWith(qn) || name.replace(/^(unit |mekaar )+/, '').startsWith(qn)) total += 30;
    out.push({ m, score: total });
  }
  return out.sort((a, b) => b.score - a.score || a.m.unitMekaarName.localeCompare(b.m.unitMekaarName, 'id')).slice(0, limit);
}

/** Tebalkan bagian teks yang cocok dengan kata yang diketik. */
export function Highlight({ text, q }: { text?: string | null; q: string }) {
  const s = String(text ?? '');
  const tokens = norm(q).split(' ').filter((t) => t.length >= 2 && !STOP.has(t));
  if (!s || !tokens.length) return <>{s}</>;
  const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  const parts = s.split(re);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-inherit">{p}</mark> : p))}</>;
}

// ---------------- Komponen pilihan ----------------
interface Props {
  /** id Unit Mekaar terpilih ('' = kosong) */
  value: string;
  onChange: (id: string, m?: UnitMekaar) => void;
  /** Teks untuk pilihan kosong, mis. "Tidak diubah" / "Semua Unit Mekaar". Tanpa ini pilihan kosong tidak ditampilkan. */
  emptyLabel?: string;
  placeholder?: string;
  /** Sertakan kantor nonaktif (default: hanya aktif, kecuali yang sedang terpilih) */
  includeInactive?: boolean;
  /** Sembunyikan id ini dari daftar (mis. kantor saat ini pada Pindah Unit) */
  excludeId?: string | null;
  className?: string;
  autoFocus?: boolean;
  invalid?: boolean;
}

export function MekaarPicker({ value, onChange, emptyLabel, placeholder = 'Ketik nama kantor, Cabang PNM, area…', includeInactive, excludeId, className, autoFocus, invalid }: Props) {
  const { data } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; up: boolean; maxH: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selected = data.unitMekaar.find((m) => m.id === value);
  const pool = useMemo(() => data.unitMekaar.filter((m) => (includeInactive || m.isActive !== false || m.id === value) && m.id !== excludeId),
    [data.unitMekaar, includeInactive, value, excludeId]);
  const hits = useMemo(() => searchMekaar(pool, q, 60), [pool, q]);
  const items: (UnitMekaar | null)[] = useMemo(() => (emptyLabel && !q.trim() ? [null, ...hits.map((h) => h.m)] : hits.map((h) => h.m)), [hits, emptyLabel, q]);

  // Daftar dirender ke <body> (position: fixed) agar tidak terpotong oleh modal yang bisa di-scroll
  const place = () => {
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 240 && above > below;
    setRect({ left: r.left, top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 280), up, maxH: Math.min(320, Math.max(160, up ? above : below)) });
  };
  useLayoutEffect(() => { if (open) place(); }, [open, q]);
  useEffect(() => {
    if (!open) return;
    const h = () => place();
    const out = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!boxRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    window.addEventListener('resize', h);
    window.addEventListener('scroll', h, true);
    document.addEventListener('mousedown', out);
    return () => { window.removeEventListener('resize', h); window.removeEventListener('scroll', h, true); document.removeEventListener('mousedown', out); };
  }, [open]);
  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (m: UnitMekaar | null) => {
    onChange(m?.id || '', m || undefined);
    setOpen(false);
    setQ('');
  };
  const openList = () => { setOpen(true); setQ(''); setTimeout(() => inputRef.current?.focus(), 0); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); else setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { if (open) { e.preventDefault(); if (items[active] !== undefined) pick(items[active]); } }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); setQ(''); }
    else if (e.key === 'Tab') setOpen(false);
  };

  const shown = open ? q : selected?.unitMekaarName || '';
  return (
    <div ref={boxRef} className={cls('relative', className)}>
      <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input ref={inputRef} className={cls('input pl-8 pr-14', !open && !selected && emptyLabel && 'placeholder:text-slate-700', invalid && 'border-rose-400 ring-rose-100')}
        role="combobox" aria-expanded={open} aria-autocomplete="list" autoFocus={autoFocus}
        value={shown} placeholder={open ? placeholder : emptyLabel || placeholder}
        onFocus={() => { if (!open) { setOpen(true); setQ(''); } }}
        onClick={() => { if (!open) openList(); }}
        onChange={(e) => { setQ(e.target.value); if (!open) setOpen(true); }}
        onKeyDown={onKey} />
      {value && emptyLabel !== undefined
        ? <button type="button" title="Kosongkan" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => pick(null)}><X size={14} /></button>
        : <ChevronsUpDown size={15} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />}

      {open && rect && createPortal(
        <div ref={listRef} role="listbox" onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }}
          className="animate-in fixed z-[70] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-2xl ring-1 ring-slate-900/5"
          style={{ left: rect.left, width: rect.width, maxHeight: rect.maxH, ...(rect.up ? { bottom: window.innerHeight - rect.top } : { top: rect.top }) }}>
          {!q.trim() && <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{pool.length.toLocaleString('id-ID')} kantor · ketik untuk mencari</div>}
          {q.trim() && <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{hits.length >= 60 ? '60+' : hits.length} hasil</div>}
          {items.map((m, i) => (
            <Option key={m?.id || '__empty'} i={i} active={i === active} selected={(m?.id || '') === value} onHover={() => setActive(i)} onPick={() => pick(m)}>
              {m ? (
                <>
                  <div className="truncate font-semibold text-slate-800"><Highlight text={m.unitMekaarName} q={q} />{m.isActive === false && <span className="ml-1.5 rounded bg-slate-100 px-1 text-[10px] font-bold text-slate-500">NONAKTIF</span>}</div>
                  <div className="truncate text-[11px] text-slate-500">
                    <Highlight text={[m.cabangPNM, m.area, m.region].filter(Boolean).join(' · ') || '—'} q={q} />
                    {m.picMekaar && <> · PIC <Highlight text={m.picMekaar} q={q} /></>}
                  </div>
                </>
              ) : <div className="font-semibold text-slate-500">{emptyLabel}</div>}
            </Option>
          ))}
          {!items.length && (
            <div className="px-3 py-6 text-center text-sm text-slate-400">
              Tidak ada kantor yang cocok dengan “{q}”.<div className="mt-1 text-xs">Coba kata lain, mis. nama kecamatan atau Cabang PNM.</div>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}

function Option({ i, active, selected, onHover, onPick, children }: { i: number; active: boolean; selected: boolean; onHover: () => void; onPick: () => void; children: ReactNode }) {
  return (
    <div data-i={i} role="option" aria-selected={selected} onMouseEnter={onHover} onClick={onPick}
      className={cls('flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm', active ? 'bg-brand-50' : 'hover:bg-slate-50')}>
      <div className={cls('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', selected ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-400')}>
        {selected ? <Check size={14} /> : <Building2 size={14} />}
      </div>
      <div className="min-w-0 flex-1 leading-tight">{children}</div>
    </div>
  );
}
