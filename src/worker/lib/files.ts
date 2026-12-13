import { MAX_FILE_BYTES } from "../../shared/types";
import { bad } from "./util";

export type AllowedMime = "application/pdf" | "image/jpeg" | "image/png";
const EXT: Record<AllowedMime, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/** Kenal pasti jenis sebenar daripada magic bytes (bukan nama fail atau header klien). */
export function sniffMime(b: Uint8Array): AllowedMime | null {
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  return null;
}

/** Semak saiz sebenar, magic bytes dan keselarasan dengan MIME yang diisytihar (F-04). */
export function checkUpload(bytes: Uint8Array, declaredMime: string | undefined): AllowedMime {
  if (bytes.length === 0) throw bad("Fail kosong");
  if (bytes.length > MAX_FILE_BYTES) throw bad("Saiz fail melebihi 3 MB");
  const real = sniffMime(bytes);
  if (!real) throw bad("Hanya fail PDF, JPG atau PNG dibenarkan");
  const decl = (declaredMime ?? "").split(";")[0]!.trim().toLowerCase();
  if (decl && decl !== "application/octet-stream" && decl !== real && !(decl === "image/jpg" && real === "image/jpeg"))
    throw bad("Jenis fail tidak sepadan dengan kandungan");
  return real;
}

export const extFor = (m: AllowedMime) => EXT[m];

/** Baca badan mentah dengan had saiz keras (tidak percaya Content-Length sahaja). */
export async function readBody(req: Request, max = MAX_FILE_BYTES): Promise<Uint8Array> {
  const cl = Number(req.headers.get("content-length") ?? "0");
  if (cl > max) throw bad("Saiz fail melebihi 3 MB");
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length > max) throw bad("Saiz fail melebihi 3 MB");
  return buf;
}
