import type { Env } from "../env";
import { decrypt } from "./crypto";
import { all, first, getSetting, run, setSetting, type DB } from "./db";
import { b64, b64url, dec, enc, HttpError, isoNow, unb64url } from "./util";

export interface MailAttachment { name: string; mime: string; bytes: Uint8Array }
export interface MailMessage { to: string[]; subject: string; text: string; html?: string; attachments?: MailAttachment[] }
export interface IdentityClaims { email: string; name: string }

/** Semua panggilan ke Google melalui antara muka ini supaya boleh diganti dalam ujian dan mod dev. */
export interface GoogleApi {
  // Log masuk staff (OAuth code flow + PKCE)
  buildAuthUrl(env: Env, p: { redirectUri: string; state: string; challenge: string; scopes: string[]; offline: boolean }): string;
  exchangeCode(env: Env, p: { code: string; redirectUri: string; verifier: string }): Promise<{ idToken: string; refreshToken?: string; scope?: string }>;
  verifyIdToken(env: Env, idToken: string): Promise<IdentityClaims>;
  // Akaun sistem (Drive + Gmail)
  createFolder(env: Env, name: string, parentId?: string): Promise<string>;
  uploadFile(env: Env, p: { name: string; mime: string; bytes: Uint8Array; parentId: string }): Promise<string>;
  downloadFile(env: Env, fileId: string): Promise<{ bytes: Uint8Array; mime: string }>;
  deleteFile(env: Env, fileId: string): Promise<void>;
  moveAndRename(env: Env, fileId: string, p: { name: string; addParent: string; removeParent: string }): Promise<void>;
  sendMail(env: Env, m: MailMessage): Promise<void>;
  storageUsage(env: Env): Promise<{ used: number; limit: number } | null>;
  /** Simpan sambungan selepas pengesahan (refresh token disulitkan oleh pemanggil). */
  invalidate(env: Env): Promise<void>;
}

export class GoogleAuthError extends HttpError {
  constructor(m = "Akaun Google MCM terputus. Sambung semula di Sambungan Google.") {
    super(503, m);
  }
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

// ---------------- JWT (RS256) ----------------

export interface Jwk { kid: string; kty: string; n: string; e: string; alg?: string }

export async function verifyJwtRs256(
  token: string,
  jwks: Jwk[],
  o: { issuers: string[]; audience: string; now?: number },
): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new HttpError(401, "Token tidak sah");
  const [h, p, s] = parts as [string, string, string];
  const header = JSON.parse(dec.decode(unb64url(h))) as { alg?: string; kid?: string };
  if (header.alg !== "RS256") throw new HttpError(401, "Algoritma token tidak sah");
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, "Kunci token tidak dijumpai");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64url(s), enc.encode(`${h}.${p}`));
  if (!ok) throw new HttpError(401, "Tandatangan token tidak sah");
  const c = JSON.parse(dec.decode(unb64url(p))) as Record<string, unknown>;
  const now = (o.now ?? Date.now()) / 1000;
  if (typeof c.iss !== "string" || !o.issuers.includes(c.iss)) throw new HttpError(401, "Pengeluar token tidak sah");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(o.audience)) throw new HttpError(401, "Audience token tidak sah");
  if (typeof c.exp !== "number" || c.exp < now) throw new HttpError(401, "Token telah tamat");
  return c;
}

let jwksCache: { at: number; keys: Jwk[] } | null = null;
async function googleJwks(): Promise<Jwk[]> {
  if (jwksCache && Date.now() - jwksCache.at < 3_600_000) return jwksCache.keys;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new HttpError(502, "Gagal mendapatkan kunci Google");
  const j = (await r.json()) as { keys: Jwk[] };
  jwksCache = { at: Date.now(), keys: j.keys };
  return j.keys;
}

// ---------------- MIME (Gmail) ----------------

function hdr(v: string): string {
  return v.replace(/[\r\n]+/g, " ").trim();
}
function encodeWord(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) ? hdr(s) : `=?UTF-8?B?${b64(enc.encode(hdr(s)))}?=`;
}
function wrap76(s: string): string {
  return s.replace(/(.{76})/g, "$1\r\n");
}

