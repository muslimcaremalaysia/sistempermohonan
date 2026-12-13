import type { Answers, AnswerValue, Column, Doc, Field, FieldType, FormSchema } from "./types";
import { FIELD_TYPES } from "./types";

export const MAX_TEXT = 300;
export const MAX_TEKS = 4000;
export const MAX_ROWS = 50;

export type Errors = Record<string, string>;
export type ValidateResult = { ok: true; answers: Answers } | { ok: false; errors: Errors };

const EMEL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

export function digits(s: string): string {
  return s.replace(/\D/g, "");
}

export function formatIc(d: string): string {
  return `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}`;
}

export function maskIc(icDigits: string | null | undefined): string {
  if (!icDigits) return "";
  const d = digits(icDigits);
  return d.length >= 4 ? `******-**-${d.slice(-4)}` : "******";
}

/** Nilai sel eksport yang dibaca sebagai formula oleh Excel/Sheets diberi awalan '. (TRD seksyen 6) */
export function sanitizeCell(v: unknown): unknown {
  if (typeof v !== "string") return v;
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Sahkan satu nilai skalar mengikut jenis. Pulangkan [nilai, ralat]. */
export function cleanScalar(t: FieldType, raw: unknown, pilihan?: string[]): [string, string | null] {
  if (raw === null || raw === undefined) return ["", null];
  if (typeof raw !== "string" && typeof raw !== "number") return ["", "tidak sah"];
  let v = String(raw).trim();
  if (v === "") return ["", null];
  switch (t) {
    case "text":
      return v.length > MAX_TEXT ? ["", "terlalu panjang"] : [v, null];
    case "upper":
      v = v.toUpperCase();
      return v.length > MAX_TEXT ? ["", "terlalu panjang"] : [v, null];
    case "teks":
      return v.length > MAX_TEKS ? ["", "terlalu panjang"] : [v, null];
    case "ic": {
      const d = digits(v);
      return d.length === 12 ? [formatIc(d), null] : ["", "mesti 12 digit"];
    }
    case "tel": {
      const d = digits(v);
      return d.length >= 9 && d.length <= 13 ? [d, null] : ["", "nombor telefon tidak sah"];
    }
    case "emel":
      v = v.toLowerCase();
      return v.length <= 254 && EMEL_RE.test(v) ? [v, null] : ["", "e-mel tidak sah"];
    case "nombor": {
      const n = v.replace(/,/g, "");
      return /^\d{1,12}(\.\d{1,2})?$/.test(n) ? [n, null] : ["", "mesti nombor"];
    }
    case "wang": {
      const n = v.replace(/^rm\s*/i, "").replace(/,/g, "");
      return /^\d{1,9}(\.\d{1,2})?$/.test(n) ? [n, null] : ["", "jumlah RM tidak sah"];
    }
    case "tarikh":
      return isValidDate(v) ? [v, null] : ["", "tarikh tidak sah"];
    case "pilih":
    case "radio":
      return pilihan?.includes(v) ? [v, null] : ["", "pilihan tidak sah"];
    default:
      return ["", "jenis tidak disokong"];
  }
}

function hasValue(v: AnswerValue | undefined): boolean {
  if (Array.isArray(v)) return v.length > 0;
  return typeof v === "string" && v !== "";
}

/** Medan `jika` dinilai pada jawapan mentah (selepas dibersihkan) supaya urutan medan tak penting. */
export function isVisible(f: Field, values: Answers): boolean {
  if (!f.jika) return true;
  const cur = values[f.jika.k];
  if (Array.isArray(cur)) return cur.some((x) => typeof x === "string" && f.jika!.v.includes(x));
  return typeof cur === "string" && f.jika.v.includes(cur);
}

function cleanField(f: Field, raw: unknown): [AnswerValue | undefined, string | null] {
  if (f.t === "nota") return [undefined, null];
  if (f.t === "semak") {
    const arr = Array.isArray(raw) ? raw : raw === undefined || raw === "" ? [] : null;
    if (arr === null) return [[], "tidak sah"];
    const out: string[] = [];
    for (const x of arr) {
      if (typeof x !== "string" || !f.pilihan?.includes(x)) return [[], "pilihan tidak sah"];
      if (!out.includes(x)) out.push(x);
    }
    return [out, null];
  }
  if (f.t === "jadual") {
    if (raw === undefined || raw === "") return [[], null];
    if (!Array.isArray(raw) || raw.length > MAX_ROWS) return [[], "jadual tidak sah"];
    const rows: Record<string, string>[] = [];
    for (const r of raw) {
      if (typeof r !== "object" || r === null || Array.isArray(r)) return [[], "jadual tidak sah"];
      const row: Record<string, string> = {};
      let any = false;
      for (const c of f.kolum ?? ([] as Column[])) {
        const [val, err] = cleanScalar(c.t, (r as Record<string, unknown>)[c.k], c.pilihan);
        if (err) return [[], `${c.l}: ${err}`];
        row[c.k] = val;
        if (val !== "") any = true;
      }
      if (any) rows.push(row);
    }
    return [rows, null];
  }
  const [v, err] = cleanScalar(f.t, raw, f.pilihan);
  return [v, err];
}

export interface ValidateOptions {
  /** Daftar manual: hanya nama pemohon wajib; dokumen tidak diperlukan (BSD/PRD F-18). */
  lenient?: boolean;
}

/**
 * Sahkan jawapan mengikut definisi borang (TRD seksyen 6): jenis, wajib, panjang, pilihan sah.
 * Medan yang tiada dalam definisi dibuang. Medan bersyarat yang tersembunyi dibuang.
 */
export function validateAnswers(schema: FormSchema, input: unknown, opts: ValidateOptions = {}): ValidateResult {
  const src = (typeof input === "object" && input !== null && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const errors: Errors = {};
  const cleaned: Answers = {};
  const fields: Field[] = schema.seksyen.flatMap((s) => s.medan);

  // Pass 1: bersihkan semua nilai (tanpa mengira keterlihatan) untuk menilai `jika`.
  const firstPass: Answers = {};
  for (const f of fields) {
    const [v] = cleanField(f, src[f.k]);
    if (v !== undefined) firstPass[f.k] = v;
  }
  if (schema.skim) {
    const [v] = cleanScalar("radio", src[schema.skim.k], schema.skim.pilihan.map((p) => p.v));
    firstPass[schema.skim.k] = v;
  }

  for (const f of fields) {
    if (f.t === "nota") continue;
    if (!isVisible(f, firstPass)) continue;
    const [v, err] = cleanField(f, src[f.k]);
    if (err) {
      errors[f.k] = `${f.l}: ${err}`;
      continue;
    }
    if (v === undefined) continue;
    const required = opts.lenient ? f.k === schema.peta.nama : !!f.wajib;
    if (required && !hasValue(v)) {
      errors[f.k] = `${f.l} wajib diisi`;
      continue;
    }
    if (f.t === "jadual" && required && Array.isArray(v) && v.length === 0) {
      errors[f.k] = `${f.l} wajib diisi`;
      continue;
    }
    cleaned[f.k] = v;
  }

  if (schema.skim) {
    const [v, err] = cleanScalar("radio", src[schema.skim.k], schema.skim.pilihan.map((p) => p.v));
    if (err) errors[schema.skim.k] = `${schema.skim.l}: ${err}`;
    else if (v === "" && schema.skim.wajib !== false && !opts.lenient) errors[schema.skim.k] = `${schema.skim.l} wajib dipilih`;
    else cleaned[schema.skim.k] = v;
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers: cleaned };
}

/** Semua kunci medan yang dikenali (termasuk skim). */
export function fieldKeys(schema: FormSchema): Set<string> {
  const s = new Set<string>();
  for (const sec of schema.seksyen) for (const f of sec.medan) s.add(f.k);
  if (schema.skim) s.add(schema.skim.k);
  return s;
}

/** Dokumen yang berkenaan: dokumen asas + dokumen bagi skim yang dipilih. */
export function applicableDocs(schema: FormSchema, answers: Answers): Doc[] {
  const docs = [...schema.dokumen];
  if (schema.skim) {
    const pick = answers[schema.skim.k];
    const opt = schema.skim.pilihan.find((p) => p.v === pick);
    for (const d of opt?.dok ?? []) if (!docs.some((x) => x.k === d.k)) docs.push(d);
  }
  return docs;
}

export function missingRequiredDocs(schema: FormSchema, answers: Answers, uploadedKeys: Iterable<string>): Doc[] {
  const have = new Set(uploadedKeys);
  return applicableDocs(schema, answers).filter((d) => d.wajib && !have.has(d.k));
}

// ---------------- Lint definisi borang (pembina borang, PRD seksyen 6) ----------------

export const BUILDER_TYPES: FieldType[] = ["text", "upper", "teks", "nombor", "wang", "tarikh", "pilih", "radio", "semak", "ic", "tel", "emel", "nota"];
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/** Medan "lanjutan" yang pembina tak boleh cipta baharu: jadual, bersyarat (jika), skim. */
function advancedKeys(s: FormSchema | null): Set<string> {
  const out = new Set<string>();
  if (!s) return out;
  for (const sec of s.seksyen)
    for (const f of sec.medan) {
      if (f.t === "jadual") out.add(`jadual:${f.k}`);
      if (f.jika) out.add(`jika:${f.k}`);
    }
  if (s.skim) out.add(`skim:${s.skim.k}`);
  return out;
}

/**
 * Semak skema yang dihantar pembina. `previous` = versi sebelum ini (atau null untuk borang baharu).
 * Pulangkan senarai ralat (kosong = sah).
 */
export function lintSchema(next: FormSchema, previous: FormSchema | null): string[] {
  const errs: string[] = [];
  const keys = new Set<string>();
  const allowedAdvanced = advancedKeys(previous);
  const str = (v: unknown, n: number) => typeof v === "string" && v.length <= n;

  if (!str(next.tajuk, 200) || !next.tajuk) errs.push("Tajuk borang wajib (maksimum 200 aksara)");
  if (!str(next.subtajuk ?? "", 300)) errs.push("Subtajuk terlalu panjang");
  if (!str(next.pengenalan ?? "", 4000)) errs.push("Pengenalan terlalu panjang");
  for (const [n, arr] of [["syarat", next.syarat], ["keutamaan", next.keutamaan], ["deklarasi", next.deklarasi]] as const) {
    if (!Array.isArray(arr) || arr.length > 30 || arr.some((x) => !str(x, 1500))) errs.push(`Senarai ${n} tidak sah`);
  }
  if (!Array.isArray(next.seksyen) || next.seksyen.length === 0 || next.seksyen.length > 30) errs.push("Bilangan seksyen tidak sah");

  for (const sec of next.seksyen ?? []) {
    if (!str(sec.tajuk, 200) || !sec.tajuk) errs.push("Setiap seksyen perlu tajuk");
    if (!Array.isArray(sec.medan) || sec.medan.length > 80) errs.push(`Seksyen "${sec.tajuk}" tidak sah`);
    for (const f of sec.medan ?? []) {
      if (!KEY_RE.test(f.k ?? "")) errs.push(`Kunci medan tidak sah: ${String(f.k)}`);
      if (keys.has(f.k)) errs.push(`Kunci medan berulang: ${f.k}`);
      keys.add(f.k);
      if (!FIELD_TYPES.includes(f.t)) errs.push(`Jenis medan tidak sah (${f.k})`);
      if (!str(f.l, 300) || !f.l) errs.push(`Label wajib (${f.k})`);
      if (f.t === "jadual") {
        if (!allowedAdvanced.has(`jadual:${f.k}`)) errs.push(`Soalan jadual baharu tidak dibenarkan (${f.k})`);
      } else if (!BUILDER_TYPES.includes(f.t)) errs.push(`Jenis ${f.t} tidak boleh dicipta (${f.k})`);
      if (f.jika && !allowedAdvanced.has(`jika:${f.k}`)) errs.push(`Soalan bersyarat baharu tidak dibenarkan (${f.k})`);
      if (["pilih", "radio", "semak"].includes(f.t)) {
        if (!Array.isArray(f.pilihan) || f.pilihan.length === 0 || f.pilihan.length > 100 || f.pilihan.some((p) => !str(p, 200) || !p))
          errs.push(`Pilihan tidak sah (${f.k})`);
      }
      if (f.t === "jadual" && (!Array.isArray(f.kolum) || f.kolum.length === 0 || f.kolum.length > 10)) errs.push(`Kolum jadual tidak sah (${f.k})`);
    }
  }
  // Rujukan jika harus wujud.
  for (const sec of next.seksyen ?? []) for (const f of sec.medan ?? []) if (f.jika && !keys.has(f.jika.k)) errs.push(`Syarat ${f.k} merujuk medan yang tiada`);

  if (next.skim) {
    if (!allowedAdvanced.has(`skim:${next.skim.k}`)) errs.push("Pilihan skim baharu tidak dibenarkan");
    keys.add(next.skim.k);
  }
  // Peta mesti merujuk medan sebenar.
  const p = next.peta;
  if (!p) errs.push("Peta medan asas tiada");
  else {
    const need: [string, string | undefined][] = [["nama", p.nama], ["telefon", p.telefon], ["emel", p.emel], ["jenis", p.jenis]];
    for (const [n, k] of need) if (!k || !keys.has(k)) errs.push(`peta.${n} tidak merujuk medan yang wujud`);
    for (const k of [p.ic, p.noDaftar].filter(Boolean) as string[]) if (!keys.has(k)) errs.push(`peta merujuk medan yang tiada: ${k}`);
    for (const k of [...(p.alamat ?? []), ...(p.icLain ?? [])]) if (!keys.has(k)) errs.push(`peta merujuk medan yang tiada: ${k}`);
    if (!p.ic && !p.noDaftar) errs.push("Peta perlu ic atau noDaftar");
  }
  const dk = new Set<string>();
  for (const d of next.dokumen ?? []) {
    if (!KEY_RE.test(d.k ?? "") || !str(d.l, 300) || !d.l) errs.push(`Dokumen tidak sah (${String(d.k)})`);
    if (dk.has(d.k)) errs.push(`Kunci dokumen berulang: ${d.k}`);
    dk.add(d.k);
  }
  if ((next.dokumen?.length ?? 0) > 20) errs.push("Terlalu banyak dokumen");
  return errs;
}

/** Templat borang baharu: seksyen "Maklumat Asas" dikunci (AFD seksyen 3, Bina borang). */
export function baseSchema(jenis: "INDIVIDU" | "ORGANISASI", tajuk: string): FormSchema {
  const negeri = ["JOHOR", "KEDAH", "KELANTAN", "MELAKA", "NEGERI SEMBILAN", "PAHANG", "PERAK", "PERLIS", "PULAU PINANG", "SABAH", "SARAWAK", "SELANGOR", "TERENGGANU", "W.P. KUALA LUMPUR", "W.P. LABUAN", "W.P. PUTRAJAYA"];
  const asas: Field[] =
    jenis === "INDIVIDU"
      ? [
          { k: "nama", l: "Nama Penuh (seperti MyKad)", t: "upper", wajib: true, penuh: true },
          { k: "ic", l: "No. Kad Pengenalan", t: "ic", wajib: true },
        ]
      : [
          { k: "nama", l: "Nama Pertubuhan / Organisasi", t: "upper", wajib: true, penuh: true },
          { k: "noDaftar", l: "No. Pendaftaran Pertubuhan", t: "upper", wajib: true },
        ];
  asas.push(
    { k: "telefon", l: "No. Telefon / WhatsApp", t: "tel", wajib: true },
    { k: "emel", l: "Alamat E-mel", t: "emel", wajib: true },
    { k: "alamat", l: "Alamat", t: "upper", wajib: true, penuh: true },
    { k: "poskod", l: "Poskod", t: "nombor", wajib: true },
    { k: "bandar", l: "Bandar", t: "upper", wajib: true },
    { k: "negeri", l: "Negeri", t: "pilih", pilihan: negeri, wajib: true },
  );
  return {
    tajuk, subtajuk: "", pengenalan: "", syarat: [], keutamaan: [],
    peta: {
      nama: "nama", ...(jenis === "INDIVIDU" ? { ic: "ic" } : { noDaftar: "noDaftar" }),
      telefon: "telefon", emel: "emel", alamat: ["alamat", "poskod", "bandar", "negeri"], jenis: "jenisBantuan",
    },
    seksyen: [
      { tajuk: "Maklumat Asas", medan: asas },
      {
        tajuk: "Bantuan Dipohon",
        medan: [
          { k: "jenisBantuan", l: "Jenis bantuan dipohon", t: "upper", wajib: true, penuh: true },
          { k: "alasan", l: "Nyatakan alasan permohonan", t: "teks", wajib: true, penuh: true },
        ],
      },
    ],
    dokumen: [{ k: "kpPemohon", l: jenis === "INDIVIDU" ? "Salinan kad pengenalan pemohon" : "Salinan sijil pendaftaran pertubuhan", wajib: true }],
    deklarasi: [
      "Segala maklumat dan dokumen yang diberikan adalah benar, tepat dan lengkap.",
      "Saya memberikan kebenaran kepada Muslim Care Malaysia Society (MCM) untuk memproses data peribadi saya bagi tujuan semakan, penilaian, penyaluran bantuan dan penyimpanan rekod.",
    ],
    healthConsent: false,
  };
}

/** Kunci medan asas yang dikunci dalam borang baharu. */
export const LOCKED_BASE_KEYS = ["nama", "ic", "noDaftar", "telefon", "emel", "alamat", "poskod", "bandar", "negeri"];
