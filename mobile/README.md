# Aplikasi Android MBM Service

Aplikasi Android untuk mekanik (Capacitor). Tampilan diambil dari `https://mbm.portalservis.web.id`,
jadi perubahan web langsung sampai ke HP mekanik **tanpa** instal ulang. APK hanya perlu dirilis ulang
bila isi folder `mobile/` berubah (ikon, izin, perilaku native).

- Unduh: `https://mbm.portalservis.web.id/install`
- `android/app/src/main/java/.../MainActivity.java`: tombol Kembali, bilah sistem, unduhan, pembersihan foto
- `www/offline.html`: layar saat server tidak terjangkau

## Rilis versi baru

1. Naikkan `version` dan `versionCode` di `mobile/package.json`.
2. `cd mobile && npm run build:apk` (Node 22+, JDK 21, Android SDK platform 36 di `ANDROID_HOME`).
3. Commit `public/download/`, lalu merge ke `main`. Aplikasi lama menampilkan tombol **Perbarui**.

## Kunci tanda tangan

Semua versi harus ditandatangani kunci yang sama. Bila kunci hilang, mekanik harus mencopot aplikasi lalu
memasang ulang. Repo ini publik: **jangan pernah** meng-commit kunci. Letakkan `android/keystore.properties`
(sudah di-gitignore) atau tunjuk lewat `MBM_KEYSTORE_PROPERTIES`:

```
storeFile=mbm-release.jks
storePassword=...
keyAlias=mbm
keyPassword=...
```

`storeFile` relatif terhadap lokasi berkas properties.
