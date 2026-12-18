// Menjana migrations/0002_seed.sql (BSD seksyen 6).
//   node scripts/gen-seed.mjs          -> tulis migrations/0002_seed.sql
//   import { buildSeed } from "./gen-seed.mjs"   -> digunakan oleh tests/seed.test.mjs
//
// Sumber:
//   legacy/borang/config.js      2.01, 2.02, 2.03, 2.04, 2.26 (dijalankan dalam vm tanpa akses fail/rangkaian)
//   ditulis di sini               2.13 (asalnya HTML dalam legacy/kebajikan/index.html) dan 2.20 (tiada definisi lama)
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SEEDED_AT = "2026-12-10T00:00:00.000Z"; // tetap supaya hasil boleh dibandingkan
const REF_YEAR = 2026;

// BSD 6 "Seed borang". slug, applicant_type bagi 2.13/2.20 dan healthConsent ialah andaian (lihat nota di bawah).
const FORMS = [
  { code: "2.01", slug: "home2live", name: "HOME2LIVE", report: 1, days: 14, online: 1, health: true },
  { code: "2.02", slug: "pembangunan-awam", name: "PEMBANGUNAN AWAM", report: 1, days: 14, online: 1, health: false },
  { code: "2.03", slug: "water2survive", name: "WATER2SURVIVE", report: 1, days: 14, online: 1, health: false },
  { code: "2.04", slug: "peralatan-perubatan", name: "PERMOHONAN PERALATAN PERUBATAN", report: 0, days: 14, online: 1, health: true },
  { code: "2.13", slug: "untukmu-siswa", name: "PERMOHONAN KEBAJIKAN (UNTUKMU SISWA)", report: 0, days: 14, online: 1, health: false },
  { code: "2.20", slug: "ringkasan-bencana", name: "RINGKASAN EKSEKUTIF PENGURUSAN BENCANA", report: 1, days: 7, online: 0, health: false },
  { code: "2.26", slug: "home-preneur", name: "HOME-PRENEUR", report: 1, days: 14, online: 1, health: false },
];

// Daripada setup() lama (Appscript.gs). Jawatan dan kebenaran dibawa seadanya; MCM perlu sahkan masih terkini.
const OFFICERS = [
  { id: "off-1", name: "AHMAD SAFUAN BIN UJAR", position: "SETIAUSAHA AGUNG", sign: 1, verify: 1, approve: 0 },
  { id: "off-2", name: "HAJI ZULKIFLI BIN WAHIJAN", position: "PRESIDEN", sign: 1, verify: 0, approve: 1 },
];

// BSD 6 "Seed settings". E-mel kewangan/admin sengaja kosong: nilai lama ialah e-mel pembangun, bukan MCM.
const SETTINGS = [
  ["app_url", "", "Alamat sistem tanpa / di hujung. Isi selepas deploy."],
  ["email_kewangan", "", "E-mel Bahagian Kewangan (pisah dengan koma jika lebih satu)"],
  ["email_notifikasi_admin", "", "E-mel admin untuk notifikasi permohonan baru"],
  ["borang13_file_id", "", "ID fail Borang 13 di Drive. Diisi bila dimuat naik di S-19"],
  ["repeat_months", "6", "Tempoh (bulan) amaran pemohon berulang"],
  ["report_reminder_days", "3", "Hari sebelum tarikh akhir laporan untuk hantar peringatan"],
  ["confirm_link_days", "14", "Tempoh sah pautan pengesahan (hari)"],
  ["kod_borang_kewangan", "MCM-KEW-04", "Kod borang peruntukan dana pada PDF kewangan"],
  ["telefon_pejabat", "03-61850992", "Dipaparkan dalam surat"],
  ["telefon_admin", "019-6950035", "Dipaparkan dalam surat"],
  ["email_rasmi", "info@muslimcaremalaysiasociety.com", "Dipaparkan dalam surat"],
  ["otp_daily_cap", "300", "Had harian keseluruhan kod OTP"],
  ["retention_years", "", "Tempoh simpan rekod (tahun). Kosong sehingga MCM tetapkan"],
];

