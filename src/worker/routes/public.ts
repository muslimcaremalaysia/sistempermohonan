import { Hono } from "hono";
import type { AppEnv } from "../app-types";

export const publicRoutes = new Hono<AppEnv>();
