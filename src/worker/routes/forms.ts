import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import { baseSchema, lintSchema } from "../../shared/forms";
import type { FormSchema } from "../../shared/types";
import { staff } from "../lib/auth";
import { all, audit, first, run } from "../lib/db";
import { bad, conflict, isoNow, notFound, parseJson, uuid } from "../lib/util";
import { mytYear } from "../lib/appfiles";

export const formRoutes = new Hono<AppEnv>();

const CODE_RE = /^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$/;
const STATUS = ["DRAF", "BUKA", "TUTUP"] as const;
const THEMES = ["klasik", "futuristik"] as const;

function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "borang";
}
async function uniqueSlug(db: D1Database, base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await first(db, "SELECT 1 FROM forms WHERE slug = ?", slug); i++) slug = `${base}-${i}`;
  return slug;
}
function validRefFormat(f: unknown): f is string {
  return typeof f === "string" && f.length <= 80 && f.includes("{N}") && /^[A-Za-z0-9/{}\-_. ]+$/.test(f);
}
const isoOrNull = (v: unknown) => {
  if (v === null || v === "" || v === undefined) return null;
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw bad("Tarikh tidak sah");
  return new Date(v).toISOString();
};

interface FormRow {
  id: string; code: string; slug: string; name: string; applicant_type: string; status: string; online: number; open_at: string | null; close_at: string | null;
  theme: string; ref_format: string; ref_year: number; next_no: number; report_required: number; report_days: number; current_version_id: string | null; created_at: string;
}
const view = (f: FormRow, extra: Record<string, unknown> = {}) => ({
  id: f.id, code: f.code, slug: f.slug, name: f.name, applicantType: f.applicant_type, status: f.status, online: !!f.online, openAt: f.open_at, closeAt: f.close_at,
  theme: f.theme, refFormat: f.ref_format, refYear: f.ref_year, nextNo: f.next_no, reportRequired: !!f.report_required, reportDays: f.report_days, currentVersionId: f.current_version_id, ...extra,
});

formRoutes.get("/forms", staff("ADMIN"), async (c) => {
  const rows = await all<FormRow & { n: number; version: number | null }>(
    c.env.DB,
    `SELECT f.*, (SELECT COUNT(*) FROM applications a WHERE a.form_id = f.id) n, (SELECT version FROM form_versions v WHERE v.id = f.current_version_id) version FROM forms f ORDER BY f.code`);
  return c.json({ forms: rows.map((r) => view(r, { applications: r.n, version: r.version })) });
});

formRoutes.post("/forms", staff("ADMIN"), async (c) => {
  const u = c.get("user");
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const code = String(b.code ?? "").trim();
  const name = String(b.name ?? "").trim().toUpperCase();
  if (!CODE_RE.test(code)) throw bad("Kod borang tidak sah (huruf, nombor, titik, sempang; maksimum 20)");
  if (!name || name.length > 120) throw bad("Nama borang wajib (maksimum 120 aksara)");
  if (!validRefFormat(b.refFormat)) throw bad("Format rujukan mesti mengandungi {N}, cth. MCMS/2.30/{YYYY}/{N}");
  const type = b.applicantType === "ORGANISASI" ? "ORGANISASI" : "INDIVIDU";
  const startNo = b.startNo === undefined ? 1 : Number(b.startNo);
  if (!Number.isInteger(startNo) || startNo < 1 || startNo > 999999) throw bad("Nombor permulaan tidak sah");
  if (await first(c.env.DB, "SELECT 1 FROM forms WHERE code = ?", code)) throw conflict("Kod borang sudah wujud");

  let schema: FormSchema;
  if (b.copyFrom) {
    const src = await first<{ schema_json: string }>(c.env.DB, "SELECT v.schema_json FROM forms f JOIN form_versions v ON v.id = f.current_version_id WHERE f.id = ?", String(b.copyFrom));
    if (!src) throw notFound("Borang sumber tidak dijumpai");
    schema = JSON.parse(src.schema_json) as FormSchema;
  } else {
    schema = baseSchema(type, String(b.tajuk ?? name).slice(0, 200) || name);
  }
  const id = uuid();
  const vid = uuid();
  const now = isoNow();
  const slug = await uniqueSlug(c.env.DB, slugify(String(b.slug ?? "") || name));
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO forms (id, code, slug, name, applicant_type, status, online, theme, ref_format, ref_year, next_no, report_required, report_days, current_version_id, created_at) VALUES (?, ?, ?, ?, ?, 'DRAF', 1, 'futuristik', ?, ?, ?, 0, 14, NULL, ?)")
      .bind(id, code, slug, name, type, b.refFormat, mytYear(), startNo, now),
    c.env.DB.prepare("INSERT INTO form_versions (id, form_id, version, schema_json, published_at, created_by) VALUES (?, ?, 1, ?, ?, ?)").bind(vid, id, JSON.stringify(schema), now, u.email),
    c.env.DB.prepare("UPDATE forms SET current_version_id = ? WHERE id = ?").bind(vid, id),
  ]);
  await audit(c.env, u.email, "FORM_CREATE", null, { code, copyFrom: b.copyFrom ?? null });
  return c.json({ id, slug });
});

