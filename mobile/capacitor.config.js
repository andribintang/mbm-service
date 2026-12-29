const { versionCode } = require('./package.json');


/** @type {import('@capacitor/cli').CapacitorConfig} */
module.exports = {
  appId: 'id.web.portalservis.mbm',
  appName: 'MBM Service',
  webDir: 'www',
  // Dibaca web (src/lib/pwa.ts) untuk mengenali aplikasi & menawarkan pembaruan APK
  appendUserAgent: `MBMServiceApp/${versionCode}`,
  backgroundColor: '#0b1220',
  server: {
    // Tampilan selalu diambil dari server, jadi perubahan web langsung sampai tanpa instal ulang
    url: 'https://mbm.portalservis.web.id',
    errorPath: 'offline.html',
  },
  plugins: {
    // Bilah status & navigasi diatur sendiri di MainActivity
    SystemBars: { insetsHandling: 'disable', style: 'DARK' },
  },
};
