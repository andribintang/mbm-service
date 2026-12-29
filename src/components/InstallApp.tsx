import { useState } from 'react';
import { CheckCircle2, Chrome, Copy, Download, EllipsisVertical, Share, SquarePlus, Smartphone, X } from 'lucide-react';
import { Modal } from './ui';
import { nativeAppVersion, useAndroidRelease, usePWAInstall, type AndroidRelease } from '../lib/pwa';
import { useApp } from '../lib/store';
import { cls } from '../lib/utils';

const DISMISS_KEY = 'mbm_install_dismissed_until';
const APP_URL = () => `${window.location.origin}/`;

/** Langkah manual bila browser tidak menyediakan tombol instal otomatis (iPhone, browser dalam WhatsApp, dll). */
export function InstallGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { platform, inApp } = usePWAInstall();
  const { toast } = useApp();
  const copy = async () => {
    try { await navigator.clipboard.writeText(APP_URL()); toast('Link disalin. Tempel di Chrome / Safari.'); } catch { toast(APP_URL()); }
  };
  const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white">{n}</span><div className="pt-0.5">{children}</div></li>
  );
  return (
    <Modal open={open} onClose={onClose} title="Cara Instal Aplikasi" size="sm">
      {inApp && (
        <div className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          Halaman ini dibuka dari dalam WhatsApp/aplikasi lain, sehingga tidak bisa diinstal. Salin link lalu buka di <b>{platform === 'ios' ? 'Safari' : 'Chrome'}</b>.
          <button className="btn-secondary mt-2 w-full" onClick={copy}><Copy size={14} />Salin Link Aplikasi</button>
        </div>
      )}
      {platform === 'ios' ? (
        <ol className="space-y-3 text-sm text-slate-700">
          <Step n={1}>Buka <b>{APP_URL().replace(/^https?:\/\//, '')}</b> di <b>Safari</b>.</Step>
          <Step n={2}>Ketuk tombol <b>Bagikan</b> <Share size={15} className="inline -mt-1 text-sky-600" /> di bawah layar.</Step>
          <Step n={3}>Gulir lalu pilih <b>Tambah ke Layar Utama</b> <SquarePlus size={15} className="inline -mt-1" />.</Step>
          <Step n={4}>Ketuk <b>Tambah</b>. Ikon <b>MBM Service</b> muncul di layar utama HP.</Step>
        </ol>
      ) : (
        <ol className="space-y-3 text-sm text-slate-700">
          <Step n={1}>Buka <b>{APP_URL().replace(/^https?:\/\//, '')}</b> di <b>Google Chrome</b> <Chrome size={15} className="inline -mt-1" />.</Step>
          <Step n={2}>Ketuk menu <b>titik tiga</b> <EllipsisVertical size={15} className="inline -mt-1" /> di kanan atas.</Step>
          <Step n={3}>Pilih <b>Instal aplikasi</b> (atau <b>Tambahkan ke layar utama</b>).</Step>
          <Step n={4}>Ketuk <b>Instal</b>. Ikon <b>MBM Service</b> muncul di layar utama HP.</Step>
        </ol>
      )}
      <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Setelah terinstal, aplikasi terbuka layar penuh tanpa bilah browser, login tetap tersimpan, dan kamera untuk Scan Plat tetap berfungsi. Update aplikasi masuk otomatis.</p>
    </Modal>
  );
}

/** Android: unduh APK lalu tampilkan langkah pemasangannya. */
function ApkGuideModal({ release, open, onClose }: { release: AndroidRelease; open: boolean; onClose: () => void }) {
  const { inApp } = usePWAInstall();
  const { toast } = useApp();
  const link = `${window.location.origin}/install`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link disalin. Tempel di Chrome.'); } catch { toast(link); }
  };
  const steps = [
    <>Tunggu unduhan selesai, lalu ketuk <b>Buka</b> pada notifikasi unduhan (atau buka folder <b>Download</b>).</>,
    <>Bila muncul pesan keamanan, ketuk <b>Setelan</b> lalu aktifkan <b>Izinkan dari sumber ini</b>. Cukup sekali.</>,
    <>Ketuk <b>Instal</b>, lalu <b>Buka</b>. Masuk dengan akun mekanik Anda.</>,
  ];
  return (
    <Modal open={open} onClose={onClose} title="Pasang Aplikasi Android" size="sm">
      {inApp && (
        <div className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          Bila unduhan tidak mulai, salin link ini lalu buka di <b>Chrome</b>.
          <button className="btn-secondary mt-2 w-full" onClick={copy}><Copy size={14} />Salin Link</button>
        </div>
      )}
      <ol className="space-y-3 text-left text-sm text-slate-700">
        {steps.map((t, i) => (
          <li key={i} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-bold text-white">{i + 1}</span><div className="pt-0.5">{t}</div></li>
        ))}
      </ol>
      <a href={release.url} className="btn-secondary mt-4 w-full"><Download size={14} />Unduh ulang</a>
    </Modal>
  );
}

/** Hook kecil: klik instal → APK (Android), prompt asli PWA bila ada, selain itu tampilkan panduan. */
function useInstallAction() {
  const pwa = usePWAInstall();
  const { toast } = useApp();
  const release = useAndroidRelease();
  const [guide, setGuide] = useState(false);
  const run = async () => {
    if (release) {
      window.location.href = release.url; // berkas unduhan: halaman tetap terbuka
      setGuide(true);
      return;
    }
    if (pwa.canPrompt) {
      const r = await pwa.install();
      if (r === 'accepted') toast('Aplikasi MBM Service sedang diinstal di HP Anda.');
      return;
    }
    setGuide(true);
  };
  const close = () => setGuide(false);
  return { pwa, release, run, modal: release ? <ApkGuideModal release={release} open={guide} onClose={close} /> : <InstallGuideModal open={guide} onClose={close} /> };
}

/** Di dalam aplikasi Android: versi terpasang, atau tombol pembaruan bila ada APK lebih baru. */
function NativeAppInfo({ className, dark }: { className?: string; dark?: boolean }) {
  const release = useAndroidRelease();
  if (release && release.versionCode > nativeAppVersion()!) {
    return <a href={release.url} className={cls('btn-primary w-full py-3', className)}><Download size={16} />Perbarui Aplikasi ke Versi {release.versionName}</a>;
  }
  return <div className={cls('flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold', dark ? 'bg-white/5 text-emerald-300' : 'bg-emerald-50 text-emerald-700', className)}><CheckCircle2 size={16} />Aplikasi Android terpasang</div>;
}

/** Tombol penuh (halaman Profil mekanik, halaman login HP, halaman /install). */
export function InstallAppButton({ className, dark, secondary }: { className?: string; dark?: boolean; secondary?: boolean }) {
  const { pwa, release, run, modal } = useInstallAction();
  if (nativeAppVersion() !== null) return <NativeAppInfo dark={dark} className={className} />;
  if (pwa.installed) {
    return <div className={cls('flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold', dark ? 'bg-white/5 text-emerald-300' : 'bg-emerald-50 text-emerald-700', className)}><CheckCircle2 size={16} />Aplikasi sudah terinstal</div>;
  }
  return (
    <>
      <button onClick={run} className={cls(secondary ? 'btn-secondary' : 'btn-primary', 'w-full py-3', className)}><Download size={16} />{release ? 'Unduh Aplikasi Android' : 'Install Aplikasi di HP'}</button>
      {release && <p className={cls('mt-1.5 text-center text-xs', dark ? 'text-slate-400' : 'text-slate-500')}>Versi {release.versionName} · {release.sizeMB} MB · Android 7 ke atas</p>}
      {modal}
    </>
  );
}

/** Kartu ajakan di Beranda mekanik; bisa ditutup (muncul lagi 7 hari kemudian). */
export function InstallAppBanner() {
  const { pwa, release, run, modal } = useInstallAction();
  const [hidden, setHidden] = useState(() => {
    try { return Number(localStorage.getItem(DISMISS_KEY) || 0) > Date.now(); } catch { return false; }
  });
  const native = nativeAppVersion();
  if (native !== null) {
    // Pembaruan tidak bisa ditutup agar semua mekanik memakai versi yang sama
    if (!release || release.versionCode <= native) return null;
    return (
      <div className="card flex items-center gap-3 border-amber-200 bg-amber-50 p-4">
        <Download className="shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1"><div className="font-bold text-slate-900">Versi baru tersedia</div><div className="text-xs text-slate-600">Versi {release.versionName} · {release.sizeMB} MB. Login tetap tersimpan.</div></div>
        <a href={release.url} className="btn-primary h-9 px-4 text-xs">Perbarui</a>
      </div>
    );
  }
  if (pwa.installed || hidden || pwa.platform === 'desktop') return null;
  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 864e5)); } catch { /* ignore */ }
    setHidden(true);
  };
  return (
    <div className="card relative flex items-center gap-3 border-brand-200 bg-gradient-to-r from-brand-50 to-white p-4">
      <img src="/icons/icon-192.png" alt="" className="h-12 w-12 shrink-0 rounded-xl shadow" />
      <div className="min-w-0 flex-1 pr-5">
        <div className="font-bold text-slate-900">Pasang aplikasi di HP</div>
        <div className="text-xs text-slate-500">Buka langsung dari layar utama, layar penuh seperti aplikasi biasa.</div>
        <button onClick={run} className="btn-primary mt-2 h-9 px-4 text-xs"><Smartphone size={14} />Install Sekarang</button>
      </div>
      <button onClick={dismiss} aria-label="Tutup" className="absolute right-2 top-2 rounded-full p-1 text-slate-400 hover:bg-slate-100"><X size={16} /></button>
      {modal}
    </div>
  );
}

