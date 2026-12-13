import type { Env } from "../env";
import { b64, dec, enc, unb64 } from "./util";

const keyCache = new Map<string, Promise<CryptoKey>>();

function dataKey(env: Env): Promise<CryptoKey> {
  let p = keyCache.get(env.DATA_KEY);
  if (!p) {
    const raw = unb64(env.DATA_KEY);
    if (raw.length !== 32) throw new Error("DATA_KEY mesti base64 bagi 32 bait");
    p = crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    keyCache.set(env.DATA_KEY, p);
  }
  return p;
}

/** AES-256-GCM, IV rawak setiap nilai. Format: v1.<iv>.<ciphertext+tag> (base64). */
export async function encrypt(env: Env, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await dataKey(env), enc.encode(plain));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function decrypt(env: Env, token: string): Promise<string> {
  const [v, iv, ct] = token.split(".");
  if (v !== "v1" || !iv || !ct) throw new Error("Format data disulitkan tidak sah");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await dataKey(env), unb64(ct));
  return dec.decode(pt);
}

export const encJson = (env: Env, v: unknown) => encrypt(env, JSON.stringify(v));
export async function decJson<T>(env: Env, token: string | null | undefined): Promise<T | null> {
  if (!token) return null;
  return JSON.parse(await decrypt(env, token)) as T;
}

const hmacKeyCache = new Map<string, Promise<CryptoKey>>();
function hashKey(env: Env): Promise<CryptoKey> {
  if (!env.HASH_KEY || env.HASH_KEY.length < 32) throw new Error("HASH_KEY mesti sekurang-kurangnya 32 aksara");
  let p = hmacKeyCache.get(env.HASH_KEY);
  if (!p) {
    p = crypto.subtle.importKey("raw", enc.encode(env.HASH_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    hmacKeyCache.set(env.HASH_KEY, p);
  }
  return p;
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

/** HMAC-SHA-256 (hex) untuk carian/padanan IC, telefon, e-mel, no. daftar. Nilai mesti dinormalkan dahulu. */
export async function hmac(env: Env, value: string, purpose = ""): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await hashKey(env), enc.encode(`${purpose}|${value}`)));
}

export async function sha256Hex(data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const buf = typeof data === "string" ? enc.encode(data) : data;
  return hex(await crypto.subtle.digest("SHA-256", buf as BufferSource));
}

/** Token sementara bertanda tangan (tanpa simpanan pangkalan data): payload.sig */
export async function signToken(env: Env, payload: Record<string, unknown>): Promise<string> {
  const body = b64(enc.encode(JSON.stringify(payload))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${body}.${await hmac(env, body, "tok")}`;
}

export async function verifyToken<T extends { exp: number; p: string }>(env: Env, token: string, purpose: string, now = Date.now()): Promise<T | null> {
  const [body, sig] = (token ?? "").split(".");
  if (!body || !sig) return null;
  const expect = await hmac(env, body, "tok");
  if (expect.length !== sig.length || !timingEq(expect, sig)) return null;
  try {
    const json = dec.decode(unb64(body.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (body.length % 4)) % 4)));
    const p = JSON.parse(json) as T;
    if (p.p !== purpose || typeof p.exp !== "number" || p.exp < now) return null;
    return p;
  } catch {
    return null;
  }
}

function timingEq(a: string, b: string): boolean {
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Kod OTP 6 digit tanpa bias modulo. */
export function randomOtp(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  let n: number;
  do {
    crypto.getRandomValues(buf);
    n = buf[0]!;
  } while (n >= limit);
  return String(n % 1_000_000).padStart(6, "0");
}
