# PRD: Sistem Permohonan Bantuan MCM (v3)
Tarikh: 08/12/2026 | Versi: 1.0 | Pemilik: Muslim Care Malaysia Society (MCM) | Pembangun: AnnurPro Solutions

## 1. Overview
Sistem web untuk orang awam dan pertubuhan memohon bantuan MCM, dan untuk staff MCM memproses permohonan dari saringan sampai laporan penajaan. Ia dibina semula daripada repo `marketingjawityre-art/mcmbaru` (HTML + Apps Script + Sheets). Flow kerja sedia ada dikekalkan, asas teknikal dan rupa diganti.

## 2. Masalah Semasa (hasil bacaan code, bukan ujian sistem live)
- Semak status boleh dibuat sesiapa yang tahu e-mel, telefon atau nombor rujukan.
- Input pengguna boleh jadi formula dalam Google Sheet.
- Had saiz fail hanya disemak di browser.
- Semua role staff menerima semua data, termasuk IC dan akaun bank.
- Borang yang ditutup masih dipaparkan kepada pemohon.
- Soalan borang ditulis dalam code, admin tak boleh bina borang sendiri.
- Seluruh sheet dibaca berulang kali, jadi lembap bila rekod bertambah.

Sistem lama belum dipakai MCM, jadi tiada data untuk dipindahkan.

## 3. Product Goal
1. Pemohon boleh hantar permohonan lengkap dari telefon tanpa akaun.
2. Admin boleh buka, tutup dan bina borang tanpa ubah code.
3. Setiap role hanya nampak data yang diperlukan, dan setiap tindakan direkod.
4. Pengurusan nampak status keseluruhan pada satu dashboard dan boleh export.
5. Kos bulanan RM0 selagi penggunaan dalam had percuma.

## 4. Pengguna & Role
| ID | Role | Siapa | Apa yang mereka perlu buat |
|----|------|-------|----------------------------|
| R-01 | SUPERADMIN | Pemilik sistem | Semua, termasuk pengguna, tetapan, override status |
| R-02 | ADMIN | Urusetia MCM | Saringan, daftar manual, urus borang, laporan |
| R-03 | MESYUARAT | Setiausaha / ahli mesyuarat | Rekod keputusan dan bentuk sumbangan |
| R-04 | PENGARAH | Pengarah / penandatangan | Tandatangan surat maklum balas |
| R-05 | KEWANGAN | Bahagian kewangan | KEW-04, bayaran, serahan |
| R-06 | PEMOHON | Individu / pertubuhan (tanpa akaun) | Mohon, semak status, sahkan penerimaan |

Seorang staff boleh pegang lebih daripada satu role.

## 5. Features
| ID | Feature | Penerangan | Role | Keutamaan | Hasil dijangka |
|----|---------|-----------|------|-----------|----------------|
| F-01 | Laman utama & senarai borang | Papar borang yang sedang dibuka sahaja | R-06 | Wajib | Borang tutup tak boleh dimohon |
| F-02 | Enjin borang dinamik | Render borang daripada definisi dalam database, termasuk soalan bersyarat, jadual, pilihan skim | R-06 | Wajib | Borang 2.01, 2.02, 2.03, 2.04, 2.13, 2.26 kekal soalannya |
| F-03 | OTP e-mel & anti-spam | Kod 6 digit, had percubaan, Turnstile | R-06 | Wajib | E-mel disahkan sebelum hantar |
| F-04 | Muat naik dokumen | PDF/JPG/PNG, maksimum 3 MB, disemak di server, disimpan di Drive private | R-06, R-02 | Wajib | Tiada pautan awam |
| F-05 | Tandatangan, PDF & no. rujukan | Tandatangan digital, PDF borang, nombor ikut format setiap borang | R-06 | Wajib | Nombor unik walaupun hantar serentak |
| F-06 | Semak status (OTP) | Masuk e-mel, sahkan OTP, nampak permohonan sendiri | R-06 | Wajib | Orang lain tak boleh semak |
| F-07 | Log masuk staff & role | Log masuk Google, e-mel mesti didaftarkan | R-01 hingga R-05 | Wajib | Akses ikut role, disemak di server |
| F-08 | Senarai & butiran permohonan | Carian, tapisan, sejarah, amaran pemohon berulang 6 bulan | R-01 hingga R-05 | Wajib | Staff nampak kes ikut role |
| F-09 | Saringan | Tetapkan PIC, hantar ke mesyuarat atau minta dokumen | R-02 | Wajib | Status berubah dan direkod |
| F-10 | Mesyuarat & sumbangan | LULUS / TIDAK LULUS / SEMAKAN SEMULA, catatan, kaedah, bentuk sumbangan, senarai barangan | R-03, R-02 | Wajib | Barangan lulus dibawa ke surat dan KEW-04 |
| F-11 | Surat maklum balas | Pengarah tandatangan, PDF dihantar ke pemohon, Borang 13 dilampirkan; boleh pulangkan ke mesyuarat | R-04 | Wajib | E-mel diterima pemohon |
| F-12 | Pengesahan penerimaan | Pautan khas bertempoh, maklumat bank, tandatangan | R-06 | Wajib | Sekali hantar sahaja |
| F-13 | Kewangan & saluran | MCM-KEW-04, rekod bayaran/serahan, resit; boleh pulangkan ke mesyuarat | R-05, R-02 | Wajib | Jejak penuh |
| F-14 | Laporan penajaan & peringatan | Terima Borang 13, peringatan automatik harian | R-02 | Wajib | Peringatan dihantar sekali |
| F-15 | Urus & bina borang | Buka/tutup, tarikh, bina baharu, salin, pilih theme Klasik atau Futuristik, nombor rujukan | R-02, R-01 | Wajib | Borang baharu live tanpa code |
| F-16 | Dashboard | Bilangan ikut status/borang/bulan, RM diluluskan vs disalurkan, kes tertunggak | R-01 hingga R-05 | Penting | Angka sepadan dengan senarai |
| F-17 | Export | PDF, Excel, CSV ikut tapisan | R-01, R-02, R-05 | Penting | Direkod dalam audit log |
| F-18 | Daftar manual & override | Masukkan borang kertas, tukar status dengan sebab | R-02 (daftar), R-01 (override) | Wajib | Sumber ditanda MANUAL |
| F-19 | Tetapan sistem | Pengguna, pegawai, tetapan umum, sambungan akaun Google | R-01 | Wajib | Tiada nilai ditulis dalam code |
| F-20 | Keselamatan & PDPA | Encryption, masking, audit log, notis privasi, backup | Semua | Wajib | Lulus pelan testing IPD |