function loadLegacyConfig() {
  const code = readFileSync(resolve(ROOT, "legacy/borang/config.js"), "utf8");
  const out = vm.runInNewContext(
    code +
      "\n({ BORANG, PDPA, NEGERI: MEDAN_PEMOHON_INDIVIDU.find(m => m.k === 'negeri').pilihan });",
    Object.create(null),
    { timeout: 2000 },
  );
  return JSON.parse(JSON.stringify(out)); // buang rujukan ke realm vm
}

/** Medan/lajur berlabel No. K/P atau Kad Pengenalan dijadikan jenis "ic" (format 000000-00-0000, dimask). */
const IC_LABEL = /^no\.? ?k\/p\b|kad pengenalan/i;
function icTypes(s) {
  for (const sec of s.seksyen) for (const f of sec.medan) {
    if (f.t === "text" && IC_LABEL.test(f.l)) f.t = "ic";
    for (const c of f.kolum ?? []) if (c.t === "text" && IC_LABEL.test(c.l)) c.t = "ic";
  }
  return s;
}

function fromConfig(b, deklarasi, healthConsent) {
  const s = {
    tajuk: b.tajuk,
    subtajuk: b.subtajuk,
    pengenalan: b.pengenalan,
    syarat: b.syarat ?? [],
    keutamaan: b.keutamaan ?? [],
    peta: b.peta,
  };
  if (b.skim) s.skim = b.skim;
  s.seksyen = b.seksyen;
  s.dokumen = b.dokumen ?? [];
  s.deklarasi = deklarasi;
  s.healthConsent = healthConsent;
  return s;
}

