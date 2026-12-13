import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import { staff } from "../lib/auth";
import { encrypt } from "../lib/crypto";
import { all, audit, first, getSetting, getSettings, run, setSetting } from "../lib/db";
import { checkUpload, readBody } from "../lib/files";
import { GOOGLE_SYSTEM_SCOPES, googleStatus } from "../lib/google";
import { T } from "../lib/mail";
import { bad, isoNow } from "../lib/util";
import { MAX_FILE_BYTES } from "../../shared/types";
import { readOAuthState, startOAuth } from "./staff-auth";

export const googleRoutes = new Hono<AppEnv>();

googleRoutes.get("/google/status", staff("SUPERADMIN"), async (c) => {
  const st = await googleStatus(c.env.DB);
  const conn = await first<{ root_folder_id: string | null }>(c.env.DB, "SELECT root_folder_id FROM google_connection WHERE id = 1");
  const s = await getSettings(c.env.DB);
  const users = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM users WHERE active = 1");
  const failed = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM email_outbox WHERE status IN ('PENDING','FAILED')");
  return c.json({
    ...st,
    checklist: {
      google: st.connected,
      folder: !!conn?.root_folder_id,
      driveTest: s.checklist_drive_test || null,
      emailTest: s.checklist_email_test || null,
      borang13: !!s.borang13_file_id,
      users: (users?.n ?? 0) > 1,
    },
    outboxPending: failed?.n ?? 0,
    drive: s.drive_usage_pct ? { usedPct: Number(s.drive_usage_pct) } : null,
  });
});

googleRoutes.get("/google/connect", staff("SUPERADMIN"), (c) => startOAuth(c, "google", "/api/google/callback", GOOGLE_SYSTEM_SCOPES, true));

googleRoutes.get("/google/callback", staff("SUPERADMIN"), async (c) => {
  const st = await readOAuthState(c, "google");
  if (!st) return c.redirect("/admin/google?ralat=sesi", 302);
  const g = c.var.deps.google;
  try {
    const tok = await g.exchangeCode(c.env, { code: st.code, redirectUri: new URL("/api/google/callback", c.env.APP_URL || c.req.url).toString(), verifier: st.verifier });
    const who = await g.verifyIdToken(c.env, tok.idToken);
    if (!tok.refreshToken) return c.redirect("/admin/google?ralat=tiada_refresh", 302);
    if (tok.scope && !(tok.scope.includes("gmail.send") && tok.scope.includes("drive.file"))) return c.redirect("/admin/google?ralat=skop", 302);
    const enc = await encrypt(c.env, tok.refreshToken);
    const prev = await first<{ email: string; root_folder_id: string | null }>(c.env.DB, "SELECT email, root_folder_id FROM google_connection WHERE id = 1");
    await run(
      c.env.DB,
      `INSERT INTO google_connection (id, email, refresh_token_enc, root_folder_id, status, updated_at) VALUES (1, ?, ?, ?, 'AKTIF', ?)
       ON CONFLICT(id) DO UPDATE SET email = excluded.email, refresh_token_enc = excluded.refresh_token_enc, status = 'AKTIF', updated_at = excluded.updated_at`,
      who.email, enc, prev?.email === who.email ? prev.root_folder_id : null, isoNow(),
    );
    const cur = await first<{ root_folder_id: string | null }>(c.env.DB, "SELECT root_folder_id FROM google_connection WHERE id = 1");
    if (!cur?.root_folder_id) {
      const folder = await g.createFolder(c.env, "MCM-Sistem");
      await run(c.env.DB, "UPDATE google_connection SET root_folder_id = ? WHERE id = 1", folder);
      // Folder tahun lama tidak sah untuk akaun baharu.
      await run(c.env.DB, "DELETE FROM settings WHERE key LIKE 'drive_folder_%'");
    }
    await audit(c.env, c.get("user").email, "GOOGLE_SAMBUNG", null, { akaun: who.email });
  } catch {
    return c.redirect("/admin/google?ralat=google", 302);
  }
  return c.redirect("/admin/google?ok=1", 302);
});

// Ujian S-19 (BSD 6 langkah 5; IPD 0.4): saiz 3 MB tepat seperti had fail sebenar.
function testBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
}

googleRoutes.post("/google/test-drive", staff("SUPERADMIN"), async (c) => {
  const conn = await first<{ root_folder_id: string | null }>(c.env.DB, "SELECT root_folder_id FROM google_connection WHERE id = 1");
  if (!conn?.root_folder_id) throw bad("Akaun Google belum disambung");
  const g = c.var.deps.google;
  const bytes = testBytes(MAX_FILE_BYTES);
  const id = await g.uploadFile(c.env, { name: "ujian-drive-3mb.bin", mime: "application/octet-stream", bytes, parentId: conn.root_folder_id });
  const back = await g.downloadFile(c.env, id);
  await g.deleteFile(c.env, id);
  const ok = back.bytes.length === bytes.length;
  if (ok) await setSetting(c.env.DB, "checklist_drive_test", isoNow());
  await audit(c.env, c.get("user").email, "GOOGLE_UJI_DRIVE", null, { ok, bait: bytes.length });
  return c.json({ ok, bait: bytes.length });
});

googleRoutes.post("/google/test-email", staff("SUPERADMIN"), async (c) => {
  const g = c.var.deps.google;
  const m = T.test("Lampiran ujian 3 MB disertakan untuk menguji had CPU.");
  await g.sendMail(c.env, { to: [c.get("user").email], subject: m.subject, text: m.text, html: m.html, attachments: [{ name: "ujian-3mb.bin", mime: "application/octet-stream", bytes: testBytes(MAX_FILE_BYTES) }] });
  await setSetting(c.env.DB, "checklist_email_test", isoNow());
  await audit(c.env, c.get("user").email, "GOOGLE_UJI_EMEL", null, null);
  return c.json({ ok: true, kepada: c.get("user").email });
});

// Borang 13 (PDF rasmi laporan penajaan) dimuat naik sekali; dilampirkan pada surat lulus.
googleRoutes.put("/google/borang13", staff("SUPERADMIN"), async (c) => {
  const conn = await first<{ root_folder_id: string | null }>(c.env.DB, "SELECT root_folder_id FROM google_connection WHERE id = 1");
  if (!conn?.root_folder_id) throw bad("Akaun Google belum disambung");
  const bytes = await readBody(c.req.raw);
  const mime = checkUpload(bytes, c.req.header("content-type"));
  if (mime !== "application/pdf") throw bad("Borang 13 mestilah fail PDF");
  const g = c.var.deps.google;
  const old = await getSetting(c.env.DB, "borang13_file_id");
  const id = await g.uploadFile(c.env, { name: "Borang-13-Laporan-Penajaan.pdf", mime, bytes, parentId: conn.root_folder_id });
  await setSetting(c.env.DB, "borang13_file_id", id);
  if (old) await g.deleteFile(c.env, old);
  await audit(c.env, c.get("user").email, "BORANG13_MUAT_NAIK", null, { bait: bytes.length });
  return c.json({ ok: true });
});

// Senarai e-mel yang belum berjaya (untuk S-19)
googleRoutes.get("/google/outbox", staff("SUPERADMIN"), async (c) => {
  const rows = await all<{ id: string; kind: string; recipient: string; status: string; attempts: number; last_error: string | null; created_at: string }>(
    c.env.DB, "SELECT id, kind, recipient, status, attempts, last_error, created_at FROM email_outbox WHERE status <> 'SENT' ORDER BY created_at DESC LIMIT 50",
  );
  return c.json({ outbox: rows });
});
