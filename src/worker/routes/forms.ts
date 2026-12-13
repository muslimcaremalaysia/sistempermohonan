import { Hono } from "hono";
import type { AppEnv } from "../app-types";

export const formRoutes = new Hono<AppEnv>();
