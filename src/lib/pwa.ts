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

/** Browser dalam aplikasi (WhatsApp, Facebook, Instagram, dll.) tidak bisa menginstal aplikasi. */
export const isInAppBrowser = () => /FBAN|FBAV|Instagram|Line\/|WhatsApp|; wv\)|MicroMessenger|TikTok/i.test(navigator.userAgent || '');

export function usePWAInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  return {
    canPrompt: !!deferred,
    installed: installed || isStandalone(),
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
