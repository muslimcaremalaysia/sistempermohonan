import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import type { Env } from "../env";
import { actionsFor, STATUSES, STATUS_LABEL, type Status } from "../../shared/status";
import { FILE_KINDS, type FileKind, type FormSchema, type Role } from "../../shared/types";
import { maskIc, validateAnswers } from "../../shared/forms";
import { createApplication } from "../lib/intake";
import { attachFile } from "../lib/appfiles";
import { hasRole, scopeFor, staff, type Scope } from "../lib/auth";
import { decJson, decrypt, hmac } from "../lib/crypto";
import { all, audit, first, getSetting } from "../lib/db";
import { checkUpload, extFor, readBody } from "../lib/files";
import { bad, forbidden, normEmail, normIc, normPhone, notFound, parseJson } from "../lib/util";

export const applicationRoutes = new Hono<AppEnv>();
const PAGE = 25;

// Peranan yang dibenarkan memuat naik setiap jenis fail (selain pemohon sendiri).
export const UPLOAD_ROLES: Partial<Record<FileKind, Role[]>> = {
  LAMPIRAN: ["ADMIN"], SURAT: ["PENGARAH"], KEW04: ["KEWANGAN"], RESIT: ["KEWANGAN", "ADMIN"], SERAHAN: ["KEWANGAN", "ADMIN"], LAPORAN: ["ADMIN"],
};

const esc = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface AppRow {
  id: string; ref_no: string; form_id: string; form_version_id: string | null; source: string; status: Status; applicant_name: string;
  ic_enc: string | null; ic_last4: string | null; org_reg_no: string | null; phone: string | null; email: string | null; email_hash: string | null;
  address_enc: string | null; aid_type: string | null; answers_enc: string; consent_at: string | null; health_consent_at: string | null;
  pic: string | null; latest_note: string | null; drive_folder_id: string | null; row_version: number; submitted_at: string; updated_at: string;
  form_code: string; form_name: string; applicant_type: string; report_required: number; report_days: number;
}

export async function loadApp(env: Env, id: string): Promise<AppRow> {
  const a = await first<AppRow>(env.DB,
    "SELECT a.*, f.code form_code, f.name form_name, f.applicant_type, f.report_required, f.report_days FROM applications a JOIN forms f ON f.id = a.form_id WHERE a.id = ?", id);
  if (!a) throw notFound("Permohonan tidak dijumpai");
  return a;
}

/** Muat kes dan semak skop role. 404 jika tiada, 403 jika wujud tetapi di luar skop. */
export async function loadScoped(env: Env, id: string, roles: Role[]): Promise<{ app: AppRow; scope: Scope }> {
  const app = await loadApp(env, id);
  const scope = scopeFor(roles);
  const ok = await first(env.DB, `SELECT 1 FROM applications a WHERE a.id = ? AND ${scope.sql}`, id);
  if (!ok) throw forbidden();
  return { app, scope };
}

async function repeatMatches(env: Env, ids: string[], months: number, scope?: Scope) {
  if (!ids.length) return [];
  const since = new Date(Date.now() - months * 30.44 * 86_400_000).toISOString();
  const ph = ids.map(() => "?").join(",");
  return all<{ id: string; other_id: string; ref_no: string; status: string; submitted_at: string; form: string }>(
    env.DB,
    `SELECT DISTINCT i.application_id id, o.id other_id, o.ref_no, o.status, o.submitted_at, f.name form
     FROM app_identifiers i JOIN app_identifiers j ON j.kind = i.kind AND j.value_hash = i.value_hash AND j.application_id <> i.application_id
     JOIN applications o ON o.id = j.application_id JOIN forms f ON f.id = o.form_id
     WHERE i.application_id IN (${ph}) AND i.kind IN ('IC','DAFTAR','TEL') AND o.submitted_at >= ?
     ${scope ? `AND EXISTS (SELECT 1 FROM applications a WHERE a.id = o.id AND ${scope.sql})` : ""}
     ORDER BY o.submitted_at DESC`, ...ids, since);
}

export function icFields(schema: FormSchema): string[] {
  return schema.seksyen.flatMap((s) => s.medan).filter((f) => f.t === "ic").map((f) => f.k);
}

