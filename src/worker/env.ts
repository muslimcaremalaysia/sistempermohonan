export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIRONMENT: string;
  APP_URL: string;
  TURNSTILE_SITE_KEY: string;
  // Secrets (TRD seksyen 6). Tiada nilai dalam kod atau repo.
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  DATA_KEY: string; // base64, 32 bait (AES-256-GCM)
  HASH_KEY: string; // rahsia HMAC, minimum 32 aksara
  TURNSTILE_SECRET: string;
  BOOTSTRAP_SUPERADMIN_EMAIL: string;
  // Hanya dari .dev.vars (tidak pernah dihantar ke Cloudflare)
  DEV_MODE?: string;
};
