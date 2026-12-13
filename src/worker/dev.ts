import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import type { Env } from "./env";
import { MemoryGoogle } from "./lib/google-mock";
import { finishLogin } from "./routes/staff-auth";
import { normEmail } from "./lib/util";

/** Mod dev: hanya bila .dev.vars ada DEV_MODE=1 DAN ENVIRONMENT=local. Tidak pernah aktif di staging/production. */
export const isDevMode = (env: Env) => env.DEV_MODE === "1" && env.ENVIRONMENT === "local";

export const devGoogle = new MemoryGoogle();

export const devRoutes = new Hono<AppEnv>();

devRoutes.post("/dev/login", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { email?: string };
  const email = normEmail(b.email ?? "");
  const res = await finishLogin(c, email, "PENGGUNA DEV");
  return res.headers.get("location")?.includes("ralat") ? c.json({ error: "Tidak berdaftar" }, 403) : c.json({ ok: true });
});

devRoutes.get("/dev/mails", (c) => c.json({ mails: devGoogle.sent.map((m) => ({ to: m.to, subject: m.subject, text: m.text, attachments: (m.attachments ?? []).map((a) => a.name) })) }));
