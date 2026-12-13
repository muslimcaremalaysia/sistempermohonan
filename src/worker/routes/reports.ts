import { Hono } from "hono";
import type { AppEnv } from "../app-types";

export const reportRoutes = new Hono<AppEnv>();
