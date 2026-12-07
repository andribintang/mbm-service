// Definisi tipe & konstanta bersama (dipakai frontend dan server)

export type Role = 'SUPER_ADMIN' | 'ADMIN_HO' | 'ADMIN' | 'ADMIN_CABANG' | 'MEKANIK';
export type AccountStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'ACTIVE' | 'INACTIVE';
export type UnitStatus = 'BELUM SERVIS' | 'SUDAH SERVIS' | 'TIDAK DAPAT DISERVIS';
export type SPKStatus = 'BELUM DIMULAI' | 'PROGRESS' | 'SELESAI' | 'NON AKTIF' | 'CLOSED';

export const ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG', 'MEKANIK'];
export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN_HO: 'Admin HO',
  ADMIN: 'Admin HO',
  ADMIN_CABANG: 'Admin Cabang',
  MEKANIK: 'Mekanik',
};

export const UNIT_STATUSES: UnitStatus[] = ['BELUM SERVIS', 'SUDAH SERVIS', 'TIDAK DAPAT DISERVIS'];
export const SPK_STATUSES: SPKStatus[] = ['BELUM DIMULAI', 'PROGRESS', 'SELESAI', 'CLOSED', 'NON AKTIF'];

export const KENDALA_OPTIONS = [
  'Unit tidak ada di lokasi',
  'Unit sedang dipakai operasional',
  'PIC Mekaar tidak dapat dihubungi',
  'Kantor Unit Mekaar tutup',
  'Unit rusak berat / perlu perbaikan besar',
  'Unit sudah dijual / dimutasi',
  'Unit hilang',
  'Data unit tidak sesuai',
  'Lainnya',
];

export const MOVE_UNIT_REASONS = [
  'Mutasi unit antar kantor Mekaar',
  'Kesalahan data kantor Mekaar',
  'Unit dipinjam kantor lain',
  'Lainnya',
];

export const SERVICE_CHECKLIST = [
  'Ganti oli mesin',
  'Cek / ganti busi',
  'Setel & cek rem',
  'Servis CVT / rantai',
  'Bersihkan filter udara',
  'Cek tekanan & kondisi ban',
  'Cek aki & kelistrikan',
  'Cek lampu & klakson',
];

export const ADD_UNIT_REASONS = [
  'Unit tidak ada di daftar SPK',
  'Unit pengganti / mutasi dari kantor lain',
  'Unit baru milik kantor Mekaar',
  'Data nopol di SPK salah / berubah',
  'Lainnya',
];

