import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import { maskIc, sanitizeCell } from "../../shared/forms";
import { STATUSES, STATUS_LABEL, FINAL_STATUSES } from "../../shared/status";
import type { FormSchema } from "../../shared/types";
import { hasRole, scopeFor, staff } from "../lib/auth";
import { decJson } from "../lib/crypto";
import { all, audit, first, getSetting } from "../lib/db";
import { googleStatus } from "../lib/google";
import { bad, parseJson } from "../lib/util";

export const reportRoutes = new Hono<AppEnv>();

const FINAL_SQL = FINAL_STATUSES.map((s) => `'${s}'`).join(",");
const APPROVED_STATUSES = ["TUNGGU_PENGESAHAN", "TUNGGU_KEWANGAN", "TUNGGU_BAYARAN", "TUNGGU_LAPORAN", "SELESAI"].map((s) => `'${s}'`).join(",");
const DON_SEN = "(COALESCE(d.cash_sen, 0) + COALESCE(d.items_value_sen, 0))";

// ---------------- Dashboard (S-11) ----------------
reportRoutes.get("/dashboard", staff(), async (c) => {
  const u = c.get("user");
  const scope = scopeFor(u.roles);
  const S = scope.sql;
  const db = c.env.DB;
  const overdueDays = Number((await getSetting(db, "overdue_days")) || "14");
  const cutoff = new Date(Date.now() - overdueDays * 86_400_000).toISOString();

  const byStatus = await all<{ status: string; n: number }>(db, `SELECT a.status, COUNT(*) n FROM applications a WHERE ${S} GROUP BY a.status`);
  const byForm = await all<{ code: string; name: string; n: number }>(db, `SELECT f.code, f.name, COUNT(*) n FROM applications a JOIN forms f ON f.id = a.form_id WHERE ${S} GROUP BY f.id ORDER BY f.code`);
  const monthsBack = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const byMonthRaw = await all<{ m: string; n: number }>(db, `SELECT substr(datetime(a.submitted_at, '+8 hours'), 1, 7) m, COUNT(*) n FROM applications a WHERE ${S} AND a.submitted_at >= ? GROUP BY m ORDER BY m`, monthsBack);
  const money = await first<{ approved: number | null; disbursed: number | null }>(
    db,
    `SELECT SUM(CASE WHEN a.status IN (${APPROVED_STATUSES}) THEN ${DON_SEN} ELSE 0 END) approved,
            SUM(CASE WHEN p.paid_date IS NOT NULL OR p.delivered_date IS NOT NULL THEN COALESCE(p.approved_sen, ${DON_SEN}) ELSE 0 END) disbursed
     FROM applications a JOIN donations d ON d.application_id = a.id LEFT JOIN payments p ON p.application_id = a.id WHERE ${S}`);
  const overdue = await all<{ id: string; ref_no: string; status: string; updated_at: string; applicant_name: string }>(
    db, `SELECT a.id, a.ref_no, a.status, a.updated_at, a.applicant_name FROM applications a WHERE ${S} AND a.status NOT IN (${FINAL_SQL}) AND a.updated_at < ? ORDER BY a.updated_at LIMIT 20`, cutoff);
  const overdueTotal = (await first<{ n: number }>(db, `SELECT COUNT(*) n FROM applications a WHERE ${S} AND a.status NOT IN (${FINAL_SQL}) AND a.updated_at < ?`, cutoff))?.n ?? 0;
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const reportsOverdue = (await first<{ n: number }>(db, `SELECT COUNT(*) n FROM reports r JOIN applications a ON a.id = r.application_id WHERE ${S} AND r.received_at IS NULL AND r.due_date < ?`, today))?.n ?? 0;
  const total = byStatus.reduce((s, r) => s + r.n, 0);

  const warnings: { kind: string; text: string }[] = [];
  if (hasRole(u, "ADMIN")) {
    const g = await googleStatus(db);
    if (!g.connected) warnings.push({ kind: "GOOGLE", text: g.status === null ? "Akaun Google MCM belum disambung." : "Akaun Google MCM terputus. Sambung semula di Sambungan Google." });
    const pct = Number((await getSetting(db, "drive_usage_pct")) || "0");
    if (pct >= 80) warnings.push({ kind: "DRIVE", text: `Storan Drive ${pct}% penuh.` });
    const failed = (await first<{ n: number }>(db, "SELECT COUNT(*) n FROM email_outbox WHERE status = 'FAILED' AND attempts >= 5"))?.n ?? 0;
    if (failed) warnings.push({ kind: "EMEL", text: `${failed} e-mel gagal dihantar selepas 5 percubaan.` });
    if (!(await getSetting(db, "email_kewangan"))) warnings.push({ kind: "TETAPAN", text: "E-mel Bahagian Kewangan belum ditetapkan (S-18)." });
    if (!(await getSetting(db, "email_notifikasi_admin"))) warnings.push({ kind: "TETAPAN", text: "E-mel notifikasi admin belum ditetapkan (S-18)." });
    if (!(await getSetting(db, "borang13_file_id"))) warnings.push({ kind: "BORANG13", text: "Borang 13 belum dimuat naik (S-19)." });
  }

  return c.json({
    total,
    byStatus: STATUSES.map((s) => ({ status: s, label: STATUS_LABEL[s], n: byStatus.find((r) => r.status === s)?.n ?? 0 })),
    byForm, byMonth: byMonthRaw,
    money: { approvedSen: money?.approved ?? 0, disbursedSen: money?.disbursed ?? 0 },
    overdue: { days: overdueDays, total: overdueTotal, rows: overdue.map((r) => ({ id: r.id, ref: r.ref_no, status: r.status, name: r.applicant_name, since: r.updated_at })) },
    reportsOverdue, warnings,
  });
});

