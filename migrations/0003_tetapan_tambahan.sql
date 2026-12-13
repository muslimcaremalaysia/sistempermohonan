-- 0003: tetapan tambahan (S-07 notis privasi, kes tertunggak).
INSERT INTO settings (key, value, description) VALUES ('notis_privasi', '## Notis Privasi (DRAF: perlu diluluskan oleh MCM sebelum digunakan)

## Siapa kami
Muslim Care Malaysia Society (MCM) mengumpul dan memproses data peribadi melalui sistem ini untuk menilai dan menyalurkan bantuan kebajikan.

## Data yang dikumpul
Nama, nombor kad pengenalan, alamat, nombor telefon, e-mel, maklumat pendapatan dan tanggungan, dokumen sokongan, dan (bagi program tertentu) maklumat kesihatan. Maklumat akaun bank diminta hanya jika bantuan berbentuk wang.

## Tujuan
Menyemak dan menilai kelayakan, menghubungi pemohon, menyalurkan bantuan, memantau laporan penajaan dan menyimpan rekod pengurusan.

## Siapa boleh melihat data anda
Hanya pegawai MCM yang berdaftar mengikut peranan: urusetia (semua maklumat permohonan), ahli mesyuarat dan pengarah (maklumat penilaian tanpa akaun bank), dan bahagian kewangan (maklumat yang diperlukan untuk bayaran, termasuk akaun bank). Setiap akses kepada data sensitif direkodkan.

## Maklumat kesihatan
Jika borang meminta maklumat kesihatan, anda akan diminta memberi persetujuan berasingan. Anda boleh menolak, tetapi permohonan mungkin tidak dapat dinilai.

## Penyimpanan dan pemindahan data
Data disimpan dalam perkhidmatan Cloudflare (pangkalan data) dan Google (storan dokumen dan e-mel). Pelayan perkhidmatan ini mungkin terletak di luar Malaysia. Nombor kad pengenalan, alamat, jawapan borang dan nombor akaun disimpan dalam bentuk disulitkan.

## Tempoh penyimpanan
Rekod disimpan selama [TEMPOH AKAN DITETAPKAN OLEH MCM]. Selepas itu data akan dipadam atau dinyahkenal.

## Hak anda
Anda boleh meminta akses kepada, atau pembetulan, data peribadi anda dengan menghubungi MCM melalui e-mel atau telefon yang tertera di laman web ini.

## Tiada cookie pengiklanan
Sistem ini tidak menggunakan alat penjejakan pihak ketiga. Fon dihos sendiri; hanya perkhidmatan anti-spam Cloudflare Turnstile dipanggil semasa anda meminta kod pengesahan e-mel.', 'Teks notis privasi S-07. DRAF sehingga diluluskan MCM.');
INSERT INTO settings (key, value, description) VALUES ('overdue_days', '14', 'Kes belum bergerak lebih daripada N hari dianggap tertunggak (dashboard)');
