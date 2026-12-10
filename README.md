# Sistem Permohonan Bantuan MCM

Dokumen rujukan: `docs/01-PRD.md` hingga `docs/06-IPD.md`. Bina mengikut IPD, fasa demi fasa.

## Status
- Fasa 0: 0.1 siap, 0.2 siap (`0001_init.sql` + `0002_seed.sql`). 0.3 dan 0.4 menunggu akaun Cloudflare dan Google Cloud MCM.
- `0002_seed.sql` dijana: `npm run seed:gen`. Ujian: `npm test` (juga pastikan fail SQL sepadan dengan generator).

## Jalankan di komputer sendiri
```bash
npm install
npm run db:migrate:local
npm run build
npx wrangler dev
```
Secret tidak boleh masuk repo. Salin `.dev.vars.example` ke `.dev.vars` untuk ujian tempatan.
