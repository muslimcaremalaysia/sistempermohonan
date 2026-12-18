import { Hono } from "hono";
import type { AppEnv, Deps } from "./app-types";
import { HttpError } from "./lib/util";
import { staffAuthRoutes } from "./routes/staff-auth";
import { adminRoutes } from "./routes/admin";
import { googleRoutes } from "./routes/google";
import { publicRoutes } from "./routes/public";
import { applicationRoutes } from "./routes/applications";
import { workflowRoutes } from "./routes/workflow";
import { formRoutes } from "./routes/forms";
import { reportRoutes } from "./routes/reports";
import { confirmRoutes } from "./routes/confirm";
import { reportPublicRoutes } from "./routes/report-public";

export function createApp(deps: Deps, mountExtra?: (app: Hono<AppEnv>) => void) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("deps", deps);
    await next();
    // Header keselamatan untuk respons API (aset statik guna fail _headers).
    const h = c.res.headers;
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "no-referrer");
    h.set("Cache-Control", "no-store");
    h.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  });

  // Semakan Origin untuk semua request yang mengubah data (TRD seksyen 6).
  app.use("/api/*", async (c, next) => {
    const m = c.req.method;
    if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
      const origin = c.req.header("Origin");
      const self = new URL(c.req.url).origin;
      let appOrigin = "";
      try { appOrigin = new URL(c.env.APP_URL).origin; } catch { /* APP_URL belum ditetapkan */ }
      if (!origin || (origin !== self && origin !== appOrigin)) throw new HttpError(403, "Asal permintaan tidak sah");
    }
    await next();
  });

  app.get("/api/config", (c) => c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY ?? "", env: c.env.ENVIRONMENT }));

  app.route("/api", staffAuthRoutes);
  app.route("/api", publicRoutes);
  app.route("/api", confirmRoutes);
  app.route("/api", reportPublicRoutes);
  app.route("/api", applicationRoutes);
  app.route("/api", workflowRoutes);
  app.route("/api", reportRoutes);
  app.route("/api", formRoutes);
  app.route("/api", adminRoutes);
  app.route("/api", googleRoutes);
  mountExtra?.(app); // laluan dev mesti didaftar sebelum catch-all 404

  app.all("/api/*", (c) => c.json({ error: "Tidak dijumpai" }, 404));

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message, ...(err.extra ?? {}) }, err.status as 400);
    // Jangan log mesej asal: ia mungkin mengandungi data peribadi (TRD seksyen 6).
    console.error("ralat tidak dijangka", err instanceof Error ? err.name : "unknown", c.req.method, new URL(c.req.url).pathname);
    return c.json({ error: "Ralat pelayan. Cuba lagi sebentar." }, 500);
  });

  return app;
}
