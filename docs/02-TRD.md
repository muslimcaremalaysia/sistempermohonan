# TRD: Sistem Permohonan Bantuan MCM (v3)

## 1. Overview
Satu Cloudflare Worker menghidang frontend React (static assets) dan API. Data disimpan di Cloudflare D1. Worker memanggil Google Drive API dan Gmail API terus (stack A, tanpa Apps Script). Code di GitHub private, push ke `main` akan auto deploy.

## 2. Technical Goals
- Mesra telefon (lebar 360px ke atas), Chrome, Safari, Edge terkini.
- Halaman pemohon dibuka dalam beberapa saat pada rangkaian 4G.
- Online sahaja (tiada offline; data peribadi tak disimpan dalam browser).
- Hosting RM0.

## 3. Technology Stack
| Layer | Teknologi | Fungsi | Sebab |
|-------|-----------|--------|-------|
| Frontend | React + TypeScript + Vite | Laman awam dan panel staff | Komponen boleh diguna semula untuk enjin borang |
| Styling | Tailwind CSS (di-build, bukan CDN) | Dua theme | CSS variable senang tukar theme |
| API | Cloudflare Workers + Hono | Semua logik dan semakan role | Ringan, satu tempat dengan frontend |
| Database | Cloudflare D1 (SQLite) | Semua rekod | SQL sebenar, percuma |
| Auth staff | Google Sign-In (OAuth 2.0, `openid email profile`) | Log masuk | Tiada password disimpan |
| Auth pemohon | OTP e-mel + token pautan | Hantar, semak, sahkan | Tak perlu akaun |
| Storan fail | Google Drive API, skop `drive.file` | Lampiran dan PDF | Sistem hanya boleh capai fail yang ia cipta |
| E-mel | Gmail API, skop `gmail.send` | OTP dan notifikasi | Had lebih tinggi daripada MailApp |
| Jadual automatik | Cron Triggers, `0 1 * * *` (9 pagi MYT) | Peringatan, bersih draf | Percuma |
| Anti-bot | Cloudflare Turnstile | Borang OTP | Elak kuota e-mel dihabiskan |
| PDF | Dijana di browser (templat dipindahkan daripada sistem lama) | Borang, surat, pengesahan, KEW-04 | Kekal format rasmi dan jimat CPU Worker |
| Excel/CSV | ExcelJS di browser | Export | Tak guna CPU server |
| Ujian | Vitest + Playwright | Logik status dan flow utama | Elak regression |

## 4. Seni Bina
```mermaid
flowchart LR
  P[Pemohon] --> W[Cloudflare Worker<br/>React + API]
  S[Staff] --> W
  W --> D[(D1)]
  W --> G1[Google Drive API]
  W --> G2[Gmail API]
  S -. log masuk .-> O[Google OAuth]
  GH[GitHub private] -->|push main| W
  C[Cron 9 pagi] --> W
```

## 5. Authentication & Authorization
**Staff**
- OAuth authorization code flow dengan `state` dan PKCE. Server sahkan `id_token` (issuer, audience, expiry, `email_verified`).
- E-mel mesti wujud dan aktif dalam `users`.
- Sesi disimpan di D1; cookie `HttpOnly; Secure; SameSite=Lax`; tamat selepas 8 jam.
- Role dan status aktif dibaca dari database **setiap request**.
- SUPERADMIN pertama datang dari secret `BOOTSTRAP_SUPERADMIN_EMAIL`, hanya jika jadual `users` kosong.

**Pemohon**
- OTP 6 digit (guna `crypto.getRandomValues`), disimpan sebagai HMAC, sah 10 minit, maksimum 5 cubaan, maksimum 5 kod sejam setiap e-mel, dan had harian keseluruhan (tetapan).
- Selepas OTP sah: token sementara untuk draf (1 jam) atau semak status (15 minit).
- Pautan pengesahan: token rawak 256-bit, disimpan sebagai hash, sah 14 hari (boleh ubah), sekali guna. Staff boleh jana semula.

**Akaun Google sistem**
- SUPERADMIN tekan "Sambung Akaun Google MCM" di S-19. Refresh token disimpan encrypted dalam D1.
- OAuth consent screen mesti berstatus **In production**; dalam Testing, refresh token tamat selepas 7 hari.
- `gmail.send` ialah skop sensitive. Akaun MCM mungkin nampak amaran "unverified app" semasa authorize (perlu disahkan masa Fasa 0).
- Jika token terbatal, sistem papar amaran di dashboard dan e-mel yang gagal masuk giliran `email_outbox`.