## 6. Di Luar Skop (versi ini)
- Pemohon tanpa e-mel melalui online (ditangguhkan; guna F-18 daftar manual).
- WhatsApp atau SMS automatik.
- Akaun / password untuk pemohon.
- Drag and drop penuh. Admin tak boleh **cipta** soalan jenis jadual, soalan bersyarat atau pilihan skim yang baharu. Yang sedia ada kekal berfungsi, boleh ubah label, susun atau buang.
- Reka bentuk PDF sendiri oleh admin.
- Pembayaran online / integrasi bank.
- Upload semula dokumen oleh pemohon melalui sistem (kekal melalui e-mel). Add-on berpotensi.

## 7. Kriteria Penerimaan
| Feature | Dianggap siap bila |
|---|---|
| F-01 | Borang ditutup hilang dari senarai, dan pautan terus papar "Permohonan ditutup" |
| F-02 | 6 borang sedia ada dipapar dengan semua soalan dan dokumen, disemak satu per satu |
| F-03 | Tanpa OTP sah, server tolak penghantaran; 5 kali salah dikunci |
| F-04 | Fail 4 MB atau jenis lain ditolak walaupun dihantar terus ke API |
| F-05 | 20 penghantaran serentak hasilkan 20 nombor berbeza |
| F-06 | Tiada data dipulangkan sebelum OTP sah |
| F-07 | E-mel tak didaftar ditolak; staff dinyahaktif hilang akses serta-merta |
| F-08 | Role R-03 tak terima akaun bank dalam response API |
| F-09 hingga F-14 | Satu kes ujian jalan dari BARU hingga SELESAI, juga cabang TIDAK LULUS, SEMAKAN SEMULA, TIDAK SETUJU |
| F-15 | Admin bina borang baharu dengan soalan teks, nombor, tarikh, pilihan dan dokumen wajib, publish, dan terima satu permohonan |
| F-16, F-17 | Jumlah dashboard sama dengan jumlah baris export |
| F-18 | Daftar manual dapat nombor rujukan; override tanpa sebab ditolak |
| F-19 | Superadmin boleh tambah pengguna dan sambung akaun Google tanpa ubah code |
| F-20 | IC tersimpan dalam bentuk encrypted, dipapar bertopeng, bukaan penuh direkod |

## 8. Andaian
1. Akaun Gmail **baharu khas** milik MCM akan digunakan untuk Drive dan e-mel, dengan 2-Step Verification.
2. Setiap staff ada akaun Google sendiri untuk log masuk.
3. "Kekal" bermaksud: setiap borang boleh dipilih paparan **Klasik** (rupa sekarang) atau **Futuristik**. Soalan dan format PDF rasmi sama untuk kedua-dua.
4. Borang 2.20 (Ringkasan Eksekutif Bencana) kekal untuk daftar manual sahaja; admin boleh bina versi online kemudian.
5. Tiada deadline ditetapkan.
6. Permohonan kurang daripada 50 sehari.

## 9. Soalan Terbuka (untuk MCM)
1. Berapa tahun rekod disimpan, khususnya permohonan ditolak?
2. Siapa orang yang bertanggungjawab jika berlaku kebocoran data?
3. Adakah 2.20 perlu borang online?
4. Fail PDF rasmi Borang 13 versi terkini.
5. Adakah PDPA terpakai kepada MCM? Perlu disahkan penasihat undang-undang; sistem dibina seolah-olah terpakai.

## 10. Changelog
| Tarikh | Perubahan |
|--------|-----------|
| 08/12/2026 | Versi 1.0 |
