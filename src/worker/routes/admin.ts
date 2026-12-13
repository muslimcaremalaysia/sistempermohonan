import { Hono } from "hono";
import type { AppEnv } from "../app-types";
import { staff } from "../lib/auth";
import { all, audit, first, getSettings, run, setSetting } from "../lib/db";
import { splitEmails } from "../lib/mail";
import { bad, conflict, isoNow, normEmail, notFound, uuid } from "../lib/util";
import { ROLES, type Role } from "../../shared/types";

export const adminRoutes = new Hono<AppEnv>();

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

// ---------------- Pengguna (S-17) ----------------

function cleanRoles(v: unknown): Role[] {
  if (!Array.isArray(v) || v.length === 0) throw bad("Pilih sekurang-kurangnya satu peranan");
  const out = [...new Set(v)];
  if (out.some((r) => !(ROLES as readonly string[]).includes(r as string))) throw bad("Peranan tidak sah");
  return out as Role[];
}

async function activeSuperadmins(db: D1Database, exceptId?: string): Promise<number> {
  const rows = await all<{ id: string; roles: string }>(db, "SELECT id, roles FROM users WHERE active = 1");
  return rows.filter((r) => r.id !== exceptId && (JSON.parse(r.roles) as string[]).includes("SUPERADMIN")).length;
}

adminRoutes.get("/users", staff("SUPERADMIN"), async (c) => {
  const rows = await all<{ id: string; email: string; name: string; roles: string; active: number; last_login_at: string | null }>(
    c.env.DB, "SELECT id, email, name, roles, active, last_login_at FROM users ORDER BY name",
  );
  return c.json({ users: rows.map((r) => ({ ...r, roles: JSON.parse(r.roles), active: !!r.active })) });
});

adminRoutes.post("/users", staff("SUPERADMIN"), async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { email?: string; name?: string; roles?: unknown };
  const email = normEmail(b.email ?? "");
  const name = (b.name ?? "").trim().toUpperCase();
  if (!EMAIL_RE.test(email)) throw bad("E-mel tidak sah");
  if (!name || name.length > 100) throw bad("Nama wajib (maksimum 100 aksara)");
  const roles = cleanRoles(b.roles);
  if (await first(c.env.DB, "SELECT 1 FROM users WHERE email = ?", email)) throw conflict("E-mel ini sudah didaftarkan");
  const id = uuid();
  await run(c.env.DB, "INSERT INTO users (id, email, name, roles, active, created_at) VALUES (?, ?, ?, ?, 1, ?)", id, email, name, JSON.stringify(roles), isoNow());
  await audit(c.env, c.get("user").email, "USER_TAMBAH", null, { id, roles });
  return c.json({ id }, 201);
});

adminRoutes.put("/users/:id", staff("SUPERADMIN"), async (c) => {
  const id = c.req.param("id");
  const me = c.get("user");
  const b = (await c.req.json().catch(() => ({}))) as { name?: string; roles?: unknown; active?: boolean };
  const cur = await first<{ id: string; roles: string; active: number }>(c.env.DB, "SELECT id, roles, active FROM users WHERE id = ?", id);
  if (!cur) throw notFound("Pengguna tidak dijumpai");
  const roles = b.roles === undefined ? (JSON.parse(cur.roles) as Role[]) : cleanRoles(b.roles);
  const active = b.active === undefined ? !!cur.active : !!b.active;
  const name = b.name === undefined ? undefined : b.name.trim().toUpperCase();
  if (name !== undefined && (!name || name.length > 100)) throw bad("Nama tidak sah");
  const staysSuper = active && roles.includes("SUPERADMIN");
  if (!staysSuper && (await activeSuperadmins(c.env.DB, id)) === 0) throw bad("Mesti ada sekurang-kurangnya satu SUPERADMIN aktif");
  if (id === me.id && (!active || !roles.includes("SUPERADMIN"))) throw bad("Anda tidak boleh menyahaktifkan atau menurunkan peranan akaun sendiri");
  await run(c.env.DB, "UPDATE users SET roles = ?, active = ?, name = COALESCE(?, name) WHERE id = ?", JSON.stringify(roles), active ? 1 : 0, name ?? null, id);
  // Nyahaktif: sesi dibuang serta-merta (F-07)
  if (!active) await run(c.env.DB, "DELETE FROM sessions WHERE user_id = ?", id);
  await audit(c.env, me.email, "USER_UBAH", null, { id, roles, active });
  return c.json({ ok: true });
});

// ---------------- Pegawai (S-18) ----------------

adminRoutes.get("/officers", staff(), async (c) => {
  const rows = await all<{ id: string; name: string; position: string; can_sign_letter: number; can_verify_kew: number; can_approve_kew: number; active: number }>(
    c.env.DB, "SELECT id, name, position, can_sign_letter, can_verify_kew, can_approve_kew, active FROM officers ORDER BY name",
  );
  return c.json({ officers: rows.map((r) => ({ id: r.id, name: r.name, position: r.position, canSignLetter: !!r.can_sign_letter, canVerifyKew: !!r.can_verify_kew, canApproveKew: !!r.can_approve_kew, active: !!r.active })) });
});

