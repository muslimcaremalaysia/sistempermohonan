import type { Env } from "../env";
import { isoNow } from "./util";

export type DB = D1Database;

export async function all<T = Record<string, unknown>>(db: DB, sql: string, ...p: unknown[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...p).all<T>()).results;
}
export function first<T = Record<string, unknown>>(db: DB, sql: string, ...p: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...p).first<T>();
}
export async function run(db: DB, sql: string, ...p: unknown[]): Promise<number> {
  const r = await db.prepare(sql).bind(...p).run();
  return r.meta?.changes ?? 0;
}

export async function audit(
  env: Pick<Env, "DB">,
  actor: string,
  action: string,
  applicationId: string | null = null,
  detail: unknown = null,
): Promise<void> {
  // Jangan masukkan data peribadi atau token dalam `detail` (TRD seksyen 6).
  await env.DB.prepare("INSERT INTO audit_log (at, actor, action, application_id, detail) VALUES (?, ?, ?, ?, ?)")
    .bind(isoNow(), actor, action, applicationId, detail === null ? null : JSON.stringify(detail))
    .run();
}

export async function getSetting(db: DB, key: string): Promise<string> {
  const r = await first<{ value: string }>(db, "SELECT value FROM settings WHERE key = ?", key);
  return r?.value ?? "";
}
export async function getSettings(db: DB): Promise<Record<string, string>> {
  const rows = await all<{ key: string; value: string }>(db, "SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
export async function setSetting(db: DB, key: string, value: string, description?: string): Promise<void> {
  await run(
    db,
    "INSERT INTO settings (key, value, description) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key, value, description ?? null,
  );
}
