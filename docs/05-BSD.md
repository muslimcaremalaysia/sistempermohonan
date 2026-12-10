# BSD: Sistem Permohonan Bantuan MCM (v3)

## 1. Overview
Cloudflare D1 (SQLite). Masa disimpan dalam ISO 8601 UTC, dipapar dalam GMT+8 format DD/MM/YYYY. Wang disimpan dalam **sen** (integer). Lajur berakhir `_enc` ialah AES-256-GCM; `_hash` ialah HMAC-SHA-256.

## 2. Data Model
```mermaid
erDiagram
  forms ||--o{ form_versions : has
  form_versions ||--o{ applications : used_by
  applications ||--o{ app_identifiers : has
  applications ||--o{ files : has
  applications ||--o{ decisions : has
  applications ||--o| donations : has
  applications ||--o| confirmations : has
  applications ||--o{ confirm_tokens : has
  applications ||--o| payments : has
  applications ||--o| reports : has
  users ||--o{ sessions : has
```

## 3. Jadual (migration `0001_init.sql`)
```sql
-- F-07, F-19
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  roles TEXT NOT NULL, -- JSON: SUPERADMIN, ADMIN, MESYUARAT, PENGARAH, KEWANGAN
  active INTEGER NOT NULL DEFAULT 1, last_login_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
-- F-19
CREATE TABLE officers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, position TEXT NOT NULL,
  can_sign_letter INTEGER NOT NULL DEFAULT 0, can_verify_kew INTEGER NOT NULL DEFAULT 0,
  can_approve_kew INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, description TEXT);
CREATE TABLE google_connection (
  id INTEGER PRIMARY KEY CHECK (id = 1), email TEXT NOT NULL, refresh_token_enc TEXT NOT NULL,
  root_folder_id TEXT, status TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- F-01, F-02, F-15
CREATE TABLE forms (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  applicant_type TEXT NOT NULL CHECK (applicant_type IN ('INDIVIDU','ORGANISASI')),
  status TEXT NOT NULL DEFAULT 'DRAF' CHECK (status IN ('DRAF','BUKA','TUTUP')),
  online INTEGER NOT NULL DEFAULT 1, open_at TEXT, close_at TEXT,
  theme TEXT NOT NULL DEFAULT 'futuristik' CHECK (theme IN ('klasik','futuristik')),
  ref_format TEXT NOT NULL, ref_year INTEGER NOT NULL, next_no INTEGER NOT NULL DEFAULT 1 CHECK (next_no >= 1),
  report_required INTEGER NOT NULL DEFAULT 0, report_days INTEGER NOT NULL DEFAULT 14,
  current_version_id TEXT, created_at TEXT NOT NULL
);
CREATE TABLE form_versions (
  id TEXT PRIMARY KEY, form_id TEXT NOT NULL REFERENCES forms(id), version INTEGER NOT NULL,
  schema_json TEXT NOT NULL, published_at TEXT, created_by TEXT,
  UNIQUE (form_id, version)
);
-- F-03, F-06
CREATE TABLE otp_codes (
  id TEXT PRIMARY KEY, email_hash TEXT NOT NULL, purpose TEXT NOT NULL CHECK (purpose IN ('MOHON','SEMAK')),
  code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_otp_email ON otp_codes(email_hash, created_at);
CREATE TABLE drafts (
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, form_version_id TEXT NOT NULL REFERENCES form_versions(id),
  email_hash TEXT NOT NULL, drive_folder_id TEXT, expires_at TEXT NOT NULL, application_id TEXT
);
-- F-05, F-08, F-18
CREATE TABLE applications (
  id TEXT PRIMARY KEY, ref_no TEXT NOT NULL UNIQUE, form_id TEXT NOT NULL REFERENCES forms(id),
  form_version_id TEXT REFERENCES form_versions(id),
  source TEXT NOT NULL CHECK (source IN ('ONLINE','MANUAL')),
  status TEXT NOT NULL CHECK (status IN ('BARU','SEMAKAN_SEMULA','MESYUARAT','TUNGGU_PENGARAH',
    'TUNGGU_PENGESAHAN','TUNGGU_KEWANGAN','TUNGGU_BAYARAN','TUNGGU_LAPORAN','SELESAI','DITOLAK','TIDAK_SETUJU')),
  applicant_name TEXT NOT NULL, ic_enc TEXT, ic_last4 TEXT, org_reg_no TEXT,
  phone TEXT, email TEXT, email_hash TEXT, address_enc TEXT, aid_type TEXT,
  answers_enc TEXT NOT NULL, consent_at TEXT, health_consent_at TEXT,
  pic TEXT, latest_note TEXT, drive_folder_id TEXT, confirm_reminded_at TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  submitted_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- F-16 (dashboard) dan F-17 (export) membaca applications, donations, payments, reports
CREATE INDEX idx_app_status ON applications(status, submitted_at);
CREATE INDEX idx_app_form ON applications(form_id, submitted_at);
CREATE INDEX idx_app_email ON applications(email_hash);
CREATE TABLE app_identifiers (
  application_id TEXT NOT NULL REFERENCES applications(id),
  kind TEXT NOT NULL CHECK (kind IN ('IC','TEL','EMEL','NAMA','DAFTAR')),
  value_hash TEXT NOT NULL, PRIMARY KEY (application_id, kind, value_hash)
);
CREATE INDEX idx_ident ON app_identifiers(kind, value_hash);
-- F-04
CREATE TABLE files (
  id TEXT PRIMARY KEY, application_id TEXT REFERENCES applications(id), draft_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('LAMPIRAN','BORANG_PDF','SURAT','PENGESAHAN','KEW04','RESIT','SERAHAN','LAPORAN')),
  label TEXT NOT NULL, original_name TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size > 0), sha256 TEXT, drive_file_id TEXT NOT NULL,
  uploaded_by TEXT, created_at TEXT NOT NULL
);
-- F-09, F-10, F-11, F-13
CREATE TABLE decisions (
  id TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id),
  stage TEXT NOT NULL, decision TEXT NOT NULL, method TEXT, meeting_date TEXT, note TEXT,
  officer_name TEXT, officer_position TEXT, by_email TEXT NOT NULL, file_id TEXT, created_at TEXT NOT NULL
);
CREATE TABLE donations (
  application_id TEXT PRIMARY KEY REFERENCES applications(id),
  form_of_aid TEXT NOT NULL CHECK (form_of_aid IN ('WANG','BARANGAN','WANG_BARANGAN','BAYARAN_PEMBEKAL')),
  cash_sen INTEGER CHECK (cash_sen >= 0), items_json TEXT, items_value_sen INTEGER CHECK (items_value_sen >= 0),
  purpose TEXT NOT NULL, supplier_name TEXT, supplier_bank TEXT, supplier_account_enc TEXT,
  supplier_invoice TEXT, updated_at TEXT NOT NULL
);
-- F-12
CREATE TABLE confirm_tokens (
  token_hash TEXT PRIMARY KEY, application_id TEXT NOT NULL REFERENCES applications(id),
  expires_at TEXT NOT NULL, used_at TEXT, revoked_at TEXT
);
CREATE TABLE confirmations (
  application_id TEXT PRIMARY KEY REFERENCES applications(id), agreed INTEGER NOT NULL, reason TEXT,
  name TEXT NOT NULL, org_reg_no TEXT, position TEXT, bank_name TEXT, account_name TEXT,
  account_no_enc TEXT, iban_enc TEXT, swift TEXT, delivery_address_enc TEXT,
  file_id TEXT, created_at TEXT NOT NULL
);
-- F-13
CREATE TABLE payments (
  application_id TEXT PRIMARY KEY REFERENCES applications(id),
  no_financial_impact INTEGER NOT NULL DEFAULT 0, approved_sen INTEGER CHECK (approved_sen >= 0),
  payee TEXT, bank_name TEXT, account_no_enc TEXT, account_name TEXT,
  verified_by TEXT, verified_date TEXT, approved_by TEXT, approved_date TEXT,
  paid_date TEXT, transaction_ref TEXT, delivered_date TEXT, updated_at TEXT NOT NULL
);
-- F-14
CREATE TABLE reports (
  application_id TEXT PRIMARY KEY REFERENCES applications(id), due_date TEXT NOT NULL,
  received_at TEXT, received_by TEXT, note TEXT, file_id TEXT, reminded_at TEXT
);
-- Notifikasi
CREATE TABLE email_outbox (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, recipient TEXT NOT NULL, payload_enc TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','SENT','FAILED')), attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT, created_at TEXT NOT NULL, sent_at TEXT
);
-- F-20
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL,
  action TEXT NOT NULL, application_id TEXT, detail TEXT
);
CREATE INDEX idx_audit_at ON audit_log(at);
```

