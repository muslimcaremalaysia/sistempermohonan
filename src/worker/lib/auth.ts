import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv, StaffUser } from "../app-types";
import type { Env } from "../env";
import { FILE_KINDS, ROLES, type FileKind, type Role } from "../../shared/types";
import { sha256Hex } from "./crypto";
import { first, run } from "./db";
import { addMinutes, forbidden, isoNow, parseJson, randomToken, unauthorized } from "./util";

export const SESSION_COOKIE = "mcm_sid";
export const SESSION_MINUTES = 8 * 60;

const secureCookie = (env: Env) => env.DEV_MODE !== "1";

export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomToken(32);
  const now = new Date();
  await run(c.env.DB, "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", await sha256Hex(token), userId, isoNow(addMinutes(now, SESSION_MINUTES)), isoNow(now));
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: secureCookie(c.env), sameSite: "Lax", path: "/", maxAge: SESSION_MINUTES * 60 });
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await run(c.env.DB, "DELETE FROM sessions WHERE token_hash = ?", await sha256Hex(token));
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

/** Peranan dan status aktif dibaca dari pangkalan data setiap request (TRD seksyen 5). */
export async function currentStaff(c: Context<AppEnv>): Promise<StaffUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const row = await first<{ id: string; email: string; name: string; roles: string }>(
    c.env.DB,
    "SELECT u.id, u.email, u.name, u.roles FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1",
    await sha256Hex(token), isoNow(),
  );
  if (!row) return null;
  const roles = parseJson<string[]>(row.roles, []).filter((r): r is Role => (ROLES as readonly string[]).includes(r));
  return { id: row.id, email: row.email, name: row.name, roles };
}

/** SUPERADMIN lulus semua laluan; selain itu mesti ada sekurang-kurangnya satu peranan yang disenaraikan. */
export function staff(...allowed: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const u = await currentStaff(c);
    if (!u) throw unauthorized();
    if (allowed.length && !u.roles.includes("SUPERADMIN") && !allowed.some((r) => u.roles.includes(r))) throw forbidden();
    c.set("user", u);
    await next();
  };
}

export const hasRole = (u: { roles: Role[] }, ...r: Role[]) => u.roles.includes("SUPERADMIN") || r.some((x) => u.roles.includes(x));

// ---------------- Skop (BSD seksyen 4) ----------------

export interface Scope {
  /** Klausa WHERE untuk jadual `applications` beralias `a`. */
  sql: string;
  /** R-05 tidak menerima answers_enc (pendapatan, kesihatan). */
  answers: boolean;
  /** Akaun bank hanya R-01 dan R-05. */
  bank: boolean;
  /** "Tunjuk IC penuh": R-01, R-02, R-05. */
  fullIc: boolean;
  fileKinds: FileKind[];
}

const everReached = (statuses: string[]) =>
  `EXISTS (SELECT 1 FROM audit_log l WHERE l.application_id = a.id AND l.action = 'STATUS' AND json_extract(l.detail, '$.to') IN (${statuses.map((s) => `'${s}'`).join(",")}))`;

const FIN = ["TUNGGU_KEWANGAN", "TUNGGU_BAYARAN", "TUNGGU_LAPORAN", "SELESAI"];

const KINDS: Record<Role, FileKind[]> = {
  SUPERADMIN: [...FILE_KINDS],
  ADMIN: ["LAMPIRAN", "BORANG_PDF", "SURAT", "RESIT", "SERAHAN", "LAPORAN"],
  MESYUARAT: ["LAMPIRAN", "BORANG_PDF"],
  PENGARAH: ["LAMPIRAN", "BORANG_PDF", "SURAT"],
  KEWANGAN: ["KEW04", "RESIT", "SERAHAN", "PENGESAHAN", "SURAT"],
};

export function scopeFor(roles: Role[]): Scope {
  const rows: string[] = [];
  if (roles.includes("SUPERADMIN") || roles.includes("ADMIN")) rows.push("1=1");
  if (roles.includes("MESYUARAT")) rows.push(`(a.status = 'MESYUARAT' OR ${everReached(["MESYUARAT"])})`);
  if (roles.includes("PENGARAH")) rows.push(`(a.status = 'TUNGGU_PENGARAH' OR ${everReached(["TUNGGU_PENGARAH"])})`);
  if (roles.includes("KEWANGAN")) rows.push(`(a.status IN (${FIN.map((s) => `'${s}'`).join(",")}) OR ${everReached(FIN)})`);
  const kinds = new Set<FileKind>();
  for (const r of roles) for (const k of KINDS[r] ?? []) kinds.add(k);
  return {
    sql: rows.length ? `(${rows.join(" OR ")})` : "0=1",
    answers: roles.some((r) => r !== "KEWANGAN"),
    bank: roles.includes("SUPERADMIN") || roles.includes("KEWANGAN"),
    fullIc: roles.includes("SUPERADMIN") || roles.includes("ADMIN") || roles.includes("KEWANGAN"),
    fileKinds: [...kinds],
  };
}