// 2.13: dipindahkan daripada legacy/kebajikan/index.html (Bahagian A-E). Kunci medan (pemohonNama, p1IC, ...)
// sama dengan id input lama supaya senang dibandingkan pada task 2.5.
function form213(negeri) {
  const wajibUpper = (k, l) => ({ k, l, t: "upper", wajib: true });
  return {
    tajuk: "Borang Permohonan Kebajikan (Untukmu Siswa)",
    subtajuk: "Permohonan Bantuan Pendidikan & Peranti Pintar",
    pengenalan:
      "Dokumen utama hendaklah disahkan oleh Ketua Kampung / Amil Zakat Kariah / Pengerusi Masjid / Pegawai Majlis Agama Islam / ADUN / Ahli Parlimen / Guru Besar.",
    syarat: [
      "Pemohon ialah pelajar warganegara Malaysia.",
      "Pelajar ataupun mahasiswa Institut Pengajian Tinggi (IPT) layak untuk memohon bantuan ini tanpa mengira mereka adalah merupakan pelajar Politeknik, Kolej Komuniti, IPTS dan Universiti Awam (UA).",
      "Pendapatan isi rumah di bawah RM1,500 sebulan.",
    ],
    keutamaan: [
      "Orang Kelainan Upaya (OKU).",
      "Ibu/bapa tunggal dengan tanggungan ramai.",
      "Pelajar yang tidak memiliki komputer riba.",
      "Keutamaan pelaksanaan program adalah kepada mereka yang mempunyai kadar kemiskinan tegar.",
    ],
    peta: {
      nama: "pemohonNama",
      ic: "pemohonIC",
      telefon: "pemohonTelefon",
      emel: "pemohonEmel",
      alamat: ["pemohonAlamat", "pemohonPoskod", "pemohonBandar", "pemohonNegeri"],
      jenis: "jenisBantuan",
      // IC penjaga dipadankan untuk pengesanan pemohon berulang (sistem lama, TRD seksyen 6).
      icLain: ["p1IC", "p2IC"],
    },
    seksyen: [
      {
        tajuk: "Bahagian A: Pilihan Bantuan",
        medan: [
          {
            k: "jenisBantuan",
            l: "Sila pilih satu (1) jenis bantuan yang diperlukan",
            t: "radio",
            pilihan: ["Telefon Pintar", "Peranti Tablet", "Komputer Riba"],
            wajib: true,
            penuh: true,
          },
        ],
      },
      {
        tajuk: "Bahagian B: Maklumat Pemohon",
        medan: [
          { ...wajibUpper("pemohonNama", "Nama Penuh (seperti dalam MyKad)"), penuh: true },
          { k: "pemohonIC", l: "No. Kad Pengenalan", t: "ic", wajib: true },
          { k: "pemohonJantina", l: "Jantina", t: "pilih", pilihan: ["LELAKI", "PEREMPUAN"], wajib: true },
          {
            k: "pemohonPengajian",
            l: "Jenis Pengajian",
            t: "pilih",
            pilihan: [
              "IJAZAH SARJANA MUDA (DEGREE)",
              "DIPLOMA",
              "MATRIKULASI / ASASI",
              "SIJIL",
              "SEKOLAH MENENGAH",
              "SEKOLAH RENDAH",
            ],
            wajib: true,
          },
          { k: "pemohonEmel", l: "Alamat E-mel", t: "emel", wajib: true },
          { k: "pemohonTelefon", l: "No. Telefon", t: "tel", wajib: true },
          { ...wajibUpper("pemohonAlamat", "Alamat Rumah"), penuh: true },
          { k: "pemohonPoskod", l: "Poskod", t: "nombor", wajib: true },
          wajibUpper("pemohonBandar", "Bandar"),
          { k: "pemohonNegeri", l: "Negeri", t: "pilih", pilihan: negeri, wajib: true },
          { k: "pemohonAlasan", l: "Alasan Permohonan", t: "teks", wajib: true, penuh: true },
        ],
      },
      {
        tajuk: "Bahagian C: Maklumat Ibu / Bapa / Penjaga",
        nota: "Isikan maklumat Penjaga 1 dan Penjaga 2. Kosongkan Penjaga 2 jika tidak berkenaan.",
        medan: [
          wajibUpper("p1Nama", "Penjaga 1 (Bapa / Penjaga Utama): Nama Penuh"),
          { k: "p1IC", l: "Penjaga 1: No. Kad Pengenalan", t: "ic", wajib: true },
          wajibUpper("p1Pekerjaan", "Penjaga 1: Pekerjaan"),
          { k: "p1Pendapatan", l: "Penjaga 1: Pendapatan Sebulan (RM)", t: "wang", wajib: true },
          { k: "p2Nama", l: "Penjaga 2 (Ibu / Pasangan Penjaga): Nama Penuh", t: "upper" },
          { k: "p2IC", l: "Penjaga 2: No. Kad Pengenalan", t: "ic" },
          { k: "p2Pekerjaan", l: "Penjaga 2: Pekerjaan", t: "upper" },
          { k: "p2Pendapatan", l: "Penjaga 2: Pendapatan Sebulan (RM)", t: "wang" },
          { k: "jumlahTanggungan", l: "Bilangan Tanggungan (jumlah semua tanggungan)", t: "nombor", wajib: true },
        ],
      },
    ],
    dokumen: [
      { k: "fileMyKad", l: "Salinan MyKad pemohon (wajib disahkan)", wajib: true },
      { k: "fileSokongan", l: "Surat sokongan / pengesahan oleh institusi pengajian (wajib disahkan)", wajib: true },
      {
        k: "fileGaji",
        l: "Salinan penyata gaji terkini / surat pengesahan pendapatan ibu bapa / penjaga (wajib disahkan)",
        wajib: true,
      },
    ],
    deklarasi: [
      "Saya dengan ini sesungguhnya mengaku bahawa segala maklumat yang diberikan di dalam borang ini dan lampiran yang disertakan adalah benar, lengkap dan tepat. Saya memahami sekiranya didapati maklumat tersebut palsu atau tidak benar, pihak penganjur / pengurusan berhak untuk menolak permohonan ini secara serta-merta tanpa sebarang notis, atau menarik balik bantuan sekiranya telah diluluskan.",
    ],
    healthConsent: false,
  };
}

