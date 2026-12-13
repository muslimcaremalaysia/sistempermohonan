import { Hono } from "hono";
import type { AppEnv } from "../app-types";

export const confirmRoutes = new Hono<AppEnv>();