### Peraturan business
- **No. rujukan** diambil dengan satu statement atomik (`UPDATE forms SET next_no = ... RETURNING`), reset kepada 1 bila tahun bertukar; jika nombor sudah wujud, ambil yang seterusnya. `ref_format` mesti mengandungi `{N}`, `{YYYY}` pilihan.
- **Tukar status** hanya mengikut diagram AFD seksyen 4, guna `WHERE id = ? AND status = ? AND row_version = ?` supaya dua orang tak boleh proses kes sama serentak.
- **Berulang:** padanan `app_identifiers` dalam tempoh `repeat_months` (default 6).
- **Sumbangan:** WANG, WANG_BARANGAN, BAYARAN_PEMBEKAL perlu `cash_sen > 0`; BARANGAN, WANG_BARANGAN perlu sekurang-kurangnya satu barang; BAYARAN_PEMBEKAL perlu nama pembekal.
- **Draf** tanpa finalize dibuang (termasuk fail Drive) selepas luput.

### `schema_json` (definisi borang)
```json
{
  "tajuk": "", "subtajuk": "", "pengenalan": "", "syarat": [], "keutamaan": [],
  "peta": { "nama": "", "ic": "", "telefon": "", "emel": "", "alamat": [], "jenis": "" },
  "skim": { "k": "", "l": "", "pilihan": [ { "v": "", "dok": [] } ] },
  "seksyen": [ { "tajuk": "", "medan": [ { "k": "", "l": "", "t": "text", "wajib": true, "pilihan": [], "jika": {}, "kolum": [] } ] } ],
  "dokumen": [ { "k": "", "l": "", "wajib": true } ],
  "deklarasi": [], "healthConsent": false
}
```
Jenis `t`: `text, upper, ic, tel, emel, nombor, wang, tarikh, pilih, radio, semak, teks, jadual, nota` (sama dengan `borang/config.js`).

