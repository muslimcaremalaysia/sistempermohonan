import type { Env } from "../env";
import type { Answers, FormSchema } from "../../shared/types";
import { encJson, encrypt, hmac } from "./crypto";
import { first, run } from "./db";
import { normEmail, normIc, normName, normPhone, normReg, notFound, uuid } from "./util";
import { mytYear } from "./appfiles";

/** Nombor rujukan atomik: UPDATE ... RETURNING. Tahun baharu reset kepada 1 (F-05). */
export async function allocateRef(env: Env, formId: string, year: number): Promise<string> {
  const r = await first<{ ref_format: string; next_no: number }>(
    env.DB,
    `UPDATE forms SET next_no = CASE WHEN ref_year = ?1 THEN next_no + 1 ELSE 2 END, ref_year = ?1 WHERE id = ?2 RETURNING ref_format, next_no`,
    year, formId,
  );
  if (!r) throw notFound();
  return r.ref_format.replace("{YYYY}", String(year)).replace("{N}", String(r.next_no - 1).padStart(4, "0"));
}

export interface NewApplication {
  formId: string; formVersionId: string; schema: FormSchema; answers: Answers; source: "ONLINE" | "MANUAL";
  emailHash: string | null; consentAt: string | null; healthConsentAt: string | null; driveFolderId: string | null;
  signature?: string | null; submittedAt?: string;
}

const strOf = (a: Answers, k: string | undefined) => (k && typeof a[k] === "string" ? (a[k] as string) : "");

/** Cipta rekod permohonan + pengenal carian. Medan sensitif disulitkan; hanya HMAC bagi carian. */
export async function createApplication(env: Env, o: NewApplication): Promise<{ id: string; ref: string }> {
  const P = o.schema.peta;
  const id = uuid();
  const nowIso = new Date().toISOString();
  const submitted = o.submittedAt ?? nowIso;
  const em = normEmail(strOf(o.answers, P.emel));
  const icRaw = normIc(strOf(o.answers, P.ic));
  const addr = P.alamat.map((k) => strOf(o.answers, k)).filter(Boolean).join(", ");
  const stored: Answers = o.signature ? { ...o.answers, _tandatangan: o.signature } : o.answers;
  let ref = "";
  for (let attempt = 0; ; attempt++) {
    ref = await allocateRef(env, o.formId, mytYear(new Date(submitted)));
    try {
      await run(env.DB,
        `INSERT INTO applications (id, ref_no, form_id, form_version_id, source, status, applicant_name, ic_enc, ic_last4, org_reg_no, phone, email, email_hash, address_enc, aid_type, answers_enc, consent_at, health_consent_at, drive_folder_id, row_version, submitted_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'BARU', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        id, ref, o.formId, o.formVersionId, o.source, normName(strOf(o.answers, P.nama)),
        icRaw ? await encrypt(env, icRaw) : null, icRaw ? icRaw.slice(-4) : null,
        P.noDaftar ? strOf(o.answers, P.noDaftar).toUpperCase().trim() || null : null,
        strOf(o.answers, P.telefon) || null, em || null, o.emailHash, addr ? await encrypt(env, addr) : null,
        o.schema.skim ? strOf(o.answers, o.schema.skim.k) || null : null, await encJson(env, stored),
        o.consentAt, o.healthConsentAt, o.driveFolderId, submitted, nowIso);
      break;
    } catch (e) {
      if (attempt < 3 && /UNIQUE/i.test(String((e as Error).message))) continue;
      throw e;
    }
  }
  const idents: [string, string][] = [];
  if (em) idents.push(["EMEL", em]);
  if (strOf(o.answers, P.nama)) idents.push(["NAMA", normName(strOf(o.answers, P.nama))]);
  if (icRaw) idents.push(["IC", icRaw]);
  for (const k of P.icLain ?? []) { const x = normIc(strOf(o.answers, k)); if (x) idents.push(["IC", x]); }
  if (strOf(o.answers, P.telefon)) idents.push(["TEL", normPhone(strOf(o.answers, P.telefon))]);
  if (P.noDaftar && strOf(o.answers, P.noDaftar)) idents.push(["DAFTAR", normReg(strOf(o.answers, P.noDaftar))]);
  const seen = new Set<string>();
  for (const [kind, val] of idents) {
    if (!val) continue;
    const h = await hmac(env, val, kind);
    if (seen.has(kind + h)) continue;
    seen.add(kind + h);
    await run(env.DB, "INSERT OR IGNORE INTO app_identifiers (application_id, kind, value_hash) VALUES (?, ?, ?)", id, kind, h);
  }
  return { id, ref };
}
