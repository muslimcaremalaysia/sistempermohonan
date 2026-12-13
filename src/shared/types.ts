export const ROLES = ["SUPERADMIN", "ADMIN", "MESYUARAT", "PENGARAH", "KEWANGAN"] as const;
export type Role = (typeof ROLES)[number];

export const FIELD_TYPES = [
  "text", "upper", "ic", "tel", "emel", "nombor", "wang", "tarikh", "pilih", "radio", "semak", "teks", "jadual", "nota",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface Column { k: string; l: string; t: FieldType; pilihan?: string[] }
export interface Field {
  k: string; l: string; t: FieldType;
  wajib?: boolean; pilihan?: string[]; jika?: { k: string; v: string[] };
  kolum?: Column[]; penuh?: boolean; nota?: string; asal?: Record<string, string>[];
}
export interface Section { tajuk: string; nota?: string; medan: Field[] }
export interface Doc { k: string; l: string; wajib?: boolean }
export interface SkimOption { v: string; dok?: Doc[] }
export interface Skim { k: string; l: string; wajib?: boolean; pilihan: SkimOption[] }
export interface Peta {
  nama: string; ic?: string; icLain?: string[]; noDaftar?: string;
  telefon: string; emel: string; alamat: string[]; jenis: string;
}
export interface FormSchema {
  tajuk: string; subtajuk: string; pengenalan: string; syarat: string[]; keutamaan: string[];
  peta: Peta; skim?: Skim; seksyen: Section[]; dokumen: Doc[]; deklarasi: string[]; healthConsent: boolean;
}

export type AnswerValue = string | string[] | Record<string, string>[];
export type Answers = Record<string, AnswerValue>;

export const FILE_KINDS = ["LAMPIRAN", "BORANG_PDF", "SURAT", "PENGESAHAN", "KEW04", "RESIT", "SERAHAN", "LAPORAN"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_FILES_PER_APP = 15;
