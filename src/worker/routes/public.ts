import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import { all, first, getSetting } from "../lib/db";
import { HttpError, isoNow, notFound, parseJson, safeEqual } from "../lib/util";
import type { FormSchema } from "../../shared/types";

export const publicRoutes = new Hono<AppEnv>();

export interface PublicFormRow {
  id: string; code: string; slug: string; name: string; applicant_type: string; status: string; online: number;
  open_at: string | null; close_at: string | null; theme: string; current_version_id: string | null;
}

export const isFormOpen = (f: Pick<PublicFormRow, "status" | "online" | "open_at" | "close_at">, now = isoNow()) =>
  f.status === "BUKA" && f.online === 1 && (!f.open_at || f.open_at <= now) && (!f.close_at || f.close_at >= now);

export async function loadPublicForm(db: D1Database, slug: string): Promise<PublicFormRow | null> {
  return first<PublicFormRow>(db, "SELECT id, code, slug, name, applicant_type, status, online, open_at, close_at, theme, current_version_id FROM forms WHERE slug = ?", slug);
}

// F-01: hanya borang yang sedang dibuka dipaparkan.
publicRoutes.get("/public/forms", async (c) => {
  const now = isoNow();
  const rows = await all<PublicFormRow & { schema_json: string }>(
    c.env.DB,
    `SELECT f.id, f.code, f.slug, f.name, f.applicant_type, f.status, f.online, f.open_at, f.close_at, f.theme, f.current_version_id, v.schema_json
     FROM forms f JOIN form_versions v ON v.id = f.current_version_id
     WHERE f.status = 'BUKA' AND f.online = 1 AND (f.open_at IS NULL OR f.open_at <= ?) AND (f.close_at IS NULL OR f.close_at >= ?)
     ORDER BY f.code`,
    now, now,
  );
  return c.json({
    forms: rows.map((r) => {
      const s = parseJson<FormSchema>(r.schema_json, {} as FormSchema);
      return { slug: r.slug, code: r.code, name: r.name, theme: r.theme, applicantType: r.applicant_type, tajuk: s.tajuk, subtajuk: s.subtajuk, closeAt: r.close_at };
    }),
  });
});

publicRoutes.get("/public/forms/:slug", async (c) => {
  const f = await loadPublicForm(c.env.DB, c.req.param("slug"));
  // DRAF dan borang luar talian tidak didedahkan.
  if (!f || f.status === "DRAF" || f.online !== 1) throw notFound("Borang tidak dijumpai");
  if (!isFormOpen(f)) return c.json({ closed: true, name: f.name, code: f.code, theme: f.theme });
  const v = await first<{ schema_json: string }>(c.env.DB, "SELECT schema_json FROM form_versions WHERE id = ?", f.current_version_id);
  if (!v) throw notFound("Borang tidak dijumpai");
  return c.json({ closed: false, slug: f.slug, code: f.code, name: f.name, theme: f.theme, applicantType: f.applicant_type, schema: parseJson(v.schema_json, null) });
});

publicRoutes.get("/public/privacy", async (c) => {
  return c.json({
    text: await getSetting(c.env.DB, "notis_privasi"),
    emel: await getSetting(c.env.DB, "email_rasmi"),
    telefon: await getSetting(c.env.DB, "telefon_pejabat"),
  });
});

// ======================= Fasa 3: OTP, draf, muat naik, hantar, semak =======================

import { applicableDocs, missingRequiredDocs, validateAnswers } from "../../shared/forms";
import type { Answers, FormSchema as FS } from "../../shared/types";
import { MAX_FILES_PER_APP } from "../../shared/types";
import { STATUS_LABEL } from "../../shared/status";
import { encJson, encrypt, hmac, randomOtp, sha256Hex, signToken, verifyToken } from "../lib/crypto";
import { audit, run } from "../lib/db";
import { checkUpload, extFor, readBody } from "../lib/files";
import { ensureYearFolder } from "../lib/google";
import { adminRecipients, enqueue, sendDirect, T } from "../lib/mail";
import { addMinutes, bad, conflict, forbidden, normEmail, normIc, normName, normPhone, normReg, randomToken, safeFileName, tooMany, unauthorized, uuid } from "../lib/util";
import type { Env } from "../env";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_PER_HOUR = 5;
const DRAFT_TTL_MIN = 60;

