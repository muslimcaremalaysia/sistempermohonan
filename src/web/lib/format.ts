import { STATUS_LABEL, type Status } from "../../shared/status";

const MYT = "Asia/Kuala_Lumpur";

/** DD/MM/YYYY dalam GMT+8 (BSD seksyen 1). */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: MYT, day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
  return p;
}
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const t = new Intl.DateTimeFormat("en-GB", { timeZone: MYT, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${fmtDate(iso)} ${t}`;
}
/** sen -> "RM 1,234.50" */
export function rm(sen: number | null | undefined): string {
  const v = (sen ?? 0) / 100;
  return "RM " + v.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export const toSen = (v: string | number): number => Math.round(Number(String(v).replace(/,/g, "")) * 100);
export const fromSen = (s: number | null | undefined): string => ((s ?? 0) / 100).toFixed(2);

export const statusLabel = (s: string) => STATUS_LABEL[s as Status] ?? s;
export const STATUS_DOT: Record<string, string> = {
  BARU: "#22d3ee", SEMAKAN_SEMULA: "#fbbf24", MESYUARAT: "#a78bfa", TUNGGU_PENGARAH: "#a78bfa", TUNGGU_PENGESAHAN: "#fbbf24",
  TUNGGU_KEWANGAN: "#60a5fa", TUNGGU_BAYARAN: "#60a5fa", TUNGGU_LAPORAN: "#fbbf24", SELESAI: "#34d399", DITOLAK: "#f87171", TIDAK_SETUJU: "#f87171",
};
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: MYT }).format(new Date());
}
