# DBD: Sistem Permohonan Bantuan MCM (v3)

## 1. Overview
Rupa baharu yang moden dan futuristik, tapi tetap senang dibaca oleh warga emas dan orang yang guna telefon murah. Kesan visual duduk di latar dan header, bukan pada ruang mengisi borang.

## 2. Brand Identity
- Nama: Muslim Care Malaysia Society. Tagline sedia ada: "Bantuan Kemanusiaan Merentasi Sempadan".
- Logo: sedia ada. Fail asal perlu disimpan dalam repo (sekarang dipautkan dari postimg.cc).
- Nada: mesra, hormat, jelas. Bahasa Malaysia.

## 3. Color Palette (cadangan, perlu dipersetujui)
### Theme Futuristik (laman utama, panel staff, borang pilihan)
| Peranan | Nama | Hex | Guna |
|---|---|---|---|
| Background | Malam | #07131A | Latar halaman |
| Surface | Kaca gelap | #0F2129 | Kad, jadual, input |
| Primary | Emerald neon | #34D399 | Butang utama (teks #06241A) |
| Secondary | Cyan | #22D3EE | Pautan, carta, glow |
| Text | Putih lembut | #E6F4F1 | Teks utama |
| Muted | Kelabu teal | #9DB8B5 | Teks sokongan |
| Border | Garis | #1F3A44 | Sempadan hiasan |
| Input border | Garis terang | #5E8A93 | Sempadan input |
| Success / Warning / Danger | | #34D399 / #FBBF24 / #F87171 | Status |

### Theme Klasik (rupa sekarang)
| Peranan | Hex |
|---|---|
| Header / Primary | #047857 |
| Fokus | #059669 |
| Background | #F3F4F6 |
| Surface | #FFFFFF |
| Text | #1F2937 |
| Muted | #4B5563 |
| Input border | #6B7280 |

Panel staff ada suis terang/gelap; mod terang guna palette Klasik.

## 4. Typography
- Futuristik: tajuk **Space Grotesk** (600/700), teks **Inter** (400/500/600).
- Klasik: **Inter** sahaja.
- Font dihos sendiri (tiada panggilan ke Google Fonts, kurangkan data pelawat dihantar keluar).
- H1 28-36px, H2 22px, H3 18px, body 16px, caption 13px. Input minimum 16px supaya iPhone tak auto zoom.
- Nombor rujukan dan RM guna `tabular-nums`.

## 5. Spacing & Layout
- Skala 4/8/12/16/24/32/48px.
- Borang: lebar maksimum 768px. Panel staff: 1280px.
- Breakpoint: telefon < 640, tablet 640-1023, desktop >= 1024.
- Sudut: Futuristik 16px, Klasik 12px.

## 6. UI Components
| Komponen | Futuristik | Klasik |
|---|---|---|
| Butang primary | Gradient emerald ke cyan, teks gelap, glow halus bila hover | Emerald solid, teks putih |
| Butang secondary | Garis cyan, latar telus | Putih bersempadan |
| Butang danger | #F87171, teks gelap | Merah solid |
| Disabled | 40% opacity, kursor biasa | sama |
| Input | Surface gelap, label di atas, fokus ring cyan 2px, ralat teks merah di bawah | Seperti sekarang |
| Kad | Separa lutsinar, sempadan halus | Putih, bayang ringan |
| Jadual | Header melekat, baris hover, pagination 25, carian | sama |
| Badge status | Titik warna + teks (bukan warna sahaja) | sama |
| Modal / toast | Tengah / bawah kanan; toast ralat tak hilang sendiri | sama |
| Navigasi staff | Sidebar desktop, bar bawah telefon | sama |
| Stepper borang | Syarat, Isi, Sahkan, Siap | sama |

Elemen futuristik: latar grid/aurora CSS yang halus, kad KPI dengan garis cahaya, peralihan 150-200ms. Hormati `prefers-reduced-motion`. Tiada video atau library animasi berat.

**Pemilihan theme:** `forms.theme` = `klasik` atau `futuristik`, ditetapkan di S-15/S-16, digunakan pada S-02, S-03, S-04. Komponen sama, hanya token CSS berbeza.

**PDF rasmi:** hitam putih A4, ikut templat sedia ada, tidak terkesan oleh theme.

## 7. Ikon & Imej
Ikon Lucide (SVG, di-bundle). Tiada gambar stok. Gambar pemohon atau penerima bantuan tidak digunakan sebagai hiasan.

## 8. Rujukan
Theme Klasik dirujuk daripada `index.html` dan `borang/index.html` dalam repo. Tiada rujukan luar diberi untuk Futuristik; mockup S-01 dan S-03 ditunjukkan untuk kelulusan sebelum skrin lain dibina (IPD task 2.1).
