import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Role } from "../../shared/types";
import { ApiError, get } from "./api";

export interface Me { id: string; email: string; name: string; roles: Role[] }
const Ctx = createContext<Me | null>(null);
export const useMe = () => useContext(Ctx)!;
export const has = (me: Me, ...r: Role[]) => me.roles.includes("SUPERADMIN") || r.some((x) => me.roles.includes(x));

export function SessionGate({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [state, setState] = useState<{ me?: Me; done: boolean }>({ done: false });
  useEffect(() => {
    get<Me>("/api/me").then((me) => setState({ me, done: true }), (e) => { if (!(e instanceof ApiError) || e.status !== 401) console.error("sesi"); setState({ done: true }); });
  }, []);
  if (!state.done) return null;
  if (!state.me) return <>{fallback}</>;
  return <Ctx.Provider value={state.me}>{children}</Ctx.Provider>;
}
