import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import type { Env } from "../env";
import { STATUSES, TRANSITIONS, findTransition, isAllowedRole, type Status } from "../../shared/status";
import { hasRole, staff } from "../lib/auth";
import { decrypt, encrypt, sha256Hex } from "../lib/crypto";
import { audit, first, getSetting, run } from "../lib/db";
import { financeRecipients, enqueue, T, type AttachRef } from "../lib/mail";
import { addDays, bad, conflict, forbidden, isoNow, randomToken, sen, uuid } from "../lib/util";
import { fileOfApp } from "../lib/appfiles";
import { appBase, fmtDue, issueReportLink } from "../lib/reportlink";
import { loadScoped, type AppRow } from "./applications";

export const workflowRoutes = new Hono<AppEnv>();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: unknown): s is string => typeof s === "string" && DATE_RE.test(s) && !Number.isNaN(Date.parse(s));
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const AID = ["WANG", "BARANGAN", "WANG_BARANGAN", "BAYARAN_PEMBEKAL"] as const;
const METHODS = ["MESYUARAT", "EDARAN", "LAIN"] as const;

export interface DonationInput { form_of_aid: (typeof AID)[number]; cash_sen: number | null; items: { name: string; qty: number; unit_sen: number }[]; items_value_sen: number | null; purpose: string; supplier_name: string | null; supplier_bank: string | null; supplier_account: string | null; supplier_invoice: string | null }

/** Sahkan butiran sumbangan lulus (BSD donations / PRD F-10). Semua jumlah dalam sen. */
export function parseDonation(raw: any): DonationInput {
  if (!raw || typeof raw !== "object") throw bad("Butiran sumbangan diperlukan");
  const form = raw.formOfAid;
  if (!AID.includes(form)) throw bad("Bentuk sumbangan tidak sah");
  const purpose = str(raw.purpose, 500);
  if (!purpose) throw bad("Tujuan sumbangan diperlukan");
  const money = (v: unknown, label: string) => {
    const n = sen(String(v ?? ""));
    if (!Number.isFinite(n) || n <= 0 || n > 1_000_000_000) throw bad(`${label} mesti lebih daripada RM0`);
    return n;
  };
  const needCash = form === "WANG" || form === "WANG_BARANGAN" || form === "BAYARAN_PEMBEKAL";
  const needItems = form === "BARANGAN" || form === "WANG_BARANGAN";
  const out: DonationInput = { form_of_aid: form, cash_sen: null, items: [], items_value_sen: null, purpose, supplier_name: null, supplier_bank: null, supplier_account: null, supplier_invoice: null };
  if (needCash) out.cash_sen = money(raw.cash, "Jumlah wang");
  if (needItems) {
    if (!Array.isArray(raw.items) || raw.items.length === 0 || raw.items.length > 50) throw bad("Senarai barangan diperlukan");
    out.items = raw.items.map((i: any) => {
      const name = str(i?.name, 200);
      const qty = Number(i?.qty);
      if (!name) throw bad("Nama barangan diperlukan");
      if (!Number.isInteger(qty) || qty < 1 || qty > 100000) throw bad("Kuantiti barangan tidak sah");
      return { name, qty, unit_sen: money(i?.unit, `Harga seunit ${name}`) };
    });
    out.items_value_sen = out.items.reduce((s, i) => s + i.qty * i.unit_sen, 0);
  }
  if (form === "BAYARAN_PEMBEKAL") {
    out.supplier_name = str(raw.supplierName, 200);
    out.supplier_bank = str(raw.supplierBank, 100);
    out.supplier_account = str(raw.supplierAccount, 40).replace(/[\s-]/g, "");
    out.supplier_invoice = str(raw.supplierInvoice, 100) || null;
    if (!out.supplier_name || !out.supplier_bank) throw bad("Nama pembekal dan bank pembekal diperlukan");
    if (!/^\d{6,25}$/.test(out.supplier_account)) throw bad("Nombor akaun pembekal tidak sah");
  }
  return out;
}

export const approvedSen = (d: { cash_sen: number | null; items_value_sen: number | null }) => (d.cash_sen ?? 0) + (d.items_value_sen ?? 0);


