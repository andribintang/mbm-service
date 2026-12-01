import { useMemo, useRef, useState } from 'react';
import {
  Home, FileText, ScanLine, History, User as UserIcon, ChevronLeft, Camera, ImageUp, Search, CheckCircle2, XCircle, Phone,
  MessageCircle, MoveRight, Wrench, AlertTriangle, LogOut, Loader2, ChevronRight,
} from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, compressImage, formatDateTime, formatLocalDateID, isoToLocalYMD, pct, plateKey, todayYMD, waLink, getUnitPerformedServiceDate } from '../../lib/utils';
import { KENDALA_OPTIONS, SERVICE_CHECKLIST, type Unit } from '../../types';
import { CopyButton, Field, ProgressBar, StatusBadge } from '../ui';
import { MoveUnitModal } from '../units';
import { ProfileModal } from '../admin/AdminApp';

type Screen =
  | { name: 'home' } | { name: 'spks' } | { name: 'motors'; spkId: string } | { name: 'scan' } | { name: 'detail'; unitId: string }
  | { name: 'servis'; unitId: string } | { name: 'kendala'; unitId: string } | { name: 'success'; unitId: string } | { name: 'history' } | { name: 'profile' };

export default function MechanicApp() {
  const [stack, setStack] = useState<Screen[]>([{ name: 'home' }]);
  const cur = stack[stack.length - 1];
  const push = (s: Screen) => setStack((st) => [...st, s]);
  const back = () => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st));
  const tab = (s: Screen) => setStack([s]);
  const replace = (s: Screen) => setStack((st) => [...st.slice(0, -1), s]);

  return (
    <div className="mx-auto flex h-full max-w-lg flex-col bg-slate-50">
      <div className="flex-1 overflow-y-auto pb-20">
        {cur.name === 'home' && <MechanicHome go={push} tab={tab} />}
        {cur.name === 'spks' && <MechanicSPKList go={push} />}
        {cur.name === 'motors' && <MechanicMotorList spkId={cur.spkId} go={push} back={back} />}
        {cur.name === 'scan' && <MechanicScanPlate go={push} />}
        {cur.name === 'detail' && <MechanicMotorDetail unitId={cur.unitId} go={push} back={back} />}
        {cur.name === 'servis' && <MechanicConfirmServis unitId={cur.unitId} back={back} done={() => replace({ name: 'success', unitId: cur.unitId })} />}
        {cur.name === 'kendala' && <MechanicKendalaReason unitId={cur.unitId} back={back} done={() => replace({ name: 'success', unitId: cur.unitId })} />}
        {cur.name === 'success' && <MechanicSuccess unitId={cur.unitId} back={back} home={() => tab({ name: 'home' })} scan={() => tab({ name: 'scan' })} />}
        {cur.name === 'history' && <MechanicHistory />}
        {cur.name === 'profile' && <MechanicProfile />}
      </div>
      <MechanicBottomNav active={stack[0].name} onTab={tab} />
    </div>
  );
}

function Header({ title, back, sub }: { title: string; back?: () => void; sub?: string }) {
  return (
    <div className="sticky top-0 z-10 flex items-center gap-2 bg-brand-700 px-4 py-3 text-white shadow">
      {back && <button onClick={back} className="-ml-1 rounded p-1 hover:bg-white/10"><ChevronLeft size={22} /></button>}
      <div className="min-w-0"><div className="truncate font-bold">{title}</div>{sub && <div className="truncate text-xs text-brand-100">{sub}</div>}</div>
    </div>
  );
}

function MechanicBottomNav({ active, onTab }: { active: string; onTab: (s: Screen) => void }) {
  const items: { s: Screen; label: string; icon: any }[] = [
    { s: { name: 'home' }, label: 'Beranda', icon: Home },
    { s: { name: 'spks' }, label: 'SPK', icon: FileText },
    { s: { name: 'scan' }, label: 'Scan Plat', icon: ScanLine },
    { s: { name: 'history' }, label: 'Riwayat', icon: History },
    { s: { name: 'profile' }, label: 'Profil', icon: UserIcon },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-lg border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
      {items.map((it) => (
        <button key={it.label} onClick={() => onTab(it.s)} className={cls('flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold', active === it.s.name ? 'text-brand-700' : 'text-slate-500')}>
          {it.s.name === 'scan' ? <span className="-mt-6 rounded-full bg-brand-700 p-3 text-white shadow-lg"><it.icon size={22} /></span> : <it.icon size={20} />}
          {it.label}
        </button>
      ))}
    </nav>
  );
}