## 4. Access Control
| Jadual | R-01 | R-02 | R-03 | R-04 | R-05 | R-06 |
|---|---|---|---|---|---|---|
| forms, form_versions | CRU | CRU | R | R | R | R (BUKA sahaja) |
| applications | RU | CRU | RU status (peringkat mesyuarat) | RU status (peringkat surat) | RU status (peringkat kewangan) | C; R ringkas milik sendiri selepas OTP |
| app_identifiers | R | R | - | - | - | - |
| files | CR | CR | R lampiran | CR surat, R lampiran | CR dokumen kewangan | C (draf, pengesahan) |
| decisions | CR | CR | CR | CR | CR | - |
| donations | R | R | CRU | R | R | R melalui token |
| confirmations | R | R tanpa bank | - | R tanpa bank | R | C melalui token |
| confirm_tokens | jana semula | jana semula | - | cipta semasa surat | - | guna |
| payments | CRU | RU (bayaran/serahan) | - | - | CRU | - |
| reports | CRU | CRU | R | R | R | - |
| users, officers, settings, google_connection | CRU | R officers | - | R officers | R officers | - |
| sessions, otp_codes, drafts, email_outbox | server sahaja | server sahaja | server sahaja | server sahaja | server sahaja | server sahaja |
| audit_log | R | - | - | - | - | - |

**Skop baris**
- R-03: kes yang sedang atau pernah berada di MESYUARAT.
- R-04: kes yang sedang atau pernah berada di TUNGGU_PENGARAH.
- R-05: kes yang sudah sampai TUNGGU_KEWANGAN atau selepasnya.
- R-01, R-02: semua.

