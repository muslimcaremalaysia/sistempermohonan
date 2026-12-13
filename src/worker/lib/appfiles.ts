import type { Env } from "../env";
import type { FileKind } from "../../shared/types";
import { sha256Hex } from "./crypto";
import { first, run } from "./db";
import { ensureYearFolder, type GoogleApi } from "./google";
import { safeFileName, uuid } from "./util";

export const mytYear = (d = new Date()) => new Date(d.getTime() + 8 * 3600_000).getUTCFullYear();
export const folderName = (ref: string) => ref.replace(/[\\/]/g, "-");

/** Pastikan folder Drive permohonan wujud (MCM-Sistem/{tahun}/{ruj}) dan pulangkan ID-nya. */
export async function ensureAppFolder(env: Env, g: GoogleApi, app: { id: string; ref_no: string; drive_folder_id: string | null }): Promise<string> {
  if (app.drive_folder_id) return app.drive_folder_id;
  const fid = await g.createFolder(env, folderName(app.ref_no), await ensureYearFolder(env, g, mytYear()));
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
