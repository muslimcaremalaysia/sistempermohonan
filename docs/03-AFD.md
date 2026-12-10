# AFD: Sistem Permohonan Bantuan MCM (v3)

## 1. Overview
Pemohon masuk laman awam, pilih borang, isi, sahkan e-mel dan hantar. Staff log masuk ke `/admin` dan nampak menu ikut role. Setiap perubahan status direkod.

## 2. Senarai Skrin
| ID | Skrin (laluan) | Role | Feature | Tujuan | Data (rujuk BSD) |
|----|----------------|------|---------|--------|------------------|
| S-01 | Utama (`/`) | R-06 | F-01 | Senarai borang dibuka | forms |
| S-02 | Syarat borang (`/b/:slug`) | R-06 | F-01, F-02 | Pengenalan, syarat, dokumen perlu disediakan | forms, form_versions |
| S-03 | Isi borang (`/b/:slug/isi`) | R-06 | F-02, F-03, F-04, F-05, F-20 | Soalan, dokumen, persetujuan, tandatangan, OTP | form_versions, otp_codes, drafts, files |
| S-04 | Berjaya | R-06 | F-05 | No. rujukan, muat turun PDF | applications |
| S-05 | Semak status (`/semak`) | R-06 | F-03, F-06 | E-mel, OTP, senarai permohonan sendiri | applications, otp_codes |
| S-06 | Pengesahan (`/sah/#token`) | R-06 | F-12 | Setuju/tidak, bank, alamat, tandatangan | confirm_tokens, donations, confirmations |
| S-07 | Notis privasi (`/privasi`) | R-06 | F-20 | Notis PDPA | settings |
| S-10 | Log masuk (`/admin/login`) | R-01 hingga R-05 | F-07 | Butang Google | users, sessions |
| S-11 | Dashboard | R-01 hingga R-05 | F-16 | Kad KPI, carta, kes tertunggak, amaran sistem | applications, donations, payments, reports |
| S-12 | Senarai permohonan | R-01 hingga R-05 | F-08 | Carian, tapisan, lencana berulang | applications, app_identifiers |
| S-13 | Butiran & tindakan | R-01 hingga R-05 | F-08, F-09, F-10, F-11, F-13, F-14, F-18, F-20 | Maklumat, dokumen, sejarah, butang tindakan ikut status dan role | applications, files, decisions, donations, confirmations, payments, reports |
| S-14 | Daftar manual | R-01, R-02 | F-18, F-04 | Borang kertas | applications, files |
| S-15 | Urus borang | R-01, R-02 | F-15 | Buka/tutup, tarikh, theme, nombor, salin, pautan | forms |
| S-16 | Pembina borang | R-01, R-02 | F-15, F-02 | Seksyen, soalan, dokumen, pratonton dua theme, publish | forms, form_versions |
| S-17 | Pengguna | R-01 | F-19, F-07 | Tambah, role, nyahaktif | users |
| S-18 | Pegawai & tetapan | R-01 | F-19 | Penandatangan, e-mel notifikasi, tempoh | officers, settings |
| S-19 | Sambungan Google | R-01 | F-19 | Sambung akaun, uji Drive dan e-mel, muat naik Borang 13 | google_connection, settings, email_outbox |
| S-20 | Export & backup | R-01, R-02, R-05 (backup: R-01) | F-17, F-20 | PDF, Excel, CSV | applications dan jadual berkaitan |
| S-21 | Audit log | R-01 | F-20 | Siapa buat apa | audit_log |

## 3. Key User Journeys

### Hantar permohonan (R-06)
1. S-01 pilih borang. Jika tutup, papar "Permohonan ditutup".
2. S-02 baca syarat, tekan Mula.
3. S-03 isi soalan, pilih fail, setuju deklarasi, tandatangan.
4. Tekan "Hantar kod", lepasi Turnstile, masukkan OTP. Salah: mesej ralat; 5 kali: minta kod baru.
5. Server cipta draf, browser upload fail satu per satu, kemudian finalize.
6. Server sahkan semua jawapan dan dokumen wajib, beri no. rujukan, hantar e-mel. Gagal: draf kekal 1 jam, pemohon boleh cuba semula.
7. S-04 papar nombor; browser jana PDF dan upload.

### Semak status (R-06)
1. S-05 masukkan e-mel. Mesej sama dipapar sama ada e-mel wujud atau tidak.
2. Masukkan OTP, papar no. rujukan, borang, tarikh, status.

### Pengesahan penerimaan (R-06)
1. Buka pautan dalam e-mel (token selepas `#`, supaya tak masuk log server).
2. Papar jumlah / barangan diluluskan.
3. Pilih SETUJU atau TIDAK SETUJU. Jika bentuk WANG atau WANG DAN BARANGAN dan setuju, bank wajib.
4. Tandatangan, hantar. Pautan terus tak sah selepas itu.