function useActiveUnits() {
  const { data } = useApp();
  return useMemo(() => {
    const active = new Set(data.spks.filter((s) => !['CLOSED', 'NON AKTIF'].includes(s.statusSPK)).map((s) => s.id));
    return data.units.filter((u) => active.has(u.spkId || ''));
  }, [data.units, data.spks]);
}

function MechanicHome({ go, tab }: { go: (s: Screen) => void; tab: (s: Screen) => void }) {
  const { user, data } = useApp();
  const units = useActiveUnits();
  const today = todayYMD();
  const sudah = units.filter((u) => u.status === 'SUDAH SERVIS').length;
  const gagal = units.filter((u) => u.status === 'TIDAK DAPAT DISERVIS').length;
  const mineToday = data.serviceLogs.filter((l) => l.updatedBy === user!.uid && isoToLocalYMD(l.timestamp) === today && (l.action === 'SERVICE_COMPLETED' || l.action === 'SERVICE_FAILED'));
  return (
    <div>
      <div className="bg-gradient-to-br from-brand-700 to-brand-800 px-5 pb-16 pt-6 text-white">
        <div className="text-sm text-brand-100">Halo,</div>
        <div className="text-xl font-extrabold">{user!.displayName}</div>
        <div className="text-sm text-brand-100">{user!.branchName || 'Cabang belum diatur'} · {formatLocalDateID(today)}</div>
      </div>
      <div className="-mt-12 space-y-4 px-4">
        <div className="card p-4">
          <div className="mb-2 flex justify-between text-sm"><b>Target Cabang (SPK aktif)</b><span>{pct(sudah + gagal, units.length)}%</span></div>
          <ProgressBar value={pct(sudah + gagal, units.length)} />
          <div className="mt-3 grid grid-cols-3 text-center">
            <div><div className="text-xl font-extrabold text-emerald-600">{sudah}</div><div className="text-[11px] text-slate-500">Sudah</div></div>
            <div><div className="text-xl font-extrabold text-amber-600">{units.length - sudah - gagal}</div><div className="text-[11px] text-slate-500">Belum</div></div>
            <div><div className="text-xl font-extrabold text-rose-600">{gagal}</div><div className="text-[11px] text-slate-500">Gagal</div></div>
          </div>
        </div>
        <button onClick={() => tab({ name: 'scan' })} className="flex w-full items-center gap-4 rounded-2xl bg-slate-900 p-4 text-left text-white shadow">
          <div className="rounded-xl bg-brand-700 p-3"><ScanLine size={26} /></div>
          <div><div className="font-bold">Scan Plat Nomor</div><div className="text-xs text-slate-300">Foto plat, sistem mencari unit otomatis</div></div>
        </button>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => tab({ name: 'spks' })} className="card p-4 text-left"><FileText className="mb-2 text-brand-700" /><b>Daftar SPK</b><div className="text-xs text-slate-500">{data.spks.length} SPK</div></button>
          <button onClick={() => tab({ name: 'history' })} className="card p-4 text-left"><History className="mb-2 text-brand-700" /><b>Riwayat Hari Ini</b><div className="text-xs text-slate-500">{mineToday.length} eksekusi Anda</div></button>
        </div>
        {mineToday.slice(0, 5).map((l) => (
          <button key={l.id} onClick={() => go({ name: 'detail', unitId: l.unitId })} className="card flex w-full items-center gap-3 p-3 text-left">
            {l.action === 'SERVICE_COMPLETED' ? <CheckCircle2 className="text-emerald-600" /> : <XCircle className="text-rose-600" />}
            <div className="min-w-0 flex-1"><b>{l.stnkNoPolisi}</b><div className="truncate text-xs text-slate-500">{l.namaType} · {l.unitMekaar}</div></div>
            <span className="text-xs text-slate-400">{formatDateTime(l.timestamp).slice(-5)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MechanicSPKList({ go }: { go: (s: Screen) => void }) {
  const { data } = useApp();
  const spks = data.spks.filter((s) => s.statusSPK !== 'NON AKTIF');
  return (
    <div>
      <Header title="Daftar SPK" sub="SPK yang ditugaskan ke cabang Anda" />
      <div className="space-y-3 p-4">
        {spks.map((s) => {
          const us = data.units.filter((u) => u.spkId === s.id);
          const done = us.filter((u) => u.status !== 'BELUM SERVIS').length;
          return (
            <button key={s.id} onClick={() => go({ name: 'motors', spkId: s.id })} className="card w-full p-4 text-left">
              <div className="flex items-center justify-between"><b>{s.nomorSPK}</b><span className="text-xs font-semibold text-slate-500">{s.statusSPK}</span></div>
              <div className="my-1 text-xs text-slate-500">Berlaku s/d {formatLocalDateID(s.masaBerlaku)} · {us.length} unit di cabang Anda</div>
              <ProgressBar value={pct(done, us.length)} />
              <div className="mt-1 text-xs text-slate-500">{done}/{us.length} tertangani</div>
            </button>
          );
        })}
        {!spks.length && <p className="py-10 text-center text-sm text-slate-400">Belum ada SPK untuk cabang Anda.</p>}
      </div>
    </div>
  );
}

function UnitCard({ u, onClick }: { u: Unit; onClick: () => void }) {
  return (
    <div onClick={onClick} className="card cursor-pointer p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-lg font-extrabold">{u.stnkNoPolisi}<CopyButton text={u.stnkNoPolisi} /></div>
          <div className="flex items-center gap-1 font-mono text-xs text-slate-500">{u.noMesin || '-'}<CopyButton text={u.noMesin} /></div>
        </div>
        <StatusBadge status={u.status} />
      </div>
      <div className="mt-1 text-xs text-slate-600">{u.namaType} {u.tahunPembuatan && `(${u.tahunPembuatan})`} · {u.unitMekaar || '-'}</div>
      {u.status === 'SUDAH SERVIS' && <div className="mt-1 text-xs text-emerald-700">Tgl Servis: {formatLocalDateID(getUnitPerformedServiceDate(u))}</div>}
      {u.status === 'TIDAK DAPAT DISERVIS' && <div className="mt-1 text-xs text-rose-700">Tgl Kunjungan: {formatLocalDateID(u.tanggalKunjungan)} · {u.alasanKendala}</div>}
    </div>
  );
}

function MechanicMotorList({ spkId, go, back }: { spkId: string; go: (s: Screen) => void; back: () => void }) {
  const { data } = useApp();
  const [f, setF] = useState<'all' | 'BELUM SERVIS' | 'SUDAH SERVIS' | 'TIDAK DAPAT DISERVIS'>('BELUM SERVIS');
  const [q, setQ] = useState('');
  const spk = data.spks.find((s) => s.id === spkId);
  const all = data.units.filter((u) => u.spkId === spkId);
  const term = q.toUpperCase().replace(/\s/g, '');
  const list = all.filter((u) => (f === 'all' || u.status === f) && (!term || `${u.stnkNoPolisi}${u.noMesin}${u.unitMekaar}${u.namaType}`.toUpperCase().replace(/\s/g, '').includes(term)));
  const c = (s: string) => all.filter((u) => u.status === s).length;
  return (
    <div>
      <Header title={`SPK ${spk?.nomorSPK || ''}`} back={back} sub={`${all.length} unit`} />
      <div className="sticky top-[52px] z-10 space-y-2 bg-slate-50 p-3">
        <div className="relative"><Search size={16} className="absolute left-2.5 top-2.5 text-slate-400" /><input className="input pl-8" placeholder="Cari nopol / mesin / mekaar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="flex gap-1 overflow-x-auto text-xs font-semibold">
          {([['all', `Semua (${all.length})`], ['BELUM SERVIS', `Belum (${c('BELUM SERVIS')})`], ['SUDAH SERVIS', `Sudah (${c('SUDAH SERVIS')})`], ['TIDAK DAPAT DISERVIS', `Gagal (${c('TIDAK DAPAT DISERVIS')})`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setF(k)} className={cls('whitespace-nowrap rounded-full px-3 py-1.5', f === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>{l}</button>
          ))}
        </div>
      </div>
      <div className="space-y-2 px-3 pb-4">
        {list.slice(0, 300).map((u) => <UnitCard key={u.id} u={u} onClick={() => go({ name: 'detail', unitId: u.id })} />)}
        {!list.length && <p className="py-10 text-center text-sm text-slate-400">Tidak ada unit.</p>}
      </div>
    </div>
  );
}

function MechanicScanPlate({ go }: { go: (s: Screen) => void }) {
  const { data, toast } = useApp();
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [plate, setPlate] = useState('');
  const [info, setInfo] = useState('');
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusy(true); setInfo('');
    try {
      const img = await compressImage(file);
      setPreview(img);
      const r = await api<{ plateNumber: string | null; confidence: number }>('/scan-plate', { body: { imageBase64: img } });
      if (r.plateNumber) { setPlate(r.plateNumber); setInfo(`Terbaca: ${r.plateNumber} (keyakinan ${Math.round(r.confidence * 100)}%)`); }
      else setInfo('Plat tidak terbaca. Silakan ketik No. Polisi secara manual.');
    } catch (e: any) {
      setInfo(e.message || 'Scan gagal, silakan input manual.');
      toast(e.message || 'Scan gagal', 'error');
    } finally { setBusy(false); }
  };

  const key = plateKey(plate);
  const results = key.length >= 3 ? data.units.filter((u) => plateKey(u.stnkNoPolisi).includes(key)).slice(0, 50) : [];

  return (
    <div>
      <Header title="Scan Plat Nomor" sub="AI Vision OCR · atau ketik manual" />
      <div className="space-y-3 p-4">
        <div className="card overflow-hidden">
          {preview ? <img src={preview} className="max-h-64 w-full object-contain bg-black" /> :
            <div className="flex h-40 items-center justify-center bg-slate-100 text-slate-400"><Camera size={40} /></div>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-primary py-3" disabled={busy} onClick={() => camRef.current?.click()}>{busy ? <Loader2 className="animate-spin" size={18} /> : <Camera size={18} />}Ambil Foto</button>
          <button className="btn-secondary py-3" disabled={busy} onClick={() => fileRef.current?.click()}><ImageUp size={18} />Unggah Foto</button>
        </div>
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        {info && <div className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-white">{info}</div>}
        <Field label="No. Polisi">
          <input className="input text-center text-xl font-extrabold tracking-widest uppercase" placeholder="B 1234 ABC" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} />
        </Field>
        {key.length >= 3 && <div className="text-xs font-semibold text-slate-500">{results.length} unit cocok di cabang Anda</div>}
        <div className="space-y-2">{results.map((u) => <UnitCard key={u.id} u={u} onClick={() => go({ name: 'detail', unitId: u.id })} />)}</div>
        {key.length >= 3 && !results.length && <p className="text-center text-sm text-slate-500">Unit tidak ditemukan di SPK cabang Anda. Hubungi Admin jika unit seharusnya ada.</p>}
      </div>
    </div>
  );
}

function MechanicMotorDetail({ unitId, go, back }: { unitId: string; go: (s: Screen) => void; back: () => void }) {
  const { data } = useApp();
  const [move, setMove] = useState(false);
  const u = data.units.find((x) => x.id === unitId);
  if (!u) return <div><Header title="Detail Unit" back={back} /><p className="p-6 text-center text-slate-400">Unit tidak ditemukan.</p></div>;
  const spk = data.spks.find((s) => s.id === u.spkId);
  const locked = spk && (spk.isClosed || spk.statusSPK === 'NON AKTIF');
  const Row = ({ l, v, copy }: { l: string; v?: string | null; copy?: boolean }) => (
    <div className="flex justify-between gap-3 border-b border-slate-100 py-2 text-sm"><span className="text-slate-500">{l}</span><span className="flex items-center gap-1 text-right font-semibold">{v || '-'}{copy && <CopyButton text={v} />}</span></div>
  );
  return (
    <div>
      <Header title={u.stnkNoPolisi} back={back} sub={`SPK ${u.nomorSPK}`} />
      <div className="space-y-3 p-4">
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between"><span className="flex items-center gap-1 text-2xl font-black">{u.stnkNoPolisi}<CopyButton text={u.stnkNoPolisi} /></span><StatusBadge status={u.status} /></div>
          <Row l="No. Mesin" v={u.noMesin} copy /><Row l="No. Rangka" v={u.noRangka} copy /><Row l="Tipe" v={u.namaType} /><Row l="Tahun" v={u.tahunPembuatan} />
          <Row l="Last Service" v={formatLocalDateID(u.tglLastService)} />
          {u.status === 'SUDAH SERVIS' && <Row l="Tgl Servis" v={formatLocalDateID(getUnitPerformedServiceDate(u))} />}
          {u.status === 'TIDAK DAPAT DISERVIS' && <><Row l="Tgl Kunjungan" v={formatLocalDateID(u.tanggalKunjungan)} /><Row l="Kendala" v={u.alasanKendala} /></>}
          {u.keterangan && <Row l="Keterangan" v={u.keterangan} />}
        </div>
        <div className="card p-4">
          <b className="text-sm">Lokasi & PIC Mekaar</b>
          <Row l="Unit Mekaar" v={u.unitMekaar} /><Row l="Cabang PNM" v={u.cabangPNM} /><Row l="Alamat" v={u.alamat} /><Row l="PIC" v={u.picMekaar} />
          {u.contactPerson && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <a href={`tel:${u.contactPerson}`} className="btn-secondary"><Phone size={15} />Telepon</a>
              <a href={waLink(u.contactPerson, `Halo ${u.picMekaar || ''}, saya mekanik ${u.branchName || ''} untuk servis motor ${u.stnkNoPolisi}.`)} target="_blank" rel="noreferrer" className="btn-success"><MessageCircle size={15} />WhatsApp</a>
            </div>
          )}
          <button className="btn-secondary mt-2 w-full" onClick={() => setMove(true)}><MoveRight size={15} />Pindah Kantor Unit Mekaar</button>
        </div>
        {locked ? <p className="rounded-lg bg-amber-50 p-3 text-center text-sm text-amber-800">SPK ini sudah {spk!.statusSPK}. Perubahan status hanya oleh Admin HO.</p> : (
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-success py-3" onClick={() => go({ name: 'servis', unitId })}><Wrench size={18} />Proses Servis</button>
            <button className="btn-danger py-3" onClick={() => go({ name: 'kendala', unitId })}><AlertTriangle size={18} />Lapor Kendala</button>
          </div>
        )}
      </div>
      {move && <MoveUnitModal unit={u} onClose={() => setMove(false)} />}
    </div>
  );
}

function MechanicConfirmServis({ unitId, back, done }: { unitId: string; back: () => void; done: () => void }) {
  const { data, run } = useApp();
  const u = data.units.find((x) => x.id === unitId)!;
  const [checklist, setChecklist] = useState<string[]>(u?.checklist || []);
  const [tgl, setTgl] = useState(todayYMD());
  const [ket, setKet] = useState('');
  const [busy, setBusy] = useState(false);
  if (!u) return null;
  const submit = async () => {
    setBusy(true);
    const ok = await run(() => api(`/units/${unitId}/status`, { body: { status: 'SUDAH SERVIS', tglSvc: tgl, checklist, keterangan: ket || u.keterangan || '' } }));
    setBusy(false);
    if (ok) done();
  };
  return (
    <div>
      <Header title="Konfirmasi Servis" back={back} sub={u.stnkNoPolisi} />
      <div className="space-y-3 p-4">
        <div className="card p-4">
          <b className="text-sm">Checklist Pengerjaan</b>
          <div className="mt-2 space-y-1">
            {SERVICE_CHECKLIST.map((c) => (
              <label key={c} className={cls('flex items-center gap-3 rounded-lg p-2 text-sm', checklist.includes(c) && 'bg-emerald-50')}>
                <input type="checkbox" className="h-5 w-5" checked={checklist.includes(c)} onChange={() => setChecklist((l) => l.includes(c) ? l.filter((x) => x !== c) : [...l, c])} />{c}
              </label>
            ))}
          </div>
          <button className="mt-2 text-xs font-semibold text-brand-700" onClick={() => setChecklist(SERVICE_CHECKLIST)}>Centang semua</button>
        </div>
        <Field label="Tanggal Servis"><input type="date" className="input" value={tgl} max={todayYMD()} onChange={(e) => setTgl(e.target.value)} /></Field>
        <Field label="Catatan Mekanik"><textarea className="input" rows={3} value={ket} onChange={(e) => setKet(e.target.value)} placeholder="Opsional" /></Field>
        <button className="btn-success w-full py-3" disabled={busy} onClick={submit}>{busy ? 'Menyimpan…' : 'Simpan — SUDAH SERVIS'}</button>
      </div>
    </div>
  );
}

function MechanicKendalaReason({ unitId, back, done }: { unitId: string; back: () => void; done: () => void }) {
  const { data, run } = useApp();
  const u = data.units.find((x) => x.id === unitId)!;
  const [alasan, setAlasan] = useState('');
  const [tgl, setTgl] = useState(todayYMD());
  const [ket, setKet] = useState('');
  const [busy, setBusy] = useState(false);
  if (!u) return null;
  const submit = async () => {
    setBusy(true);
    const ok = await run(() => api(`/units/${unitId}/status`, { body: { status: 'TIDAK DAPAT DISERVIS', alasanKendala: alasan, tanggalKunjungan: tgl, keterangan: ket } }));
    setBusy(false);
    if (ok) done();
  };
  return (
    <div>
      <Header title="Lapor Kendala" back={back} sub={u.stnkNoPolisi} />
      <div className="space-y-3 p-4">
        <div className="card divide-y divide-slate-100">
          {KENDALA_OPTIONS.map((k) => (
            <label key={k} className={cls('flex items-center gap-3 p-3 text-sm', alasan === k && 'bg-rose-50 font-semibold text-rose-700')}>
              <input type="radio" name="kendala" className="h-4 w-4" checked={alasan === k} onChange={() => setAlasan(k)} />{k}
            </label>
          ))}
        </div>
        <Field label="Tanggal Kunjungan"><input type="date" className="input" value={tgl} max={todayYMD()} onChange={(e) => setTgl(e.target.value)} /></Field>
        <Field label="Keterangan tambahan"><textarea className="input" rows={3} value={ket} onChange={(e) => setKet(e.target.value)} /></Field>
        <button className="btn-danger w-full py-3" disabled={!alasan || busy} onClick={submit}>{busy ? 'Menyimpan…' : 'Kirim Laporan — GAGAL SERVIS'}</button>
      </div>
    </div>
  );
}

function MechanicSuccess({ unitId, home, scan }: { unitId: string; back: () => void; home: () => void; scan: () => void }) {
  const { data } = useApp();
  const u = data.units.find((x) => x.id === unitId);
  const ok = u?.status === 'SUDAH SERVIS';
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center p-6 text-center">
      {ok ? <CheckCircle2 size={72} className="text-emerald-500" /> : <XCircle size={72} className="text-rose-500" />}
      <h2 className="mt-3 text-xl font-extrabold">{ok ? 'Servis Berhasil Dicatat' : 'Laporan Kendala Terkirim'}</h2>
      {u && (
        <div className="card mt-4 w-full p-4 text-left text-sm">
          <div className="text-lg font-black">{u.stnkNoPolisi}</div>
          <div className="text-slate-500">{u.namaType} · {u.unitMekaar}</div>
          <div className="mt-2"><StatusBadge status={u.status} /></div>
          {ok ? <div className="mt-2">Tgl Servis: <b>{formatLocalDateID(getUnitPerformedServiceDate(u))}</b></div>
            : <div className="mt-2">Tgl Kunjungan: <b>{formatLocalDateID(u.tanggalKunjungan)}</b><br />Kendala: <b>{u.alasanKendala}</b></div>}
        </div>
      )}
      <div className="mt-6 grid w-full grid-cols-2 gap-2">
        <button className="btn-secondary py-3" onClick={home}>Beranda</button>
        <button className="btn-primary py-3" onClick={scan}><ScanLine size={16} />Scan Berikutnya</button>
      </div>
    </div>
  );
}

function MechanicHistory() {
  const { data, user } = useApp();
  const [scope, setScope] = useState<'me' | 'all'>('me');
  const [date, setDate] = useState(todayYMD());
  const logs = data.serviceLogs.filter((l) => (scope === 'all' || l.updatedBy === user!.uid) && (!date || isoToLocalYMD(l.timestamp) === date));
  return (
    <div>
      <Header title="Riwayat Servis" />
      <div className="space-y-3 p-4">
        <div className="flex gap-2">
          <div className="flex rounded-lg bg-slate-200 p-1 text-sm font-semibold">
            <button onClick={() => setScope('me')} className={cls('rounded-md px-3 py-1', scope === 'me' && 'bg-white text-brand-700')}>Saya</button>
            <button onClick={() => setScope('all')} className={cls('rounded-md px-3 py-1', scope === 'all' && 'bg-white text-brand-700')}>Semua</button>
          </div>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="text-xs font-semibold text-slate-500">{logs.length} aktivitas</div>
        {logs.map((l) => (
          <div key={l.id} className="card flex items-center gap-3 p-3">
            {l.action === 'SERVICE_COMPLETED' ? <CheckCircle2 className="shrink-0 text-emerald-600" /> : l.action === 'SERVICE_FAILED' ? <XCircle className="shrink-0 text-rose-600" /> : <ChevronRight className="shrink-0 text-slate-400" />}
            <div className="min-w-0 flex-1">
              <b>{l.stnkNoPolisi}</b> <span className="text-xs text-slate-500">{l.namaType}</span>
              <div className="truncate text-xs text-slate-500">{l.unitMekaar} · {l.updatedByName}</div>
              {l.keterangan && <div className="truncate text-xs text-slate-600">{l.keterangan}</div>}
            </div>
            <span className="text-xs text-slate-400">{formatDateTime(l.timestamp).slice(-5)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MechanicProfile() {
  const { user, data, logout } = useApp();
  const [edit, setEdit] = useState(false);
  const wa = data.settings.adminHoWhatsapp;
  return (
    <div>
      <Header title="Profil" />
      <div className="space-y-3 p-4">
        <div className="card p-5 text-center">
          <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-brand-700 text-2xl font-black text-white">{user!.displayName[0]?.toUpperCase()}</div>
          <div className="text-lg font-extrabold">{user!.displayName}</div>
          <div className="text-sm text-slate-500">{user!.email}</div>
          <div className="mt-1 text-sm">Mekanik · <b>{user!.branchName || '-'}</b></div>
        </div>
        <button className="btn-secondary w-full py-3" onClick={() => setEdit(true)}><UserIcon size={16} />Ubah Profil & Password</button>
        {wa && <a className="btn-success w-full py-3" href={waLink(wa, `Halo Admin HO, saya ${user!.displayName} (${user!.branchName || ''}) butuh bantuan.`)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Bantuan Admin HO (WhatsApp)</a>}
        <button className="btn-danger w-full py-3" onClick={logout}><LogOut size={16} />Keluar</button>
      </div>
      {edit && <ProfileModal onClose={() => setEdit(false)} />}
    </div>
  );
}
