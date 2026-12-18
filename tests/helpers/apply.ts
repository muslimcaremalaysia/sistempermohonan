import { applicableDocs } from "../../src/shared/forms";
import type { Answers, FormSchema } from "../../src/shared/types";
import type { Harness } from "./app";

export const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
export const SIG = "data:image/png;base64," + "A".repeat(200);

let icSeq = 100000;
export const nextIc = () => String(900000 + (icSeq++ % 99999)).padStart(6, "0") + "101234";

export async function connectDrive(h: Harness) {
  await h.env.DB.prepare("INSERT OR REPLACE INTO google_connection (id, email, refresh_token_enc, root_folder_id, status, updated_at) VALUES (1, 'sys@mcm.test', 'x', 'root1', 'AKTIF', ?)").bind(new Date().toISOString()).run();
}
export async function openForm(h: Harness, code: string) {
  await h.env.DB.prepare("UPDATE forms SET status = 'BUKA' WHERE code = ?").bind(code).run();
}
export async function schemaOf(h: Harness, code: string): Promise<{ slug: string; schema: FormSchema }> {
  const r = await h.env.DB.prepare("SELECT f.slug, v.schema_json FROM forms f JOIN form_versions v ON v.id = f.current_version_id WHERE f.code = ?").bind(code).first<{ slug: string; schema_json: string }>();
  return { slug: r!.slug, schema: JSON.parse(r!.schema_json) };
}

export function fillAnswers(s: FormSchema, email: string, over: Record<string, any> = {}): Answers {
  const a: Record<string, any> = {};
  for (const sec of s.seksyen) for (const f of sec.medan) {
    switch (f.t) {
      case "nota": break;
      case "ic": a[f.k] = nextIc(); break;
      case "tel": a[f.k] = "0123456789"; break;
      case "emel": a[f.k] = email; break;
      case "nombor": a[f.k] = "2"; break;
      case "wang": a[f.k] = "100.50"; break;
      case "tarikh": a[f.k] = "2000-01-01"; break;
      case "pilih": case "radio": a[f.k] = f.pilihan![0]; break;
      case "semak": a[f.k] = [f.pilihan![0]]; break;
      case "teks": a[f.k] = "keterangan ujian"; break;
      case "jadual": a[f.k] = [Object.fromEntries((f.kolum ?? []).map((c) => [c.k, c.t === "wang" || c.t === "nombor" ? "1" : c.t === "tarikh" ? "2000-01-01" : c.t === "ic" ? nextIc() : c.t === "pilih" ? c.pilihan![0] : "UJI"]))]; break;
      default: a[f.k] = "UJI UJIAN";
    }
  }
  if (s.skim) a[s.skim.k] = s.skim.pilihan[0]!.v;
  return { ...a, ...over } as Answers;
}

export async function getOtp(h: Harness, to: string): Promise<string> {
  const m = [...h.google.sent].reverse().find((x) => x.to.includes(to) && /Kod pengesahan/.test(x.subject));
  return /(\d{6})/.exec(m!.subject)![1]!;
}

export async function startDraft(h: Harness, slug: string, email: string): Promise<string> {
  const r1 = await h.json("POST", "/api/public/otp", { body: { email, purpose: "MOHON", slug, turnstile: "ok" } });
  if (r1.status !== 200) throw new Error("otp " + JSON.stringify(r1.body));
  const r2 = await h.json<any>("POST", "/api/public/otp/verify", { body: { email, code: await getOtp(h, email), purpose: "MOHON", slug } });
  if (r2.status !== 200) throw new Error("verify " + JSON.stringify(r2.body));
  return r2.body.draftToken;
}

export async function uploadDoc(h: Harness, token: string, key: string, bytes: Uint8Array = PDF, mime = "application/pdf") {
  return h.json<any>("PUT", `/api/public/draft/files?key=${key}&name=${key}.pdf`, { raw: bytes, headers: { "X-Draft-Token": token, "Content-Type": mime } });
}

/** Aliran penuh: OTP -> muat naik semua dokumen wajib -> hantar. */
export async function submitFull(h: Harness, code: string, email: string, over: Record<string, any> = {}) {
  const { slug, schema } = await schemaOf(h, code);
  const token = await startDraft(h, slug, email);
  const answers = fillAnswers(schema, email, over);
  for (const d of applicableDocs(schema, answers)) if (d.wajib) {
    const r = await uploadDoc(h, token, d.k);
    if (r.status !== 200) throw new Error("upload " + JSON.stringify(r.body));
  }
  return { token, answers, schema, res: await h.json<any>("POST", "/api/public/draft/finalize", { headers: { "X-Draft-Token": token }, body: { answers, consent: true, healthConsent: true, signature: SIG } }) };
}
