import { InstallAppBanner, InstallAppButton } from '../InstallApp';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Home, FileText, ScanLine, History, User as UserIcon, ChevronLeft, Camera, ImageUp, Search, CheckCircle2, XCircle, Phone,
  MessageCircle, MoveRight, Wrench, AlertTriangle, LogOut, Loader2, ChevronRight, BadgePlus, X, Clock3,
} from 'lucide-react';
import { useApp } from '../../lib/store';
import { api } from '../../lib/api';
import { cls, compressImage, formatDateTime, formatLocalDateID, isoToLocalYMD, pct, plateKey, todayYMD, waLink, getUnitPerformedServiceDate } from '../../lib/utils';
import { ADD_UNIT_REASONS, KENDALA_OPTIONS, type Unit } from '../../types';
import { ChecklistPicker, missingRequired, useChecklist } from '../checklist';
import { CopyButton, Field, Plate, ProgressBar, spkTitle, SPKStatusBadge, StatusBadge } from '../ui';
import { MoveUnitModal } from '../units';
import { ProfileModal } from '../ProfileModal';
import { Highlight, searchMekaar } from '../MekaarPicker';

type Screen =
  | { name: 'home' } | { name: 'spks' } | { name: 'motors'; spkId: string } | { name: 'scan' } | { name: 'detail'; unitId: string }
  | { name: 'servis'; unitId: string } | { name: 'kendala'; unitId: string } | { name: 'success'; unitId: string } | { name: 'history' } | { name: 'profile' }
  | { name: 'register'; plate?: string };

