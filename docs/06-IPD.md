# IPD: Sistem Permohonan Bantuan MCM (v3)

## 1. Overview
Bina fasa demi fasa di staging. Risiko teknikal terbesar (had CPU, upload Drive, e-mel Gmail) diuji dahulu sebelum bina skrin.

## 2. Goals
Siap bila semua F-01 hingga F-20 lulus kriteria PRD, ujian keselamatan lulus, sistem live di production, dan MCM sudah terima latihan.

## 3. Prasyarat
| Perkara | Siapa |
|---|---|
| Akaun Gmail baharu khas MCM + 2-Step Verification | MCM |
| Akaun Cloudflare dan GitHub (milik MCM jika boleh) | MCM / Ruz |
| Projek Google Cloud | Ruz |
| Repo `mcmbaru` ditukar kepada private | Ruz |
| Logo asal, PDF Borang 13, senarai staff + e-mel + role | MCM |
| Teks notis privasi diluluskan | MCM |

## 4. Fasa Pelaksanaan
Anggaran ialah andaian untuk vibe coding termasuk QA, bukan janji.

| Fasa | Kerja | Feature | Hasil boleh diuji | Anggaran |
|---|---|---|---|---|
| 0 | Setup dan ujian risiko | F-19 | Fail 3 MB masuk Drive, e-mel berlampiran sampai | 1 hari |
| 1 | Auth, role, pengguna, audit | F-07, F-19, F-20 | Log masuk ikut role | 1-2 hari |
| 2 | Theme, laman utama, enjin borang | F-01, F-02 | 6 borang dipapar dalam dua theme | 2-3 hari |
| 3 | OTP, upload, hantar, PDF, semak status | F-03, F-04, F-05, F-06 | Permohonan sampai dalam D1 dan Drive | 2-3 hari |
| 4 | Senarai, butiran, saringan, mesyuarat, surat | F-08, F-09, F-10, F-11 | Kes bergerak sampai surat dihantar | 2-3 hari |
| 5 | Pengesahan, kewangan, laporan, cron, manual | F-12, F-13, F-14, F-18 | Kes sampai SELESAI | 2 hari |
| 6 | Urus dan bina borang | F-15 | Borang baharu terima permohonan | 2-3 hari |
| 7 | Dashboard, export, backup | F-16, F-17, F-20 | Angka sepadan dengan export | 1-2 hari |
| 8 | Ujian keselamatan, deploy, serahan | semua | Live | 2 hari |

## 5. Senarai Task
**Fasa 0**
- [ ] 0.1 Struktur projek (React, Vite, Hono, wrangler), kod lama ke `legacy/`
- [ ] 0.2 D1 staging, `0001_init.sql`, `0002_seed.sql` (BSD 3 dan 6)
- [ ] 0.3 OAuth client dan sambungan akaun sistem (F-19, S-19)
- [ ] 0.4 Spike: upload 3 MB ke Drive dan e-mel dengan lampiran; ukur CPU time. Jika lebih 10 ms, berhenti dan bentang pilihan (TRD 7)

**Fasa 1**
- [ ] 1.1 Log masuk Google, sesi, bootstrap superadmin (F-07, S-10)
- [ ] 1.2 `requireStaff` dan `scopeFor` dengan ujian untuk setiap role (BSD 4)
- [ ] 1.3 Pengguna, pegawai, tetapan (F-19, S-17, S-18)
- [ ] 1.4 Modul encryption, HMAC, audit log, header keselamatan (F-20, S-21)

**Fasa 2**
- [ ] 2.1 Mockup S-01 dan S-03 kedua-dua theme, **tunggu kelulusan** (DBD)
- [ ] 2.2 Token theme dan komponen asas
- [ ] 2.3 S-01, S-02 hanya borang BUKA dan dalam tarikh (F-01)
- [ ] 2.4 Enjin borang: semua jenis medan, bersyarat, jadual, skim (F-02, S-03)
- [ ] 2.5 Tukar 2.13 kepada definisi borang dan bandingkan medan satu per satu
- [ ] 2.6 Notis privasi dan persetujuan (F-20, S-07)

**Fasa 3**
- [ ] 3.1 OTP dan Turnstile (F-03)
- [ ] 3.2 Draf, upload, validasi fail (F-04)
- [ ] 3.3 Finalize, validasi jawapan, nombor rujukan, tandatangan, PDF (F-05, S-04)
- [ ] 3.4 E-mel outbox
- [ ] 3.5 Semak status (F-06, S-05)

**Fasa 4**
- [ ] 4.1 Senarai, carian, pengesanan berulang (F-08, S-12)
- [ ] 4.2 Butiran, masking IC, muat turun fail (F-08, F-20, S-13)
- [ ] 4.3 Mesin status dengan ujian semua peralihan sah dan tidak sah
- [ ] 4.4 Saringan (F-09), mesyuarat (F-10), surat dan Borang 13 (F-11)

**Fasa 5**
- [ ] 5.1 Pengesahan melalui token (F-12, S-06)
- [ ] 5.2 KEW-04, bayaran, serahan (F-13)
- [ ] 5.3 Laporan dan cron peringatan (F-14)
- [ ] 5.4 Daftar manual dan override (F-18, S-14)

