import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import { encrypt, sha256Hex, signToken, verifyToken } from "../lib/crypto";
import { audit, first, run } from "../lib/db";
import { attachFile } from "../lib/appfiles";
import { checkUpload, extFor, readBody } from "../lib/files";
import { adminRecipients, enqueue, financeRecipients, T } from "../lib/mail";
import { bad, forbidden, conflict, isoNow, notFound, parseJson } from "../lib/util";
import { loadApp } from "./applications";
import { transition } from "./workflow";

export const confirmRoutes = new Hono<AppEnv>();

const INVALID = "Pautan tidak sah atau telah tamat. Sila hubungi pejabat MCM.";
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function findToken(c: { env: AppEnv["Bindings"] }, token: unknown) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) throw bad(INVALID);
  const h = await sha256Hex(token);
  const t = await first<{ application_id: string; expires_at: string; used_at: string | null; revoked_at: string | null }>(c.env.DB, "SELECT application_id, expires_at, used_at, revoked_at FROM confirm_tokens WHERE token_hash = ?", h);
  if (!t || t.used_at || t.revoked_at || t.expires_at < isoNow()) throw bad(INVALID);
  const app = await loadApp(c.env, t.application_id);
  if (app.status !== "TUNGGU_PENGESAHAN") throw bad(INVALID);
  return { hash: h, app };
}

// S-06: papar jumlah/barangan diluluskan. Token dihantar dalam badan (bukan URL) supaya tidak masuk log.
confirmRoutes.post("/confirm/lookup", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { token?: string };
  const { app } = await findToken(c, b.token);
  const d = await first<any>(c.env.DB, "SELECT * FROM donations WHERE application_id = ?", app.id);
  if (!d) throw bad(INVALID);
  const wantsBank = d.form_of_aid === "WANG" || d.form_of_aid === "WANG_BARANGAN";
  return c.json({
    ref: app.ref_no, form: app.form_name, name: app.applicant_name, applicantType: app.applicant_type,
    formOfAid: d.form_of_aid, cashSen: d.cash_sen, items: parseJson(d.items_json, []), itemsValueSen: d.items_value_sen, purpose: d.purpose,
    supplierName: d.form_of_aid === "BAYARAN_PEMBEKAL" ? d.supplier_name : null, needBank: wantsBank,
  });
});

