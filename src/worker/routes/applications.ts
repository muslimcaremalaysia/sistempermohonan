import { Hono } from "hono";
import type { AppEnv } from "../app-types";

export const applicationRoutes = new Hono<AppEnv>();
