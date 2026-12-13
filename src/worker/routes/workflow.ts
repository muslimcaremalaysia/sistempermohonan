import { Hono } from "hono";
import type { AppEnv } from "../app-types";

export const workflowRoutes = new Hono<AppEnv>();
