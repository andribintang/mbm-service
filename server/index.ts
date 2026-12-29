import './env';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import compression from 'compression';
import helmet from 'helmet';
import coreRoutes from './routes/core';
import masterRoutes from './routes/master';
import opsRoutes from './routes/operations';
import scanRoutes from './routes/scan';
import maintenanceRoutes from './routes/maintenance';

const PORT = Number(process.env.PORT || 3010);
const isProd = process.env.NODE_ENV === 'production';

async function main() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(compression());
  app.use(express.json({ limit: '25mb' })); // foto scan plat (maks ~15MB) & impor Excel besar

  app.use('/api', scanRoutes);
  app.use('/api', coreRoutes);
  app.use('/api', masterRoutes);
  app.use('/api', opsRoutes);
  app.use('/api', maintenanceRoutes);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

  if (isProd) {
    const candidates = [path.resolve(process.cwd(), 'dist/client'), path.resolve(__dirname, 'client')];
    const clientDir = candidates.find((p) => fs.existsSync(path.join(p, 'index.html')))!;
    // Nama file build memuat hash isi: aman disimpan selamanya. File yang sudah tidak ada harus 404,
    // bukan index.html, agar browser/service worker tidak menyimpan HTML sebagai JavaScript.
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { maxAge: '1y', immutable: true, index: false }));
    app.use('/assets', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).type('txt').send('Not found');
    });
    app.use(express.static(clientDir, {
      maxAge: '7d',
      index: false,
      setHeaders: (res, file) => {
        // Service worker & manifest harus selalu dicek ulang agar update aplikasi terpasang di HP mekanik
        const base = path.basename(file);
        if (base === 'sw.js' || base === 'manifest.webmanifest' || base === 'android.json') res.setHeader('Cache-Control', 'no-cache');
        if (base === 'manifest.webmanifest') res.setHeader('Content-Type', 'application/manifest+json');
      },
    }));
    // Berkas unduhan (APK) yang tidak ada: jangan dibalas dengan halaman aplikasi
    app.use('/download', (_req, res) => res.status(404).json({ error: 'Berkas tidak ditemukan.' }));
    app.get(/.*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[error]', err);
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Ukuran data terlalu besar.' });
    res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
  });

  app.listen(PORT, '127.0.0.1', () => console.log(`MBM Service berjalan di http://127.0.0.1:${PORT} (${isProd ? 'production' : 'development'})`));
}

main();