**Medan sensitif**
- Akaun pembekal: R-03 boleh isi atau ganti, tetapi API hanya pulangkan 4 digit akhir kepadanya.
- Lampiran boleh mengandungi data kewangan (contoh penyata bank untuk 2.26); R-03 dan R-04 boleh membacanya untuk menilai kelayakan, dan setiap bukaan direkod. R-05 hanya membaca dokumen kewangan.
- IC dipapar `******-**-1234`. "Tunjuk penuh" hanya R-01, R-02, R-05 dan direkod.
- Akaun bank hanya dihantar API kepada R-01 dan R-05.
- R-05 tidak menerima `answers_enc` (pendapatan, kesihatan).

**Semakan di server:** setiap route ada `requireStaff(roles)` diikuti `scopeFor(role)`; response dibina daripada senarai medan yang dibenarkan, bukan buang medan selepas ambil semua.

## 5. Storan Fail
- Drive akaun MCM. Folder akar `MCM-Sistem` dicipta oleh sistem (perlu kerana skop `drive.file`).
- Struktur: `MCM-Sistem/{tahun}/{no-rujukan}/`. Nama folder **tidak** mengandungi nama pemohon.
- PDF, JPG, PNG; maksimum 3 MB setiap fail; maksimum 15 fail setiap permohonan.
- Tiada perkongsian pautan. Staff muat turun melalui Worker.

## 6. Setup (pengganti `setupSystem()`)
Tiada Apps Script. Setup dibuat automatik:
1. `migrations/0001_init.sql` cipta jadual di atas.
2. `migrations/0002_seed.sql` masukkan data awal. Dijana oleh script daripada `borang/config.js` dan `kebajikan/index.html`.
3. Kedua-dua dijalankan oleh deploy command; D1 rekod migration yang sudah dijalankan, jadi selamat diulang.
4. Log masuk pertama oleh `BOOTSTRAP_SUPERADMIN_EMAIL` cipta SUPERADMIN.
5. Halaman S-19 tunjuk senarai semak: Google disambung, folder dicipta, e-mel ujian dihantar, Borang 13 diupload, pengguna ditambah.

**Seed borang** (format `MCMS/{kod}/{YYYY}/{N}`):
| Kod | Nama | Laporan wajib | Hari | Online |
|---|---|---|---|---|
| 2.01 | HOME2LIVE | ya | 14 | ya |
| 2.02 | PEMBANGUNAN AWAM | ya | 14 | ya |
| 2.03 | WATER2SURVIVE | ya | 14 | ya |
| 2.04 | PERMOHONAN PERALATAN PERUBATAN | tidak | 14 | ya |
| 2.13 | PERMOHONAN KEBAJIKAN (UNTUKMU SISWA) | tidak | 14 | ya |
| 2.20 | RINGKASAN EKSEKUTIF PENGURUSAN BENCANA | ya | 7 | tidak |
| 2.26 | HOME-PRENEUR | ya | 14 | ya |

Semua borang di-seed berstatus DRAF; admin buka selepas semak.

**Seed settings:** `app_url`, `email_kewangan`, `email_notifikasi_admin`, `borang13_file_id`, `repeat_months=6`, `report_reminder_days=3`, `confirm_link_days=14`, `kod_borang_kewangan=MCM-KEW-04`, `telefon_pejabat`, `telefon_admin`, `email_rasmi`, `otp_daily_cap=300`, `retention_years` (kosong sehingga MCM tetapkan).

## 7. Migrasi Data Sedia Ada
Tiada. Sistem lama belum digunakan. Hanya definisi borang, senarai pegawai dan tetapan dibawa. Nombor rujukan permulaan boleh diubah di S-15 jika borang kertas sudah guna nombor.

## 8. Backup & Retention
- Time Travel 7 hari (pelan percuma).
- Export backup bulanan dari S-20 oleh R-01; simpan di tempat berasingan daripada akaun sistem. Field `_enc` kekal encrypted, jadi `DATA_KEY` mesti disimpan berasingan.
- Tiada pemadaman automatik sehingga MCM tetapkan tempoh retention.
- OTP, sesi, draf luput dibuang oleh cron.