### Saringan (R-02)
1. S-12 tapis "Baru / Saringan", buka S-13.
2. Semak dokumen, tetapkan PIC.
3. "Hantar ke mesyuarat" atau "Minta dokumen" (catatan wajib, e-mel pilihan).

### Mesyuarat (R-03)
1. Buka kes "Proses Mesyuarat".
2. Pilih keputusan, kaedah, tarikh, catatan. Jika LULUS: bentuk sumbangan, jumlah, barangan, tujuan, pembekal.

### Surat (R-04)
1. Buka kes "Tunggu Tandatangan Surat".
2. Pilih pegawai, tandatangan, jana PDF, hantar. Atau pulangkan ke mesyuarat dengan sebab.

### Kewangan (R-05)
1. "Proses Kewangan": sediakan KEW-04 (barangan ditarik automatik) atau tanda tiada implikasi.
2. "Tunggu Bayaran": rekod tarikh, no. transaksi, resit, atau serahan barang.

### Bina borang (R-02)
1. S-15 "Borang Baharu" atau "Salin borang".
2. S-16 isi kod, nama, format rujukan (mesti ada `{N}`), jenis pemohon (individu/pertubuhan). Seksyen "Maklumat Asas" (nama, IC/no. pendaftaran, telefon, e-mel, alamat) sudah tersedia dan dikunci.
3. Tambah syarat, soalan (teks pendek, teks panjang, nombor, wang, tarikh, pilihan satu, pilihan banyak, IC, telefon), dokumen wajib/pilihan.
4. Pilih theme, pratonton, Publish. Salin pautan.
5. Ubah borang yang dah publish menghasilkan versi baharu; permohonan lama kekal ikut versi asal.

## 4. App Flow Diagram (status)
```mermaid
flowchart TD
  A[BARU] -->|lengkap| M[MESYUARAT]
  A -->|minta dokumen| SS[SEMAKAN_SEMULA]
  SS -->|lengkap| M
  M -->|semakan semula| SS
  M -->|lulus atau tidak lulus| TP[TUNGGU_PENGARAH]
  TP -->|pulang| M
  TP -->|surat tidak lulus| X[DITOLAK]
  TP -->|surat lulus| TS[TUNGGU_PENGESAHAN]
  TS -->|tidak setuju| TX[TIDAK_SETUJU]
  TS -->|setuju| TK[TUNGGU_KEWANGAN]
  TK -->|pulang| M
  TK -->|KEW-04 atau tiada implikasi| TB[TUNGGU_BAYARAN]
  TB -->|laporan wajib| TL[TUNGGU_LAPORAN]
  TB -->|tiada laporan| OK[SELESAI]
  TL -->|laporan diterima| OK
```
Override oleh R-01 (F-18) boleh tukar ke mana-mana status dengan catatan wajib.

## 5. Navigasi
| Menu | R-01 | R-02 | R-03 | R-04 | R-05 |
|---|---|---|---|---|---|
| Dashboard (S-11) | ya | ya | ya | ya | ya |
| Permohonan (S-12, S-13) | ya | ya | ya | ya | ya |
| Daftar manual (S-14) | ya | ya | - | - | - |
| Borang (S-15, S-16) | ya | ya | - | - | - |
| Export (S-20) | ya | ya | - | - | ya |
| Pengguna, Tetapan, Google (S-17 hingga S-19) | ya | - | - | - | - |
| Audit log (S-21) | ya | - | - | - | - |

## 6. Keadaan Khas
- **Kosong:** "Tiada permohonan untuk tapisan ini" dengan butang buang tapisan.
- **Loading:** skeleton; butang hantar dikunci supaya tak dihantar dua kali.
- **Rangkaian gagal semasa upload:** cuba semula fail yang gagal sahaja.
- **Status dah diubah orang lain:** "Kes ini telah dikemas kini. Muat semula."
- **Sesi tamat:** ke S-10.
- **Tiada kebenaran:** halaman 403 tanpa data.
- **Akaun Google terputus:** sepanduk merah di S-11 untuk R-01.
- **Telefon:** jadual jadi senarai kad; borang satu lajur; ruang tandatangan penuh lebar.

## 7. Notifikasi & Automasi
| Bila | Kepada |
|---|---|
| Minta OTP | Pemohon |
| Permohonan diterima | Pemohon dan e-mel admin |
| Dokumen diperlukan | Pemohon (pilihan) |
| Surat ditandatangani (dengan Borang 13 jika lulus) | Pemohon |
| Pengesahan diterima | Kewangan dan admin |
| KEW-04 diluluskan | Kewangan |
| Bantuan disalurkan | Pemohon |
| 3 hari tiada pengesahan | Pemohon dan admin (sekali) |
| Hampir tarikh akhir laporan | Pemohon (sekali) |
| Cron harian | Cuba semula e-mel gagal, buang draf dan OTP luput |