export function buildMime(m: MailMessage): string {
  const mixed = `mcm_m_${crypto.randomUUID().replace(/-/g, "")}`;
  const alt = `mcm_a_${crypto.randomUUID().replace(/-/g, "")}`;
  const lines: string[] = [
    `To: ${m.to.map(hdr).join(", ")}`,
    `Subject: ${encodeWord(m.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(b64(enc.encode(m.text))),
  ];
  if (m.html) {
    lines.push(`--${alt}`, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap76(b64(enc.encode(m.html))));
  }
  lines.push(`--${alt}--`);
  for (const a of m.attachments ?? []) {
    const name = encodeWord(a.name.replace(/"/g, ""));
    lines.push(
      `--${mixed}`,
      `Content-Type: ${hdr(a.mime)}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap76(b64(a.bytes)),
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}

// ---------------- Pelaksanaan sebenar ----------------

const tokenCache = new Map<string, { token: string; exp: number }>();

export class RealGoogle implements GoogleApi {
  buildAuthUrl(env: Env, p: { redirectUri: string; state: string; challenge: string; scopes: string[]; offline: boolean }): string {
    const q = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: p.redirectUri,
      response_type: "code",
      scope: p.scopes.join(" "),
      state: p.state,
      code_challenge: p.challenge,
      code_challenge_method: "S256",
      include_granted_scopes: "false",
    });
    if (p.offline) {
      q.set("access_type", "offline");
      q.set("prompt", "consent");
    } else {
      q.set("prompt", "select_account");
    }
    return `${AUTH_URL}?${q}`;
  }

  async exchangeCode(env: Env, p: { code: string; redirectUri: string; verifier: string }) {
    const r = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: p.code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: p.redirectUri, grant_type: "authorization_code", code_verifier: p.verifier,
      }),
    });
    if (!r.ok) throw new HttpError(401, "Pengesahan Google gagal");
    const j = (await r.json()) as { id_token?: string; refresh_token?: string; scope?: string };
    if (!j.id_token) throw new HttpError(401, "Pengesahan Google gagal");
    return { idToken: j.id_token, refreshToken: j.refresh_token, scope: j.scope };
  }

  async verifyIdToken(env: Env, idToken: string): Promise<IdentityClaims> {
    const c = await verifyJwtRs256(idToken, await googleJwks(), {
      issuers: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.GOOGLE_CLIENT_ID,
    });
    if (c.email_verified !== true || typeof c.email !== "string") throw new HttpError(401, "E-mel Google belum disahkan");
    return { email: c.email.toLowerCase(), name: typeof c.name === "string" ? c.name : c.email };
  }

  private async accessToken(env: Env): Promise<string> {
    const row = await first<{ refresh_token_enc: string; status: string }>(env.DB, "SELECT refresh_token_enc, status FROM google_connection WHERE id = 1");
    if (!row || row.status !== "AKTIF") throw new GoogleAuthError();
    const cached = tokenCache.get(row.refresh_token_enc);
    if (cached && cached.exp > Date.now() + 60_000) return cached.token;
    const refresh = await decrypt(env, row.refresh_token_enc);
    const r = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: "refresh_token" }),
    });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (j.error === "invalid_grant" || r.status === 400 || r.status === 401) {
        await this.invalidate(env);
        throw new GoogleAuthError();
      }
      throw new HttpError(502, "Gagal menghubungi Google");
    }
    const j = (await r.json()) as { access_token: string; expires_in: number };
    tokenCache.set(row.refresh_token_enc, { token: j.access_token, exp: Date.now() + j.expires_in * 1000 });
    return j.access_token;
  }

  async invalidate(env: Env): Promise<void> {
    tokenCache.clear();
    await run(env.DB, "UPDATE google_connection SET status = 'TERBATAL', updated_at = ? WHERE id = 1", isoNow());
  }

  private async api(env: Env, url: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.accessToken(env);
    const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    if (r.status === 401) {
      tokenCache.clear();
      throw new GoogleAuthError();
    }
    if (!r.ok) throw new HttpError(502, `Google API ralat (${r.status})`);
    return r;
  }

  async createFolder(env: Env, name: string, parentId?: string): Promise<string> {
    const r = await this.api(env, "https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parentId ? { parents: [parentId] } : {}) }),
    });
    return ((await r.json()) as { id: string }).id;
  }

  async uploadFile(env: Env, p: { name: string; mime: string; bytes: Uint8Array; parentId: string }): Promise<string> {
    const boundary = `mcm${crypto.randomUUID().replace(/-/g, "")}`;
    const meta = JSON.stringify({ name: p.name, parents: [p.parentId] });
    const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${p.mime}\r\n\r\n`);
    const tail = enc.encode(`\r\n--${boundary}--`);
    const body = new Uint8Array(head.length + p.bytes.length + tail.length);
    body.set(head, 0);
    body.set(p.bytes, head.length);
    body.set(tail, head.length + p.bytes.length);
    const r = await this.api(env, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    return ((await r.json()) as { id: string }).id;
  }

  async downloadFile(env: Env, fileId: string): Promise<{ bytes: Uint8Array; mime: string }> {
    const r = await this.api(env, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
    return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "application/octet-stream" };
  }

  async deleteFile(env: Env, fileId: string): Promise<void> {
    try {
      await this.api(env, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, { method: "DELETE" });
    } catch (e) {
      if (e instanceof GoogleAuthError) throw e;
      // Fail mungkin sudah tiada; jangan gagalkan pembersihan.
    }
  }

  async moveAndRename(env: Env, fileId: string, p: { name: string; addParent: string; removeParent: string }): Promise<void> {
    const q = new URLSearchParams({ addParents: p.addParent, removeParents: p.removeParent, fields: "id" });
    await this.api(env, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${q}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: p.name }),
    });
  }

  async sendMail(env: Env, m: MailMessage): Promise<void> {
    const raw = b64url(enc.encode(buildMime(m)));
    await this.api(env, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
    });
  }

  async storageUsage(env: Env): Promise<{ used: number; limit: number } | null> {
    try {
      const r = await this.api(env, "https://www.googleapis.com/drive/v3/about?fields=storageQuota");
      const q = ((await r.json()) as { storageQuota?: { usage?: string; limit?: string } }).storageQuota;
      if (!q?.usage || !q.limit) return null;
      return { used: Number(q.usage), limit: Number(q.limit) };
    } catch (e) {
      if (e instanceof GoogleAuthError) throw e;
      return null;
    }
  }
}

// ---------------- Pembantu peringkat tinggi ----------------

export const GOOGLE_SYSTEM_SCOPES = [
  "openid", "email",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/gmail.send",
];
export const GOOGLE_LOGIN_SCOPES = ["openid", "email", "profile"];

/** Folder tahun di bawah MCM-Sistem; ID disimpan dalam settings supaya tidak diduplikasi. */
export async function ensureYearFolder(env: Env, g: GoogleApi, year: number): Promise<string> {
  const key = `drive_folder_${year}`;
  const have = await getSetting(env.DB, key);
  if (have) return have;
  const conn = await first<{ root_folder_id: string | null }>(env.DB, "SELECT root_folder_id FROM google_connection WHERE id = 1");
  if (!conn?.root_folder_id) throw new GoogleAuthError("Akaun Google MCM belum disambung.");
  const id = await g.createFolder(env, String(year), conn.root_folder_id);
  await setSetting(env.DB, key, id);
  return id;
}

export async function googleStatus(db: DB): Promise<{ connected: boolean; email: string | null; status: string | null }> {
  const r = await first<{ email: string; status: string }>(db, "SELECT email, status FROM google_connection WHERE id = 1");
  return { connected: !!r && r.status === "AKTIF", email: r?.email ?? null, status: r?.status ?? null };
}

export async function listFilesOfApp(db: DB, appId: string) {
  return all<{ id: string; drive_file_id: string }>(db, "SELECT id, drive_file_id FROM files WHERE application_id = ?", appId);
}