formRoutes.get("/forms/:id", staff("ADMIN"), async (c) => {
  const f = await first<FormRow>(c.env.DB, "SELECT * FROM forms WHERE id = ?", c.req.param("id"));
  if (!f) throw notFound();
  const v = f.current_version_id ? await first<{ schema_json: string; version: number }>(c.env.DB, "SELECT schema_json, version FROM form_versions WHERE id = ?", f.current_version_id) : null;
  const versions = await all<{ version: number; published_at: string | null; created_by: string | null }>(c.env.DB, "SELECT version, published_at, created_by FROM form_versions WHERE form_id = ? ORDER BY version DESC", f.id);
  const n = (await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) n FROM applications WHERE form_id = ?", f.id))?.n ?? 0;
  return c.json({ form: view(f, { applications: n }), schema: parseJson<FormSchema | null>(v?.schema_json, null), version: v?.version ?? null, versions });
});

// Metadata: buka/tutup, tarikh, theme, nombor rujukan, laporan.
formRoutes.put("/forms/:id", staff("ADMIN"), async (c) => {
  const u = c.get("user");
  const f = await first<FormRow>(c.env.DB, "SELECT * FROM forms WHERE id = ?", c.req.param("id"));
  if (!f) throw notFound();
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const set: string[] = [];
  const args: unknown[] = [];
  const put = (col: string, v: unknown) => { set.push(`${col} = ?`); args.push(v); };
  if (b.name !== undefined) { const n = String(b.name).trim().toUpperCase(); if (!n || n.length > 120) throw bad("Nama tidak sah"); put("name", n); }
  if (b.status !== undefined) {
    if (!(STATUS as readonly string[]).includes(b.status)) throw bad("Status tidak sah");
    if (b.status === "BUKA") {
      const v = await first<{ schema_json: string }>(c.env.DB, "SELECT schema_json FROM form_versions WHERE id = ?", f.current_version_id);
      const schema = parseJson<FormSchema | null>(v?.schema_json, null);
      if (!schema) throw bad("Borang belum mempunyai versi");
      const errs = lintSchema(schema, schema);
      if (errs.length) throw bad("Borang tidak boleh dibuka: definisi bermasalah", { errors: errs });
      if (!schema.dokumen.some((d) => d.wajib) && f.online) { /* dibenarkan, hanya amaran di UI */ }
    }
    put("status", b.status);
  }
  if (b.online !== undefined) put("online", b.online ? 1 : 0);
  if (b.openAt !== undefined) put("open_at", isoOrNull(b.openAt));
  if (b.closeAt !== undefined) put("close_at", isoOrNull(b.closeAt));
  const open = b.openAt !== undefined ? isoOrNull(b.openAt) : f.open_at;
  const close = b.closeAt !== undefined ? isoOrNull(b.closeAt) : f.close_at;
  if (open && close && close < open) throw bad("Tarikh tutup mesti selepas tarikh buka");
  if (b.theme !== undefined) { if (!(THEMES as readonly string[]).includes(b.theme)) throw bad("Theme tidak sah"); put("theme", b.theme); }
  if (b.refFormat !== undefined) { if (!validRefFormat(b.refFormat)) throw bad("Format rujukan mesti mengandungi {N}"); put("ref_format", b.refFormat); }
  if (b.nextNo !== undefined) {
    const n = Number(b.nextNo);
    if (!Number.isInteger(n) || n < 1 || n > 999999) throw bad("Nombor seterusnya tidak sah");
    const has = (await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) n FROM applications WHERE form_id = ?", f.id))?.n ?? 0;
    if (has > 0 && n < f.next_no) throw bad("Nombor seterusnya tidak boleh dikurangkan selepas ada permohonan");
    put("next_no", n);
  }
  if (b.reportRequired !== undefined) put("report_required", b.reportRequired ? 1 : 0);
  if (b.reportDays !== undefined) { const d = Number(b.reportDays); if (!Number.isInteger(d) || d < 1 || d > 365) throw bad("Hari laporan tidak sah"); put("report_days", d); }
  if (!set.length) throw bad("Tiada perubahan");
  await run(c.env.DB, `UPDATE forms SET ${set.join(", ")} WHERE id = ?`, ...args, f.id);
  await audit(c.env, u.email, "FORM_UPDATE", null, { code: f.code, fields: Object.keys(b).filter((k) => k !== "rowVersion") });
  return c.json({ ok: true });
});

