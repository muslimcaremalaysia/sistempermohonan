import type { Deps } from "./app-types";
import { createApp } from "./app";
import { runCron } from "./lib/cron";
import { RealGoogle } from "./lib/google";
import type { Env } from "./env";
import { devGoogle, devRoutes, isDevMode } from "./dev";

async function verifyTurnstile(env: Env, token: string, ip: string | null): Promise<boolean> {
  if (!token) return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    return r.ok && ((await r.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

const realDeps: Deps = { google: new RealGoogle(), verifyTurnstile };
const devDeps: Deps = { google: devGoogle, verifyTurnstile: async () => true };

const realApp = createApp(realDeps);
const devApp = createApp(devDeps, (a) => a.route("/api", devRoutes));

export default {
  fetch(req: Request, env: Env, ctx: ExecutionContext) {
    return (isDevMode(env) ? devApp : realApp).fetch(req, env, ctx);
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runCron(env, isDevMode(env) ? devDeps : realDeps));
  },
} satisfies ExportedHandler<Env>;
