# legacy/

Salinan fail daripada kod lama (`marketingjawityre-art/mcmbaru`), hanya yang diperlukan untuk menjana
`migrations/0002_seed.sql` (BSD seksyen 6):

- `borang/config.js` - definisi borang 2.01, 2.02, 2.03, 2.04 dan 2.26
- `kebajikan/index.html` - borang 2.13 (ditulis terus dalam HTML; definisinya ditulis semula dalam `scripts/gen-seed.mjs`)

Fail ini rujukan sahaja, bukan sebahagian daripada aplikasi. `Appscript.gs` sengaja tidak disalin
(mengandungi ID folder Drive dan e-mel pembangun).
