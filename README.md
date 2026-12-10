# Sistem Permohonan Bantuan MCM

Dokumen rujukan: `docs/01-PRD.md` hingga `docs/06-IPD.md`. Bina mengikut IPD, fasa demi fasa.

## Status
- Fasa 0: 0.1 siap, 0.2 separa (0001 siap, 0002 menunggu kod lama), 0.3 dan 0.4 menunggu akaun Google/Cloudflare.

## Jalankan di komputer sendiri
```bash
npm install
npm run db:migrate:local
npm run build
npx wrangler dev
```
Secret tidak boleh masuk repo. Salin `.dev.vars.example` ke `.dev.vars` untuk ujian tempatan.