function maskAnswers(schema: FormSchema, answers: Record<string, unknown>): Record<string, unknown> {
  const out = { ...answers };
  for (const sec of schema.seksyen) for (const f of sec.medan) {
    if (f.t === "ic" && typeof out[f.k] === "string" && out[f.k]) out[f.k] = maskIc(out[f.k] as string);
    if (f.t === "jadual" && Array.isArray(out[f.k])) {
      const cols = (f.kolum ?? []).filter((c) => c.t === "ic").map((c) => c.k);
      if (cols.length) out[f.k] = (out[f.k] as Record<string, string>[]).map((r) => ({ ...r, ...Object.fromEntries(cols.filter((k) => r[k]).map((k) => [k, maskIc(r[k])])) }));
    }
  }
  return out;
}

// ---------------- Senarai (S-12) ----------------
applicationRoutes.get("/applications", staff(), async (c) => {
  const u = c.get("user");
  const scope = scopeFor(u.roles);
  const q = c.req.query();
  const where: string[] = [scope.sql];
  const args: unknown[] = [];
  const statuses = (q.status ?? "").split(",").filter((s) => (STATUSES as readonly string[]).includes(s));
  if (statuses.length) { where.push(`a.status IN (${statuses.map(() => "?").join(",")})`); args.push(...statuses); }
  if (q.form) { where.push("f.code = ?"); args.push(q.form); }
  if (q.source === "ONLINE" || q.source === "MANUAL") { where.push("a.source = ?"); args.push(q.source); }
  if (q.pic) { where.push("a.pic = ?"); args.push(q.pic); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? "")) { where.push("a.submitted_at >= ?"); args.push(`${q.from}T00:00:00+08:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to ?? "")) { where.push("a.submitted_at <= ?"); args.push(`${q.to}T23:59:59+08:00`); }
  const term = (q.q ?? "").trim().slice(0, 100);
  if (term) {
    const digits = term.replace(/\D/g, "");
    if (term.includes("@")) { where.push("a.id IN (SELECT application_id FROM app_identifiers WHERE kind = 'EMEL' AND value_hash = ?)"); args.push(await hmac(c.env, normEmail(term), "EMEL")); }
    else if (/^[\d-]+$/.test(term) && digits.length === 12) { where.push("a.id IN (SELECT application_id FROM app_identifiers WHERE kind = 'IC' AND value_hash = ?)"); args.push(await hmac(c.env, normIc(term), "IC")); }
    else if (/^[\d\s+-]+$/.test(term) && digits.length >= 9) { where.push("a.id IN (SELECT application_id FROM app_identifiers WHERE kind = 'TEL' AND value_hash = ?)"); args.push(await hmac(c.env, normPhone(term), "TEL")); }
    else { where.push("(a.ref_no LIKE ? ESCAPE '\\' OR a.applicant_name LIKE ? ESCAPE '\\')"); args.push(`%${esc(term)}%`, `%${esc(term.toUpperCase())}%`); }
  }
  const page = Math.max(1, Number(q.page) || 1);
  const W = where.join(" AND ");
  const total = (await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) n FROM applications a JOIN forms f ON f.id = a.form_id WHERE ${W}`, ...args))?.n ?? 0;
  const rows = await all<{ id: string; ref_no: string; code: string; form: string; applicant_name: string; status: Status; submitted_at: string; pic: string | null; source: string; ic_last4: string | null }>(
    c.env.DB,
    `SELECT a.id, a.ref_no, f.code, f.name form, a.applicant_name, a.status, a.submitted_at, a.pic, a.source, a.ic_last4 FROM applications a JOIN forms f ON f.id = a.form_id WHERE ${W} ORDER BY a.submitted_at DESC, a.id LIMIT ? OFFSET ?`,
    ...args, PAGE, (page - 1) * PAGE);
  const months = Number((await getSetting(c.env.DB, "repeat_months")) || "6");
  const rep = new Set((await repeatMatches(c.env, rows.map((r) => r.id), months)).map((r) => r.id));
  return c.json({
    page, pageSize: PAGE, total,
    rows: rows.map((r) => ({
      id: r.id, ref: r.ref_no, formCode: r.code, form: r.form, name: r.applicant_name, status: r.status, statusLabel: STATUS_LABEL[r.status],
      submittedAt: r.submitted_at, pic: r.pic, source: r.source, icMasked: r.ic_last4 ? `******-**-${r.ic_last4}` : null, repeat: rep.has(r.id),
    })),
  });
});