type OfficerBody = { name?: string; position?: string; canSignLetter?: boolean; canVerifyKew?: boolean; canApproveKew?: boolean; active?: boolean };
function officerFields(b: OfficerBody) {
  const name = (b.name ?? "").trim().toUpperCase();
  const position = (b.position ?? "").trim().toUpperCase();
  if (!name || name.length > 100 || !position || position.length > 100) throw bad("Nama dan jawatan wajib");
  return { name, position, sign: b.canSignLetter ? 1 : 0, ver: b.canVerifyKew ? 1 : 0, app: b.canApproveKew ? 1 : 0, active: b.active === false ? 0 : 1 };
}

adminRoutes.post("/officers", staff("SUPERADMIN"), async (c) => {
  const f = officerFields((await c.req.json().catch(() => ({}))) as OfficerBody);
  const id = uuid();
  await run(c.env.DB, "INSERT INTO officers (id, name, position, can_sign_letter, can_verify_kew, can_approve_kew, active) VALUES (?, ?, ?, ?, ?, ?, ?)", id, f.name, f.position, f.sign, f.ver, f.app, f.active);
  await audit(c.env, c.get("user").email, "PEGAWAI_TAMBAH", null, { id });
  return c.json({ id }, 201);
});

adminRoutes.put("/officers/:id", staff("SUPERADMIN"), async (c) => {
  const f = officerFields((await c.req.json().catch(() => ({}))) as OfficerBody);
  const n = await run(c.env.DB, "UPDATE officers SET name = ?, position = ?, can_sign_letter = ?, can_verify_kew = ?, can_approve_kew = ?, active = ? WHERE id = ?", f.name, f.position, f.sign, f.ver, f.app, f.active, c.req.param("id"));
  if (!n) throw notFound();
  await audit(c.env, c.get("user").email, "PEGAWAI_UBAH", null, { id: c.req.param("id") });
  return c.json({ ok: true });
});

// ---------------- Tetapan (S-18) ----------------

const intIn = (min: number, max: number) => (v: string) => (/^\d+$/.test(v) && +v >= min && +v <= max ? v : null);
const short = (n: number) => (v: string) => (v.length <= n ? v : null);
const emails = (v: string) => (v === "" ? "" : splitEmails(v).length === v.split(/[,;\s]+/).filter(Boolean).length ? splitEmails(v).join(", ") : null);
const EDITABLE: Record<string, (v: string) => string | null> = {
  app_url: (v) => { if (v === "") return v; try { const u = new URL(v); return u.protocol === "https:" || u.hostname === "localhost" ? u.origin : null; } catch { return null; } },
  email_kewangan: emails,
  email_notifikasi_admin: emails,
  email_rasmi: (v) => (v === "" || EMAIL_RE.test(v) ? v.toLowerCase() : null),
  repeat_months: intIn(1, 60),
  report_reminder_days: intIn(0, 60),
  confirm_link_days: intIn(1, 60),
  overdue_days: intIn(1, 365),
  otp_daily_cap: intIn(10, 100000),
  retention_years: (v) => (v === "" ? v : intIn(1, 100)(v)),
  kod_borang_kewangan: short(40),
  telefon_pejabat: short(30),
  telefon_admin: short(30),
  notis_privasi: short(20000),
};

adminRoutes.get("/settings", staff("SUPERADMIN"), async (c) => {
  const s = await getSettings(c.env.DB);
  const out: Record<string, string> = {};
  for (const k of Object.keys(EDITABLE)) out[k] = s[k] ?? "";
  return c.json({ settings: out, borang13: !!s.borang13_file_id });
});

adminRoutes.put("/settings", staff("SUPERADMIN"), async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const changed: string[] = [];
  const clean: [string, string][] = [];
  for (const [k, raw] of Object.entries(b)) {
    const rule = EDITABLE[k];
    if (!rule) throw bad(`Tetapan tidak dikenali: ${k}`);
    if (typeof raw !== "string") throw bad(`Nilai tidak sah: ${k}`);
    const v = rule(raw.trim());
    if (v === null) throw bad(`Nilai tidak sah: ${k}`);
    clean.push([k, v]);
  }
  for (const [k, v] of clean) { await setSetting(c.env.DB, k, v); changed.push(k); }
  await audit(c.env, c.get("user").email, "TETAPAN_UBAH", null, { kunci: changed });
  return c.json({ ok: true });
});

// Tetapan awam untuk templat surat/KEW-04 (dibaca oleh semua staff; tiada data sensitif).
adminRoutes.get("/letter-info", staff(), async (c) => {
  const s = await getSettings(c.env.DB);
  return c.json({ settings: { telefon_pejabat: s.telefon_pejabat ?? "", telefon_admin: s.telefon_admin ?? "", email_rasmi: s.email_rasmi ?? "", kod_borang_kewangan: s.kod_borang_kewangan ?? "MCM-KEW-04" } });
});