async function officerFor(env: Env, id: unknown, cap: "can_sign_letter" | "can_verify_kew" | "can_approve_kew") {
  const o = await first<{ id: string; name: string; position: string }>(env.DB, `SELECT id, name, position FROM officers WHERE id = ? AND active = 1 AND ${cap} = 1`, String(id ?? ""));
  if (!o) throw bad("Pegawai tidak sah atau tiada kuasa untuk tindakan ini");
  return o;
}

/** Tukar status dengan kunci optimistik; rekod STATUS dalam audit (digunakan oleh skop role). */
export async function transition(env: Env, app: AppRow, to: Status, actor: string, o: { action: string; note?: string | null; rowVersion?: number }): Promise<void> {
  const now = isoNow();
  const n = await run(env.DB,
    "UPDATE applications SET status = ?, row_version = row_version + 1, updated_at = ?, latest_note = COALESCE(?, latest_note) WHERE id = ? AND status = ? AND row_version = ?",
    to, now, o.note ?? null, app.id, app.status, o.rowVersion ?? app.row_version);
  if (n !== 1) throw conflict();
  await audit(env, actor, "STATUS", app.id, { from: app.status, to, action: o.action, ...(o.note ? { note: o.note } : {}) });
}

async function decision(env: Env, appId: string, d: { stage: string; decision: string; method?: string | null; meetingDate?: string | null; note?: string | null; officer?: { name: string; position: string } | null; by: string; fileId?: string | null }) {
  await run(env.DB, "INSERT INTO decisions (id, application_id, stage, decision, method, meeting_date, note, officer_name, officer_position, by_email, file_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    uuid(), appId, d.stage, d.decision, d.method ?? null, d.meetingDate ?? null, d.note ?? null, d.officer?.name ?? null, d.officer?.position ?? null, d.by, d.fileId ?? null, isoNow());
  await audit(env, d.by, "DECISION", appId, { stage: d.stage, decision: d.decision });
}

async function saveDonation(env: Env, appId: string, d: DonationInput) {
  await run(env.DB,
    `INSERT OR REPLACE INTO donations (application_id, form_of_aid, cash_sen, items_json, items_value_sen, purpose, supplier_name, supplier_bank, supplier_account_enc, supplier_invoice, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    appId, d.form_of_aid, d.cash_sen, d.items.length ? JSON.stringify(d.items) : null, d.items_value_sen, d.purpose, d.supplier_name, d.supplier_bank,
    d.supplier_account ? await encrypt(env, d.supplier_account) : null, d.supplier_invoice, isoNow());
}

async function lastDecision(env: Env, appId: string, stage: string) {
  return first<{ decision: string }>(env.DB, "SELECT decision FROM decisions WHERE application_id = ? AND stage = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", appId, stage);
}

workflowRoutes.post("/applications/:id/actions/:action", staff(), async (c) => {
  const u = c.get("user");
  const env = c.env;
  const g = c.get("deps").google;
  const { app } = await loadScoped(env, c.req.param("id"), u.roles);
  const action = c.req.param("action");
  if (!TRANSITIONS.some((t) => t.action === action)) throw bad("Tindakan tidak dikenali");
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const t = findTransition(action, app.status);
  if (!t || t.roles[0] === "SISTEM") throw conflict("Tindakan ini tidak sah untuk status semasa. Muat semula.");
  if (!isAllowedRole(t, u.roles)) throw forbidden("Anda tidak boleh membuat tindakan ini");
  if (b.rowVersion !== undefined && b.rowVersion !== app.row_version) throw conflict();
  const note = str(b.note, 1000);
  if (t.noteRequired && note.length < 3) throw bad("Catatan diperlukan");
  const applicantName = app.applicant_name;
  const after: Array<() => Promise<void>> = [];

  switch (action) {
    case "MINTA_DOKUMEN":
      if (b.sendEmail && app.email) after.push(() => enqueue(env, g, "DOCS_NEEDED", [app.email!], T.docsNeeded(app.ref_no, applicantName, note)));
      break;
    case "SEMAKAN_SEMULA":
      after.push(() => decision(env, app.id, { stage: "MESYUARAT", decision: "SEMAKAN_SEMULA", note, by: u.email }));
      if (b.sendEmail && app.email) after.push(() => enqueue(env, g, "DOCS_NEEDED", [app.email!], T.docsNeeded(app.ref_no, applicantName, note)));
      break;
    case "LULUS":
    case "TIDAK_LULUS": {
      const method = METHODS.includes(b.method) ? (b.method as string) : null;
      if (!method) throw bad("Kaedah keputusan diperlukan");
      if (!validDate(b.meetingDate)) throw bad("Tarikh keputusan diperlukan");
      const don = action === "LULUS" ? parseDonation(b.donation) : null;
      if (don) after.push(() => saveDonation(env, app.id, don));
      after.push(() => decision(env, app.id, { stage: "MESYUARAT", decision: action, method, meetingDate: b.meetingDate, note: note || null, by: u.email }));
      break;
    }
    case "PULANG_PENGARAH":
      after.push(() => decision(env, app.id, { stage: "PENGARAH", decision: "PULANG", note, by: u.email }));
      break;
    case "SURAT_LULUS":
    case "SURAT_TIDAK_LULUS": {
      const lulus = action === "SURAT_LULUS";
      const last = await lastDecision(env, app.id, "MESYUARAT");
      if (!last || last.decision !== (lulus ? "LULUS" : "TIDAK_LULUS")) throw bad("Jenis surat tidak sepadan dengan keputusan mesyuarat");
      if (lulus && !(await first(env.DB, "SELECT 1 FROM donations WHERE application_id = ?", app.id))) throw bad("Butiran sumbangan belum direkod");
      const officer = await officerFor(env, b.officerId, "can_sign_letter");
      const file = await fileOfApp(env, app.id, str(b.fileId, 60), "SURAT");
      if (!file) throw bad("Fail surat bertandatangan diperlukan");
      after.push(() => decision(env, app.id, { stage: "SURAT", decision: lulus ? "LULUS" : "TIDAK_LULUS", officer, by: u.email, fileId: file.id, note: note || null }));
      after.push(async () => {
        const days = Number((await getSetting(env.DB, "confirm_link_days")) || "14");
        let link: string | null = null;
        if (lulus) {
          const token = randomToken(32);
          await run(env.DB, "UPDATE confirm_tokens SET revoked_at = ? WHERE application_id = ? AND used_at IS NULL AND revoked_at IS NULL", isoNow(), app.id);
          await run(env.DB, "INSERT INTO confirm_tokens (token_hash, application_id, expires_at) VALUES (?, ?, ?)", await sha256Hex(token), app.id, addDays(new Date(), days).toISOString());
          link = `${await appBase(env)}/sah/#${token}`;
        }
        if (!app.email) return;
        const atts: AttachRef[] = [{ name: `surat-${app.ref_no.replace(/[\\/]/g, "-")}.pdf`, mime: file.mime, driveFileId: file.drive_file_id }];
        const b13 = lulus && app.form_code ? await getSetting(env.DB, "borang13_file_id") : "";
        if (b13) atts.push({ name: "Borang-13-Laporan-Penajaan.pdf", mime: "application/pdf", driveFileId: b13 });
        await enqueue(env, g, "LETTER", [app.email], T.letter(app.ref_no, applicantName, lulus, link, days), atts);
      });
      break;
    }
    case "PULANG_KEWANGAN":
      after.push(() => decision(env, app.id, { stage: "KEWANGAN", decision: "PULANG", note, by: u.email }));
      break;
    case "KEW04": {
      const don = await first<any>(env.DB, "SELECT * FROM donations WHERE application_id = ?", app.id);
      if (!don) throw bad("Butiran sumbangan tiada");
      const noImpact = b.noFinancialImpact === true;
      const verifier = await officerFor(env, b.verifiedBy, "can_verify_kew");
      const approver = await officerFor(env, b.approvedBy, "can_approve_kew");
      if (!validDate(b.verifiedDate) || !validDate(b.approvedDate)) throw bad("Tarikh pengesahan dan kelulusan diperlukan");
      if (!noImpact && !(await fileOfApp(env, app.id, str(b.fileId, 60), "KEW04"))) throw bad("Fail MCM-KEW-04 diperlukan (atau tanda tiada implikasi kewangan)");
      const conf = await first<any>(env.DB, "SELECT bank_name, account_name, account_no_enc FROM confirmations WHERE application_id = ?", app.id);
      let payee: string | null = null, bankName: string | null = null, acct: string | null = null, acctName: string | null = null;
      if (don.form_of_aid === "BAYARAN_PEMBEKAL") { payee = don.supplier_name; bankName = don.supplier_bank; acctName = don.supplier_name; acct = don.supplier_account_enc ? await decrypt(env, don.supplier_account_enc) : null; }
      else if (conf?.account_no_enc) { payee = conf.account_name; bankName = conf.bank_name; acctName = conf.account_name; acct = await decrypt(env, conf.account_no_enc); }
      if (!noImpact && (don.cash_sen ?? 0) > 0 && !acct) throw bad("Maklumat akaun penerima tiada");
      const amount = noImpact ? 0 : approvedSen(don);
      after.push(async () => {
        await run(env.DB,
          `INSERT OR REPLACE INTO payments (application_id, no_financial_impact, approved_sen, payee, bank_name, account_no_enc, account_name, verified_by, verified_date, approved_by, approved_date, paid_date, transaction_ref, delivered_date, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`,
          app.id, noImpact ? 1 : 0, amount, payee, bankName, acct ? await encrypt(env, acct) : null, acctName, verifier.name, b.verifiedDate, approver.name, b.approvedDate, isoNow());
        await audit(env, u.email, "PAYMENT", app.id, { step: "KEW04", noImpact, approvedSen: amount });
        const rcpt = await financeRecipients(env.DB);
        if (rcpt.length) await enqueue(env, g, "KEW_APPROVED", rcpt, T.kewApproved(app.ref_no));
      });
      break;
    }
    case "BAYARAN_LAPORAN":
    case "BAYARAN_SELESAI": {
      if (action === "BAYARAN_LAPORAN" && !app.report_required) throw bad("Borang ini tidak memerlukan laporan penajaan");
      if (action === "BAYARAN_SELESAI" && app.report_required) throw bad("Borang ini memerlukan laporan penajaan");
      const don = await first<any>(env.DB, "SELECT form_of_aid, cash_sen, items_value_sen FROM donations WHERE application_id = ?", app.id);
      const pay = await first<any>(env.DB, "SELECT no_financial_impact FROM payments WHERE application_id = ?", app.id);
      const needsPaid = !!don && (don.cash_sen ?? 0) > 0 && !pay?.no_financial_impact;
      const needsDelivered = !!don && (don.items_value_sen ?? 0) > 0;
      const paid = b.paidDate, delivered = b.deliveredDate, ref = str(b.transactionRef, 100);
      if (needsPaid && (!validDate(paid) || !ref)) throw bad("Tarikh bayaran dan no. transaksi diperlukan");
      if (needsDelivered && !validDate(delivered)) throw bad("Tarikh serahan barangan diperlukan");
      for (const [k, kind] of [["receiptFileId", "RESIT"], ["handoverFileId", "SERAHAN"]] as const)
        if (b[k] && !(await fileOfApp(env, app.id, str(b[k], 60), kind))) throw bad("Fail tidak sah");
      after.push(async () => {
        await run(env.DB, "UPDATE payments SET paid_date = ?, transaction_ref = ?, delivered_date = ?, updated_at = ? WHERE application_id = ?", validDate(paid) ? paid : null, ref || null, validDate(delivered) ? delivered : null, isoNow(), app.id);
        await audit(env, u.email, "PAYMENT", app.id, { step: "DISALUR" });
        let report: { link: string; due: string } | undefined;
        if (action === "BAYARAN_LAPORAN") {
          const base = validDate(paid) ? paid : validDate(delivered) ? delivered : isoNow().slice(0, 10);
          const due = new Date(Date.parse(base) + app.report_days * 86_400_000).toISOString().slice(0, 10);
          await run(env.DB, "INSERT OR IGNORE INTO reports (application_id, due_date) VALUES (?, ?)", app.id, due);
          const actualDue = (await first<{ due_date: string }>(env.DB, "SELECT due_date FROM reports WHERE application_id = ?", app.id))?.due_date ?? due;
          if (app.email) report = { link: await issueReportLink(env, app.id), due: fmtDue(actualDue) };
        }
        if (app.email) await enqueue(env, g, "DISBURSED", [app.email], T.disbursed(app.ref_no, applicantName, needsPaid ? "BAYARAN" : "SERAHAN", report));
      });
      break;
    }
    case "LAPORAN_DITERIMA":
      if (b.fileId && !(await fileOfApp(env, app.id, str(b.fileId, 60), "LAPORAN"))) throw bad("Fail laporan tidak sah");
      after.push(async () => {
        await run(env.DB, "UPDATE reports SET received_at = ?, received_by = ?, note = ?, file_id = ? WHERE application_id = ?", isoNow(), u.email, note || null, b.fileId ?? null, app.id);
        await run(env.DB, "UPDATE report_tokens SET revoked_at = ? WHERE application_id = ? AND revoked_at IS NULL", isoNow(), app.id);
        await audit(env, u.email, "REPORT", app.id, { step: "DITERIMA" });
      });
      break;
    default:
      break;
  }

  await transition(env, app, t.to, u.email, { action, note: note || null, rowVersion: app.row_version });
  for (const fn of after) await fn();
  return c.json({ ok: true, status: t.to });
});

