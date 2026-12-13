# Sistem Permohonan Bantuan MCM

Sistem permohonan bantuan Muslim Care Malaysia Society. Satu Cloudflare Worker (Hono) menghidang frontend React dan API; data di Cloudflare D1; fail di Google Drive; e-mel melalui Gmail API.

Dokumen rujukan: `docs/01-PRD.md` hingga `docs/06-IPD.md`.

## Status
Fasa 0 hingga 8 dibina. Baki ialah langkah manual (akaun, kunci, kelulusan MCM): lihat **`docs/PANDUAN-SETUP.md`**. Manual pengguna: `docs/MANUAL-STAF.md`.

Belum dapat diuji di luar akaun sebenar: ujian Drive 3 MB dan e-mel dengan lampiran 3 MB terhadap had CPU Cloudflare (IPD 0.3, 0.4). Sistem sediakan butang ujian pada skrin Sambungan Google.

## Jalankan di komputer sendiri
```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run build
npm run dev:api        # http://localhost:8787, mod dev: Google dan Turnstile palsu, log masuk pantas
```
Mod dev hanya aktif bila `DEV_MODE=1` dan `ENVIRONMENT=local`. Secret tidak boleh masuk repo.

## Perintah
| Perintah | Fungsi |
|---|---|
| `npm test` | Ujian (Vitest, pangkalan data SQLite ujian, Google tiruan) |
| `npm run typecheck` | Semakan TypeScript |
| `npm run build` | Build frontend ke `dist/` |
| `npm run seed:gen` | Jana semula `migrations/0002_seed.sql` daripada `scripts/gen-seed.mjs` |
| `npx wrangler deploy --dry-run` | Semak bundle production tanpa deploy |

## Struktur
- `src/worker`: API (`routes/`), logik (`lib/`), cron harian
- `src/web`: frontend (`pages/public`, `pages/admin`, `components`)
- `src/shared`: jenis, mesin status, validasi borang (dikongsi frontend dan backend)
- `migrations`: skema D1 dan data borang awal
- `tests`: ujian automatik