confirmRoutes.post("/confirm/submit", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const { hash, app } = await findToken(c, b.token);
  const d = await first<{ form_of_aid: string }>(c.env.DB, "SELECT form_of_aid FROM donations WHERE application_id = ?", app.id);
  if (!d) throw bad(INVALID);
  const agreed = b.agreed === true;
  if (typeof b.agreed !== "boolean") throw bad("Sila pilih setuju atau tidak setuju");
  const name = str(b.name, 150).toUpperCase();
  if (!name) throw bad("Nama diperlukan", { errors: { name: "Nama diperlukan" } });
  const errors: Record<string, string> = {};
  const reason = str(b.reason, 1000);
  if (!agreed && reason.length < 3) errors.reason = "Sebab diperlukan";
  let bank = { bankName: "", accountName: "", accountNo: "", iban: "", swift: "", address: "" };
  if (agreed) {
    if (typeof b.signature !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/=]{100,200000}$/.test(b.signature)) errors.signature = "Tandatangan diperlukan";
    if (d.form_of_aid === "WANG" || d.form_of_aid === "WANG_BARANGAN") {
      bank = { bankName: str(b.bankName, 100), accountName: str(b.accountName, 150).toUpperCase(), accountNo: str(b.accountNo, 40).replace(/[\s-]/g, ""), iban: str(b.iban, 40), swift: str(b.swift, 20), address: "" };
      if (!bank.bankName) errors.bankName = "Nama bank diperlukan";
      if (!bank.accountName) errors.accountName = "Nama pemegang akaun diperlukan";
      if (!/^\d{6,25}$/.test(bank.accountNo)) errors.accountNo = "Nombor akaun tidak sah (6-25 digit)";
    }
    if (d.form_of_aid === "BARANGAN" || d.form_of_aid === "WANG_BARANGAN") {
      bank.address = str(b.deliveryAddress, 500);
      if (!bank.address) errors.deliveryAddress = "Alamat penghantaran barangan diperlukan";
    }
  }
  if (Object.keys(errors).length) throw bad("Sila semak maklumat ditandakan", { errors });

  // Tuntut token secara atomik: hanya satu penghantaran berjaya.
  const claimed = await run(c.env.DB, "UPDATE confirm_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?", isoNow(), hash, isoNow());
  if (claimed !== 1) throw bad(INVALID);
  try {
    await run(c.env.DB,
      `INSERT OR REPLACE INTO confirmations (application_id, agreed, reason, name, org_reg_no, position, bank_name, account_name, account_no_enc, iban_enc, swift, delivery_address_enc, file_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      app.id, agreed ? 1 : 0, agreed ? null : reason, name, str(b.orgRegNo, 50).toUpperCase() || null, str(b.position, 100) || null,
      bank.bankName || null, bank.accountName || null, bank.accountNo ? await encrypt(c.env, bank.accountNo) : null, bank.iban ? await encrypt(c.env, bank.iban) : null, bank.swift || null,
      bank.address ? await encrypt(c.env, bank.address) : null, isoNow());
    await transition(c.env, app, agreed ? "TUNGGU_KEWANGAN" : "TIDAK_SETUJU", "pemohon", { action: agreed ? "PENGESAHAN_SETUJU" : "PENGESAHAN_TIDAK_SETUJU", note: agreed ? null : reason });
  } catch (e) {
    await run(c.env.DB, "UPDATE confirm_tokens SET used_at = NULL WHERE token_hash = ?", hash);
    throw e;
  }
  await audit(c.env, "pemohon", "CONFIRM", app.id, { agreed });
  try {
    const rcpt = [...new Set([...(await financeRecipients(c.env.DB)), ...(await adminRecipients(c.env.DB))])];
    if (rcpt.length) await enqueue(c.env, c.get("deps").google, "CONFIRM_RECEIVED", rcpt, T.confirmReceived(app.ref_no, app.applicant_name, agreed));
  } catch { /* cron akan cuba semula */ }
  return c.json({ ok: true, ref: app.ref_no, uploadToken: await signToken(c.env, { p: "cpdf", a: app.id, exp: Date.now() + 30 * 60_000 }) });
});

// PDF pengesahan dijana dalam pelayar dan dimuat naik sekali sahaja.
confirmRoutes.put("/confirm/pdf", async (c) => {
  const t = await verifyToken<{ p: string; a: string; exp: number }>(c.env, c.req.header("X-Upload-Token") ?? "", "cpdf");
  if (!t) throw forbidden("Token muat naik tidak sah atau telah tamat");
  const conf = await first<{ file_id: string | null }>(c.env.DB, "SELECT file_id FROM confirmations WHERE application_id = ?", t.a);
  if (!conf) throw notFound();
  if (conf.file_id) throw conflict("PDF telah dimuat naik");
  const app = await loadApp(c.env, t.a);
  const bytes = await readBody(c.req.raw);
  if (checkUpload(bytes, c.req.header("Content-Type")) !== "application/pdf") throw bad("Mesti fail PDF");
  const id = await attachFile(c.env, c.get("deps").google, app, { kind: "PENGESAHAN", label: "pengesahan", name: `pengesahan-${app.ref_no.replace(/[\\/]/g, "-")}.pdf`, mime: "application/pdf", ext: extFor("application/pdf"), bytes, by: null });
  await run(c.env.DB, "UPDATE confirmations SET file_id = ? WHERE application_id = ?", id, app.id);
  return c.json({ ok: true });
});