// Hantar semula pautan laporan kepada pemohon (pautan lama dibatalkan).
workflowRoutes.post("/applications/:id/report-link", staff("ADMIN"), async (c) => {
  const u = c.get("user");
  const { app } = await loadScoped(c.env, c.req.param("id"), u.roles);
  if (app.status !== "TUNGGU_LAPORAN") throw conflict("Kes ini tidak menunggu laporan");
  if (!app.email) throw bad("Pemohon tiada e-mel. Sila hubungi pemohon secara terus.");
  const rep = await first<{ due_date: string }>(c.env.DB, "SELECT due_date FROM reports WHERE application_id = ?", app.id);
  if (!rep) throw bad("Rekod laporan tiada");
  const link = await issueReportLink(c.env, app.id);
  await enqueue(c.env, c.get("deps").google, "REPORT_LINK", [app.email], T.reportLink(app.ref_no, app.applicant_name, fmtDue(rep.due_date), link));
  await audit(c.env, u.email, "REPORT", app.id, { step: "PAUTAN_DIHANTAR" });
  return c.json({ ok: true });
});

// Tetapkan PIC (saringan)
workflowRoutes.put("/applications/:id/pic", staff("ADMIN"), async (c) => {
  const u = c.get("user");
  const { app } = await loadScoped(c.env, c.req.param("id"), u.roles);
  const b = (await c.req.json().catch(() => ({}))) as { pic?: string | null };
  let pic: string | null = null;
  if (b.pic) {
    const usr = await first<{ email: string; roles: string }>(c.env.DB, "SELECT email, roles FROM users WHERE email = ? AND active = 1", String(b.pic).toLowerCase());
    if (!usr) throw bad("PIC tidak sah");
    pic = usr.email;
  }
  await run(c.env.DB, "UPDATE applications SET pic = ?, updated_at = ? WHERE id = ?", pic, isoNow(), app.id);
  await audit(c.env, u.email, "PIC", app.id, { pic });
  return c.json({ ok: true, pic });
});

// Override R-01: mana-mana status, catatan wajib (F-18)
workflowRoutes.post("/applications/:id/override", staff("SUPERADMIN"), async (c) => {
  const u = c.get("user");
  if (!hasRole(u, "SUPERADMIN")) throw forbidden();
  const { app } = await loadScoped(c.env, c.req.param("id"), u.roles);
  const b = (await c.req.json().catch(() => ({}))) as { status?: string; note?: string; rowVersion?: number };
  if (!(STATUSES as readonly string[]).includes(b.status ?? "")) throw bad("Status tidak sah");
  const note = str(b.note, 1000);
  if (note.length < 5) throw bad("Sebab override diperlukan (sekurang-kurangnya 5 aksara)");
  if (b.status === app.status) throw bad("Status sama dengan semasa");
  if (b.rowVersion !== undefined && b.rowVersion !== app.row_version) throw conflict();
  await transition(c.env, app, b.status as Status, u.email, { action: "OVERRIDE", note, rowVersion: app.row_version });
  return c.json({ ok: true, status: b.status });
});
