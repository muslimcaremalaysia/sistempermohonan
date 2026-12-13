export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: Record<string, unknown>) {
    super(message);
  }
}

async function parse(res: Response) {
  const txt = await res.text();
  let data: unknown = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string };
    if (res.status === 401 && location.pathname.startsWith("/admin") && !location.pathname.startsWith("/admin/login")) location.href = "/admin/login";
    throw new ApiError(res.status, d.error ?? "Ralat. Cuba lagi.", (data ?? undefined) as Record<string, unknown> | undefined);
  }
  return data;
}

export async function api<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(path, {
    method, credentials: "same-origin",
    headers: body !== undefined && !(body instanceof Uint8Array) && !(body instanceof Blob) ? { "Content-Type": "application/json", ...headers } : headers,
    body: body === undefined ? undefined : body instanceof Uint8Array || body instanceof Blob ? (body as BodyInit) : JSON.stringify(body),
  });
  return (await parse(res)) as T;
}
export const get = <T = any>(p: string) => api<T>("GET", p);
export const post = <T = any>(p: string, b?: unknown) => api<T>("POST", p, b ?? {});
export const put = <T = any>(p: string, b?: unknown) => api<T>("PUT", p, b ?? {});

export async function upload<T = any>(path: string, file: Blob, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(path, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": file.type || "application/octet-stream", ...headers }, body: file });
  return (await parse(res)) as T;
}
