import type { Unit } from '../types';

export const cls = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

/** Tanggal hari ini (zona lokal perangkat) format YYYY-MM-DD — tanpa geser UTC. */
export function todayYMD(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Tiga huruf awal nama bulan, Indonesia dan Inggris. */
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, ags: 8, agt: 8, aug: 8,
  sep: 9, okt: 10, oct: 10, nov: 11, nop: 11, des: 12, dec: 12,
};

/** Parse berbagai format tanggal (YYYY-MM-DD, DD/MM/YYYY, 24 Mar 2026, serial Excel, Date) ke YYYY-MM-DD. */
export function parseDateToYYYYMMDD(v: unknown): string {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v.getTime())) return todayYMD(v);
  if (typeof v === 'number') {
    // Serial tanggal Excel (1900 date system) -> YYYY-MM-DD, dihitung di UTC agar tidak bergeser
    if (!isFinite(v) || v < 1) return '';
    const d = new Date(Math.round((Math.floor(v) - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  // "24 Mar 1985", "24-Mei-26", "24 Agustus 2026": CSV tidak menyimpan tanggal sebagai angka
  m = s.match(/^(\d{1,2})[\s/.-]+([a-z]{3})[a-z]*[\s/.-]+(\d{4}|\d{2})(?!\d)/i);
  const mo = m && MONTHS[m[2].toLowerCase()];
  if (m && mo) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

/** YYYY-MM-DD -> DD/MM/YYYY */
export function formatDateDDMMYYYY(ymd?: string | null) {
  if (!ymd) return '';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd;
}

/** Tambah n bulan ke YYYY-MM-DD; tanggal dipotong ke akhir bulan (31 Jan + 1 bln = 28/29 Feb). */
export function addMonthsYMD(ymd: string | null | undefined, n: number) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const idx = Number(m[1]) * 12 + Number(m[2]) - 1 + n;
  const y = Math.floor(idx / 12), mo = (idx % 12) + 1;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${y}-${String(mo).padStart(2, '0')}-${String(Math.min(Number(m[3]), last)).padStart(2, '0')}`;
}

/** Pilihan masa berlaku SPK (bulan). */
export const MASA_BERLAKU_OPTIONS = [1, 2, 3, 4, 5, 6];
export const DEFAULT_MASA_BERLAKU = 3;

/** Jumlah bulan bila `end` tepat = `start` + n bulan (1–6), selain itu null. */
export function masaBerlakuBulan(start?: string | null, end?: string | null) {
  if (!start || !end) return null;
  return MASA_BERLAKU_OPTIONS.find((n) => addMonthsYMD(start, n) === end) ?? null;
}

/** Sisa hari sampai tanggal YYYY-MM-DD (negatif = sudah lewat). */
export function daysUntil(ymd?: string | null) {
  if (!ymd) return null;
  const [y, mo, d] = ymd.slice(0, 10).split('-').map(Number);
  const t = new Date();
  return Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000);
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
/** YYYY-MM-DD -> "1 Des 2026" (tanpa objek Date agar tidak bergeser timezone) */
export function formatLocalDateID(ymd?: string | null) {
  if (!ymd) return '-';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : ymd;
}

export function formatDateTime(iso?: string | null) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Tanggal lokal dari timestamp ISO (untuk metrik "hari ini"). */
export const isoToLocalYMD = (iso?: string | null) => (iso ? todayYMD(new Date(iso)) : '');

export function formatLicensePlate(s: string) {
  const p = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = p.match(/^([A-Z]{1,2})(\d{1,4})([A-Z]{0,3})$/);
  return m ? [m[1], m[2], m[3]].filter(Boolean).join(' ') : String(s || '').toUpperCase().trim();
}
export const plateKey = (s?: string | null) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Tanggal servis yang benar-benar dieksekusi (kosong untuk Gagal Servis). */
export const getUnitPerformedServiceDate = (u: Unit) => (u.status === 'SUDAH SERVIS' ? u.tglSvc || isoToLocalYMD(u.serviceCompletedAt) : '');

/** Daftar alasan data unit belum lengkap. */
export function getIncompleteReasons(u: Unit): string[] {
  const r: string[] = [];
  if (!u.noRangka) r.push('No Rangka kosong');
  if (!u.noMesin) r.push('No Mesin kosong');
  if (!u.cabangPNM) r.push('Cabang PNM kosong');
  if (!u.tahunPembuatan || u.tahunPembuatan === '0') r.push('Tahun Null');
  if (u.isOutsideSpk) r.push('Unit Luar SPK');
  if (u.isAdditional) r.push('Motor Tambahan');
  return r;
}

export const EXPORT_COLUMNS = [
  'NOPOL', 'NO RANGKA', 'NO MESIN', 'TIPE', 'TAHUN', 'BENGKEL CABANG', 'PIC BENGKEL', 'NO TLP PIC', 'CABANG PNM',
  'REGION', 'AREA', 'CABANG MEKAAR', 'NO SPK', 'STATUS SERVIS', 'last service', 'TGL SERVICE EXEC', 'TANGGAL KUNJUNGAN', 'KETERANGAN',
];

/** Format ekspor standar resmi 18 kolom. */
export function formatUnitExportRows(units: Unit[]) {
  return units.map((u) => {
    const gagal = u.status === 'TIDAK DAPAT DISERVIS';
    const ket = gagal ? [u.alasanKendala, u.keterangan].filter(Boolean).join(' - ') : u.keterangan || '';
    return {
      NOPOL: u.stnkNoPolisi,
      'NO RANGKA': u.noRangka,
      'NO MESIN': u.noMesin,
      TIPE: u.namaType || '',
      TAHUN: u.tahunPembuatan || '',
      'BENGKEL CABANG': u.branchName || u.bengkel || '',
      'PIC BENGKEL': u.picBengkel || '',
      'NO TLP PIC': u.noTelp || '',
      'CABANG PNM': u.cabangPNM || '',
      REGION: u.region || '',
      AREA: u.area || '',
      'CABANG MEKAAR': u.unitMekaar || '',
      'NO SPK': u.nomorSPK,
      'STATUS SERVIS': u.status,
      'last service': formatDateDDMMYYYY(u.tglLastService),
      'TGL SERVICE EXEC': gagal ? '' : formatDateDDMMYYYY(getUnitPerformedServiceDate(u)),
      'TANGGAL KUNJUNGAN': formatDateDDMMYYYY(u.tanggalKunjungan),
      KETERANGAN: ket,
    };
  });
}

/** Ekspor Excel/CSV. Library xlsx dimuat hanya saat dibutuhkan agar aplikasi ringan. */
export async function exportRows(rows: Record<string, unknown>[], filename: string, format: 'xlsx' | 'csv' = 'xlsx', header?: string[]) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(rows, header ? { header } : undefined);
  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    downloadBlob(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), `${filename}.csv`);
    return;
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export function exportUnits(units: Unit[], filename: string, format: 'xlsx' | 'csv' = 'xlsx') {
  return exportRows(formatUnitExportRows(units), filename, format, EXPORT_COLUMNS);
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

/** Kompres foto sebelum dikirim ke server (scan plat). */
/** Ukuran byte sebenarnya dari data URL base64 */
export const dataUrlBytes = (u: string) => Math.ceil(((u.length - u.indexOf(',') - 1) * 3) / 4);

export const MAX_IMAGE_BYTES = 100 * 1024;

/**
 * Kompres gambar ke JPEG maksimal `maxBytes` (default 100 KB).
 * Lebar dibatasi `maxW`, lalu kualitas diturunkan bertahap; bila masih terlalu besar,
 * dimensi diperkecil 15% per langkah sampai ukurannya masuk.
 */
export async function compressImage(file: File, maxW = 1600, quality = 0.85, maxBytes = MAX_IMAGE_BYTES): Promise<string> {
  const url = await readFileAsDataURL(file);
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = url;
  });
  if (!img) return url;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  let w = Math.min(img.width, maxW);
  let out = url;
  for (let step = 0; step < 12; step++) {
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round((img.height * w) / img.width));
    ctx.fillStyle = '#fff'; // latar putih untuk gambar transparan (PNG)
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    for (let q = quality; q >= 0.4; q -= 0.1) {
      out = c.toDataURL('image/jpeg', q);
      if (dataUrlBytes(out) <= maxBytes) return out;
    }
    w *= 0.85;
  }
  return out;
}

export const waLink = (phone?: string | null, text = '') => {
  let p = String(phone || '').replace(/\D/g, '');
  if (p.startsWith('0')) p = '62' + p.slice(1);
  return `https://wa.me/${p}${text ? '?text=' + encodeURIComponent(text) : ''}`;
};

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