export interface ChecklistItem {
  id: string;
  itemName: string;
  description?: string | null;
  sortOrder: number;
  isRequired: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UnitRequest {
  id: string;
  unitId?: string | null;
  spkId?: string | null;
  nomorSPK?: string | null;
  stnkNoPolisi: string;
  noMesin: string;
  unitMekaarId?: string | null;
  unitMekaar?: string | null;
  cabangPNM?: string | null;
  reason: string;
  notes?: string | null;
  hasPhotoMotor: boolean;
  hasPhotoBeritaAcara: boolean;
  branchId?: string | null;
  branchName?: string | null;
  requestStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedBy?: string | null;
  requestedByName?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface User {
  uid: string;
  displayName: string;
  email: string;
  role: Role;
  branchId?: string | null;
  branchName?: string | null;
  area?: string | null;
  region?: string | null;
  phone?: string | null;
  isActive: boolean;
  accountStatus: AccountStatus;
  rejectionReason?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  rejectedAt?: string | null;
  rejectedBy?: string | null;
  lastLogin?: string | null;
  createdAt: string;
  updatedAt: string;
  /** Hanya ada di sesi "Login sebagai": Super Admin yang sedang memakai akun ini. */
  impersonatedBy?: { uid: string; displayName: string } | null;
}

export interface Branch {
  id: string;
  branchCode: string;
  branchName: string;
  region?: string | null;
  area?: string | null;
  address?: string | null;
  picName?: string | null;
  picPhone?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CabangPNM {
  id: string;
  cabangPNM: string;
  isActive: boolean;
  notes?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UnitMekaar {
  id: string;
  unitMekaarName: string;
  cabangPNM?: string | null;
  area?: string | null;
  region?: string | null;
  picMekaar?: string | null;
  contactPerson?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SPK {
  id: string;
  nomorSPK: string;
  tanggalSPK?: string | null;
  tanggalKunjungan?: string | null;
  masaBerlaku?: string | null;
  region?: string | null;
  area?: string | null;
  bengkel?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  assignedBranches: string[];
  /** Bengkel yang ditugaskan: unit tanpa cabang bebas diambil bengkel-bengkel ini (servis pertama = pemilik). */
  poolBranches?: string[];
  picBengkel?: string | null;
  totalUnit: number;
  totalSudahServis: number;
  totalBelumServis: number;
  totalTidakDapatDiservis: number;
  unassignedCount: number;
  completionPercentage: number;
  statusSPK: SPKStatus;
  isClosed: boolean;
  closedAt?: string | null;
  closedBy?: string | null;
  closeNotes?: string | null;
  isDeleted: boolean;
  deletedAt?: string | null;
  deletedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Unit {
  id: string;
  spkId?: string | null;
  nomorSPK: string;
  no?: number | null;
  stnkNoPolisi: string;
  noRangka: string;
  noMesin: string;
  namaType?: string | null;
  tahunPembuatan?: string | null;
  bengkel?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  assignmentStatus: 'ASSIGNED' | 'UNASSIGNED';
  picBengkel?: string | null;
  noTelp?: string | null;
  region?: string | null;
  area?: string | null;
  unitMekaar?: string | null;
  unitMekaarId?: string | null;
  cabangPNM?: string | null;
  picMekaar?: string | null;
  contactPerson?: string | null;
  tglLastService?: string | null;
  alamat?: string | null;
  tglSvc: string;
  tanggalKunjungan: string;
  status: UnitStatus;
  alasanKendala?: string | null;
  keterangan?: string | null;
  checklist?: string[] | null;
  isOutsideSpk: boolean;
  isAdditional: boolean;
  isDeleted: boolean;
  updatedBy?: string | null;
  updatedByName?: string | null;
  serviceCompletedAt?: string | null;
  serviceCompletedBy?: string | null;
  importedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceLog {
  id: string;
  unitId: string;
  nomorSPK?: string | null;
  stnkNoPolisi?: string | null;
  namaType?: string | null;
  unitMekaar?: string | null;
  area?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  statusBefore?: string | null;
  statusAfter?: string | null;
  action: 'SERVICE_COMPLETED' | 'SERVICE_FAILED' | 'MOVE_UNIT' | 'UPDATE_SERVICE' | 'CHANGE_BRANCH';
  keterangan?: string | null;
  updatedBy?: string | null;
  updatedByName?: string | null;
  timestamp: string;
}

export interface MovementLog {
  id: string;
  unitId: string;
  nomorSPK?: string | null;
  stnkNoPolisi?: string | null;
  branchId?: string | null;
  oldUnitMekaar?: string | null;
  newUnitMekaar?: string | null;
  reason?: string | null;
  notes?: string | null;
  changedBy?: string | null;
  changedByName?: string | null;
  changedAt: string;
}

export interface ActivityLog {
  id: string;
  userUid?: string | null;
  userName?: string | null;
  role?: string | null;
  branchId?: string | null;
  action: string;
  entity?: string | null;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  details?: string | null;
  timestamp: string;
}

export interface Notification {
  id: string;
  type: 'NEW_USER_REGISTRATION' | 'MECHANIC_SERVICE_DONE' | 'SPK_IMPORTED' | 'VEHICLE_DATA_CHANGED' | 'GENERAL';
  title: string;
  message?: string | null;
  targetRoles: string[];
  targetBranchId?: string | null;
  targetBranchName?: string | null;
  readBy: string[];
  data?: unknown;
  targetMenu?: string | null;
  createdAt: string;
}

export interface CompanySettings {
  companyName?: string | null;
  shortName?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  description?: string | null;
  logoUrl?: string | null;
  logoIconUrl?: string | null;
  adminHoWhatsapp?: string | null;
  publicDashboardAutoRefreshInterval: number;
  updatedAt?: string | null;
  updatedByName?: string | null;
}

export interface ImportMapping {
  id: string;
  name: string;
  mapping: Record<string, string>;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppData {
  spks: SPK[];
  units: Unit[];
  branches: Branch[];
  cabangPnm: CabangPNM[];
  unitMekaar: UnitMekaar[];
  users: User[];
  notifications: Notification[];
  serviceLogs: ServiceLog[];
  settings: CompanySettings;
  importMappings: ImportMapping[];
  checklistItems: ChecklistItem[];
  unitRequests: UnitRequest[];
  version: number;
}

/** Field target impor Excel beserta alias kolom untuk auto-mapping. */
export const IMPORT_FIELDS: { key: string; label: string; required?: boolean; aliases: string[] }[] = [
  { key: 'nomorSPK', label: 'No. SPK', aliases: ['no spk', 'nomor spk', 'spk', 'no. spk'] },
  { key: 'stnkNoPolisi', label: 'No. Polisi', required: true, aliases: ['nopol', 'no polisi', 'stnk no polisi', 'no. polisi', 'plat', 'plat nomor', 'stnk - no polisi'] },
  { key: 'noRangka', label: 'No. Rangka', aliases: ['no rangka', 'nomor rangka', 'no. rangka', 'rangka'] },
  { key: 'noMesin', label: 'No. Mesin', aliases: ['no mesin', 'nomor mesin', 'no. mesin', 'mesin'] },
  { key: 'namaType', label: 'Tipe', aliases: ['tipe', 'type', 'nama type', 'nama tipe', 'model'] },
  { key: 'tahunPembuatan', label: 'Tahun', aliases: ['tahun', 'tahun pembuatan', 'thn'] },
  { key: 'bengkel', label: 'Bengkel', aliases: ['bengkel', 'bengkel cabang', 'nama bengkel', 'ahass'] },
  { key: 'picBengkel', label: 'PIC Bengkel', aliases: ['pic bengkel'] },
  { key: 'noTelp', label: 'No. Telp PIC', aliases: ['no tlp pic', 'no telp', 'no tlp', 'telp', 'no hp'] },
  { key: 'region', label: 'Region', aliases: ['region', 'regional', 'wilayah'] },
  { key: 'area', label: 'Area', aliases: ['area'] },
  { key: 'cabangPNM', label: 'Cabang PNM', aliases: ['cabang pnm', 'pnm'] },
  { key: 'unitMekaar', label: 'Unit / Cabang Mekaar', aliases: ['unit mekaar', 'cabang mekaar', 'mekaar', 'kantor mekaar'] },
  { key: 'picMekaar', label: 'PIC Mekaar', aliases: ['pic mekaar', 'pic'] },
  { key: 'contactPerson', label: 'Kontak PIC Mekaar', aliases: ['contact person', 'cp', 'kontak'] },
  { key: 'alamat', label: 'Alamat', aliases: ['alamat'] },
  { key: 'tglLastService', label: 'Last Service', aliases: ['last service', 'tgl last service', 'service terakhir'] },
];
