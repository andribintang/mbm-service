-- MBM Service - Skema MySQL (MySQL 8 / MariaDB 10.6+)
-- Dijalankan otomatis oleh `npm run migrate` (idempotent: CREATE TABLE IF NOT EXISTS)

CREATE TABLE IF NOT EXISTS users (
  uid VARCHAR(36) PRIMARY KEY,
  displayName VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  passwordHash VARCHAR(100) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'MEKANIK',
  branchId VARCHAR(36) NULL,
  branchName VARCHAR(150) NULL,
  area VARCHAR(100) NULL,
  region VARCHAR(100) NULL,
  phone VARCHAR(40) NULL,
  isActive TINYINT(1) NOT NULL DEFAULT 0,
  accountStatus VARCHAR(20) NOT NULL DEFAULT 'PENDING_APPROVAL',
  rejectionReason VARCHAR(255) NULL,
  approvedAt DATETIME(3) NULL,
  approvedBy VARCHAR(150) NULL,
  rejectedAt DATETIME(3) NULL,
  rejectedBy VARCHAR(150) NULL,
  lastLogin DATETIME(3) NULL,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS master_branches (
  id VARCHAR(36) PRIMARY KEY,
  branchCode VARCHAR(30) NOT NULL UNIQUE,
  branchName VARCHAR(150) NOT NULL,
  region VARCHAR(100) NULL,
  area VARCHAR(100) NULL,
  address VARCHAR(255) NULL,
  picName VARCHAR(150) NULL,
  picPhone VARCHAR(40) NULL,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS master_cabang_pnm (
  id VARCHAR(36) PRIMARY KEY,
  cabangPNM VARCHAR(150) NOT NULL UNIQUE,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  notes VARCHAR(255) NULL,
  createdByName VARCHAR(150) NULL,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS master_unit_mekaar (
  id VARCHAR(36) PRIMARY KEY,
  unitMekaarName VARCHAR(150) NOT NULL,
  cabangPNM VARCHAR(150) NULL,
  area VARCHAR(100) NULL,
  region VARCHAR(100) NULL,
  picMekaar VARCHAR(150) NULL,
  contactPerson VARCHAR(60) NULL,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL,
  UNIQUE KEY uq_unit_mekaar_name (unitMekaarName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS spks (
  id VARCHAR(36) PRIMARY KEY,
  nomorSPK VARCHAR(100) NOT NULL UNIQUE,
  tanggalSPK VARCHAR(10) NULL,
  tanggalKunjungan VARCHAR(10) NULL,
  masaBerlaku VARCHAR(10) NULL,
  region VARCHAR(100) NULL,
  area VARCHAR(100) NULL,
  bengkel VARCHAR(150) NULL,
  branchId VARCHAR(36) NULL,
  branchName VARCHAR(150) NULL,
  assignedBranches TEXT NULL,
  picBengkel VARCHAR(150) NULL,
  totalUnit INT NOT NULL DEFAULT 0,
  totalSudahServis INT NOT NULL DEFAULT 0,
  totalBelumServis INT NOT NULL DEFAULT 0,
  totalTidakDapatDiservis INT NOT NULL DEFAULT 0,
  unassignedCount INT NOT NULL DEFAULT 0,
  completionPercentage DECIMAL(5,2) NOT NULL DEFAULT 0,
  statusSPK VARCHAR(20) NOT NULL DEFAULT 'BELUM DIMULAI',
  isClosed TINYINT(1) NOT NULL DEFAULT 0,
  closedAt DATETIME(3) NULL,
  closedBy VARCHAR(150) NULL,
  closeNotes VARCHAR(255) NULL,
  isDeleted TINYINT(1) NOT NULL DEFAULT 0,
  deletedAt DATETIME(3) NULL,
  deletedBy VARCHAR(150) NULL,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL,
  KEY idx_spk_deleted (isDeleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS units (
  id VARCHAR(36) PRIMARY KEY,
  spkId VARCHAR(36) NULL,
  nomorSPK VARCHAR(100) NOT NULL DEFAULT '',
  `no` INT NULL,
  stnkNoPolisi VARCHAR(20) NOT NULL DEFAULT '',
  noRangka VARCHAR(60) NOT NULL DEFAULT '',
  noMesin VARCHAR(60) NOT NULL DEFAULT '',
  namaType VARCHAR(120) NULL,
  tahunPembuatan VARCHAR(10) NULL,
  bengkel VARCHAR(150) NULL,
  branchId VARCHAR(36) NULL,
  branchName VARCHAR(150) NULL,
  assignmentStatus VARCHAR(20) NOT NULL DEFAULT 'UNASSIGNED',
  picBengkel VARCHAR(150) NULL,
  noTelp VARCHAR(40) NULL,
  region VARCHAR(100) NULL,
  area VARCHAR(100) NULL,
  unitMekaar VARCHAR(150) NULL,
  unitMekaarId VARCHAR(36) NULL,
  cabangPNM VARCHAR(150) NULL,
  picMekaar VARCHAR(150) NULL,
  contactPerson VARCHAR(60) NULL,
  tglLastService VARCHAR(10) NULL,
  alamat VARCHAR(255) NULL,
  tglSvc VARCHAR(10) NOT NULL DEFAULT '',
  tanggalKunjungan VARCHAR(10) NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'BELUM SERVIS',
  alasanKendala VARCHAR(150) NULL,
  keterangan TEXT NULL,
  checklist TEXT NULL,
  isOutsideSpk TINYINT(1) NOT NULL DEFAULT 0,
  isAdditional TINYINT(1) NOT NULL DEFAULT 0,
  isDeleted TINYINT(1) NOT NULL DEFAULT 0,
  updatedBy VARCHAR(36) NULL,
  updatedByName VARCHAR(150) NULL,
  serviceCompletedAt DATETIME(3) NULL,
  serviceCompletedBy VARCHAR(150) NULL,
  importedAt DATETIME(3) NULL,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL,
  UNIQUE KEY uq_unit_identity (nomorSPK, stnkNoPolisi, noMesin),
  KEY idx_unit_spk (spkId),
  KEY idx_unit_branch (branchId),
  KEY idx_unit_nopol (stnkNoPolisi),
  KEY idx_unit_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_logs (
  id VARCHAR(36) PRIMARY KEY,
  unitId VARCHAR(36) NOT NULL,
  nomorSPK VARCHAR(100) NULL,
  stnkNoPolisi VARCHAR(20) NULL,
  namaType VARCHAR(120) NULL,
  unitMekaar VARCHAR(150) NULL,
  area VARCHAR(100) NULL,
  branchId VARCHAR(36) NULL,
  branchName VARCHAR(150) NULL,
  statusBefore VARCHAR(30) NULL,
  statusAfter VARCHAR(30) NULL,
  action VARCHAR(30) NOT NULL,
  keterangan TEXT NULL,
  updatedBy VARCHAR(36) NULL,
  updatedByName VARCHAR(150) NULL,
  timestamp DATETIME(3) NOT NULL,
  KEY idx_slog_time (timestamp),
  KEY idx_slog_user (updatedBy)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS unit_movement_logs (
  id VARCHAR(36) PRIMARY KEY,
  unitId VARCHAR(36) NOT NULL,
  nomorSPK VARCHAR(100) NULL,
  stnkNoPolisi VARCHAR(20) NULL,
  branchId VARCHAR(36) NULL,
  oldUnitMekaar VARCHAR(150) NULL,
  newUnitMekaar VARCHAR(150) NULL,
  reason VARCHAR(150) NULL,
  notes TEXT NULL,
  changedBy VARCHAR(36) NULL,
  changedByName VARCHAR(150) NULL,
  changedAt DATETIME(3) NOT NULL,
  KEY idx_mlog_time (changedAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_logs (
  id VARCHAR(36) PRIMARY KEY,
  userUid VARCHAR(36) NULL,
  userName VARCHAR(150) NULL,
  role VARCHAR(20) NULL,
  branchId VARCHAR(36) NULL,
  action VARCHAR(60) NOT NULL,
  entity VARCHAR(60) NULL,
  entityId VARCHAR(100) NULL,
  `before` MEDIUMTEXT NULL,
  `after` MEDIUMTEXT NULL,
  details TEXT NULL,
  timestamp DATETIME(3) NOT NULL,
  KEY idx_alog_time (timestamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(36) PRIMARY KEY,
  type VARCHAR(40) NOT NULL DEFAULT 'GENERAL',
  title VARCHAR(200) NOT NULL,
  message TEXT NULL,
  targetRoles TEXT NULL,
  targetBranchId VARCHAR(36) NULL,
  targetBranchName VARCHAR(150) NULL,
  readBy MEDIUMTEXT NULL,
  data TEXT NULL,
  targetMenu VARCHAR(60) NULL,
  createdAt DATETIME(3) NOT NULL,
  KEY idx_notif_time (createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS company_settings (
  id VARCHAR(20) PRIMARY KEY,
  companyName VARCHAR(200) NULL,
  shortName VARCHAR(60) NULL,
  address VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(150) NULL,
  website VARCHAR(150) NULL,
  description TEXT NULL,
  logoUrl MEDIUMTEXT NULL,
  logoIconUrl MEDIUMTEXT NULL,
  adminHoWhatsapp VARCHAR(30) NULL,
  publicDashboardAutoRefreshInterval INT NOT NULL DEFAULT 30,
  updatedAt DATETIME(3) NULL,
  updatedBy VARCHAR(36) NULL,
  updatedByName VARCHAR(150) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS import_mappings (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  mapping TEXT NOT NULL,
  createdBy VARCHAR(150) NULL,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Penanda versi data untuk sinkronisasi real-time (client polling /api/version)
CREATE TABLE IF NOT EXISTS sync_state (
  id TINYINT PRIMARY KEY,
  version BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

INSERT IGNORE INTO sync_state (id, version) VALUES (1, 0);
INSERT IGNORE INTO company_settings (id, companyName, shortName, publicDashboardAutoRefreshInterval)
  VALUES ('general', 'PT Bintang Motor', 'MBM Service', 30);

-- ===== v1.1: Master checklist servis (dapat diubah Admin HO) =====
CREATE TABLE IF NOT EXISTS master_checklist (
  id VARCHAR(36) PRIMARY KEY,
  itemName VARCHAR(150) NOT NULL,
  description VARCHAR(255) NULL,
  sortOrder INT NOT NULL DEFAULT 0,
  isRequired TINYINT(1) NOT NULL DEFAULT 0,
  isActive TINYINT(1) NOT NULL DEFAULT 1,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL,
  UNIQUE KEY uq_checklist_name (itemName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Isi awal hanya bila tabel masih kosong (tidak menimpa perubahan Admin)
INSERT INTO master_checklist (id, itemName, sortOrder, isRequired, isActive, createdAt, updatedAt)
SELECT d.id, d.itemName, d.sortOrder, d.isRequired, 1, NOW(3), NOW(3) FROM (
  SELECT 'chk-default-01' AS id, 'Ganti oli mesin' AS itemName, 1 AS sortOrder, 1 AS isRequired
  UNION ALL
  SELECT 'chk-default-02' AS id, 'Cek / ganti busi' AS itemName, 2 AS sortOrder, 0 AS isRequired
  UNION ALL
  SELECT 'chk-default-03' AS id, 'Setel & cek rem' AS itemName, 3 AS sortOrder, 1 AS isRequired
  UNION ALL
  SELECT 'chk-default-04' AS id, 'Servis CVT / rantai' AS itemName, 4 AS sortOrder, 0 AS isRequired
  UNION ALL
  SELECT 'chk-default-05' AS id, 'Bersihkan filter udara' AS itemName, 5 AS sortOrder, 0 AS isRequired
  UNION ALL
  SELECT 'chk-default-06' AS id, 'Cek tekanan & kondisi ban' AS itemName, 6 AS sortOrder, 0 AS isRequired
  UNION ALL
  SELECT 'chk-default-07' AS id, 'Cek aki & kelistrikan' AS itemName, 7 AS sortOrder, 0 AS isRequired
  UNION ALL
  SELECT 'chk-default-08' AS id, 'Cek lampu & klakson' AS itemName, 8 AS sortOrder, 0 AS isRequired
) d WHERE NOT EXISTS (SELECT 1 FROM master_checklist);

-- ===== v1.1: Pendaftaran motor baru oleh mekanik (plat tidak terdaftar) =====
CREATE TABLE IF NOT EXISTS unit_requests (
  id VARCHAR(36) PRIMARY KEY,
  unitId VARCHAR(36) NULL,
  spkId VARCHAR(36) NULL,
  nomorSPK VARCHAR(100) NULL,
  stnkNoPolisi VARCHAR(20) NOT NULL,
  noMesin VARCHAR(60) NOT NULL DEFAULT '',
  unitMekaarId VARCHAR(36) NULL,
  unitMekaar VARCHAR(150) NULL,
  cabangPNM VARCHAR(150) NULL,
  reason VARCHAR(150) NOT NULL,
  notes TEXT NULL,
  photoMotor MEDIUMTEXT NULL,
  photoBeritaAcara MEDIUMTEXT NULL,
  branchId VARCHAR(36) NULL,
  branchName VARCHAR(150) NULL,
  requestStatus VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  requestedBy VARCHAR(36) NULL,
  requestedByName VARCHAR(150) NULL,
  reviewedByName VARCHAR(150) NULL,
  reviewedAt DATETIME(3) NULL,
  reviewNotes VARCHAR(255) NULL,
  createdAt DATETIME(3) NOT NULL,
  updatedAt DATETIME(3) NOT NULL,
  KEY idx_ureq_status (requestStatus),
  KEY idx_ureq_branch (branchId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bengkel yang ditugaskan ke SPK. Unit tanpa cabang (branchId NULL) di SPK ini bebas
-- dikerjakan bengkel mana pun di daftar; bengkel yang pertama menservis menjadi pemiliknya.
CREATE TABLE IF NOT EXISTS spk_branches (
  spkId VARCHAR(36) NOT NULL,
  branchId VARCHAR(36) NOT NULL,
  createdAt DATETIME(3) NOT NULL,
  PRIMARY KEY (spkId, branchId),
  KEY idx_spk_branches_branch (branchId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
