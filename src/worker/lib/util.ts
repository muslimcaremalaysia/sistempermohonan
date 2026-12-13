export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}
export const bad = (m: string, extra?: Record<string, unknown>) => new HttpError(400, m, extra);
export const unauthorized = (m = "Sila log masuk") => new HttpError(401, m);
export const forbidden = (m = "Tiada kebenaran") => new HttpError(403, m);
export const notFound = (m = "Tidak dijumpai") => new HttpError(404, m);
export const conflict = (m = "Kes ini telah dikemas kini. Muat semula.") => new HttpError(409, m);
export const tooMany = (m = "Terlalu banyak percubaan. Cuba lagi sebentar.") => new HttpError(429, m);

export const uuid = () => crypto.randomUUID();
export const isoNow = (d: Date = new Date()) => d.toISOString();
export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export function b64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + CH)));
  return btoa(s);
}
export function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const u = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
export const b64url = (bytes: ArrayBuffer | Uint8Array) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function unb64url(s: string): Uint8Array<ArrayBuffer> {
  return unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
}
export const enc = new TextEncoder();
export const dec = new TextDecoder();

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Perbandingan masa-tetap untuk rentetan hex/base64 yang sama panjang. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export const normEmail = (e: string) => e.trim().toLowerCase();
export const normIc = (s: string) => s.replace(/\D/g, "");
export function normPhone(s: string): string {
  let d = s.replace(/\D/g, "");
  if (d.startsWith("60")) d = d.slice(2);
  return d.replace(/^0+/, "");
}
export const normName = (s: string) => s.toUpperCase().replace(/\s+/g, " ").trim();
export const normReg = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function safeFileName(n: string): string {
  const cleaned = n.replace(/[\\/\u0000-\u001f"<>|?*:]/g, "_").replace(/\s+/g, " ").trim().slice(0, 100);
  return cleaned || "fail";
}

export const sen = (rm: string | number | null | undefined): number => {
  if (rm === null || rm === undefined || rm === "") return 0;
  return Math.round(Number(String(rm).replace(/,/g, "")) * 100);
};