export const mytYear = (d = new Date()) => new Date(d.getTime() + 8 * 3600_000).getUTCFullYear();

const emailHash = (env: Env, e: string) => hmac(env, normEmail(e), "EMEL");

async function requireTurnstile(c: any, token: unknown) {
  if (typeof token !== "string" || !token) throw bad("Pengesahan keselamatan diperlukan");
  const ok = await c.get("deps").verifyTurnstile(c.env, token, c.req.header("CF-Connecting-IP") ?? null);
  if (!ok) throw bad("Pengesahan keselamatan gagal. Muat semula halaman dan cuba lagi.");
}

// ---- OTP ----
publicRoutes.post("/public/otp", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { email?: string; purpose?: string; turnstile?: string; slug?: string };
  await requireTurnstile(c, b.turnstile);
  const email = normEmail(String(b.email ?? ""));
  const purpose = b.purpose === "SEMAK" ? "SEMAK" : "MOHON";
  if (!EMAIL_RE.test(email) || email.length > 254) throw bad("E-mel tidak sah");
  if (purpose === "MOHON") {
    const f = b.slug ? await loadPublicForm(c.env.DB, String(b.slug)) : null;
    if (!f || !isFormOpen(f)) throw bad("Permohonan ditutup");
  }
  const eh = await emailHash(c.env, email);
  const now = new Date();
  const hourAgo = addMinutes(now, -60).toISOString();
  const dayAgo = addMinutes(now, -1440).toISOString();
  const perEmail = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) n FROM otp_codes WHERE email_hash = ? AND created_at > ?", eh, hourAgo);
  if ((perEmail?.n ?? 0) >= OTP_PER_HOUR) throw tooMany("Terlalu banyak permintaan kod untuk e-mel ini. Cuba lagi dalam satu jam.");
  const cap = Number((await getSetting(c.env.DB, "otp_daily_cap")) || "300");
  const today = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) n FROM otp_codes WHERE created_at > ?", dayAgo);
  if ((today?.n ?? 0) >= cap) throw tooMany("Perkhidmatan sedang sibuk. Sila cuba esok.");
  await run(c.env.DB, "UPDATE otp_codes SET used_at = ? WHERE email_hash = ? AND purpose = ? AND used_at IS NULL", now.toISOString(), eh, purpose);
  const id = uuid();
  const code = randomOtp();
  await run(c.env.DB, "INSERT INTO otp_codes (id, email_hash, purpose, code_hash, attempts, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)",
    id, eh, purpose, await hmac(c.env, code, `otp:${id}`), addMinutes(now, OTP_TTL_MIN).toISOString(), now.toISOString());
  const sent = await sendDirect(c.env, c.get("deps").google, email, T.otp(code, purpose));
  if (!sent) throw new HttpError(503, "E-mel pengesahan tidak dapat dihantar. Cuba lagi sebentar.");
  // Respons sentiasa sama tanpa mengira e-mel wujud atau tidak.
  return c.json({ ok: true, expiresInMinutes: OTP_TTL_MIN });
});

publicRoutes.post("/public/otp/verify", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { email?: string; code?: string; purpose?: string; slug?: string };
  const purpose = b.purpose === "SEMAK" ? "SEMAK" : "MOHON";
  const email = normEmail(String(b.email ?? ""));
  const code = String(b.code ?? "").trim();
  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) throw bad("Kod tidak sah atau telah tamat");
  const eh = await emailHash(c.env, email);
  const nowIso = new Date().toISOString();
  const row = await first<{ id: string; code_hash: string; attempts: number }>(
    c.env.DB, "SELECT id, code_hash, attempts FROM otp_codes WHERE email_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1", eh, purpose, nowIso);
  if (!row) throw bad("Kod tidak sah atau telah tamat. Minta kod baharu.");
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw tooMany("Terlalu banyak percubaan salah. Minta kod baharu.");
  const given = await hmac(c.env, code, `otp:${row.id}`);
  if (!safeEqual(given, row.code_hash)) {
    await run(c.env.DB, "UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?", row.id);
    throw bad(`Kod tidak betul. ${Math.max(0, OTP_MAX_ATTEMPTS - row.attempts - 1)} percubaan berbaki.`);
  }
  if ((await run(c.env.DB, "UPDATE otp_codes SET used_at = ? WHERE id = ? AND used_at IS NULL", nowIso, row.id)) !== 1) throw bad("Kod telah digunakan");

  if (purpose === "SEMAK") {
    const token = await signToken(c.env, { p: "semak", eh, exp: Date.now() + 15 * 60_000 });
    return c.json({ token });
  }
  const f = b.slug ? await loadPublicForm(c.env.DB, String(b.slug)) : null;
  if (!f || !isFormOpen(f) || !f.current_version_id) throw bad("Permohonan ditutup");
  const draftId = uuid();
  const token = randomToken(32);
  await run(c.env.DB, "INSERT INTO drafts (id, token_hash, form_version_id, email_hash, drive_folder_id, expires_at, application_id) VALUES (?, ?, ?, ?, NULL, ?, NULL)",
    draftId, await sha256Hex(token), f.current_version_id, eh, addMinutes(new Date(), DRAFT_TTL_MIN).toISOString());
  return c.json({ draftToken: token, verifiedEmail: email, expiresInMinutes: DRAFT_TTL_MIN });
});

