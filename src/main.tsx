import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppProvider } from './lib/store';
import './index.css';
import { initPWA } from './lib/pwa';

initPWA();

// Setelah aplikasi di-update di server, file halaman versi lama sudah tidak ada: muat ulang sekali ke versi baru
window.addEventListener('vite:preloadError', (e) => {
  try {
    const last = Number(sessionStorage.getItem('mbm_reload') || 0);
    if (Date.now() - last < 30_000) return;
    sessionStorage.setItem('mbm_reload', String(Date.now()));
  } catch { return; }
  e.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
