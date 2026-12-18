import type { Env } from "../env";
import { sha256Hex } from "./crypto";
import { first, getSetting, run } from "./db";
import { addDays, isoNow, randomToken } from "./util";

/** Pautan laporan kekal sah sehingga tempoh ini selepas tarikh akhir (pemohon lewat masih boleh hantar). */
export const REPORT_LINK_GRACE_DAYS = 60;
/** Had fail laporan yang boleh dimuat naik oleh pemohon bagi satu permohonan. */
export const MAX_REPORT_FILES = 10;

/** YYYY-MM-DD -> DD/MM/YYYY untuk e-mel dan paparan pemohon. */
export const fmtDue = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split("-").reverse().join("/") : d);

export async function appBase(env: Env): Promise<string> {
  return ((await getSetting(env.DB, "app_url")) || env.APP_URL).replace(/\/+$/, "");
}

/**
 * Cipta pautan laporan baharu dan batalkan pautan lama bagi permohonan ini.
 * Token disimpan sebagai hash sahaja; token asal hanya wujud dalam e-mel kepada pemohon.
 */
export async function issueReportLink(env: Env, appId: string): Promise<string> {
  const rep = await first<{ due_date: string }>(env.DB, "SELECT due_date FROM reports WHERE application_id = ?", appId);
  const dueMs = rep ? Date.parse(rep.due_date) : Date.now();
  const expires = addDays(new Date(Math.max(Number.isNaN(dueMs) ? 0 : dueMs, Date.now())), REPORT_LINK_GRACE_DAYS).toISOString();
  const token = randomToken(32);
  const now = isoNow();
  await run(env.DB, "UPDATE report_tokens SET revoked_at = ? WHERE application_id = ? AND revoked_at IS NULL", now, appId);
  await run(env.DB, "INSERT INTO report_tokens (token_hash, application_id, expires_at, created_at) VALUES (?, ?, ?, ?)", await sha256Hex(token), appId, expires, now);
  return `${await appBase(env)}/laporan/#${token}`;
}
