# Manual ringkas staff

Log masuk di `https://<alamat>/admin` dengan akaun Google yang didaftarkan. Skrin mudah alih dan komputer sama sahaja.

## Siapa buat apa

| Peranan | Boleh |
|---|---|
| ADMIN | Lihat semua kes, semak dokumen, hantar ke mesyuarat, minta dokumen, set PIC, daftar manual, urus borang, rekod bayaran/serahan, terima laporan |
| MESYUARAT | Lihat kes yang telah sampai peringkat mesyuarat, rekod keputusan (lulus/tidak lulus, jumlah) |
| PENGARAH | Tandatangan surat keputusan, pulangkan ke mesyuarat |
| KEWANGAN | Isi KEW-04, rekod bayaran dan serahan, lihat maklumat bank |
| SUPERADMIN | Semua di atas, pengguna, pegawai, tetapan, sambungan Google, audit log, backup, override status |

## Aliran satu kes
1. **Baru**: pemohon hantar borang. ADMIN semak dokumen, kemudian **Hantar ke mesyuarat** atau **Minta dokumen tambahan** (e-mel dihantar kepada pemohon).
2. **Mesyuarat**: rekod **Lulus** (isi jenis bantuan, jumlah wang atau senarai barangan, tujuan, pembekal jika bayaran terus) atau **Tidak lulus**.
3. **Pengarah**: tandatangan surat. Sistem jana PDF, hantar kepada pemohon bersama pautan pengesahan (sah 14 hari, sekali guna).
4. **Pemohon sahkan** melalui pautan: setuju (beri maklumat bank/alamat dan tandatangan) atau tidak setuju (beri sebab).
5. **Kewangan**: isi KEW-04 (disahkan dan diluluskan oleh pegawai bertanda), rekod bayaran atau serahan, muat naik resit.
6. Jika borang perlukan laporan penajaan, kes jadi **Tunggu Laporan**. E-mel "Bantuan disalurkan" kepada pemohon mengandungi pautan khas untuk muat turun Borang 13 dan muat naik laporan (Borang 13 yang diisi, gambar, resit). Sistem hantar satu peringatan dengan pautan baharu beberapa hari sebelum tarikh akhir.
   - Bila pemohon tekan Hantar, admin dapat e-mel. Fail laporan ada di bahagian Dokumen (jenis Laporan). Kes **tidak** selesai sendiri: semak dulu, kemudian tekan **Laporan diterima**.
   - Jika pemohon hilang pautan, tekan **Hantar semula pautan** pada kad Laporan penajaan. Pautan lama terus tidak sah.
   - Jika pemohon hantar laporan secara lain (e-mel, serahan tangan), staff boleh muat naik fail sendiri semasa tekan **Laporan diterima**.
   Kes lain terus **Selesai**.

## Perkara yang perlu diingat
- Semua perubahan status direkodkan (siapa, bila, nota).
- **Papar IC penuh** dan **Papar bank** direkodkan dalam audit log. Gunakan bila perlu sahaja.
- Dua orang ubah kes yang sama serentak: yang kedua dapat mesej "Kes ini telah dikemas kini. Muat semula."
- Amaran **Berulang** bermaksud IC, no. pendaftaran atau telefon sama pernah memohon dalam tempoh amaran (lalai 6 bulan).
- **Daftar manual** untuk permohonan kertas atau WhatsApp: hanya nama wajib, dokumen boleh dimuat naik kemudian.
- Jika e-mel gagal dihantar, ia disimpan dan dicuba semula setiap hari. Lihat senarai di Sambungan Google.
- **Override status** (SUPERADMIN sahaja) perlukan sebab dan tidak melalui aliran biasa; guna untuk membetulkan kesilapan.

## Borang
- **Borang**: buka/tutup, tarikh, theme, format no. rujukan, pautan awam.
- **Bina**: ubah tajuk, soalan, pilihan, dokumen. Terbitkan versi baharu; permohonan lama kekal pada versi asal. Soalan jadual, bersyarat dan skim sedia ada tidak boleh dicipta atau dibuang dari skrin ini.
- No. rujukan seterusnya tidak boleh dikurangkan selepas ada permohonan.

## Export
Export & backup: pilih tapisan, Sediakan data, kemudian CSV, Excel atau PDF. Data IC dimask. Setiap export direkodkan.
