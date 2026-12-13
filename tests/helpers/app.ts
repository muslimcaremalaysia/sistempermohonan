import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApp } from "../../src/worker/app";
import type { Deps } from "../../src/worker/app-types";
import type { Env } from "../../src/worker/env";
import { MemoryGoogle } from "../../src/worker/lib/google-mock";
import { sha256Hex } from "../../src/worker/lib/crypto";
import type { Role } from "../../src/shared/types";
import { createD1 } from "./d1";

const MIG = resolve(__dirname, "../../migrations");
const migrations = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(resolve(MIG, f), "utf8"));

export const DATA_KEY = Buffer.alloc(32, 7).toString("base64");
export const HASH_KEY = "uji-hash-key-yang-panjang-lebih-32-aksara!!";

export interface Harness {
  app: ReturnType<typeof createApp>;
  env: Env;
  google: MemoryGoogle;
  turnstileOk: { value: boolean };
  call: (method: string, path: string, o?: CallOpts) => Promise<Response>;
  json: <T = any>(method: string, path: string, o?: CallOpts) => Promise<{ status: number; body: T; res: Response }>;
  login: (email: string, roles: Role[], name?: string) => Promise<string>;
}
export interface CallOpts { cookie?: string; body?: unknown; raw?: Uint8Array; headers?: Record<string, string>; origin?: string | null }

export function makeHarness(): Harness {
  const google = new MemoryGoogle();
  const turnstileOk = { value: true };
  const deps: Deps = { google, verifyTurnstile: async () => turnstileOk.value };
  const env = {
    DB: createD1(migrations), ASSETS: {} as Fetcher, ENVIRONMENT: "test", APP_URL: "http://localhost", TURNSTILE_SITE_KEY: "site",
    GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", DATA_KEY, HASH_KEY, TURNSTILE_SECRET: "t", BOOTSTRAP_SUPERADMIN_EMAIL: "boot@mcm.test",
  } as Env;
  const app = createApp(deps);
  const call = (method: string, path: string, o: CallOpts = {}) => {
    const headers: Record<string, string> = { ...(o.headers ?? {}) };
    if (o.origin !== null) headers.Origin = o.origin ?? "http://localhost";
    if (o.cookie) headers.Cookie = o.cookie;
    let body: BodyInit | undefined;
    if (o.raw) body = o.raw as unknown as BodyInit;
    else if (o.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(o.body); }
    return Promise.resolve(app.request(`http://localhost${path}`, { method, headers, body }, env));
  };
  const json = async <T = any>(method: string, path: string, o?: CallOpts) => {
    const res = await call(method, path, o);
    const txt = await res.text();
    let body: any = null;
    try { body = txt ? JSON.parse(txt) : null; } catch { body = txt; }
    return { status: res.status, body: body as T, res };
  };
  const login = async (email: string, roles: Role[], name = email.split("@")[0]!.toUpperCase()) => {
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO users (id, email, name, roles, active, created_at) VALUES (?, ?, ?, ?, 1, ?)").bind(id, email, name, JSON.stringify(roles), new Date().toISOString()).run();
    const token = crypto.randomUUID() + crypto.randomUUID();
    await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex(token), id, new Date(Date.now() + 3600_000).toISOString(), new Date().toISOString()).run();
    return `mcm_sid=${token}`;
  };
  return { app, env, google, turnstileOk, call, json, login };
}
