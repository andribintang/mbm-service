// Konfigurasi PM2 untuk MBM Service (port 3010; port 3000 dipakai gpdistro.com)
module.exports = {
  apps: [
    {
      name: 'mbm-service',
      script: 'dist/server.cjs',
      cwd: '/var/www/mbm-service',
      instances: 1,
      exec_mode: 'fork',
      // Batas heap di bawah max_memory_restart: Node membersihkan memori lebih awal, bukan di-restart PM2
      env: { NODE_ENV: 'production', PORT: 3010, NODE_OPTIONS: '--max-old-space-size=320' },
      max_memory_restart: '512M',
      time: true,
    },
  ],
};
