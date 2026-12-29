// PWA: daftarkan service worker & tangkap event "beforeinstallprompt" sedini mungkin
// (event ini hanya muncul sekali, sering sebelum React selesai dirender).
import { useEffect, useState } from 'react';

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: BIPEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export function initPWA() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BIPEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* tidak fatal: aplikasi tetap jalan di browser */ });
    });
  }
}

export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);

export type Platform = 'ios' | 'android' | 'desktop';
export function detectPlatform(): Platform {
  const ua = navigator.userAgent || '';
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/i.test(ua) || iPadOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** Kode versi aplikasi Android (folder mobile/) yang sedang membuka halaman ini; null bila dibuka di browser. */
export const nativeAppVersion = (): number | null => {
  const m = /MBMServiceApp\/(\d+)/.exec(navigator.userAgent || '');
  return m ? Number(m[1]) : null;
};

export type AndroidRelease = { versionCode: number; versionName: string; url: string; sizeMB: number };
let releaseReq: Promise<AndroidRelease | null> | null = null;

/** APK terbaru yang tersedia di server (dibuat oleh mobile/build-apk.sh); null bila belum ada. */
export function useAndroidRelease() {
  const [rel, setRel] = useState<AndroidRelease | null>(null);
  useEffect(() => {
    if (detectPlatform() !== 'android') return;
    let on = true;
    releaseReq ??= fetch('/download/android.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    releaseReq.then((r) => {
      if (!r) releaseReq = null; // gagal / belum ada: coba lagi saat halaman dibuka berikutnya
      if (on) setRel(r);
    });
    return () => { on = false; };
  }, []);
  return rel;
}

/** Browser dalam aplikasi (WhatsApp, Facebook, Instagram, dll.) tidak bisa menginstal aplikasi. */
export const isInAppBrowser = () => nativeAppVersion() === null && /FBAN|FBAV|Instagram|Line\/|WhatsApp|; wv\)|MicroMessenger|TikTok/i.test(navigator.userAgent || '');

export function usePWAInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  return {
    canPrompt: !!deferred,
    installed: installed || isStandalone() || nativeAppVersion() !== null,
    platform: detectPlatform(),
    inApp: isInAppBrowser(),
    async install(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
      if (!deferred) return 'unavailable';
      const ev = deferred;
      await ev.prompt();
      const { outcome } = await ev.userChoice;
      deferred = null;
      if (outcome === 'accepted') installed = true;
      emit();
      return outcome;
    },
  };
}
