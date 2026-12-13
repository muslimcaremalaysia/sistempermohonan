# Panduan Setup (langkah manual)

Dokumen ini senaraikan semua perkara yang perlu dibuat sendiri oleh pemilik sistem kerana ia melibatkan akaun, kunci dan keputusan MCM. Ikut mengikut turutan. Jangan hantar secret atau password dalam chat, e-mel atau commit.

Pautan penting: repo `https://github.com/muslimcaremalaysia/sistempermohonan`.

## A. Repo
1. GitHub, repo `muslimcaremalaysia/sistempermohonan`, Settings, Danger Zone, Change visibility, jadikan **Private**. Repo ini ada logik dan struktur sistem; tidak patut awam.
2. Branch kerja ialah `claude/fasa-0-rangka-1796887876`. Merge ke `main` (buat Pull Request, semak, merge). Workers Builds akan deploy dari `main`, jadi `main` mesti wujud dan menjadi default branch.

## B. Cloudflare
Akaun Cloudflare milik MCM (e-mel MCM sebagai owner, e-mel anda sebagai member Administrator).

1. Buat dua D1 database, kawasan Asia-Pacific:
   - `mcm-prod`
   - `mcm-staging`
2. Salin Database ID masing-masing ke `wrangler.jsonc`:
   - ganti `ISI_DATABASE_ID_PROD` (bahagian atas fail)
   - ganti `ISI_DATABASE_ID_STAGING` (bawah `env.staging`)
   Commit perubahan itu. ID bukan secret.
3. Turnstile: Cloudflare Dashboard, Turnstile, Add widget. Domain = alamat sistem (selepas langkah 5). Salin **site key** ke `TURNSTILE_SITE_KEY` dalam `wrangler.jsonc` (production dan staging). **Secret key** disimpan sebagai secret Worker (langkah 6), bukan dalam fail.
4. Workers Builds:
   - Worker production: sambung ke repo, branch `main`, build command `npm ci && npm run build`, deploy command `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.
   - Worker staging: Worker kedua bernama `sistempermohonan-staging`, branch `staging` (atau branch ujian lain), deploy command `npx wrangler d1 migrations apply DB --remote --env staging && npx wrangler deploy --env staging`.
5. Selepas deploy pertama, catat alamat Worker (`https://sistempermohonan.<akaun>.workers.dev`). Kemas kini `APP_URL` (ganti `TUKAR_SELEPAS_DEPLOY`) untuk production dan staging, commit, deploy semula. Domain sendiri (cth. `permohonan.muslimcare.org.my`) boleh ditambah kemudian di Workers, Settings, Domains; kemas kini `APP_URL`, redirect URI Google dan domain Turnstile bila tukar.

## C. Google Cloud
Gunakan project Google Cloud milik MCM.

1. Enable **Google Drive API** dan **Gmail API**.
2. OAuth consent screen: User type External. Isi nama app, e-mel sokongan, domain. Scopes: `openid`, `email`, `profile` (login staff), `https://www.googleapis.com/auth/drive.file` dan `https://www.googleapis.com/auth/gmail.send` (akaun sistem). Tukar status kepada **In production**. Google akan papar amaran "unverified app" untuk `gmail.send`; ini normal untuk akaun dalaman, tekan Advanced, Go to app.
3. Credentials, Create OAuth client ID (Web application). Authorised redirect URIs:
   - `https://<alamat>/api/auth/callback`
   - `https://<alamat>/api/google/callback`
   Buat set yang sama untuk staging dengan alamat staging.
4. Salin Client ID dan Client Secret (untuk langkah 6).

## D. Secret Worker
Untuk setiap Worker (production dan staging), Cloudflare Dashboard, Worker, Settings, Variables and Secrets, tambah sebagai **Secret**:

| Nama | Nilai |
|---|---|
| `GOOGLE_CLIENT_ID` | dari langkah C |
| `GOOGLE_CLIENT_SECRET` | dari langkah C |
| `DATA_KEY` | `openssl rand -base64 32` (kunci penyulitan data) |
| `HASH_KEY` | `openssl rand -base64 48` (minimum 32 aksara) |
| `TURNSTILE_SECRET` | secret key widget Turnstile |
| `BOOTSTRAP_SUPERADMIN_EMAIL` | e-mel SUPERADMIN pertama |

Gunakan nilai **berbeza** untuk staging dan production.