applicationRoutes.get("/pics", staff("ADMIN"), async (c) => {
  const rows = await all<{ email: string; name: string; roles: string }>(c.env.DB, "SELECT email, name, roles FROM users WHERE active = 1 ORDER BY name");
  return c.json({ pics: rows.filter((r) => (JSON.parse(r.roles) as string[]).some((x) => x === "ADMIN" || x === "SUPERADMIN")).map((r) => ({ email: r.email, name: r.name })) });
});

// ---------------- Butiran (S-13): respons dibina mengikut skop role ----------------
applicationRoutes.get("/applications/:id", staff(), async (c) => {
  const u = c.get("user");
  const { app, scope } = await loadScoped(c.env, c.req.param("id"), u.roles);
  const env = c.env;
  const ver = app.form_version_id ? await first<{ schema_json: string }>(env.DB, "SELECT schema_json FROM form_versions WHERE id = ?", app.form_version_id) : null;
  const schema = parseJson<FormSchema | null>(ver?.schema_json, null);

  let answers: Record<string, unknown> | null = null;
  let hasSignature = false;
  let address: string | null = null;
  if (scope.answers) {
    answers = await decJson<Record<string, unknown>>(env, app.answers_enc);
    if (answers && "_tandatangan" in answers) { hasSignature = true; delete answers._tandatangan; }
    // Semua medan IC dimask dalam butiran; IC penuh hanya melalui /ic (diaudit).
    if (answers && schema) answers = maskAnswers(schema, answers);
    if (app.address_enc) address = await decrypt(env, app.address_enc);
  }

  const donationRow = await first<any>(env.DB, "SELECT * FROM donations WHERE application_id = ?", app.id);
  let donation: Record<string, unknown> | null = null;
  if (donationRow) {
    const acct = donationRow.supplier_account_enc ? await decrypt(env, donationRow.supplier_account_enc) : null;
    donation = {
      formOfAid: donationRow.form_of_aid, cashSen: donationRow.cash_sen, items: parseJson(donationRow.items_json, []), itemsValueSen: donationRow.items_value_sen,
      purpose: donationRow.purpose, supplierName: donationRow.supplier_name, supplierBank: donationRow.supplier_bank, supplierInvoice: donationRow.supplier_invoice,
      supplierAccount: acct && scope.bank ? acct : null, supplierAccountLast4: acct ? acct.slice(-4) : null,
    };
  }
  const conf = await first<any>(env.DB, "SELECT * FROM confirmations WHERE application_id = ?", app.id);
  const confirmation = conf && {
    agreed: !!conf.agreed, reason: conf.reason, name: conf.name, orgRegNo: conf.org_reg_no, position: conf.position, createdAt: conf.created_at, hasBank: !!conf.account_no_enc,
    ...(scope.bank ? { bankName: conf.bank_name, accountName: conf.account_name, swift: conf.swift } : {}),
  };
  const pay = await first<any>(env.DB, "SELECT * FROM payments WHERE application_id = ?", app.id);
  const payment = pay && {
    noFinancialImpact: !!pay.no_financial_impact, approvedSen: pay.approved_sen, payee: pay.payee, bankName: scope.bank ? pay.bank_name : null, accountName: scope.bank ? pay.account_name : null,
    verifiedBy: pay.verified_by, verifiedDate: pay.verified_date, approvedBy: pay.approved_by, approvedDate: pay.approved_date, paidDate: pay.paid_date, transactionRef: pay.transaction_ref, deliveredDate: pay.delivered_date,
  };
  const report = await first<any>(env.DB, "SELECT due_date, received_at, received_by, note, submitted_at, submit_note FROM reports WHERE application_id = ?", app.id);

  const kinds = scope.fileKinds.filter((k) => (FILE_KINDS as readonly string[]).includes(k));
  const files = kinds.length
    ? await all<{ id: string; kind: string; label: string; original_name: string; mime: string; size: number; created_at: string }>(
        env.DB, `SELECT id, kind, label, original_name, mime, size, created_at FROM files WHERE application_id = ? AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY created_at`, app.id, ...kinds)
    : [];
  const decisions = await all<any>(env.DB, "SELECT id, stage, decision, method, meeting_date, note, officer_name, officer_position, by_email, file_id, created_at FROM decisions WHERE application_id = ? ORDER BY created_at, id", app.id);
  const history = (await all<{ at: string; actor: string; action: string; detail: string | null }>(
    env.DB, "SELECT at, actor, action, detail FROM audit_log WHERE application_id = ? AND action IN ('SUBMIT','STATUS','PIC','DECISION','CONFIRM','PAYMENT','FILE_UPLOAD','MANUAL_REGISTER','OVERRIDE','REPORT') ORDER BY id", app.id))
    .map((h) => ({ at: h.at, actor: h.actor, action: h.action, detail: parseJson(h.detail, null) }));
  const months = Number((await getSetting(env.DB, "repeat_months")) || "6");
  const repeat = (await repeatMatches(env, [app.id], months, scope)).map((r) => ({ id: r.other_id, ref: r.ref_no, form: r.form, status: r.status, submittedAt: r.submitted_at }));

  return c.json({
    app: {
      id: app.id, ref: app.ref_no, source: app.source, status: app.status, statusLabel: STATUS_LABEL[app.status], rowVersion: app.row_version,
      form: { code: app.form_code, name: app.form_name, applicantType: app.applicant_type, reportRequired: !!app.report_required, reportDays: app.report_days },
      name: app.applicant_name, icMasked: app.ic_last4 ? `******-**-${app.ic_last4}` : null, hasIc: !!app.ic_enc, orgRegNo: app.org_reg_no, phone: app.phone, email: app.email,
      address, aidType: app.aid_type, pic: app.pic, latestNote: app.latest_note, submittedAt: app.submitted_at, updatedAt: app.updated_at,
      consentAt: app.consent_at, healthConsent: !!app.health_consent_at, hasSignature,
    },
    schema: scope.answers ? schema : null, answers,
    donation, confirmation, payment, report, files, decisions, history, repeat,
    can: { revealIc: scope.fullIc && !!app.ic_enc, revealBank: scope.bank, answers: scope.answers },
    actions: actionsFor(app.status, u.roles).filter((t) => !(t.action === "BAYARAN_LAPORAN" && !app.report_required) && !(t.action === "BAYARAN_SELESAI" && app.report_required)).map((t) => ({ action: t.action, to: t.to, noteRequired: !!t.noteRequired })),
    canOverride: hasRole(u, "SUPERADMIN"),
  });
});

