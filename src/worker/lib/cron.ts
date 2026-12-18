import type { Env } from "../env";
import type { Deps } from "../app-types";
import { sha256Hex } from "./crypto";
import { all, audit, first, getSetting, run, setSetting } from "./db";
import { adminRecipients, enqueue, retryOutbox, splitEmails, T } from "./mail";
import { addDays, isoNow, randomToken } from "./util";
import { fmtDue, issueReportLink } from "./reportlink";

export interface CronResult { steps: Record<string, unknown>; failed: string[] }

const mytDate = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10);

/** Cron harian 9 pagi MYT (TRD seksyen 5). Setiap langkah berasingan supaya satu kegagalan tidak menghentikan yang lain. */
export async function runCron(env: Env, deps: Deps, now: Date = new Date()): Promise<CronResult> {
  const g = deps.google;
  const steps: Record<string, unknown> = {};
  const failed: string[] = [];
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try { steps[name] = await fn(); } catch (e) { failed.push(name); await audit(env, "sistem", "CRON_GAGAL", null, { step: name, err: e instanceof Error ? e.name : "ralat" }).catch(() => undefined); }
  };
  const nowIso = isoNow(now);
  const base = (await getSetting(env.DB, "app_url")) || env.APP_URL;

  await step("outbox", () => retryOutbox(env, g));

  // Peringatan pengesahan: 3 hari tiada pengesahan, sekali sahaja, dengan pautan baharu.
  await step("confirmReminder", async () => {
    const cutoff = addDays(now, -3).toISOString();
    const rows = await all<{ id: string; ref_no: string; applicant_name: string; email: string | null }>(
      env.DB, "SELECT id, ref_no, applicant_name, email FROM applications WHERE status = 'TUNGGU_PENGESAHAN' AND confirm_reminded_at IS NULL AND updated_at <= ?", cutoff);
    const days = Number((await getSetting(env.DB, "confirm_link_days")) || "14");
    const admins = await adminRecipients(env.DB);
    let n = 0;
    for (const r of rows) {
      if (!r.email) continue;
      const token = randomToken(32);
      await run(env.DB, "UPDATE confirm_tokens SET revoked_at = ? WHERE application_id = ? AND used_at IS NULL AND revoked_at IS NULL", nowIso, r.id);
      await run(env.DB, "INSERT INTO confirm_tokens (token_hash, application_id, expires_at) VALUES (?, ?, ?)", await sha256Hex(token), r.id, addDays(now, days).toISOString());
      await run(env.DB, "UPDATE applications SET confirm_reminded_at = ? WHERE id = ?", nowIso, r.id);
      await enqueue(env, g, "CONFIRM_REMINDER", [r.email], T.confirmReminder(r.ref_no, r.applicant_name, `${base}/sah/#${token}`));
      if (admins.length) await enqueue(env, g, "CONFIRM_REMINDER_ADMIN", admins, T.confirmReminderAdmin(r.ref_no, r.applicant_name));
      n++;
    }
    return n;
  });

  // Peringatan laporan penajaan: sekali sahaja, N hari sebelum tarikh akhir (atau lepas).
  await step("reportReminder", async () => {
    const lead = Number((await getSetting(env.DB, "report_reminder_days")) || "3");
    const limit = mytDate(addDays(now, lead));
    const rows = await all<{ application_id: string; due_date: string; ref_no: string; applicant_name: string; email: string | null }>(
      env.DB, "SELECT r.application_id, r.due_date, a.ref_no, a.applicant_name, a.email FROM reports r JOIN applications a ON a.id = r.application_id WHERE r.received_at IS NULL AND r.submitted_at IS NULL AND r.reminded_at IS NULL AND a.status = 'TUNGGU_LAPORAN' AND r.due_date <= ?", limit);
    let n = 0;
    for (const r of rows) {
      await run(env.DB, "UPDATE reports SET reminded_at = ? WHERE application_id = ?", nowIso, r.application_id);
      if (r.email) await enqueue(env, g, "REPORT_REMINDER", [r.email], T.reportReminder(r.ref_no, r.applicant_name, fmtDue(r.due_date), await issueReportLink(env, r.application_id)));
      n++;
    }
    return n;
  });

  // Buang draf luput (+ fail di Drive), OTP, sesi lama.
  await step("purge", async () => {
    const drafts = await all<{ id: string; drive_folder_id: string | null; application_id: string | null }>(env.DB, "SELECT id, drive_folder_id, application_id FROM drafts WHERE expires_at < ?", nowIso);
    let removed = 0;
    for (const d of drafts) {
      if (!d.application_id) {
        for (const f of await all<{ id: string; drive_file_id: string }>(env.DB, "SELECT id, drive_file_id FROM files WHERE draft_id = ?", d.id)) {
          await g.deleteFile(env, f.drive_file_id).catch(() => undefined);
          await run(env.DB, "DELETE FROM files WHERE id = ?", f.id);
        }
        if (d.drive_folder_id) await g.deleteFile(env, d.drive_folder_id).catch(() => undefined);
        removed++;
      }
      await run(env.DB, "DELETE FROM drafts WHERE id = ?", d.id);
    }
    const dayAgo = addDays(now, -1).toISOString();
    const otp = await run(env.DB, "DELETE FROM otp_codes WHERE expires_at < ?", dayAgo);
    const ses = await run(env.DB, "DELETE FROM sessions WHERE expires_at < ?", nowIso);
    return { drafts: removed, otp, sessions: ses };
  });

  // Amaran storan Drive 80% (sekali seminggu).
  await step("driveUsage", async () => {
    const u = await g.storageUsage(env).catch(() => null);
    if (!u || !u.limit) return null;
    const pct = Math.round((u.used / u.limit) * 100);
    const last = await getSetting(env.DB, "drive_warned_at");
    if (pct >= 80 && (!last || last < addDays(now, -7).toISOString())) {
      const to = await adminRecipients(env.DB);
      if (to.length) await enqueue(env, g, "DRIVE_WARNING", to, T.driveWarning(pct));
      await setSetting(env.DB, "drive_warned_at", nowIso);
    }
    await setSetting(env.DB, "drive_usage_pct", String(pct));
    return pct;
  });

  // Peringatan backup bulanan (hari pertama bulan MYT) kepada SUPERADMIN.
  await step("backupReminder", async () => {
    const d = mytDate(now);
    const month = d.slice(0, 7);
    if (d.slice(8) !== "01" || (await getSetting(env.DB, "backup_reminded_month")) === month) return false;
    const users = await all<{ email: string; roles: string }>(env.DB, "SELECT email, roles FROM users WHERE active = 1");
    const to = users.filter((u) => (JSON.parse(u.roles) as string[]).includes("SUPERADMIN")).map((u) => u.email);
    if (to.length) await enqueue(env, g, "BACKUP_REMINDER", to, T.backupReminder());
    await setSetting(env.DB, "backup_reminded_month", month);
    return true;
  });

  void splitEmails; void first;
  return { steps, failed };
}