// ---- Draf ----
interface Draft { id: string; form_version_id: string; email_hash: string; drive_folder_id: string | null; application_id: string | null }

async function loadDraft(c: any): Promise<Draft> {
  const token = c.req.header("X-Draft-Token");
  if (!token) throw unauthorized("Sesi permohonan tidak sah. Sahkan e-mel semula.");
  const nowIso = new Date().toISOString();
  const d = await first<Draft>(c.env.DB, "SELECT id, form_version_id, email_hash, drive_folder_id, application_id FROM drafts WHERE token_hash = ? AND expires_at > ?", await sha256Hex(token), nowIso);
  if (!d) throw unauthorized("Sesi permohonan tamat. Sahkan e-mel semula.");
  if (d.application_id) throw conflict("Permohonan ini telah dihantar.");
  // Luncur: setiap aktiviti memanjangkan sesi (maksimum 1 jam sejak aktiviti terakhir).
  await run(c.env.DB, "UPDATE drafts SET expires_at = ? WHERE id = ?", addMinutes(new Date(), DRAFT_TTL_MIN).toISOString(), d.id);
  return d;
}

async function draftSchema(env: Env, d: Draft): Promise<{ schema: FS; formId: string }> {
  const r = await first<{ schema_json: string; form_id: string }>(env.DB, "SELECT schema_json, form_id FROM form_versions WHERE id = ?", d.form_version_id);
  if (!r) throw notFound();
  return { schema: parseJson<FS>(r.schema_json, null as unknown as FS), formId: r.form_id };
}

function allDocKeys(s: FS): Set<string> {
  const keys = new Set(s.dokumen.map((d) => d.k));
  for (const o of s.skim?.pilihan ?? []) for (const d of o.dok ?? []) keys.add(d.k);
  return keys;
}

publicRoutes.get("/public/draft/files", async (c) => {
  const d = await loadDraft(c);
  const rows = await all<{ id: string; label: string; original_name: string; size: number }>(c.env.DB, "SELECT id, label, original_name, size FROM files WHERE draft_id = ? ORDER BY created_at", d.id);
  return c.json({ files: rows.map((r) => ({ key: r.label, name: r.original_name, size: r.size })) });
});

// Muat naik mentah (bukan multipart) untuk mengurangkan CPU. Satu fail bagi setiap kunci dokumen; fail baharu menggantikan yang lama.
publicRoutes.put("/public/draft/files", async (c) => {
  const d = await loadDraft(c);
  const { schema } = await draftSchema(c.env, d);
  const key = c.req.query("key") ?? "";
  if (!allDocKeys(schema).has(key)) throw bad("Dokumen tidak dikenali");
  const bytes = await readBody(c.req.raw);
  const mime = checkUpload(bytes, c.req.header("Content-Type"));
  const existing = await all<{ id: string; drive_file_id: string; label: string }>(c.env.DB, "SELECT id, drive_file_id, label FROM files WHERE draft_id = ?", d.id);
  if (!existing.some((e) => e.label === key) && existing.length >= MAX_FILES_PER_APP) throw bad(`Maksimum ${MAX_FILES_PER_APP} fail setiap permohonan`);
  const g = c.get("deps").google;
  let folder = d.drive_folder_id;
  if (!folder) {
    const year = await ensureYearFolder(c.env, g, mytYear());
    folder = await g.createFolder(c.env, `draf-${d.id}`, year);
    await run(c.env.DB, "UPDATE drafts SET drive_folder_id = ? WHERE id = ?", folder, d.id);
  }
  const orig = safeFileName(c.req.query("name") ?? `${key}.${extFor(mime)}`);
  const driveName = `${key}_${orig.replace(/\.[A-Za-z0-9]{1,5}$/, "")}.${extFor(mime)}`;
  const driveId = await g.uploadFile(c.env, { name: driveName, mime, bytes, parentId: folder });
  const old = existing.find((e) => e.label === key);
  const fid = uuid();
  await run(c.env.DB, "INSERT INTO files (id, application_id, draft_id, kind, label, original_name, mime, size, sha256, drive_file_id, uploaded_by, created_at) VALUES (?, NULL, ?, 'LAMPIRAN', ?, ?, ?, ?, ?, ?, NULL, ?)",
    fid, d.id, key, orig, mime, bytes.length, await sha256Hex(bytes), driveId, new Date().toISOString());
  if (old) {
    await run(c.env.DB, "DELETE FROM files WHERE id = ?", old.id);
    await g.deleteFile(c.env, old.drive_file_id).catch(() => undefined);
  }
  return c.json({ key, name: orig, size: bytes.length });
});