// IC penuh dan akaun bank dibuka secara eksplisit dan direkodkan (R-01/R-02/R-05).
applicationRoutes.get("/applications/:id/ic", staff(), async (c) => {
  const u = c.get("user");
  const { app, scope } = await loadScoped(c.env, c.req.param("id"), u.roles);
  if (!scope.fullIc || !app.ic_enc) throw forbidden();
  await audit(c.env, u.email, "REVEAL_IC", app.id);
  c.header("Cache-Control", "no-store");
  const ver = app.form_version_id ? await first<{ schema_json: string }>(c.env.DB, "SELECT schema_json FROM form_versions WHERE id = ?", app.form_version_id) : null;
  const schema = parseJson<FormSchema | null>(ver?.schema_json, null);
  const ans = scope.answers && schema ? await decJson<Record<string, string>>(c.env, app.answers_enc) : null;
  const others: Record<string, string> = {};
  if (ans && schema) for (const k of icFields(schema)) if (typeof ans[k] === "string" && ans[k] && k !== schema.peta.ic) others[k] = ans[k]!;
  return c.json({ ic: await decrypt(c.env, app.ic_enc), others });
});

applicationRoutes.get("/applications/:id/bank", staff(), async (c) => {
  const u = c.get("user");
  const { app, scope } = await loadScoped(c.env, c.req.param("id"), u.roles);
  if (!scope.bank) throw forbidden();
  const conf = await first<any>(c.env.DB, "SELECT bank_name, account_name, account_no_enc, iban_enc, swift, delivery_address_enc FROM confirmations WHERE application_id = ?", app.id);
  const pay = await first<any>(c.env.DB, "SELECT bank_name, account_name, account_no_enc FROM payments WHERE application_id = ?", app.id);
  await audit(c.env, u.email, "REVEAL_BANK", app.id);
  c.header("Cache-Control", "no-store");
  const d = (s: string | null | undefined) => (s ? decrypt(c.env, s) : Promise.resolve(null));
  return c.json({
    confirmation: conf && { bankName: conf.bank_name, accountName: conf.account_name, accountNo: await d(conf.account_no_enc), iban: await d(conf.iban_enc), swift: conf.swift, deliveryAddress: await d(conf.delivery_address_enc) },
    payment: pay && { bankName: pay.bank_name, accountName: pay.account_name, accountNo: await d(pay.account_no_enc) },
  });
});

