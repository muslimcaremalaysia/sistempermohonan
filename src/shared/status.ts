import type { Role } from "./types";

export const STATUSES = [
  "BARU", "SEMAKAN_SEMULA", "MESYUARAT", "TUNGGU_PENGARAH", "TUNGGU_PENGESAHAN",
  "TUNGGU_KEWANGAN", "TUNGGU_BAYARAN", "TUNGGU_LAPORAN", "SELESAI", "DITOLAK", "TIDAK_SETUJU",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  BARU: "Baru",
  SEMAKAN_SEMULA: "Semakan Semula",
  MESYUARAT: "Proses Mesyuarat",
  TUNGGU_PENGARAH: "Tunggu Tandatangan Surat",
  TUNGGU_PENGESAHAN: "Tunggu Pengesahan Pemohon",
  TUNGGU_KEWANGAN: "Proses Kewangan",
  TUNGGU_BAYARAN: "Tunggu Bayaran",
  TUNGGU_LAPORAN: "Tunggu Laporan",
  SELESAI: "Selesai",
  DITOLAK: "Ditolak",
  TIDAK_SETUJU: "Tidak Setuju",
};

export const FINAL_STATUSES: Status[] = ["SELESAI", "DITOLAK", "TIDAK_SETUJU"];

export type Actor = Role | "SISTEM";

export interface Transition {
  action: string;
  from: Status;
  to: Status;
  roles: Actor[];
  noteRequired?: boolean;
}

// AFD seksyen 4. Override (SUPERADMIN, ke mana-mana status) dikendalikan berasingan.
export const TRANSITIONS: Transition[] = [
  { action: "HANTAR_MESYUARAT", from: "BARU", to: "MESYUARAT", roles: ["ADMIN"] },
  { action: "MINTA_DOKUMEN", from: "BARU", to: "SEMAKAN_SEMULA", roles: ["ADMIN"], noteRequired: true },
  { action: "LENGKAP", from: "SEMAKAN_SEMULA", to: "MESYUARAT", roles: ["ADMIN"] },
  { action: "SEMAKAN_SEMULA", from: "MESYUARAT", to: "SEMAKAN_SEMULA", roles: ["MESYUARAT"], noteRequired: true },
  { action: "LULUS", from: "MESYUARAT", to: "TUNGGU_PENGARAH", roles: ["MESYUARAT"] },
  { action: "TIDAK_LULUS", from: "MESYUARAT", to: "TUNGGU_PENGARAH", roles: ["MESYUARAT"], noteRequired: true },
  { action: "PULANG_PENGARAH", from: "TUNGGU_PENGARAH", to: "MESYUARAT", roles: ["PENGARAH"], noteRequired: true },
  { action: "SURAT_TIDAK_LULUS", from: "TUNGGU_PENGARAH", to: "DITOLAK", roles: ["PENGARAH"] },
  { action: "SURAT_LULUS", from: "TUNGGU_PENGARAH", to: "TUNGGU_PENGESAHAN", roles: ["PENGARAH"] },
  { action: "PENGESAHAN_SETUJU", from: "TUNGGU_PENGESAHAN", to: "TUNGGU_KEWANGAN", roles: ["SISTEM"] },
  { action: "PENGESAHAN_TIDAK_SETUJU", from: "TUNGGU_PENGESAHAN", to: "TIDAK_SETUJU", roles: ["SISTEM"] },
  { action: "PULANG_KEWANGAN", from: "TUNGGU_KEWANGAN", to: "MESYUARAT", roles: ["KEWANGAN"], noteRequired: true },
  { action: "KEW04", from: "TUNGGU_KEWANGAN", to: "TUNGGU_BAYARAN", roles: ["KEWANGAN"] },
  { action: "BAYARAN_LAPORAN", from: "TUNGGU_BAYARAN", to: "TUNGGU_LAPORAN", roles: ["KEWANGAN", "ADMIN"] },
  { action: "BAYARAN_SELESAI", from: "TUNGGU_BAYARAN", to: "SELESAI", roles: ["KEWANGAN", "ADMIN"] },
  { action: "LAPORAN_DITERIMA", from: "TUNGGU_LAPORAN", to: "SELESAI", roles: ["ADMIN"] },
];

export function findTransition(action: string, from: Status): Transition | undefined {
  return TRANSITIONS.find((t) => t.action === action && t.from === from);
}

export function isAllowedRole(t: Transition, roles: Role[]): boolean {
  if (roles.includes("SUPERADMIN")) return true;
  return t.roles.some((r) => r !== "SISTEM" && roles.includes(r as Role));
}

/** Tindakan yang role ini boleh buat dari status semasa (untuk butang di S-13). */
export function actionsFor(from: Status, roles: Role[]): Transition[] {
  return TRANSITIONS.filter((t) => t.from === from && t.roles[0] !== "SISTEM" && isAllowedRole(t, roles));
}