/** Halaman publik /install: link yang dibagikan admin ke mekanik lewat WhatsApp. */
export default function InstallPage({ onLogin }: { onLogin: () => void }) {
  const { data } = useApp();
  const s = data?.settings;
  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-ink-900 p-5">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-brand-700/40 blur-3xl" />
      <div className="relative w-full max-w-sm text-center text-white">
        <img src="/icons/icon-512.png" alt="MBM Service" className="mx-auto mb-4 h-24 w-24 rounded-3xl shadow-2xl shadow-brand-900/50" />
        <h1 className="text-2xl font-extrabold">{s?.shortName || 'MBM Service'}</h1>
        <p className="mb-6 text-sm text-slate-400">{s?.companyName || 'PT Bintang Motor'} · Aplikasi Mekanik</p>
        <ul className="mb-6 space-y-2 text-left text-sm text-slate-300">
          {['Scan plat nomor pakai kamera HP', 'Isi checklist & foto servis di lokasi', 'Terbuka layar penuh dari ikon di layar utama'].map((t) => (
            <li key={t} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 ring-1 ring-white/10"><CheckCircle2 size={16} className="shrink-0 text-emerald-400" />{t}</li>
          ))}
        </ul>
        <InstallAppButton dark />
        <button onClick={onLogin} className="mt-3 w-full rounded-xl bg-white/5 py-3 text-sm font-semibold text-slate-300 ring-1 ring-white/10 hover:bg-white/10">Lanjut di browser / Masuk</button>
      </div>
    </div>
  );
}
