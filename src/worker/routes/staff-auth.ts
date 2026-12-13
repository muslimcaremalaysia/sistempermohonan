import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../app-types";
import { createSession, currentStaff, destroySession, staff } from "../lib/auth";
import { decJson, encJson } from "../lib/crypto";
import { audit, first, run } from "../lib/db";
import { GOOGLE_LOGIN_SCOPES } from "../lib/google";
import { b64url, isoNow, normEmail, randomToken, safeEqual, uuid } from "../lib/util";
import { ROLES } from "../../shared/types";

export const staffAuthRoutes = new Hono<AppEnv>();
const OAUTH_COOKIE = "mcm_oauth";

export async function pkcePair() {
  const verifier = randomToken(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}

export async function startOAuth(c: import("hono").Context<AppEnv>, kind: "login" | "google", redirectPath: string, scopes: string[], offline: boolean) {
  const { verifier, challenge } = await pkcePair();
  const state = randomToken(24);
  const sealed = await encJson(c.env, { state, verifier, kind, exp: Date.now() + 10 * 60_000 });
  setCookie(c, OAUTH_COOKIE, sealed, { httpOnly: true, secure: c.env.DEV_MODE !== "1", sameSite: "Lax", path: "/api", maxAge: 600 });
  const url = c.var.deps.google.buildAuthUrl(c.env, { redirectUri: new URL(redirectPath, c.env.APP_URL || c.req.url).toString(), state, challenge, scopes, offline });
  return c.redirect(url, 302);
}

export async function readOAuthState(c: import("hono").Context<AppEnv>, kind: "login" | "google"): Promise<{ verifier: string; code: string } | null> {
  const sealed = getCookie(c, OAUTH_COOKIE);
  deleteCookie(c, OAUTH_COOKIE, { path: "/api" });
  const code = c.req.query("code");
  const state = c.req.query("state");
  if (!sealed || !code || !state) return null;
  let s: { state: string; verifier: string; kind: string; exp: number } | null = null;
  try { s = await decJson(c.env, sealed); } catch { return null; }
  if (!s || s.kind !== kind || s.exp < Date.now() || !safeEqual(s.state, state)) return null;
  return { verifier: s.verifier, code };
}

staffAuthRoutes.get("/auth/login", (c) => startOAuth(c, "login", "/api/auth/callback", GOOGLE_LOGIN_SCOPES, false));

staffAuthRoutes.get("/auth/callback", async (c) => {
  const st = await readOAuthState(c, "login");
  if (!st) return c.redirect("/admin/login?ralat=sesi", 302);
  const g = c.var.deps.google;
  let email: string; let name: string;
  try {
    const tok = await g.exchangeCode(c.env, { code: st.code, redirectUri: new URL("/api/auth/callback", c.env.APP_URL || c.req.url).toString(), verifier: st.verifier });
    ({ email, name } = await g.verifyIdToken(c.env, tok.idToken));
  } catch {
    return c.redirect("/admin/login?ralat=google", 302);
  }
  return finishLogin(c, normEmail(email), name);
});

export async function finishLogin(c: import("hono").Context<AppEnv>, email: string, name: string) {
  let user = await first<{ id: string; active: number }>(c.env.DB, "SELECT id, active FROM users WHERE email = ?", email);
  if (!user) {
    // SUPERADMIN pertama: hanya jika jadual users kosong dan e-mel sepadan secret (TRD seksyen 5).
    const n = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM users");
    const boot = normEmail(c.env.BOOTSTRAP_SUPERADMIN_EMAIL ?? "");
    if (n?.n === 0 && boot && boot === email) {
      const id = uuid();
      await run(c.env.DB, "INSERT INTO users (id, email, name, roles, active, created_at) VALUES (?, ?, ?, ?, 1, ?)", id, email, name, JSON.stringify(["SUPERADMIN"]), isoNow());
      await audit(c.env, email, "USER_BOOTSTRAP", null, { id });
      user = { id, active: 1 };
    }
  }
  if (!user || !user.active) {
    await audit(c.env, email, "LOGIN_DITOLAK", null, { sebab: user ? "tidak aktif" : "tidak berdaftar" });
    return c.redirect("/admin/login?ralat=tidak_berdaftar", 302);
  }
  await run(c.env.DB, "UPDATE users SET last_login_at = ? WHERE id = ?", isoNow(), user.id);
  await createSession(c, user.id);
  await audit(c.env, email, "LOGIN");
  return c.redirect("/admin", 302);
}

staffAuthRoutes.post("/auth/logout", async (c) => {
  const u = await currentStaff(c);
  await destroySession(c);
  if (u) await audit(c.env, u.email, "LOGOUT");
  return c.json({ ok: true });
});

staffAuthRoutes.get("/me", staff(), (c) => {
  const u = c.get("user");
  return c.json({ id: u.id, email: u.email, name: u.name, roles: u.roles });
});

// Senarai peranan untuk UI
staffAuthRoutes.get("/roles", staff(), (c) => c.json({ roles: ROLES }));