// ---------------- Export (S-20): JSON untuk dijana CSV/Excel/PDF di pelayar ----------------
reportRoutes.get("/export", staff("ADMIN", "KEWANGAN"), async (c) => {
  const u = c.get("user");
  const scope = scopeFor(u.roles);
  const q = c.req.query();
  const where: string[] = [scope.sql];
  const args: unknown[] = [];
  const st = (q.status ?? "").split(",").filter((s) => (STATUSES as readonly string[]).includes(s));
  if (st.length) { where.push(`a.status IN (${st.map(() => "?").join(",")})`); args.push(...st); }
  if (q.form) { where.push("f.code = ?"); args.push(q.form); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? "")) { where.push("a.submitted_at >= ?"); args.push(`${q.from}T00:00:00+08:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to ?? "")) { where.push("a.submitted_at <= ?"); args.push(`${q.to}T23:59:59+08:00`); }
  const rows = await all<any>(
    c.env.DB,
    `SELECT a.id, a.ref_no, f.code form_code, f.name form_name, a.source, a.status, a.applicant_name, a.ic_last4, a.org_reg_no, a.phone, a.email, a.aid_type, a.pic, a.submitted_at, a.updated_at,
            a.answers_enc, a.form_version_id, d.form_of_aid, d.cash_sen, d.items_value_sen, p.paid_date, p.delivered_date, p.transaction_ref, p.approved_sen, r.due_date, r.received_at
     FROM applications a JOIN forms f ON f.id = a.form_id LEFT JOIN donations d ON d.application_id = a.id LEFT JOIN payments p ON p.application_id = a.id LEFT JOIN reports r ON r.application_id = a.id
     WHERE ${where.join(" AND ")} ORDER BY a.submitted_at DESC LIMIT 5001`, ...args);
  if (rows.length > 5000) throw bad("Terlalu banyak rekod (lebih 5000). Sempitkan tapisan.");

  // Lajur jawapan hanya bila satu borang dipilih dan role boleh lihat jawapan.
  let answerCols: { k: string; l: string }[] = [];
  const schemas = new Map<string, FormSchema | null>();
  const withAnswers = !!q.form && scope.answers && q.answers === "1";
  if (withAnswers) {
    const vids = [...new Set(rows.map((r) => r.form_version_id))];
    for (const v of vids) schemas.set(v, parseJson<FormSchema | null>((await first<{ schema_json: string }>(c.env.DB, "SELECT schema_json FROM form_versions WHERE id = ?", v))?.schema_json, null));
    const seen = new Map<string, string>();
    for (const s of schemas.values()) for (const f of s?.seksyen.flatMap((x) => x.medan) ?? []) if (f.t !== "nota" && !seen.has(f.k)) seen.set(f.k, f.l);
    answerCols = [...seen].map(([k, l]) => ({ k, l }));
  }
  const out = [];
  for (const r of rows) {
    const rec: Record<string, unknown> = {
      "No. Rujukan": r.ref_no, "Kod Borang": r.form_code, Borang: r.form_name, Sumber: r.source, Status: STATUS_LABEL[r.status as keyof typeof STATUS_LABEL],
      Nama: r.applicant_name, "IC (mask)": r.ic_last4 ? maskIc(r.ic_last4) : "", "No. Pendaftaran": r.org_reg_no ?? "",
      Telefon: r.phone ?? "", "E-mel": r.email ?? "", Skim: r.aid_type ?? "", PIC: r.pic ?? "",
      "Tarikh Hantar": r.submitted_at, "Kemas Kini": r.updated_at,
      "Bentuk Bantuan": r.form_of_aid ?? "", "Wang (RM)": r.cash_sen != null ? r.cash_sen / 100 : "", "Nilai Barangan (RM)": r.items_value_sen != null ? r.items_value_sen / 100 : "",
      "Diluluskan KEW-04 (RM)": r.approved_sen != null ? r.approved_sen / 100 : "", "Tarikh Bayar": r.paid_date ?? "", "Tarikh Serah": r.delivered_date ?? "", "No. Transaksi": r.transaction_ref ?? "",
      "Tarikh Akhir Laporan": r.due_date ?? "", "Laporan Diterima": r.received_at ?? "",
    };
    if (!scope.answers) { delete rec.Skim; }
    if (withAnswers) {
      const ans = await decJson<Record<string, unknown>>(c.env, r.answers_enc);
      for (const col of answerCols) {
        const v = ans?.[col.k];
        const sch = schemas.get(r.form_version_id)?.seksyen.flatMap((x) => x.medan).find((f) => f.k === col.k);
        rec[col.l] = sch?.t === "ic" ? maskIc(String(v ?? "")) : Array.isArray(v) ? (sch?.t === "jadual" ? JSON.stringify(v) : v.join(", ")) : v ?? "";
      }
    }
    for (const k of Object.keys(rec)) rec[k] = sanitizeCell(rec[k]); // elak formula Excel (TRD seksyen 6)
    out.push(rec);
  }
  await audit(c.env, u.email, "EXPORT", null, { rows: out.length, form: q.form ?? null, answers: withAnswers });
  c.header("Cache-Control", "no-store");
  return c.json({ generatedAt: new Date().toISOString(), count: out.length, rows: out });
});

// ---------------- Audit log (S-21) ----------------
reportRoutes.get("/audit", staff("SUPERADMIN"), async (c) => {
  const q = c.req.query();
  const where: string[] = ["1=1"];
  const args: unknown[] = [];
  if (q.actor) { where.push("l.actor LIKE ? ESCAPE '\\'"); args.push(`%${q.actor.replace(/[\\%_]/g, (x) => `\\${x}`)}%`); }
  if (q.action) { where.push("l.action = ?"); args.push(q.action); }
  if (q.ref) { where.push("a.ref_no LIKE ? ESCAPE '\\'"); args.push(`%${q.ref.replace(/[\\%_]/g, (x) => `\\${x}`)}%`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? "")) { where.push("l.at >= ?"); args.push(`${q.from}T00:00:00+08:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to ?? "")) { where.push("l.at <= ?"); args.push(`${q.to}T23:59:59+08:00`); }
  const page = Math.max(1, Number(q.page) || 1);
  const W = where.join(" AND ");
  const total = (await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) n FROM audit_log l LEFT JOIN applications a ON a.id = l.application_id WHERE ${W}`, ...args))?.n ?? 0;
  const rows = await all<{ id: number; at: string; actor: string; action: string; ref_no: string | null; detail: string | null }>(
    c.env.DB, `SELECT l.id, l.at, l.actor, l.action, a.ref_no, l.detail FROM audit_log l LEFT JOIN applications a ON a.id = l.application_id WHERE ${W} ORDER BY l.id DESC LIMIT 50 OFFSET ?`, ...args, (page - 1) * 50);
  const actions = (await all<{ action: string }>(c.env.DB, "SELECT DISTINCT action FROM audit_log ORDER BY action")).map((r) => r.action);
  return c.json({ page, total, actions, rows: rows.map((r) => ({ id: r.id, at: r.at, actor: r.actor, action: r.action, ref: r.ref_no, detail: parseJson(r.detail, null) })) });
});

// ---------------- Backup (S-20, SUPERADMIN): medan sulit kekal disulitkan ----------------
const BACKUP_TABLES = ["users", "officers", "settings", "forms", "form_versions", "applications", "app_identifiers", "files", "decisions", "donations", "confirmations", "payments", "reports", "audit_log"] as const;
reportRoutes.get("/backup", staff("SUPERADMIN"), async (c) => {
  const u = c.get("user");
  const data: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) data[t] = await all(c.env.DB, `SELECT * FROM ${t}`);
  await audit(c.env, u.email, "BACKUP", null, { tables: BACKUP_TABLES.length });
  const stamp = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  return new Response(JSON.stringify({ format: "mcm-backup-v1", createdAt: new Date().toISOString(), note: "Medan *_enc kekal disulitkan dan memerlukan DATA_KEY. Token Google, sesi dan OTP tidak disertakan.", tables: data }), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="mcm-backup-${stamp}.json"`, "Cache-Control": "no-store" },
  });
});
