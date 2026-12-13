import { DatabaseSync } from "node:sqlite";

type Param = string | number | null | Uint8Array;
const norm = (v: unknown): Param => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : (v as Param));

class Stmt {
  constructor(private db: DatabaseSync, public sql: string, private params: Param[] = []) {}
  bind(...p: unknown[]) { return new Stmt(this.db, this.sql, p.map(norm)); }
  private prep() { return this.db.prepare(this.sql); }
  async first<T = unknown>(col?: string): Promise<T | null> {
    const r = this.prep().get(...this.params) as Record<string, unknown> | undefined;
    if (!r) return null;
    return (col ? r[col] : r) as T;
  }
  async all<T = unknown>() {
    const results = this.prep().all(...this.params) as T[];
    return { results, success: true, meta: { changes: 0 } };
  }
  async run() {
    const r = this.prep().run(...this.params);
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async raw<T = unknown[]>() {
    const st = this.prep();
    st.setReturnArrays(true);
    return st.all(...this.params) as T[];
  }
}

/** Pembalut ringkas bagi node:sqlite yang meniru D1Database (cukup untuk ujian integrasi). */
export function createD1(migrationsSql: string[]): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const sql of migrationsSql) db.exec(sql);
  const d1 = {
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    exec: async (sql: string) => { db.exec(sql); return { count: 1, duration: 0 }; },
    _raw: db,
  };
  return d1 as unknown as D1Database;
}
