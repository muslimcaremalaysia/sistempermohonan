import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import type { Env } from "../env";
import { sha256Hex } from "../lib/crypto";
import { all, audit, first, getSetting, run } from "../lib/db";
import { attachFile } from "../lib/appfiles";
import { checkUpload, extFor, readBody } from "../lib/files";
import { adminRecipients, enqueue, T } from "../lib/mail";
import { MAX_REPORT_FILES, fmtDue } from "../lib/reportlink";
import { bad, isoNow, notFound } from "../lib/util";
import { loadApp } from "./applications";

/*
 * Pilihan B: pemohon hantar laporan penajaan (Borang 13) sendiri melalui /laporan/#token.
 * Token berada di hash URL (tidak masuk log pelayan) dan dihantar ke API dalam badan atau header, bukan URL.
 * Penghantaran pemohon TIDAK menutup kes; staff masih perlu semak dan tekan "Laporan diterima".
 */
export const reportPublicRoutes = new Hono<AppEnv>();

const INVALID = "Pautan tidak sah atau telah tamat. Sila hubungi pejabat MCM.";
const BY = "pemohon";

async function findReport(env: Env, token: unknown) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) throw bad(INVALID);
  const t = await first<{ application_id: string; expires_at: string; revoked_at: string | null }>(
    env.DB, "SELECT application_id, expires_at, revoked_at FROM report_tokens WHERE token_hash = ?", await sha256Hex(token));
  if (!t || t.revoked_at || t.expires_at < isoNow()) throw bad(INVALID);
  const app = await loadApp(env, t.application_id);
  const rep = await first<{ due_date: string; submitted_at: string | null; received_at: string | null }>(
    env.DB, "SELECT due_date, submitted_at, received_at FROM reports WHERE application_id = ?", app.id);
  if (!rep || rep.received_at || app.status !== "TUNGGU_LAPORAN") throw bad(INVALID);
  return { app, rep };
}

const applicantFiles = (env: Env, appId: string) =>
  all<{ id: string; original_name: string; size: number; created_at: string; drive_file_id: string }>(
    env.DB, "SELECT id, original_name, size, created_at, drive_file_id FROM files WHERE application_id = ? AND kind = 'LAPORAN' AND uploaded_by = ? ORDER BY created_at, rowid", appId, BY);

reportPublicRoutes.post("/report/lookup", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { token?: string };
  const { app, rep } = await findReport(c.env, b.token);
  const files = await applicantFiles(c.env, app.id);
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  return c.json({
    ref: app.ref_no, form: app.form_name, name: app.applicant_name,
    dueDate: fmtDue(rep.due_date), late: rep.due_date < today, submittedAt: rep.submitted_at,
    files: files.map((f) => ({ id: f.id, name: f.original_name, size: f.size, at: f.created_at, removable: !rep.submitted_at || f.created_at > rep.submitted_at })),
    hasBorang13: !!(await getSetting(c.env.DB, "borang13_file_id")), maxFiles: MAX_REPORT_FILES,
  });
});

// Muat turun Borang 13 kosong (sekiranya lampiran e-mel surat telah hilang).
reportPublicRoutes.post("/report/borang13", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { token?: string };
  await findReport(c.env, b.token);
  const id = await getSetting(c.env.DB, "borang13_file_id");
  if (!id) throw notFound("Borang 13 belum disediakan. Sila hubungi pejabat MCM.");
  const { bytes } = await c.get("deps").google.downloadFile(c.env, id);
  return new Response(bytes as unknown as BodyInit, {
    headers: { "Content-Type": "application/pdf", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", "Content-Disposition": 'attachment; filename="Borang-13-Laporan-Penajaan.pdf"' },
  });
});

reportPublicRoutes.put("/report/file", async (c) => {
  const { app } = await findReport(c.env, c.req.header("X-Report-Token"));
  const files = await applicantFiles(c.env, app.id);
  if (files.length >= MAX_REPORT_FILES) throw bad(`Maksimum ${MAX_REPORT_FILES} fail laporan`);
  const bytes = await readBody(c.req.raw);
  const mime = checkUpload(bytes, c.req.header("Content-Type"));
  const name = (c.req.query("name") ?? "").trim().slice(0, 150) || `laporan.${extFor(mime)}`;
  const id = await attachFile(c.env, c.get("deps").google, app, { kind: "LAPORAN", label: "laporan pemohon", name, mime, ext: extFor(mime), bytes, by: BY });
  await audit(c.env, BY, "FILE_UPLOAD", app.id, { file: id, kind: "LAPORAN" });
  return c.json({ id, name, size: bytes.length });
});

// Pemohon boleh buang fail yang tersalah muat naik, selagi fail itu belum dihantar kepada MCM.
reportPublicRoutes.delete("/report/file/:id", async (c) => {
  const { app, rep } = await findReport(c.env, c.req.header("X-Report-Token"));
  const f = (await applicantFiles(c.env, app.id)).find((x) => x.id === c.req.param("id"));
  if (!f) throw notFound("Fail tidak dijumpai");
  if (rep.submitted_at && f.created_at <= rep.submitted_at) throw bad("Fail yang telah dihantar tidak boleh dibuang. Sila hubungi pejabat MCM.");
  await c.get("deps").google.deleteFile(c.env, f.drive_file_id).catch(() => undefined);
  await run(c.env.DB, "DELETE FROM files WHERE id = ?", f.id);
  await audit(c.env, BY, "FILE_DELETE", app.id, { file: f.id, kind: "LAPORAN" });
  return c.json({ ok: true });
});

reportPublicRoutes.post("/report/submit", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { token?: string; note?: unknown };
  const { app, rep } = await findReport(c.env, b.token);
  const files = await applicantFiles(c.env, app.id);
  if (!files.length) throw bad("Sila muat naik sekurang-kurangnya satu fail laporan");
  const fresh = rep.submitted_at ? files.filter((f) => f.created_at > rep.submitted_at!) : files;
  if (rep.submitted_at && !fresh.length) throw bad("Laporan telah dihantar. Muat naik fail tambahan dahulu jika ada.");
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 1000) : "";
  await run(c.env.DB, "UPDATE reports SET submitted_at = ?, submit_note = COALESCE(?, submit_note) WHERE application_id = ?", isoNow(), note || null, app.id);
  await audit(c.env, BY, "REPORT", app.id, { step: rep.submitted_at ? "TAMBAHAN_PEMOHON" : "DIHANTAR_PEMOHON", files: fresh.length });
  const g = c.get("deps").google;
  try {
    const admins = await adminRecipients(c.env.DB);
    if (admins.length) await enqueue(c.env, g, "REPORT_SUBMITTED", admins, T.reportSubmittedAdmin(app.ref_no, app.applicant_name, files.length));
    if (app.email) await enqueue(c.env, g, "REPORT_ACK", [app.email], T.reportAck(app.ref_no, app.applicant_name, files.length));
  } catch { /* cron akan cuba semula */ }
  return c.json({ ok: true, ref: app.ref_no, files: files.length });
});