## 6. Keselamatan
- Tiada secret dalam frontend atau repo. Secrets Worker: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DATA_KEY`, `HASH_KEY`, `TURNSTILE_SECRET`, `BOOTSTRAP_SUPERADMIN_EMAIL`.
- **Encryption** AES-256-GCM (IV rawak setiap nilai) untuk: IC, jawapan borang penuh, alamat, semua nombor akaun/IBAN, refresh token.
- **Carian** IC/telefon/e-mel/no. pendaftaran guna HMAC (`HASH_KEY`), termasuk IC penjaga untuk pengesanan berulang.
- `DATA_KEY` mesti disimpan salinannya oleh MCM di tempat selamat. Hilang kunci bermakna data tak boleh dibaca.
- Semua input disahkan di server mengikut definisi borang (jenis, wajib, panjang, pilihan sah). Medan yang tiada dalam definisi dibuang.
- SQL guna prepared statements sahaja.
- Output dirender oleh React (auto escape); tiada `dangerouslySetInnerHTML` untuk data pengguna.
- Export CSV/Excel: nilai bermula `= + - @`, tab atau CR diberi awalan `'`.
- Fail: semak saiz sebenar, MIME dan magic bytes; nama fail dibersihkan; dimuat turun hanya melalui `/api/files/:id` selepas semakan role.
- Header: CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`.
- Semakan `Origin` untuk semua request yang mengubah data.
- Audit log: log masuk, lihat butiran, buka IC penuh, muat turun fail, ubah status, export, ubah tetapan. Tiada fungsi padam dalam UI.
- Log Worker tidak boleh mengandungi data peribadi atau token.
- **PDF dari browser** tidak dianggap bukti tunggal. Server simpan keputusan, amaun, barangan dan penandatangan sebagai rekod sahih, bersama hash SHA-256 setiap PDF.

**PDPA**
| Data | Siapa baca | Sebab simpan |
|---|---|---|
| Nama, telefon, e-mel | Staff ikut role | Hubungi pemohon |
| IC, alamat | Staff ikut role (bertopeng) | Sahkan identiti, kesan berulang |
| Pendapatan, tanggungan, kesihatan | R-01, R-02, R-03, R-04 | Nilai kelayakan |
| Akaun bank | R-01, R-05 | Salur bantuan |

Notis privasi (S-07) menyatakan tujuan, siapa boleh akses, tempoh simpan, data disimpan di luar Malaysia (Cloudflare dan Google), dan cara minta akses atau pembetulan. Persetujuan berasingan untuk data kesihatan. Teks perlu diluluskan MCM.

**Backup:** D1 Time Travel (7 hari pada pelan percuma). Tambahan: SUPERADMIN muat turun backup dari S-20 (field sensitif kekal encrypted); peringatan e-mel setiap bulan.

## 7. Had & Kuota (disemak 08/12/2026, boleh berubah)
| Perkara | Had percuma | Kesan |
|---|---|---|
| Workers | 100,000 request/hari, 10 ms CPU setiap request | **Risiko utama**: upload dan e-mel berlampiran. Diuji di Fasa 0 |
| D1 | 500 MB setiap database, 5 juta row dibaca dan 100,000 ditulis/hari | Cukup |
| D1 query | 50 setiap invocation | Guna batch dan pagination |
| Subrequest Worker | Terhad (perlu disahkan) | Satu fail satu request |
| Gmail akaun biasa | Sekitar 500 e-mel/hari (sumber pihak ketiga, perlu disahkan) | Cukup untuk andaian 50 permohonan/hari |
| Drive akaun biasa | 15 GB dikongsi dengan Gmail (perlu disahkan) | Pantau; papar amaran di dashboard pada 80% |

Jika ujian Fasa 0 melebihi had CPU: pilihan (a) Workers Paid USD5/bulan, atau (b) hantar pautan muat turun menggantikan lampiran. Keputusan diambil oleh pemilik sebelum sambung.

## 8. Integrasi
Google OAuth, Drive API, Gmail API, Turnstile. Tiada integrasi bank atau WhatsApp.

## 9. Deployment & Environment
- Repo GitHub **private** (`mcmbaru`, kod lama dipindahkan ke folder `legacy/`).
- Cloudflare Workers Builds; deploy command: `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.
- Alamat awal `*.workers.dev`; custom domain ditambah kemudian di Cloudflare (kemas kini redirect URI dan `APP_URL`).
- Dua environment: `staging` (data ujian) dan `production`, database berasingan.
- Akaun Cloudflare, GitHub dan Google Cloud sebaiknya milik MCM, AnnurPro sebagai ahli.

## 10. Andaian & Soalan Terbuka
- Cloudflare dan Google boleh diakses dengan akaun MCM.
- Lokasi D1: location hint `apac` (tidak menjamin negara tertentu).
