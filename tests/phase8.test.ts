import { describe, expect, it } from "vitest";
import { runCron } from "../src/worker/lib/cron";
import { confirmHtml } from "../src/web/lib/templates";
import { makeHarness } from "./helpers/app";
import { connectDrive, openForm, schemaOf, submitFull } from "./helpers/apply";

async function base() {
  const h = makeHarness();
  await connectDrive(h);
  await openForm(h, "2.01");
  return { h, admin: await h.login("admin@mcm.test", ["ADMIN"]), sup: await h.login("sup@mcm.test", ["SUPERADMIN"]), mes: await h.login("mes@mcm.test", ["MESYUARAT"]), kew: await h.login("kew@mcm.test", ["KEWANGAN"]), pen: await h.login("pen@mcm.test", ["PENGARAH"]) };
}

describe("keselamatan dan ketahanan (IPD Fasa 8)", () => {
  it("XSS: teks <script> dipulangkan sebagai data JSON dengan header selamat, bukan HTML", async () => {
    const b = await base();
    const { schema } = await schemaOf(b.h, "2.01");
    const xss = `<img src=x onerror=alert(1)><script>alert(1)</script>`;
    const s = await submitFull(b.h, "2.01", "a@x.my", { [schema.peta.nama]: xss });
    expect(s.res.status).toBe(200);
    const id = ((await b.h.env.DB.prepare("SELECT id FROM applications").first()) as any).id;
    const raw = await b.h.call("GET", `/api/applications/${id}`, { cookie: b.admin });
    expect(raw.headers.get("content-type")).toMatch(/application\/json/);
    expect(raw.headers.get("x-content-type-options")).toBe("nosniff");
    expect(raw.headers.get("content-security-policy")).toContain("default-src 'none'");
    const body = (await raw.json()) as any;
    expect(body.app.name.toLowerCase()).toBe(xss.toLowerCase()); // disimpan sebagai data, tidak ditapis/ditafsir
    // fail dimuat turun dengan sandbox CSP
    const f = body.files[0];
    const dl = await b.h.call("GET", `/api/files/${f.id}`, { cookie: b.admin });
    expect(dl.headers.get("x-content-type-options")).toBe("nosniff");
    expect(dl.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(["application/pdf", "image/jpeg", "image/png"]).toContain(dl.headers.get("content-type"));
  });

  it("templat PDF melepaskan HTML dalam data pemohon", () => {
    const html = confirmHtml({ ref: "R", form: "F", agreed: true, name: "<script>x()</script>", position: "<b>j</b>", orgRegNo: "", summary: ["<img src=x onerror=1>"], bankName: "\"><i>", accountName: "A", accountNo: "1", address: "<u>a</u>", reason: "", sig: "data:image/png;base64,AAAA", tarikh: "2026-01-01" });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
  });

  it("matriks role: laluan SUPERADMIN ditolak 403 untuk semua role lain; tanpa sesi 401", async () => {
    const b = await base();
    const routes: [string, string][] = [["GET", "/api/users"], ["GET", "/api/settings"], ["GET", "/api/audit"], ["GET", "/api/backup"], ["GET", "/api/google/status"], ["GET", "/api/google/outbox"], ["POST", "/api/google/test-drive"]];
    for (const [m, p] of routes) {
      expect((await b.h.json(m, p)).status, `${m} ${p} tanpa sesi`).toBe(401);
      for (const c of [b.admin, b.mes, b.kew, b.pen]) expect((await b.h.json(m, p, { cookie: c })).status, `${m} ${p}`).toBe(403);
    }
    // ADMIN-sahaja: borang dan daftar manual
    for (const [m, p] of [["GET", "/api/forms"], ["POST", "/api/applications/manual"], ["GET", "/api/pics"]] as const) {
      for (const c of [b.mes, b.kew, b.pen]) expect((await b.h.json(m, p, { cookie: c })).status, `${m} ${p}`).toBe(403);
    }
    // export: ADMIN/KEWANGAN sahaja
    for (const c of [b.mes, b.pen]) expect((await b.h.json("GET", "/api/export", { cookie: c })).status).toBe(403);
    for (const c of [b.admin, b.kew]) expect((await b.h.json("GET", "/api/export", { cookie: c })).status).toBe(200);
  });

  it("Google terputus: permohonan tetap diterima, e-mel masuk outbox, amaran di dashboard, pulih melalui cron", async () => {
    const b = await base();
    await b.h.env.DB.prepare("UPDATE settings SET value = 'admin@mcm.test' WHERE key = 'email_notifikasi_admin'").run();
    // Drive masih hidup (muat naik dokumen), tetapi Gmail dicabut sebelum hantar
    const { schema, slug } = await schemaOf(b.h, "2.01");
    expect(slug).toBeTruthy();
    const s = await submitFull(b.h, "2.01", "a@x.my");
    expect(s.res.status).toBe(200);
    b.h.google.sent.length = 0;
    b.h.google.revoked = true;
    await b.h.env.DB.prepare("UPDATE email_outbox SET status = 'PENDING', sent_at = NULL, attempts = 0").run();
    const deps = { google: b.h.google, verifyTurnstile: async () => true };
    await runCron(b.h.env, deps);
    expect(b.h.google.sent).toHaveLength(0);
    expect(((await b.h.env.DB.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status <> 'SENT'").first()) as any).n).toBeGreaterThan(0);
    await b.h.env.DB.prepare("UPDATE google_connection SET status = 'TERBATAL'").run();
    const dash = await b.h.json<any>("GET", "/api/dashboard", { cookie: b.admin });
    expect(dash.body.warnings.some((w: any) => w.kind === "GOOGLE")).toBe(true);
    expect(schema.peta.nama).toBeTruthy();
    // Sambung semula: e-mel tertunggak dihantar
    b.h.google.revoked = false;
    await b.h.env.DB.prepare("UPDATE google_connection SET status = 'AKTIF'").run();
    await runCron(b.h.env, deps);
    expect(b.h.google.sent.length).toBeGreaterThan(0);
    expect(((await b.h.env.DB.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status <> 'SENT'").first()) as any).n).toBe(0);
  });

  it("data peribadi tidak bocor dalam log audit atau backup", async () => {
    const b = await base();
    const { schema } = await schemaOf(b.h, "2.01");
    await submitFull(b.h, "2.01", "rahsia@x.my", { [schema.peta.ic!]: "850505-05-7777" });
    const audit = JSON.stringify((await b.h.json<any>("GET", "/api/audit", { cookie: b.sup })).body);
    const backup = await (await b.h.call("GET", "/api/backup", { cookie: b.sup })).text();
    // IC penuh disulitkan/di-hash; e-mel pemohon disimpan jelas (untuk paparan/carian) tetapi tidak masuk audit log.
    for (const secret of ["850505-05-7777", "850505057777"]) {
      expect(audit, `audit ${secret}`).not.toContain(secret);
      expect(backup, `backup ${secret}`).not.toContain(secret);
    }
    expect(audit).not.toContain("rahsia@x.my");
    expect(backup).not.toMatch(/refresh_token|access_token/);
  });
});
