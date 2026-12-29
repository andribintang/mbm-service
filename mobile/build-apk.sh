#!/usr/bin/env bash
# Bangun APK bertanda tangan lalu taruh di public/download/ (ikut ter-deploy ke halaman /install).
# Butuh: Node 22+, JDK 21, Android SDK (ANDROID_HOME), dan keystore.properties. Lihat README.md.
set -euo pipefail
cd "$(dirname "$0")"
OUT=../public/download
PROPS=${MBM_KEYSTORE_PROPERTIES:-android/keystore.properties}
[ -f "$PROPS" ] || { echo "✖ $PROPS tidak ada: APK wajib ditandatangani dengan kunci resmi."; exit 1; }
MBM_KEYSTORE_PROPERTIES=$(realpath "$PROPS"); export MBM_KEYSTORE_PROPERTIES

VERSION=$(node -p "require('./package.json').version")
CODE=$(node -p "require('./package.json').versionCode")
if [ -f "$OUT/android.json" ] && [ "$(node -p "require('$OUT/android.json').versionCode")" -ge "$CODE" ]; then
  echo "✖ versionCode $CODE sudah pernah dirilis. Naikkan version & versionCode di mobile/package.json."; exit 1
fi

npm ci
npx cap sync android
(cd android && ./gradlew --no-daemon clean assembleRelease)

APK=android/app/build/outputs/apk/release/app-release.apk
[ -f "$APK" ] || { echo "✖ APK bertanda tangan tidak terbentuk."; exit 1; }
mkdir -p "$OUT"; rm -f "$OUT"/*.apk
NAME="mbm-service-$VERSION.apk"
cp "$APK" "$OUT/$NAME"
node -e "
const s = require('fs').statSync('$OUT/$NAME').size;
require('fs').writeFileSync('$OUT/android.json', JSON.stringify({ versionCode: $CODE, versionName: '$VERSION', url: '/download/$NAME', sizeMB: Math.round(s / 1048576 * 10) / 10 }, null, 2) + '\n');"
echo "✔ $OUT/$NAME"