**Sandarkan `DATA_KEY` di luar Cloudflare** (password manager MCM, dua orang pegang). Kalau kunci ini hilang, data IC, jawapan dan akaun bank tidak boleh dibaca lagi. `HASH_KEY` pula menentukan carian IC/telefon/e-mel; kalau ia berubah, carian lama tidak lagi sepadan.

## E. Log masuk pertama dan sambung Google
1. Buka `https://<alamat>/admin`, Log masuk dengan Google guna e-mel `BOOTSTRAP_SUPERADMIN_EMAIL`. Akaun SUPERADMIN pertama dicipta automatik (hanya jika tiada pengguna lain).
2. Menu **Sambungan Google**: sambung akaun Gmail khas MCM (aktifkan pengesahan 2 langkah). Sistem akan cipta folder akar di Drive akaun itu.
3. Tekan **Uji Drive (3 MB)** dan **Uji e-mel (3 MB)**. Jika ujian e-mel gagal dengan ralat CPU (Cloudflare error 1102), pilih: naik taraf ke Workers Paid (USD 5 sebulan) atau tukar lampiran kepada pautan. Ujian ini perlu dibuat di staging dengan akaun sebenar kerana tidak boleh disimulasi di luar Cloudflare.
4. Muat naik PDF **Borang 13** rasmi terkini (dilampirkan pada surat lulus).

## F. Data dan tetapan
1. **Pengguna**: daftar semua staff (e-mel Google, nama, peranan). Hanya e-mel berdaftar boleh log masuk.
2. **Pegawai & tetapan**:
   - sahkan nama dan jawatan pegawai penandatangan (AHMAD SAFUAN BIN UJAR, HAJI ZULKIFLI BIN WAHIJAN) serta siapa boleh tandatangan surat, mengesahkan dan meluluskan KEW-04
   - isi `email_kewangan`, `email_notifikasi_admin`, `email_rasmi`, nombor telefon pejabat dan admin
   - isi `app_url`
   - tentukan `retention_years` (MCM perlu putuskan tempoh simpanan data)
   - lulus dan lengkapkan teks Notis Privasi
3. **Pastikan logo**: `src/web/public/logo.png` ialah logo rasmi MCM yang terkini.

## G. Kelulusan MCM sebelum buka borang
1. Lulus wording surat lulus dan surat tidak lulus. Perenggan 2 surat lulus telah diubah untuk merujuk pautan pengesahan e-mel (bukan borang kertas); semak dan lulus. Nombor pindaan templat ialah `2 (Ogos 2026)` dalam `src/web/lib/templates.ts` (`BIL_PINDAAN_SURAT`).
2. Lulus mockup S-01 dan S-03 (IPD 2.1).
3. Putuskan soalan terbuka:
   - tempoh simpanan data
   - siapa yang bertanggungjawab jika berlaku kebocoran data (PDPA)
   - sama ada 2.20 dalam talian atau kekal daftar manual (sekarang dalam talian = tidak)
   - sama ada PDPA terpakai kepada MCM sepenuhnya
4. Sahkan andaian: slug URL borang, pemohon 2.20 ialah ORGANISASI (medan asas baharu telah ditambah), `healthConsent` hanya pada 2.01 dan 2.04, medan `peta.icLain` untuk IC pasangan pada 2.13.
5. Di **Borang**, semak setiap borang (Bina borang, Pratonton), tetapkan tarikh buka/tutup, tukar status ke **Dibuka**. Salin pautan `https://<alamat>/b/<slug>` untuk disebarkan.

## H. Selepas live
- Backup bulanan: Export & backup, Muat turun backup. Simpan di tempat selamat dengan salinan `DATA_KEY`. Sistem hantar peringatan pada 1 haribulan kepada SUPERADMIN.
- Pantau amaran di Dashboard (Google terputus, storan Drive 80%, e-mel tertunggak).
- Cloudflare D1 Time Travel boleh digunakan untuk pulihkan pangkalan data hingga 30 hari ke belakang jika berlaku kesilapan (Dashboard, D1, Time Travel).
- `npm audit` melaporkan kelemahan pada pakej transitif `exceljs`. Ia hanya berjalan dalam pelayar staff untuk eksport (bukan di server) dan tidak memproses fail daripada pihak luar. Pantau kemas kini pakej.
- Set `npm run build` menghasilkan dua chunk besar (html2pdf dan exceljs, kira-kira 0.9 MB setiap satu) yang dimuat hanya bila PDF dijana atau eksport Excel digunakan.