export default function MechanicApp() {
  // Pintasan ikon aplikasi (tekan lama ikon → "Scan Plat") membuka /?screen=scan
  const [stack, setStack] = useState<Screen[]>(() => new URLSearchParams(window.location.search).get('screen') === 'scan' ? [{ name: 'home' }, { name: 'scan' }] : [{ name: 'home' }]);
  const cur = stack[stack.length - 1];

  // Tombol / gestur Kembali HP mundur satu layar, bukan keluar aplikasi: tiap layar punya satu entri riwayat
  // browser bertanda kedalamannya. mbmDepth juga dibaca aplikasi Android (mobile/.../MainActivity.java).
  useEffect(() => {
    if (window.history.state?.mbmDepth !== stack.length) {
      window.history.replaceState({ mbmDepth: 1 }, '');
      for (let d = 2; d <= stack.length; d++) window.history.pushState({ mbmDepth: d }, '');
    }
    const onPop = (e: PopStateEvent) => setStack((st) => st.slice(0, Math.max(1, e.state?.mbmDepth ?? 1)));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Ganti tumpukan layar, lalu samakan jumlah entri riwayat browser. */
  const go = (next: Screen[]) => {
    const diff = next.length - stack.length;
    if (diff > 0) window.history.pushState({ mbmDepth: next.length }, '');
    else if (diff < 0) window.history.go(diff);
    setStack(next);
  };
  const push = (s: Screen) => go([...stack, s]);
  const back = () => { if (stack.length > 1) window.history.back(); };
  // Beranda selalu menjadi dasar: Kembali dari tab lain menuju Beranda dulu
  const tab = (s: Screen) => go(s.name === 'home' ? [s] : [{ name: 'home' }, s]);
  const activeTab = stack.map((s) => s.name).filter((n) => ['home', 'spks', 'scan', 'history', 'profile'].includes(n)).pop()!;
  const replace = (s: Screen) => setStack((st) => [...st.slice(0, -1), s]);

  return (
    <div className="mx-auto flex h-full max-w-lg flex-col bg-slate-50">
      <div className="flex-1 overflow-y-auto pb-[calc(4rem+env(safe-area-inset-bottom))]">
        {cur.name === 'home' && <MechanicHome go={push} tab={tab} />}
        {cur.name === 'spks' && <MechanicSPKList go={push} />}
        {cur.name === 'motors' && <MechanicMotorList spkId={cur.spkId} go={push} back={back} />}
        {cur.name === 'scan' && <MechanicScanPlate go={push} />}
        {cur.name === 'register' && <MechanicRegisterUnit plate={cur.plate} back={back} done={(unitId) => replace({ name: 'detail', unitId })} />}
        {cur.name === 'detail' && <MechanicMotorDetail unitId={cur.unitId} go={push} back={back} />}
        {cur.name === 'servis' && <MechanicConfirmServis unitId={cur.unitId} back={back} done={() => replace({ name: 'success', unitId: cur.unitId })} />}
        {cur.name === 'kendala' && <MechanicKendalaReason unitId={cur.unitId} back={back} done={() => replace({ name: 'success', unitId: cur.unitId })} />}
        {cur.name === 'success' && <MechanicSuccess unitId={cur.unitId} back={back} home={() => tab({ name: 'home' })} scan={() => tab({ name: 'scan' })} />}
        {cur.name === 'history' && <MechanicHistory />}
        {cur.name === 'profile' && <MechanicProfile />}
      </div>
      <MechanicBottomNav active={activeTab} onTab={tab} />
    </div>
  );
}

function Header({ title, back, sub }: { title: string; back?: () => void; sub?: string }) {
  return (
    <div className="sticky top-0 z-10 flex items-center gap-2 min-h-14 bg-brand-700 px-4 py-2 text-white">
      {back && <button onClick={back} aria-label="Kembali" className="-ml-3 flex h-11 w-11 items-center justify-center rounded-lg active:bg-white/15"><ChevronLeft size={24} /></button>}
      <div className="min-w-0"><div className="truncate text-lg font-semibold leading-tight">{title}</div>{sub && <div className="truncate text-[13px] text-brand-100">{sub}</div>}</div>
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
        <button key={it.label} onClick={() => onTab(it.s)} className={cls('flex flex-1 flex-col items-center h-16 gap-0.5 pt-2.5 text-xs font-medium', active === it.s.name ? 'text-brand-700' : 'text-slate-500')}>
          {it.s.name === 'scan' ? <span className="-mt-7 rounded-2xl bg-brand-600 p-3 text-white ring-4 ring-white"><it.icon size={24} /></span> : <it.icon size={20} />}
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
      <div className="bg-brand-700 px-5 pb-16 pt-6 text-white">
        <div className="text-2xl font-semibold leading-tight">{user!.displayName}</div>
        <div className="mt-1 text-sm text-brand-100">{user!.branchName || 'Cabang belum diatur'} · {formatLocalDateID(today)}</div>
      </div>
      <div className="relative z-10 -mt-12 space-y-4 px-4">
        <div className="card p-4">
          <div className="mb-2 flex justify-between text-sm"><b className="font-semibold">Progres cabang, SPK aktif</b><b className="font-semibold tabular-nums">{pct(sudah + gagal, units.length).toLocaleString('id-ID')}%</b></div>
          <ProgressBar value={pct(sudah + gagal, units.length)} />
          <div className="mt-4 grid grid-cols-3 divide-x divide-slate-200 text-center">
            <div><div className="text-2xl font-semibold tabular-nums text-slate-900">{sudah}</div><div className="flex items-center justify-center gap-1.5 text-[13px] text-slate-600"><i className="h-2 w-2 rounded-full bg-emerald-500" />Sudah</div></div>
            <div><div className="text-2xl font-semibold tabular-nums text-slate-900">{units.length - sudah - gagal}</div><div className="flex items-center justify-center gap-1.5 text-[13px] text-slate-600"><i className="h-2 w-2 rounded-full bg-amber-500" />Belum</div></div>
            <div><div className="text-2xl font-semibold tabular-nums text-slate-900">{gagal}</div><div className="flex items-center justify-center gap-1.5 text-[13px] text-slate-600"><i className="h-2 w-2 rounded-full bg-rose-500" />Gagal</div></div>
          </div>
        </div>
        <button onClick={() => tab({ name: 'scan' })} className="flex w-full items-center gap-4 rounded-2xl bg-brand-600 p-4 text-left text-white active:bg-brand-700">
          <ScanLine size={32} className="shrink-0" />
          <div className="flex-1"><div className="text-lg font-semibold leading-tight">Scan Plat Nomor</div><div className="text-[13px] text-brand-100">Foto plat, sistem mencari unit otomatis</div></div>
          <ChevronRight className="text-brand-100" />
        </button>
        <button onClick={() => go({ name: 'register' })} className="card flex w-full items-center gap-4 p-4 text-left active:bg-slate-50">
          <BadgePlus size={28} className="shrink-0 text-slate-500" />
          <div className="flex-1"><div className="font-semibold">Daftarkan Motor Baru</div><div className="text-[13px] text-slate-500">Plat tidak ada di SPK? Daftarkan di sini</div></div>
          <ChevronRight className="text-slate-300" />
        </button>
        <InstallAppBanner />
        <MyRequests go={go} />
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => tab({ name: 'spks' })} className="card p-4 text-left"><FileText className="mb-2 text-slate-500" /><b>Daftar SPK</b><div className="text-xs text-slate-500">{data.spks.length} SPK</div></button>
          <button onClick={() => tab({ name: 'history' })} className="card p-4 text-left"><History className="mb-2 text-slate-500" /><b>Riwayat Hari Ini</b><div className="text-xs text-slate-500">{mineToday.length} eksekusi Anda</div></button>
        </div>
        {mineToday.slice(0, 5).map((l) => (
          <button key={l.id} onClick={() => go({ name: 'detail', unitId: l.unitId })} className="card flex w-full items-center gap-3 p-3 text-left">
            {l.action === 'SERVICE_COMPLETED' ? <CheckCircle2 className="text-emerald-600" /> : <XCircle className="text-rose-600" />}
            <div className="min-w-0 flex-1"><Plate no={l.stnkNoPolisi} /><div className="mt-1 truncate text-[13px] text-slate-500">{l.namaType} · {l.unitMekaar}</div></div>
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
              <div className="flex items-center justify-between"><b className="font-semibold">{s.nomorSPK}</b><SPKStatusBadge status={s.statusSPK} /></div>
              <div className="mb-3 mt-1 text-[13px] text-slate-500">Berlaku s/d {formatLocalDateID(s.masaBerlaku)} · {us.length} unit di cabang Anda</div>
              <ProgressBar value={pct(done, us.length)} />
              <div className="mt-1.5 text-[13px] text-slate-600">{done} dari {us.length} tertangani</div>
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
    <div onClick={onClick} className="card cursor-pointer p-4 active:bg-slate-50">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1"><Plate no={u.stnkNoPolisi} size="md" /><CopyButton text={u.stnkNoPolisi} /></div>
          <div className="mt-1 flex items-center gap-1 font-mono text-[13px] text-slate-500">{u.noMesin || '-'}<CopyButton text={u.noMesin} /></div>
        </div>
        <StatusBadge status={u.status} />
      </div>
      <div className="mt-1 text-sm text-slate-600">{u.namaType} {u.tahunPembuatan && `(${u.tahunPembuatan})`} · {u.unitMekaar || '-'}</div>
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
      <Header title={spkTitle(spk?.nomorSPK)} back={back} sub={`${all.length} unit`} />
      <div className="sticky top-14 z-10 space-y-3 border-b border-slate-200 bg-white p-3">
        <div className="relative"><Search size={16} className="absolute left-3 top-3.5 text-slate-400" /><input className="input h-11 pl-9" placeholder="Cari nopol / mesin / mekaar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="flex gap-1.5 overflow-x-auto text-[13px] font-medium">
          {([['all', `Semua (${all.length})`], ['BELUM SERVIS', `Belum (${c('BELUM SERVIS')})`], ['SUDAH SERVIS', `Sudah (${c('SUDAH SERVIS')})`], ['TIDAK DAPAT DISERVIS', `Gagal (${c('TIDAK DAPAT DISERVIS')})`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setF(k)} className={cls('h-9 whitespace-nowrap rounded-lg px-2.5', f === k ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700')}>{l}</button>
          ))}
        </div>
      </div>
      <div className="space-y-2 p-3">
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
      <Header title="Scan Plat Nomor" sub="Foto plat, atau ketik nomornya" />
      <div className="space-y-3 p-4">
        <div className="card overflow-hidden">
          {preview ? <img src={preview} className="max-h-64 w-full object-contain bg-black" /> :
            <div className="flex h-40 items-center justify-center bg-slate-100 text-slate-400"><Camera size={40} /></div>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-primary h-12" disabled={busy} onClick={() => camRef.current?.click()}>{busy ? <Loader2 className="animate-spin" size={18} /> : <Camera size={18} />}Ambil Foto</button>
          <button className="btn-secondary h-12" disabled={busy} onClick={() => fileRef.current?.click()}><ImageUp size={18} />Unggah Foto</button>
        </div>
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
        {info && <div className="rounded-xl bg-slate-800 px-3 py-2.5 text-sm text-white">{info}</div>}
        <Field label="No. Polisi">
          <input className="input text-center text-xl font-semibold tracking-widest uppercase" placeholder="B 1234 ABC" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} />
        </Field>
        {key.length >= 3 && <div className="text-xs font-semibold text-slate-500">{results.length} unit cocok di cabang Anda</div>}
        <div className="space-y-2">{results.map((u) => <UnitCard key={u.id} u={u} onClick={() => go({ name: 'detail', unitId: u.id })} />)}</div>
        {key.length >= 3 && !results.length && (
          <div className="card p-4 text-center">
            <p className="text-sm text-slate-600">Plat <b>{plate}</b> tidak ditemukan di SPK cabang Anda.</p>
            <button className="btn-primary mt-3 h-12 w-full" onClick={() => go({ name: 'register', plate })}><BadgePlus size={18} />Daftarkan sebagai Motor Baru</button>
          </div>
        )}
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
      <Header title="Detail Unit" back={back} sub={spkTitle(u.nomorSPK)} />
      <div className="space-y-3 p-4">
        <div className="card p-4">
          <div className="mb-3 flex items-center justify-between gap-2"><span className="flex items-center gap-1"><Plate no={u.stnkNoPolisi} size="lg" /><CopyButton text={u.stnkNoPolisi} /></span><StatusBadge status={u.status} /></div>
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
              <a href={`tel:${u.contactPerson}`} className="btn-secondary h-11"><Phone size={15} />Telepon</a>
              <a href={waLink(u.contactPerson, `Halo ${u.picMekaar || ''}, saya mekanik ${u.branchName || ''} untuk servis motor ${u.stnkNoPolisi}.`)} target="_blank" rel="noreferrer" className="btn-secondary h-11"><MessageCircle size={15} />WhatsApp</a>
            </div>
          )}
          <button className="btn-secondary mt-2 h-11 w-full" onClick={() => setMove(true)}><MoveRight size={15} />Pindah Kantor Unit Mekaar</button>
        </div>
        {locked ? <p className="rounded-lg bg-amber-50 p-3 text-center text-sm text-amber-800">SPK ini sudah {spk!.statusSPK}. Perubahan status hanya oleh Admin HO.</p> : (
          <div className="sticky bottom-0 -mx-4 -mb-4 grid grid-cols-[3fr_2fr] gap-2 border-t border-slate-200 bg-white p-3 pb-6">
            <button className="btn-success h-12" onClick={() => go({ name: 'servis', unitId })}><Wrench size={18} />Proses Servis</button>
            <button className="btn-secondary h-12 text-rose-700" onClick={() => go({ name: 'kendala', unitId })}><AlertTriangle size={18} />Lapor Kendala</button>
          </div>
        )}
      </div>
      {move && <MoveUnitModal unit={u} onClose={() => setMove(false)} />}
    </div>
  );
}

function MechanicConfirmServis({ unitId, back, done }: { unitId: string; back: () => void; done: () => void }) {
  const { data, run } = useApp();
  const items = useChecklist();
  const u = data.units.find((x) => x.id === unitId)!;
  const [checklist, setChecklist] = useState<string[]>(u?.checklist || []);
  const missing = missingRequired(items, checklist);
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
          <b className="mb-2 block text-sm">Checklist Pengerjaan</b>
          <ChecklistPicker large items={items} value={checklist} onChange={setChecklist} />
        </div>
        <Field label="Tanggal Servis"><input type="date" className="input" value={tgl} max={todayYMD()} onChange={(e) => setTgl(e.target.value)} /></Field>
        <Field label="Catatan Mekanik"><textarea className="input" rows={3} value={ket} onChange={(e) => setKet(e.target.value)} placeholder="Opsional" /></Field>
        {missing.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Centang dulu item wajib: <b>{missing.join(', ')}</b></p>}
        <button className="btn-success h-12 w-full" disabled={busy || missing.length > 0} onClick={submit}>{busy ? 'Menyimpan…' : 'Simpan, sudah servis'}</button>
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
            <label key={k} className={cls('flex min-h-12 items-center gap-3 px-4 py-2 text-sm', alasan === k && 'bg-rose-50 font-semibold text-rose-700')}>
              <input type="radio" name="kendala" className="h-4 w-4" checked={alasan === k} onChange={() => setAlasan(k)} />{k}
            </label>
          ))}
        </div>
        <Field label="Tanggal Kunjungan"><input type="date" className="input" value={tgl} max={todayYMD()} onChange={(e) => setTgl(e.target.value)} /></Field>
        <Field label="Keterangan tambahan"><textarea className="input" rows={3} value={ket} onChange={(e) => setKet(e.target.value)} /></Field>
        <button className="btn-danger h-12 w-full" disabled={!alasan || busy} onClick={submit}>{busy ? 'Menyimpan…' : 'Kirim laporan kendala'}</button>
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
      <h2 className="mt-3 text-xl font-semibold">{ok ? 'Servis Berhasil Dicatat' : 'Laporan Kendala Terkirim'}</h2>
      {u && (
        <div className="card mt-4 w-full p-4 text-left text-sm">
          <div className="mb-2"><Plate no={u.stnkNoPolisi} size="md" /></div>
          <div className="text-slate-500">{u.namaType} · {u.unitMekaar}</div>
          <div className="mt-2"><StatusBadge status={u.status} /></div>
          {ok ? <div className="mt-2">Tgl Servis: <b>{formatLocalDateID(getUnitPerformedServiceDate(u))}</b></div>
            : <div className="mt-2">Tgl Kunjungan: <b>{formatLocalDateID(u.tanggalKunjungan)}</b><br />Kendala: <b>{u.alasanKendala}</b></div>}
        </div>
      )}
      <div className="mt-6 grid w-full grid-cols-2 gap-2">
        <button className="btn-secondary h-12" onClick={home}>Beranda</button>
        <button className="btn-primary h-12" onClick={scan}><ScanLine size={16} />Scan Berikutnya</button>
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
          <div className="flex shrink-0 rounded-xl bg-slate-200 p-1 text-sm font-medium">
            <button onClick={() => setScope('me')} className={cls('rounded-md px-3', scope === 'me' ? 'bg-white text-slate-900' : 'text-slate-600')}>Saya</button>
            <button onClick={() => setScope('all')} className={cls('rounded-md px-3', scope === 'all' ? 'bg-white text-slate-900' : 'text-slate-600')}>Semua</button>
          </div>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="text-xs font-semibold text-slate-500">{logs.length} aktivitas</div>
        {logs.map((l) => (
          <div key={l.id} className="card flex items-center gap-3 p-3">
            {l.action === 'SERVICE_COMPLETED' ? <CheckCircle2 className="shrink-0 text-emerald-600" /> : l.action === 'SERVICE_FAILED' ? <XCircle className="shrink-0 text-rose-600" /> : <ChevronRight className="shrink-0 text-slate-400" />}
            <div className="min-w-0 flex-1">
              <Plate no={l.stnkNoPolisi} /> <span className="ml-1 text-[13px] text-slate-600">{l.namaType}</span>
              <div className="mt-1 truncate text-[13px] text-slate-500">{l.unitMekaar} · {l.updatedByName}</div>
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
          <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-slate-200 text-2xl font-semibold text-slate-700">{user!.displayName[0]?.toUpperCase()}</div>
          <div className="text-lg font-semibold">{user!.displayName}</div>
          <div className="text-sm text-slate-500">{user!.email}</div>
          <div className="mt-1 text-sm">Mekanik · <b>{user!.branchName || '-'}</b></div>
        </div>
        <button className="btn-secondary h-12 w-full" onClick={() => setEdit(true)}><UserIcon size={16} />Ubah Profil & Password</button>
        {wa && <a className="btn-secondary h-12 w-full" href={waLink(wa, `Halo Admin HO, saya ${user!.displayName} (${user!.branchName || ''}) butuh bantuan.`)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Bantuan Admin HO (WhatsApp)</a>}
        <InstallAppButton />
        <button className="btn-ghost h-12 w-full text-rose-700" onClick={logout}><LogOut size={16} />Keluar</button>
      </div>
      {edit && <ProfileModal onClose={() => setEdit(false)} />}
    </div>
  );
}

/** Pengajuan motor baru milik mekanik ini (status verifikasi admin). */
function MyRequests({ go }: { go: (s: Screen) => void }) {
  const { data, user } = useApp();
  const mine = data.unitRequests.filter((r) => r.requestedBy === user!.uid).slice(0, 5);
  if (!mine.length) return null;
  const style = { PENDING: 'bg-amber-100 text-amber-700', APPROVED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-rose-100 text-rose-700' };
  const label = { PENDING: 'Menunggu', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };
  return (
    <div className="card p-4">
      <b className="text-sm">Motor baru yang Anda daftarkan</b>
      <div className="mt-2 divide-y divide-slate-100">
        {mine.map((r) => (
          <button key={r.id} disabled={r.requestStatus === 'REJECTED'} onClick={() => r.unitId && go({ name: 'detail', unitId: r.unitId })} className="flex w-full items-center gap-3 py-2 text-left">
            <Clock3 size={16} className="shrink-0 text-slate-400" />
            <div className="min-w-0 flex-1"><Plate no={r.stnkNoPolisi} /><div className="mt-1 truncate text-[13px] text-slate-500">{r.unitMekaar} · {r.requestStatus === 'REJECTED' ? r.reviewNotes : r.reason}</div></div>
            <span className={cls('chip', style[r.requestStatus])}>{label[r.requestStatus]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Foto opsional (kamera / galeri), dikompres di HP agar hemat kuota. */
function PhotoField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <span className="label">{label} <span className="font-normal text-slate-400">(opsional)</span></span>
      {value ? (
        <div className="relative overflow-hidden rounded-xl border border-slate-200">
          <img src={value} className="max-h-48 w-full bg-slate-100 object-contain" />
          <button type="button" onClick={() => onChange('')} className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white"><X size={16} /></button>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => ref.current?.click()}
          className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-white text-sm text-slate-500 active:bg-slate-50">
          {busy ? <Loader2 className="animate-spin" /> : <Camera size={22} />}Ambil / pilih foto
        </button>
      )}
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        setBusy(true);
        try { onChange(await compressImage(f, 1280, 0.72)); } finally { setBusy(false); }
      }} />
    </div>
  );
}

function MechanicRegisterUnit({ plate, back, done }: { plate?: string; back: () => void; done: (unitId: string) => void }) {
  const { data, user, refresh, toast } = useApp();
  const [f, setF] = useState({ stnkNoPolisi: plate || '', noMesin: '', unitMekaarId: '', reason: '', notes: '', photoMotor: '', photoBeritaAcara: '' });
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  // Kantor Mekaar yang sering muncul di cabang mekanik ditampilkan lebih dulu
  const mekaarList = useMemo(() => {
    const freq = new Map<string, number>();
    data.units.forEach((u) => u.unitMekaarId && freq.set(u.unitMekaarId, (freq.get(u.unitMekaarId) || 0) + 1));
    const active = data.unitMekaar.filter((m) => m.isActive);
    // Dengan kata kunci: urut berdasarkan kecocokan fuzzy; tanpa kata kunci: yang paling sering di cabang dulu
    if (q.trim()) return searchMekaar(active, q, 40).map((h) => h.m);
    return active.sort((a, b) => (freq.get(b.id) || 0) - (freq.get(a.id) || 0) || a.unitMekaarName.localeCompare(b.unitMekaarName)).slice(0, 40);
  }, [data.unitMekaar, data.units, q]);
  const chosen = data.unitMekaar.find((m) => m.id === f.unitMekaarId);
  const valid = plateKey(f.stnkNoPolisi).length >= 3 && f.noMesin.trim() && f.unitMekaarId && f.reason;

  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api<{ unitId: string; nomorSPK: string }>('/unit-requests', { body: f });
      await refresh();
      toast(`Motor ${f.stnkNoPolisi.toUpperCase()} terdaftar di SPK ${r.nomorSPK}. Silakan lanjut proses servis.`);
      done(r.unitId);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div>
      <Header title="Daftarkan Motor Baru" back={back} sub={`Masuk ke SPK aktif ${user!.branchName || 'cabang Anda'}`} />
      <div className="space-y-4 p-4">
        <div className="rounded-xl bg-sky-50 p-3 text-xs text-sky-800">Gunakan bila plat nomor tidak ada di daftar SPK. Motor langsung bisa diservis, lalu diverifikasi Admin.</div>
        <div className="card space-y-3 p-4">
          <Field label="No. Polisi *"><input className="input h-12 text-center text-xl font-semibold uppercase tracking-widest" value={f.stnkNoPolisi} onChange={(e) => set('stnkNoPolisi', e.target.value.toUpperCase())} placeholder="B 1234 ABC" /></Field>
          <Field label="No. Mesin (Nosin) *"><input className="input font-mono uppercase" value={f.noMesin} onChange={(e) => set('noMesin', e.target.value.toUpperCase())} placeholder="JM31E1234567" /></Field>
        </div>
        <div className="card p-4">
          <span className="label">Kantor Unit Mekaar *</span>
          {chosen ? (
            <div className="flex items-center justify-between rounded-xl border border-emerald-300 bg-emerald-50 p-3">
              <div><b>{chosen.unitMekaarName}</b><div className="text-xs text-slate-500">{chosen.cabangPNM || '-'}</div></div>
              <button className="text-xs font-bold text-brand-700" onClick={() => set('unitMekaarId', '')}>Ganti</button>
            </div>
          ) : (
            <>
              <div className="relative"><Search size={16} className="absolute left-2.5 top-3 text-slate-400" /><input className="input pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ketik nama kantor, Cabang PNM, area…" /></div>
              <div className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {mekaarList.map((m) => (
                  <button key={m.id} onClick={() => set('unitMekaarId', m.id)} className="block w-full px-3 py-2.5 text-left text-sm active:bg-slate-50">
                    <b><Highlight text={m.unitMekaarName} q={q} /></b>
                    <div className="text-xs text-slate-400"><Highlight text={[m.cabangPNM, m.area].filter(Boolean).join(' · ') || '-'} q={q} /></div>
                  </button>
                ))}
                {!mekaarList.length && <p className="p-3 text-sm text-slate-400">Tidak ditemukan. Hubungi Admin untuk menambah kantor Mekaar.</p>}
              </div>
            </>
          )}
        </div>
        <div className="card divide-y divide-slate-100">
          <div className="px-4 pt-3"><span className="label">Alasan penambahan unit *</span></div>
          {ADD_UNIT_REASONS.map((r) => (
            <label key={r} className={cls('flex items-center gap-3 px-4 py-3 text-sm', f.reason === r && 'bg-brand-50 font-semibold text-brand-800')}>
              <input type="radio" name="reason" className="h-4 w-4 accent-brand-700" checked={f.reason === r} onChange={() => set('reason', r)} />{r}
            </label>
          ))}
        </div>
        <Field label="Catatan"><textarea className="input h-20 py-2" value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Opsional, mis. unit pindahan dari kantor X" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <PhotoField label="Foto motor" value={f.photoMotor} onChange={(v) => set('photoMotor', v)} />
          <PhotoField label="Berita acara" value={f.photoBeritaAcara} onChange={(v) => set('photoBeritaAcara', v)} />
        </div>
        {err && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{err}</div>}
        <button className="btn-primary h-12 w-full" disabled={!valid || busy} onClick={submit}>{busy ? <Loader2 className="animate-spin" size={18} /> : <BadgePlus size={18} />}Daftarkan & Lanjut Servis</button>
      </div>
    </div>
  );
}