publicRoutes.delete("/public/draft/files", async (c) => {
  const d = await loadDraft(c);
  const key = c.req.query("key") ?? "";
  const f = await first<{ id: string; drive_file_id: string }>(c.env.DB, "SELECT id, drive_file_id FROM files WHERE draft_id = ? AND label = ?", d.id, key);
  if (f) {
    await run(c.env.DB, "DELETE FROM files WHERE id = ?", f.id);
    await c.get("deps").google.deleteFile(c.env, f.drive_file_id).catch(() => undefined);
  }
  return c.json({ ok: true });
});

// ---- Hantar ----
async function allocateRef(env: Env, formId: string, year: number): Promise<string> {
  const r = await first<{ ref_format: string; next_no: number }>(
    env.DB,
    `UPDATE forms SET next_no = CASE WHEN ref_year = ?1 THEN next_no + 1 ELSE 2 END, ref_year = ?1 WHERE id = ?2 RETURNING ref_format, next_no`,
    year, formId,
  );
  if (!r) throw notFound();
  return r.ref_format.replace("{YYYY}", String(year)).replace("{N}", String(r.next_no - 1).padStart(4, "0"));
}

const SIG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]{100,200000}$/;

publicRoutes.post("/public/draft/finalize", async (c) => {
  const d = await loadDraft(c);
  const { schema, formId } = await draftSchema(c.env, d);
  const form = await first<PublicFormRow & { ref_format: string }>(c.env.DB, "SELECT id, code, slug, name, applicant_type, status, online, open_at, close_at, theme, current_version_id, ref_format FROM forms WHERE id = ?", formId);
  if (!form || !isFormOpen(form)) throw bad("Permohonan ditutup");
  const b = (await c.req.json().catch(() => ({}))) as { answers?: unknown; consent?: boolean; healthConsent?: boolean; signature?: string };

  const v = validateAnswers(schema, b.answers);
  if (!v.ok) throw bad("Sila semak maklumat yang ditandakan.", { errors: v.errors });
  const answers: Answers = v.answers;
  const errors: Record<string, string> = {};
  const P = schema.peta;
  const str = (k: string | undefined) => (k && typeof answers[k] === "string" ? (answers[k] as string) : "");

  const em = normEmail(str(P.emel));
  if (!em || (await emailHash(c.env, em)) !== d.email_hash) errors[P.emel] = "E-mel mesti sama dengan e-mel yang telah disahkan";
  if (b.consent !== true) errors._consent = "Persetujuan pengisytiharan diperlukan";
  if (schema.healthConsent && b.healthConsent !== true) errors._healthConsent = "Persetujuan maklumat kesihatan diperlukan";
  if (typeof b.signature !== "string" || !SIG_RE.test(b.signature)) errors._signature = "Tandatangan diperlukan";
  const files = await all<{ id: string; label: string; drive_file_id: string }>(c.env.DB, "SELECT id, label, drive_file_id FROM files WHERE draft_id = ?", d.id);
  const missing = missingRequiredDocs(schema, answers, files.map((f) => f.label));
  for (const m of missing) errors[`dok:${m.k}`] = `${m.l}: dokumen diperlukan`;
  if (Object.keys(errors).length) throw bad("Sila lengkapkan maklumat yang ditandakan.", { errors });
  // Buang fail bagi dokumen yang tidak berkenaan (cth. skim ditukar selepas muat naik).
  const applicable = new Set(applicableDocs(schema, answers).map((x) => x.k));
  const keep = files.filter((f) => applicable.has(f.label));

  // Tuntut draf secara atomik supaya dua hantaran serentak tidak menghasilkan dua permohonan.
  if ((await run(c.env.DB, "UPDATE drafts SET application_id = 'PENDING' WHERE id = ? AND application_id IS NULL", d.id)) !== 1) throw conflict("Permohonan ini telah dihantar.");
  const appId = uuid();
  const now = new Date();
  const year = mytYear(now);
  let ref = "";
  try {
    const stored: Answers = { ...answers, _tandatangan: b.signature! };
    const icRaw = normIc(str(P.ic));
    const addr = P.alamat.map((k) => str(k)).filter(Boolean).join(", ");
    for (let attempt = 0; ; attempt++) {
      ref = await allocateRef(c.env, formId, year);
      try {
        await run(c.env.DB,
          `INSERT INTO applications (id, ref_no, form_id, form_version_id, source, status, applicant_name, ic_enc, ic_last4, org_reg_no, phone, email, email_hash, address_enc, aid_type, answers_enc, consent_at, health_consent_at, drive_folder_id, row_version, submitted_at, updated_at)
           VALUES (?, ?, ?, ?, 'ONLINE', 'BARU', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          appId, ref, formId, d.form_version_id, normName(str(P.nama)),
          icRaw ? await encrypt(c.env, icRaw) : null, icRaw ? icRaw.slice(-4) : null,
          P.noDaftar ? str(P.noDaftar).toUpperCase().trim() || null : null,
          str(P.telefon) || null, em, d.email_hash, addr ? await encrypt(c.env, addr) : null,
          schema.skim ? str(schema.skim.k) || null : null, await encJson(c.env, stored),
          now.toISOString(), b.healthConsent ? now.toISOString() : null, d.drive_folder_id, now.toISOString(), now.toISOString());
        break;
      } catch (e) {
        if (attempt < 3 && /UNIQUE/i.test(String((e as Error).message))) continue;
        throw e;
      }
    }
    // Pengenal untuk carian & amaran pemohon berulang (nilai dinormalkan, hanya HMAC disimpan).
    const idents: [string, string][] = [["EMEL", em], ["NAMA", normName(str(P.nama))]];
    if (icRaw) idents.push(["IC", icRaw]);
    for (const k of P.icLain ?? []) { const x = normIc(str(k)); if (x) idents.push(["IC", x]); }
    if (str(P.telefon)) idents.push(["TEL", normPhone(str(P.telefon))]);
    if (P.noDaftar && str(P.noDaftar)) idents.push(["DAFTAR", normReg(str(P.noDaftar))]);
    const seen = new Set<string>();
    for (const [kind, val] of idents) {
      if (!val) continue;
      const h = await hmac(c.env, val, kind);
      if (seen.has(kind + h)) continue;
      seen.add(kind + h);
      await run(c.env.DB, "INSERT OR IGNORE INTO app_identifiers (application_id, kind, value_hash) VALUES (?, ?, ?)", appId, kind, h);
    }
    for (const f of files) {
      if (keep.includes(f)) await run(c.env.DB, "UPDATE files SET application_id = ?, draft_id = NULL WHERE id = ?", appId, f.id);
      else { await run(c.env.DB, "DELETE FROM files WHERE id = ?", f.id); await c.get("deps").google.deleteFile(c.env, f.drive_file_id).catch(() => undefined); }
    }
    await run(c.env.DB, "UPDATE drafts SET application_id = ? WHERE id = ?", appId, d.id);
  } catch (e) {
    await run(c.env.DB, "UPDATE drafts SET application_id = NULL WHERE id = ? AND application_id = 'PENDING'", d.id);
    throw e;
  }

  await audit(c.env, `pemohon`, "SUBMIT", appId, { ref, form: form.code });
  // Susun semula folder Drive: draf-{id} -> {rujukan}. Kegagalan di sini tidak membatalkan permohonan.
  const g = c.get("deps").google;
  try {
    const year0 = await ensureYearFolder(c.env, g, year);
    if (d.drive_folder_id) await g.moveAndRename(c.env, d.drive_folder_id, { name: ref.replace(/[\\/]/g, "-"), addParent: year0, removeParent: year0 });
    else {
      const fid = await g.createFolder(c.env, ref.replace(/[\\/]/g, "-"), year0);
      await run(c.env.DB, "UPDATE applications SET drive_folder_id = ? WHERE id = ?", fid, appId);
    }
  } catch { await audit(c.env, "sistem", "DRIVE_FOLDER_GAGAL", appId); }

  try {
    await enqueue(c.env, g, "RECEIVED", [em], T.received(ref, form.name, normName(str(P.nama))));
    const admins = await adminRecipients(c.env.DB);
    if (admins.length) await enqueue(c.env, g, "ADMIN_NEW", admins, T.adminNew(ref, form.name, normName(str(P.nama))));
  } catch { /* e-mel masuk giliran/cron; permohonan tetap berjaya */ }

  const uploadToken = await signToken(c.env, { p: "pdf", a: appId, exp: Date.now() + 30 * 60_000 });
  return c.json({ ref, uploadToken });
});

// PDF borang dijana dalam pelayar (TRD) dan dimuat naik selepas hantar.
publicRoutes.put("/public/applications/pdf", async (c) => {
  const t = await verifyToken<{ p: string; a: string; exp: number }>(c.env, c.req.header("X-Upload-Token") ?? "", "pdf");
  if (!t) throw forbidden("Token muat naik tidak sah atau telah tamat");
  const app = await first<{ id: string; ref_no: string; drive_folder_id: string | null }>(c.env.DB, "SELECT id, ref_no, drive_folder_id FROM applications WHERE id = ?", t.a);
  if (!app) throw notFound();
  if (await first(c.env.DB, "SELECT 1 FROM files WHERE application_id = ? AND kind = 'BORANG_PDF'", app.id)) throw conflict("PDF telah dimuat naik");
  const bytes = await readBody(c.req.raw);
  if (checkUpload(bytes, c.req.header("Content-Type")) !== "application/pdf") throw bad("Mesti fail PDF");
  const g = c.get("deps").google;
  let folder = app.drive_folder_id;
  if (!folder) { folder = await g.createFolder(c.env, app.ref_no.replace(/[\\/]/g, "-"), await ensureYearFolder(c.env, g, mytYear())); await run(c.env.DB, "UPDATE applications SET drive_folder_id = ? WHERE id = ?", folder, app.id); }
  const name = `borang-${app.ref_no.replace(/[\\/]/g, "-")}.pdf`;
  const driveId = await g.uploadFile(c.env, { name, mime: "application/pdf", bytes, parentId: folder });
  await run(c.env.DB, "INSERT INTO files (id, application_id, draft_id, kind, label, original_name, mime, size, sha256, drive_file_id, uploaded_by, created_at) VALUES (?, ?, NULL, 'BORANG_PDF', 'borang', ?, 'application/pdf', ?, ?, ?, NULL, ?)",
    uuid(), app.id, name, bytes.length, await sha256Hex(bytes), driveId, new Date().toISOString());
  return c.json({ ok: true });
});

// ---- Semak status ----
publicRoutes.get("/public/semak", async (c) => {
  const t = await verifyToken<{ p: string; eh: string; exp: number }>(c.env, c.req.header("X-Semak-Token") ?? "", "semak");
  if (!t) throw unauthorized("Sesi semakan tamat. Sahkan e-mel semula.");
  const rows = await all<{ ref_no: string; form: string; status: string; submitted_at: string; latest_note: string | null; updated_at: string }>(
    c.env.DB,
    `SELECT a.ref_no, f.name form, a.status, a.submitted_at, a.latest_note, a.updated_at FROM applications a JOIN forms f ON f.id = a.form_id
     WHERE a.email_hash = ? ORDER BY a.submitted_at DESC LIMIT 50`, t.eh);
  return c.json({
    applications: rows.map((r) => ({
      ref: r.ref_no, form: r.form, status: r.status, statusLabel: STATUS_LABEL[r.status as keyof typeof STATUS_LABEL] ?? r.status,
      submittedAt: r.submitted_at, updatedAt: r.updated_at,
      // Nota hanya dipaparkan bila pemohon perlu bertindak.
      note: r.status === "SEMAKAN_SEMULA" ? r.latest_note : null,
    })),
  });
});
