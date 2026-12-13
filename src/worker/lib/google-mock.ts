import type { Env } from "../env";
import type { GoogleApi, IdentityClaims, MailMessage } from "./google";
import { GoogleAuthError } from "./google";
import { run } from "./db";
import { isoNow } from "./util";

/** Google palsu dalam memori: untuk ujian dan mod dev tempatan sahaja. */
export class MemoryGoogle implements GoogleApi {
  files = new Map<string, { name: string; mime: string; bytes: Uint8Array; parent: string }>();
  folders = new Map<string, { name: string; parent?: string }>();
  sent: MailMessage[] = [];
  failMail = false;
  failDrive = false;
  revoked = false;
  private n = 0;
  usage: { used: number; limit: number } | null = { used: 1, limit: 100 };

  private id(p: string) { return `${p}${++this.n}`; }

  buildAuthUrl(_env: Env, p: { redirectUri: string; state: string }): string {
    return `${p.redirectUri}?code=mock-code&state=${encodeURIComponent(p.state)}`;
  }
  /** Identiti yang dipulangkan oleh log masuk palsu; ubah dalam ujian. */
  identity = { email: "boot@mcm.test", name: "BOOT" };
  refreshToken: string | undefined = "mock-refresh";
  scope = "openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send";
  async exchangeCode(_env: Env, p: { code: string }) {
    if (p.code === "bad") throw new GoogleAuthError("Pengesahan Google gagal");
    return { idToken: `mock-id:${this.identity.email}:${this.identity.name}`, refreshToken: this.refreshToken, scope: this.scope };
  }
  async verifyIdToken(_env: Env, idToken: string): Promise<IdentityClaims> {
    // format: mock-id:<email>:<nama>
    const [tag, email, name] = idToken.split(":");
    if (tag !== "mock-id" || !email) throw new GoogleAuthError("Token tidak sah");
    return { email, name: name ?? email };
  }
  private guard() {
    if (this.revoked) throw new GoogleAuthError();
    if (this.failDrive) throw new Error("Drive down");
  }
  async createFolder(_env: Env, name: string, parentId?: string) {
    this.guard();
    const id = this.id("fld");
    this.folders.set(id, { name, parent: parentId });
    return id;
  }
  async uploadFile(_env: Env, p: { name: string; mime: string; bytes: Uint8Array; parentId: string }) {
    this.guard();
    const id = this.id("fil");
    this.files.set(id, { name: p.name, mime: p.mime, bytes: p.bytes.slice(), parent: p.parentId });
    return id;
  }
  async downloadFile(_env: Env, fileId: string) {
    this.guard();
    const f = this.files.get(fileId);
    if (!f) throw new Error("Tiada fail");
    return { bytes: f.bytes.slice(), mime: f.mime };
  }
  async deleteFile(_env: Env, fileId: string) { this.files.delete(fileId); }
  async moveAndRename(_env: Env, fileId: string, p: { name: string; addParent: string }) {
    this.guard();
    const f = this.files.get(fileId);
    if (f) { f.parent = p.addParent; return; }
    const d = this.folders.get(fileId);
    if (d) { d.name = p.name; d.parent = p.addParent; }
  }
  async sendMail(_env: Env, m: MailMessage) {
    if (this.revoked) throw new GoogleAuthError();
    if (this.failMail) throw new Error("Gmail down");
    this.sent.push(m);
  }
  async storageUsage() { return this.usage; }
  async invalidate(env: Env) {
    await run(env.DB, "UPDATE google_connection SET status = 'TERBATAL', updated_at = ? WHERE id = 1", isoNow());
  }
}
