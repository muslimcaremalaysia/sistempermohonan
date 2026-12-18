import type { Env } from "../env";
import type { FileKind } from "../../shared/types";
import { decrypt, hmac, sha256Hex } from "./crypto";
import { first, getSetting, run, setSetting } from "./db";
import { GoogleAuthError, type GoogleApi } from "./google";
import { normIc, normReg, safeFileName, uuid } from "./util";
import { formatIc } from "../../shared/forms";

export const mytYear = (d = new Date()) => new Date(d.getTime() + 8 * 3600_000).getUTCFullYear();
export const folderName = (ref: string) => ref.replace(/[\\/]/g, "-");

/*
 * Susunan Drive (MCM-Sistem = folder akar akaun sistem):
 *   Pemohon/{NAMA} - {No. K/P penuh | no. daftar}/{rujukan}/... satu folder bagi setiap pemohon, satu subfolder bagi setiap permohonan
 *   Pemohon/TANPA IC/{rujukan}/...                                    daftar manual tanpa IC / no. daftar
 *   Draf/draf-{id}/...                                                fail semasa borang belum dihantar
 * Pemohon dikenal pasti melalui hash IC (bukan nama), jadi ejaan nama berbeza tetap masuk folder yang sama.
 * IC penuh sengaja TIDAK diletakkan pada nama folder: nama folder boleh dilihat oleh sesiapa yang ada akses Drive.
 */
async function rootFolder(env: Env): Promise<string> {
  const conn = await first<{ root_folder_id: string | null }>(env.DB, "SELECT root_folder_id FROM google_connection WHERE id = 1");
  if (!conn?.root_folder_id) throw new GoogleAuthError("Akaun Google MCM belum disambung.");
  return conn.root_folder_id;
}

/** Folder bernama di bawah induk; ID disimpan dalam settings supaya tidak diduplikasi. */
export async function ensureNamedFolder(env: Env, g: GoogleApi, key: string, name: string, parentId?: string): Promise<string> {
  const have = await getSetting(env.DB, key);
  if (have) return have;
  const id = await g.createFolder(env, name, parentId ?? (await rootFolder(env)));
  await setSetting(env.DB, key, id);
  return id;
}

export const draftsFolder = (env: Env, g: GoogleApi) => ensureNamedFolder(env, g, "drive_folder_draf", "Draf (belum dihantar)");
const applicantsRoot = (env: Env, g: GoogleApi) => ensureNamedFolder(env, g, "drive_folder_pemohon", "Pemohon");
const cleanName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

/** Folder induk pemohon (dicipta sekali, dikongsi semua permohonan pemohon yang sama). */
export async function applicantFolder(env: Env, g: GoogleApi, appId: string): Promise<string> {
  const a = await first<{ applicant_name: string; ic_enc: string | null; ic_last4: string | null; org_reg_no: string | null }>(
    env.DB, "SELECT applicant_name, ic_enc, ic_last4, org_reg_no FROM applications WHERE id = ?", appId);
  const root = await applicantsRoot(env, g);
  if (!a) return root;
  let key: string | null = null;
  let label = "";
  const ic = a.ic_enc ? normIc(await decrypt(env, a.ic_enc)) : "";
  if (ic) { key = await hmac(env, ic, "IC"); label = `${a.applicant_name} - ${ic.length === 12 ? formatIc(ic) : ic}`; }
  else if (a.org_reg_no && normReg(a.org_reg_no)) { key = await hmac(env, normReg(a.org_reg_no), "DAFTAR"); label = `${a.applicant_name} - ${a.org_reg_no}`; }
  if (!key) return ensureNamedFolder(env, g, "drive_folder_tanpa_ic", "TANPA IC", root);
  const have = await first<{ drive_folder_id: string }>(env.DB, "SELECT drive_folder_id FROM applicant_folders WHERE key_hash = ?", key);
  if (have) return have.drive_folder_id;
  const id = await g.createFolder(env, cleanName(label) || "PEMOHON", root);
  await run(env.DB, "INSERT OR IGNORE INTO applicant_folders (key_hash, drive_folder_id, created_at) VALUES (?, ?, ?)", key, id, new Date().toISOString());
  // Jika dua permohonan serentak mencipta folder, guna yang menang dan buang yang lebih.
  const won = await first<{ drive_folder_id: string }>(env.DB, "SELECT drive_folder_id FROM applicant_folders WHERE key_hash = ?", key);
  if (won && won.drive_folder_id !== id) { await g.deleteFile(env, id).catch(() => undefined); return won.drive_folder_id; }
  return id;
}

/** Pastikan folder Drive permohonan wujud (Pemohon/{pemohon}/{rujukan}) dan pulangkan ID-nya. */
export async function ensureAppFolder(env: Env, g: GoogleApi, app: { id: string; ref_no: string; drive_folder_id: string | null }): Promise<string> {
  if (app.drive_folder_id) return app.drive_folder_id;
  const fid = await g.createFolder(env, folderName(app.ref_no), await applicantFolder(env, g, app.id));
  await run(env.DB, "UPDATE applications SET drive_folder_id = ? WHERE id = ?", fid, app.id);
  app.drive_folder_id = fid;
  return fid;
}

/** Muat naik fail yang sudah disahkan (magic bytes) ke Drive dan rekod dalam `files`. Pulangkan ID fail. */
export async function attachFile(
  env: Env, g: GoogleApi,
  app: { id: string; ref_no: string; drive_folder_id: string | null },
  o: { kind: FileKind; label: string; name: string; mime: string; ext: string; bytes: Uint8Array; by: string | null },
): Promise<string> {
  const folder = await ensureAppFolder(env, g, app);
  const orig = safeFileName(o.name);
  const driveName = `${o.kind.toLowerCase()}_${orig.replace(/\.[A-Za-z0-9]{1,5}$/, "")}.${o.ext}`;
  const driveId = await g.uploadFile(env, { name: driveName, mime: o.mime, bytes: o.bytes, parentId: folder });
  const id = uuid();
  await run(env.DB,
    "INSERT INTO files (id, application_id, draft_id, kind, label, original_name, mime, size, sha256, drive_file_id, uploaded_by, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, app.id, o.kind, o.label.slice(0, 60), orig, o.mime, o.bytes.length, await sha256Hex(o.bytes), driveId, o.by, new Date().toISOString());
  return id;
}

export async function fileOfApp(env: Env, appId: string, fileId: string, kind: FileKind) {
  return first<{ id: string; drive_file_id: string; original_name: string; mime: string }>(env.DB, "SELECT id, drive_file_id, original_name, mime FROM files WHERE id = ? AND application_id = ? AND kind = ?", fileId, appId, kind);
}