// ---------------- Fail ----------------
applicationRoutes.get("/files/:id", staff(), async (c) => {
  const u = c.get("user");
  const f = await first<{ id: string; application_id: string | null; kind: FileKind; original_name: string; mime: string; drive_file_id: string }>(
    c.env.DB, "SELECT id, application_id, kind, original_name, mime, drive_file_id FROM files WHERE id = ?", c.req.param("id"));
  if (!f || !f.application_id) throw notFound();
  const { scope } = await loadScoped(c.env, f.application_id, u.roles);
  if (!scope.fileKinds.includes(f.kind)) throw forbidden();
  const g = c.get("deps").google;
  const { bytes } = await g.downloadFile(c.env, f.drive_file_id);
  await audit(c.env, u.email, "FILE_DOWNLOAD", f.application_id, { file: f.id, kind: f.kind });
  const inline = c.req.query("inline") === "1";
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": f.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", // CSP default-src 'none' ditetapkan oleh middleware (sandbox merosakkan pemapar PDF Chrome)
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(f.original_name)}"`,
    },
  });
});

applicationRoutes.put("/applications/:id/files", staff(), async (c) => {
  const u = c.get("user");
  const { app, scope } = await loadScoped(c.env, c.req.param("id"), u.roles);
  const kind = (c.req.query("kind") ?? "") as FileKind;
  const roles = UPLOAD_ROLES[kind];
  if (!roles || !(hasRole(u, ...roles))) throw forbidden("Anda tidak boleh memuat naik jenis fail ini");
  if (!scope.fileKinds.includes(kind)) throw forbidden();
  const count = (await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) n FROM files WHERE application_id = ?", app.id))?.n ?? 0;
  if (count >= 40) throw bad("Terlalu banyak fail bagi permohonan ini");
  const bytes = await readBody(c.req.raw);
  const mime = checkUpload(bytes, c.req.header("Content-Type"));
  const id = await attachFile(c.env, c.get("deps").google, app, { kind, label: c.req.query("label") ?? kind.toLowerCase(), name: c.req.query("name") ?? `${kind.toLowerCase()}.${extFor(mime)}`, mime, ext: extFor(mime), bytes, by: u.email });
  await audit(c.env, u.email, "FILE_UPLOAD", app.id, { file: id, kind });
  return c.json({ id });
});

// ---------------- Daftar manual (S-14, F-18) ----------------
applicationRoutes.post("/applications/manual", staff("ADMIN"), async (c) => {
  const u = c.get("user");
  const b = (await c.req.json().catch(() => ({}))) as { formCode?: string; answers?: unknown; submittedDate?: string };
  const form = await first<{ id: string; current_version_id: string | null }>(c.env.DB, "SELECT id, current_version_id FROM forms WHERE code = ?", String(b.formCode ?? ""));
  if (!form || !form.current_version_id) throw bad("Borang tidak dijumpai");
  const ver = await first<{ schema_json: string }>(c.env.DB, "SELECT schema_json FROM form_versions WHERE id = ?", form.current_version_id);
  const schema = parseJson<FormSchema | null>(ver?.schema_json, null);
  if (!schema) throw bad("Definisi borang rosak");
  // Borang kertas boleh tidak lengkap: medan wajib tidak dikuatkuasakan, tetapi nilai tetap disahkan jenisnya.
  const v = validateAnswers(schema, b.answers, { lenient: true });
  if (!v.ok) throw bad("Sila semak maklumat yang ditandakan.", { errors: v.errors });
  const nama = typeof v.answers[schema.peta.nama] === "string" ? (v.answers[schema.peta.nama] as string) : "";
  if (!nama) throw bad("Nama pemohon diperlukan", { errors: { [schema.peta.nama]: "Nama diperlukan" } });
  if (b.submittedDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(b.submittedDate)) throw bad("Tarikh tidak sah");
  const em = typeof v.answers[schema.peta.emel] === "string" ? (v.answers[schema.peta.emel] as string) : "";
  const made = await createApplication(c.env, {
    formId: form.id, formVersionId: form.current_version_id, schema, answers: v.answers, source: "MANUAL",
    emailHash: em ? await hmac(c.env, normEmail(em), "EMEL") : null, consentAt: null, healthConsentAt: null, driveFolderId: null,
    submittedAt: b.submittedDate ? new Date(`${b.submittedDate}T09:00:00+08:00`).toISOString() : undefined,
  });
  await audit(c.env, u.email, "MANUAL_REGISTER", made.id, { ref: made.ref });
  return c.json({ id: made.id, ref: made.ref });
});