// Publish versi baharu. Permohonan lama kekal pada versi asal (AFD "Bina borang" langkah 5).
formRoutes.put("/forms/:id/schema", staff("ADMIN"), async (c) => {
  const u = c.get("user");
  const f = await first<FormRow>(c.env.DB, "SELECT * FROM forms WHERE id = ?", c.req.param("id"));
  if (!f) throw notFound();
  const b = (await c.req.json().catch(() => ({}))) as { schema?: FormSchema; baseVersion?: number };
  if (!b.schema || typeof b.schema !== "object") throw bad("Definisi borang diperlukan");
  const cur = f.current_version_id ? await first<{ schema_json: string; version: number }>(c.env.DB, "SELECT schema_json, version FROM form_versions WHERE id = ?", f.current_version_id) : null;
  if (b.baseVersion !== undefined && cur && b.baseVersion !== cur.version) throw conflict("Borang telah diubah oleh orang lain. Muat semula.");
  const prev = parseJson<FormSchema | null>(cur?.schema_json, null);
  const errs = lintSchema(b.schema, prev);
  if (errs.length) throw bad("Definisi borang tidak sah", { errors: errs });
  const vid = uuid();
  const next = (cur?.version ?? 0) + 1;
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO form_versions (id, form_id, version, schema_json, published_at, created_by) VALUES (?, ?, ?, ?, ?, ?)").bind(vid, f.id, next, JSON.stringify(b.schema), isoNow(), u.email),
      c.env.DB.prepare("UPDATE forms SET current_version_id = ? WHERE id = ? AND current_version_id IS ?").bind(vid, f.id, f.current_version_id),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String((e as Error).message))) throw conflict("Borang telah diubah oleh orang lain. Muat semula.");
    throw e;
  }
  const ok = await first<{ current_version_id: string }>(c.env.DB, "SELECT current_version_id FROM forms WHERE id = ?", f.id);
  if (ok?.current_version_id !== vid) throw conflict("Borang telah diubah oleh orang lain. Muat semula.");
  await audit(c.env, u.email, "FORM_PUBLISH", null, { code: f.code, version: next });
  return c.json({ ok: true, version: next });
});