**Fasa 6**
- [ ] 6.1 Urus borang: buka/tutup, tarikh, theme, nombor, salin (F-15, S-15)
- [ ] 6.2 Pembina borang, pratonton, versi (F-15, S-16)

**Fasa 7**
- [ ] 7.1 Dashboard (F-16, S-11)
- [ ] 7.2 Export PDF, Excel, CSV dengan perlindungan formula (F-17, S-20)
- [ ] 7.3 Backup (F-20)

**Fasa 8**
- [ ] 8.1 Jalankan pelan testing
- [ ] 8.2 Production: database, secrets, migration, akaun Google
- [ ] 8.3 Manual ringkas staff dan latihan

## 6. Pelan Testing
| Ujian | Cara | Lulus bila |
|---|---|---|
| Login setiap role | R-01 hingga R-05 | Menu betul |
| E-mel tak berdaftar | Log masuk Google lain | Ditolak |
| API tanpa sesi | Panggil terus | 401, tiada data |
| Akses silang role | R-03 minta data bank | Tiada dalam response |
| Skop baris | R-05 minta kes BARU | 403 |
| Semak status orang lain | Tanpa OTP | Tiada data |
| Teka OTP | 6 cubaan | Dikunci |
| Fail berbahaya | HTML dinamakan `.pdf`, fail 4 MB | Ditolak |
| Formula | Nama `=1+1`, export | Kekal teks |
| XSS | `<script>` dalam jawapan | Dipapar sebagai teks |
| Pautan pengesahan | Guna dua kali, guna selepas luput | Ditolak |
| Serentak | 20 hantaran; dua staff proses kes sama | Nombor unik; seorang ditolak |
| Token Google dibatalkan | Revoke akses | Amaran, e-mel dalam giliran |
| Mobile | Telefon 360px | Tiada skrol mendatar |
| Pulih | Restore Time Travel di staging | Data kembali |

## 7. Deployment (langkah asas)
Nama menu mungkin berubah sedikit; Claude akan pandu masa setup.
1. **GitHub:** buka repo `mcmbaru` → Settings → Change visibility → Private.
2. **Cloudflare:** Storage & Databases → D1 → Create → nama `mcm-prod`, lokasi Asia-Pacific. Salin Database ID, letak dalam `wrangler.jsonc`.
3. **Cloudflare:** Workers & Pages → Create → Import a repository → pilih `mcmbaru`. Isi deploy command daripada TRD 9.
4. **Cloudflare:** Turnstile → Add widget → salin site key dan secret key.
5. **Google Cloud Console:** New Project → enable Google Drive API dan Gmail API.
6. **Google Cloud Console:** OAuth consent screen → External → isi nama, e-mel, pautan `/privasi` → Publish (In production).
7. **Google Cloud Console:** Credentials → Create OAuth client ID → Web application → redirect URI: `https://<alamat>/api/auth/callback` dan `https://<alamat>/api/google/callback`.
8. **Cloudflare:** Worker → Settings → Variables and Secrets → tambah semua secret dalam TRD 6. Salin `DATA_KEY` dan simpan di tempat selamat.
9. Buka sistem, log masuk dengan e-mel superadmin.
10. S-19: sambung akaun Gmail MCM, uji Drive dan e-mel, upload Borang 13.
11. S-17, S-18: tambah staff dan pegawai. S-15: semak dan buka borang.

Jangan sekali-kali hantar secret atau password dalam chat.

## 8. Milestone
| Milestone | Tarikh sasaran | Pemilik | Status |
|---|---|---|---|
| M1 Ujian risiko lulus (Fasa 0) | belum ditetapkan | Ruz | belum |
| M2 Mockup diluluskan | belum ditetapkan | MCM | belum |
| M3 Pemohon boleh hantar (Fasa 3) | belum ditetapkan | Ruz | belum |
| M4 Flow penuh (Fasa 5) | belum ditetapkan | Ruz | belum |
| M5 Live (Fasa 8) | belum ditetapkan | Ruz + MCM | belum |

## 9. Serahan & Revisi
Serahan: pautan sistem, akses repo dan akaun, manual ringkas, satu sesi latihan. Cadangan: satu pusingan revisi termasuk. Add-on: WhatsApp/SMS, pemohon tanpa e-mel, upload semula dokumen oleh pemohon, pembina borang lanjutan, custom domain setup.

## 10. Risiko
| Risiko | Cara kurangkan |
|---|---|
| Had 10 ms CPU | Uji di Fasa 0; pilihan USD5/bulan atau pautan |
| Refresh token Google terbatal | Status Production, amaran, outbox |
| `DATA_KEY` hilang | Salinan disimpan MCM sebelum data sebenar masuk |
| Drive penuh | Amaran 80% |
| Skop melebar (pembina borang) | Ikut PRD seksyen 6 |
| Satu orang sahaja faham sistem | Akaun milik MCM, manual, repo kemas |

## Arahan untuk AI coding tool
> Baca 01-PRD.md hingga 06-IPD.md. Bina sistem mengikut IPD, mulakan dengan Fasa 0. Selepas setiap fasa, berhenti, ringkaskan apa yang siap dan cara untuk test, dan tunggu saya sahkan sebelum sambung. Jangan ubah skop atau skema tanpa tanya.
