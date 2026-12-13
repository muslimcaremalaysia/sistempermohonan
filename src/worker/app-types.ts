import type { Env } from "./env";
import type { GoogleApi } from "./lib/google";
import type { Role } from "../shared/types";

export interface StaffUser { id: string; email: string; name: string; roles: Role[] }

export interface Deps {
  google: GoogleApi;
  verifyTurnstile: (env: Env, token: string, ip: string | null) => Promise<boolean>;
}

export type AppEnv = { Bindings: Env; Variables: { deps: Deps; user: StaffUser } };
