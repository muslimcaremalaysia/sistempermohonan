import { Hono } from "hono";

export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIRONMENT: string;
  APP_URL: string;
};

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", async (c) => {
  // Semak D1 boleh dicapai tanpa mendedahkan data.
  const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1, env: c.env.ENVIRONMENT });
});

app.all("/api/*", (c) => c.json({ error: "Tidak dijumpai" }, 404));

export default {
  fetch: app.fetch,
  // Cron harian (TRD 3): peringatan, bersih draf. Diisi pada Fasa 5.
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
} satisfies ExportedHandler<Env>;