// 2.20: tiada definisi lama. PRD andaian 4: untuk daftar manual sahaja. Diberi medan asas pertubuhan supaya nama
// dan butiran hubungan boleh direkod semasa daftar manual; boleh dilanjutkan di S-16.
function form220(NEGERI) {
  const asas = [
    { k: "nama", l: "Nama Pertubuhan / Organisasi", t: "upper", wajib: true, penuh: true },
    { k: "noDaftar", l: "No. Pendaftaran Pertubuhan", t: "upper" },
    { k: "telefon", l: "No. Telefon / WhatsApp", t: "tel" },
    { k: "emel", l: "Alamat E-mel", t: "emel" },
    { k: "alamat", l: "Alamat", t: "upper", penuh: true },
    { k: "poskod", l: "Poskod", t: "nombor" },
    { k: "bandar", l: "Bandar", t: "upper" },
    { k: "negeri", l: "Negeri", t: "pilih", pilihan: NEGERI },
  ];
  return {
    tajuk: "Ringkasan Eksekutif Pengurusan Bencana",
    subtajuk: "Untuk daftar manual sahaja",
    pengenalan: "",
    syarat: [],
    keutamaan: [],
    peta: { nama: "nama", noDaftar: "noDaftar", telefon: "telefon", emel: "emel", alamat: ["alamat", "poskod", "bandar", "negeri"], jenis: "jenisBantuan" },
    seksyen: [
      { tajuk: "Maklumat Asas", medan: asas },
      { tajuk: "Butiran", medan: [{ k: "jenisBantuan", l: "Jenis bantuan / program", t: "upper", penuh: true }, { k: "catatan", l: "Catatan", t: "teks", penuh: true }] },
    ],
    dokumen: [],
    deklarasi: [],
    healthConsent: false,
  };
}

const q = (v) => (v === null || v === undefined ? "NULL" : "'" + String(v).replaceAll("'", "''") + "'");

export function buildSeed() {
  const { BORANG, PDPA, NEGERI } = loadLegacyConfig();
  const forms = FORMS.map((f) => {
    let applicantType;
    let schema;
    if (f.code === "2.13") {
      applicantType = "INDIVIDU";
      schema = form213(NEGERI);
    } else if (f.code === "2.20") {
      applicantType = "ORGANISASI"; // ANDAIAN: tiada data lama. Boleh ditukar di S-15.
      schema = form220(NEGERI);
    } else {
      const b = BORANG[f.code];
      if (!b) throw new Error(`Borang ${f.code} tiada dalam legacy/borang/config.js`);
      applicantType = b.jenisPemohon;
      schema = fromConfig(b, PDPA, f.health);
    }
    return { ...f, applicantType, schema, formId: `frm-${f.code}`, versionId: `fv-${f.code}-1` };
  });

  const L = [];
  L.push("-- 0002_seed.sql. DIJANA oleh scripts/gen-seed.mjs, jangan edit dengan tangan.");
  L.push("-- Semua borang berstatus DRAF (BSD 6); admin buka selepas semak. Versi 1 belum diterbitkan (published_at NULL).");
  L.push("");
  for (const f of forms) {
    const ref = `MCMS/${f.code}/{YYYY}/{N}`;
    L.push(
      `INSERT INTO forms (id, code, slug, name, applicant_type, status, online, open_at, close_at, theme, ref_format, ref_year, next_no, report_required, report_days, current_version_id, created_at) VALUES (${[
        q(f.formId), q(f.code), q(f.slug), q(f.name), q(f.applicantType), q("DRAF"), f.online, "NULL", "NULL",
        q("futuristik"), q(ref), REF_YEAR, 1, f.report, f.days, q(f.versionId), q(SEEDED_AT),
      ].join(", ")});`,
    );
  }
  L.push("");
  for (const f of forms) {
    L.push(
      `INSERT INTO form_versions (id, form_id, version, schema_json, published_at, created_by) VALUES (${[
        q(f.versionId), q(f.formId), 1, q(JSON.stringify(icTypes(f.schema))), "NULL", q("seed"),
      ].join(", ")});`,
    );
  }
  L.push("");
  for (const o of OFFICERS) {
    L.push(
      `INSERT INTO officers (id, name, position, can_sign_letter, can_verify_kew, can_approve_kew, active) VALUES (${[
        q(o.id), q(o.name), q(o.position), o.sign, o.verify, o.approve, 1,
      ].join(", ")});`,
    );
  }
  L.push("");
  for (const [k, v, d] of SETTINGS) {
    L.push(`INSERT INTO settings (key, value, description) VALUES (${[q(k), q(v), q(d)].join(", ")});`);
  }
  L.push("");
  return { sql: L.join("\n"), forms, officers: OFFICERS, settings: SETTINGS };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { sql, forms } = buildSeed();
  writeFileSync(resolve(ROOT, "migrations/0002_seed.sql"), sql);
  console.log(`migrations/0002_seed.sql ditulis: ${forms.length} borang, ${sql.length} bait`);
}
