import { describe, expect, it } from "vitest";
import { runCron } from "../src/worker/lib/cron";
import { makeHarness } from "./helpers/app";
import { PDF, SIG, connectDrive, openForm, schemaOf, startDraft, submitFull, uploadDoc } from "./helpers/apply";

async function base() {
  const h = makeHarness();
  await connectDrive(h);
  await openForm(h, "2.01");
  await h.env.DB.prepare("UPDATE settings SET value = 'admin@mcm.test' WHERE key = 'email_notifikasi_admin'").run();
  const deps = { google: h.google, verifyTurnstile: async () => true };
  return { h, deps, admin: await h.login("admin@mcm.test", ["ADMIN"]), mes: await h.login("mes@mcm.test", ["MESYUARAT"]), sup: await h.login("sup@mcm.test", ["SUPERADMIN"]) };
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

describe("cron harian (F-14, TRD seksyen 5)", () => {
  it("cuba semula e-mel gagal dan berjaya bila Gmail pulih", async () => {
    const b = await base();
    await submitFull(b.h, "2.01", "a@x.my");
    // Simulasi Gmail terputus semasa hantar: tandakan e-mel sebagai gagal.
    await b.h.env.DB.prepare("UPDATE email_outbox SET status = 'FAILED', attempts = 1, sent_at = NULL").run();
    b.h.google.sent.length = 0;
    const failed = (await b.h.env.DB.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status = 'FAILED'").first() as any).n;
    expect(failed).toBeGreaterThan(0);
    const r = await runCron(b.h.env, b.deps);
    expect(r.failed).toEqual([]);
    expect((await b.h.env.DB.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status = 'FAILED'").first() as any).n).toBe(0);
    expect(b.h.google.sent.some((m) => m.to.includes("a@x.my"))).toBe(true);
  });

  it("peringatan pengesahan selepas 3 hari: sekali sahaja, pautan baharu, lama dibatalkan", async () => {
    const b = await base();
    const a = await submitFull(b.h, "2.01", "a@x.my");
    const id = ((await b.h.env.DB.prepare("SELECT id FROM applications").first()) as any).id;
    await b.h.env.DB.prepare("UPDATE applications SET status = 'TUNGGU_PENGESAHAN', updated_at = ? WHERE id = ?").bind(daysAgo(4), id).run();
    await b.h.env.DB.prepare("INSERT INTO confirm_tokens (token_hash, application_id, expires_at) VALUES ('old', ?, ?)").bind(id, new Date(Date.now() + 1e9).toISOString()).run();
    await runCron(b.h.env, b.deps);
    const mails = b.h.google.sent.filter((m) => /Peringatan pengesahan/.test(m.subject));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).toMatch(/\/sah\/#[A-Za-z0-9_-]{20,}/);
    expect(b.h.google.sent.some((m) => m.to.includes("admin@mcm.test") && /Belum disahkan/.test(m.subject))).toBe(true);
    expect(((await b.h.env.DB.prepare("SELECT revoked_at FROM confirm_tokens WHERE token_hash = 'old'").first()) as any).revoked_at).toBeTruthy();
    const before = b.h.google.sent.length;
    await runCron(b.h.env, b.deps);
    expect(b.h.google.sent.filter((m) => /Peringatan pengesahan/.test(m.subject))).toHaveLength(1);
    expect(b.h.google.sent.length).toBe(before);
    void a;
  });

  it("peringatan laporan: hanya bila hampir tarikh akhir, sekali sahaja, tidak untuk yang telah diterima", async () => {
    const b = await base();
    await submitFull(b.h, "2.01", "a@x.my");
    await submitFull(b.h, "2.01", "b@x.my");
    const ids = ((await b.h.env.DB.prepare("SELECT id FROM applications ORDER BY ref_no").all()).results as any[]).map((r) => r.id);
    const d = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    await b.h.env.DB.prepare("INSERT INTO reports (application_id, due_date) VALUES (?, ?)").bind(ids[0], d(2)).run();
    await b.h.env.DB.prepare("INSERT INTO reports (application_id, due_date, received_at) VALUES (?, ?, ?)").bind(ids[1], d(2), new Date().toISOString()).run();
    await b.h.env.DB.prepare("UPDATE applications SET status = 'TUNGGU_LAPORAN'").run();
    await runCron(b.h.env, b.deps);
    await runCron(b.h.env, b.deps);
    const m = b.h.google.sent.filter((x) => /Peringatan laporan/.test(x.subject));
    expect(m).toHaveLength(1);
    expect(m[0]!.to).toEqual(["a@x.my"]);
    expect(m[0]!.text).toMatch(/\/laporan\/#[A-Za-z0-9_-]{20,}/);
    const far = await base();
    await submitFull(far.h, "2.01", "c@x.my");
    const id = ((await far.h.env.DB.prepare("SELECT id FROM applications").first()) as any).id;
    await far.h.env.DB.prepare("INSERT INTO reports (application_id, due_date) VALUES (?, ?)").bind(id, d(30)).run();
    await far.h.env.DB.prepare("UPDATE applications SET status = 'TUNGGU_LAPORAN'").run();
    await runCron(far.h.env, far.deps);
    expect(far.h.google.sent.filter((x) => /Peringatan laporan/.test(x.subject))).toHaveLength(0);
  });

  it("buang draf luput berserta fail Drive; draf aktif kekal; OTP lama dibuang", async () => {
    const b = await base();
    const { slug, schema } = await schemaOf(b.h, "2.01");
    const t1 = await startDraft(b.h, slug, "a@x.my");
    await uploadDoc(b.h, t1, schema.dokumen[0]!.k);
    const t2 = await startDraft(b.h, slug, "b@x.my");
    const filesBefore = b.h.google.files.size;
    expect(filesBefore).toBe(1);
    await b.h.env.DB.prepare("UPDATE drafts SET expires_at = ? WHERE id = (SELECT id FROM drafts ORDER BY rowid LIMIT 1)").bind(daysAgo(1)).run();
    await b.h.env.DB.prepare("UPDATE otp_codes SET expires_at = ?").bind(daysAgo(3)).run();
    await runCron(b.h.env, b.deps);
    expect(b.h.google.files.size).toBe(0);
    expect((await b.h.env.DB.prepare("SELECT COUNT(*) n FROM drafts").first() as any).n).toBe(1);
    expect((await b.h.env.DB.prepare("SELECT COUNT(*) n FROM otp_codes").first() as any).n).toBe(0);
    expect((await b.h.json("GET", "/api/public/draft/files", { headers: { "X-Draft-Token": t1 } })).status).toBe(401);
    expect((await b.h.json("GET", "/api/public/draft/files", { headers: { "X-Draft-Token": t2 } })).status).toBe(200);
  });

  it("amaran Drive 80% sekali seminggu; satu langkah gagal tidak hentikan langkah lain", async () => {
    const b = await base();
    b.h.google.usage = { used: 85, limit: 100 };
    await runCron(b.h.env, b.deps);
    await runCron(b.h.env, b.deps);
    expect(b.h.google.sent.filter((m) => /Storan Drive/.test(m.subject))).toHaveLength(1);
    const b2 = await base();
    b2.h.google.usage = { used: 10, limit: 100 };
    const r = await runCron(b2.h.env, { ...b2.deps, google: Object.assign(b2.h.google, { storageUsage: async () => { throw new Error("x"); } }) });
    expect(r.failed).toEqual([]); // storageUsage gagal ditangkap; langkah lain berjalan
    expect("outbox" in r.steps && "purge" in r.steps).toBe(true);
  });

  it("peringatan backup pada hari pertama bulan MYT, sekali sebulan", async () => {
    const b = await base();
    const first = new Date("2026-12-01T01:00:00Z");
    await runCron(b.h.env, b.deps, first);
    await runCron(b.h.env, b.deps, first);
    expect(b.h.google.sent.filter((m) => /backup/i.test(m.subject))).toHaveLength(1);
    expect(b.h.google.sent.find((m) => /backup/i.test(m.subject))!.to).toEqual(["sup@mcm.test"]);
    await runCron(b.h.env, b.deps, new Date("2026-12-15T01:00:00Z"));
    expect(b.h.google.sent.filter((m) => /backup/i.test(m.subject))).toHaveLength(1);
  });
});

describe("daftar manual (F-18)", () => {
  it("dapat nombor rujukan, ditanda MANUAL, tidak perlu dokumen/e-mel, kini boleh dihantar ke mesyuarat", async () => {
    const b = await base();
    const { schema } = await schemaOf(b.h, "2.01");
    const answers = { [schema.peta.nama]: "ali bin abu", [schema.peta.ic!]: "800101-01-1234", [schema.peta.telefon]: "0123456789" };
    const r = await b.h.json<any>("POST", "/api/applications/manual", { cookie: b.admin, body: { formCode: "2.01", answers, submittedDate: "2026-11-20" } });
    expect(r.status).toBe(200);
    expect(r.body.ref).toMatch(/\/0001$/);
    const row: any = await b.h.env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(r.body.id).first();
    expect(row.source).toBe("MANUAL");
    expect(row.status).toBe("BARU");
    expect(row.applicant_name).toBe("ALI BIN ABU");
    expect(row.submitted_at).toBe("2026-11-20T01:00:00.000Z");
    expect(row.ic_enc).toMatch(/^v1\./);
    const up = await b.h.json("PUT", `/api/applications/${r.body.id}/files?kind=LAMPIRAN&label=kpPemohon&name=kp.pdf`, { cookie: b.admin, raw: PDF, headers: { "Content-Type": "application/pdf" } });
    expect(up.status).toBe(200);
    const act = await b.h.json("POST", `/api/applications/${r.body.id}/actions/HANTAR_MESYUARAT`, { cookie: b.admin, body: {} });
    expect(act.status).toBe(200);
    const online = await submitFull(b.h, "2.01", "z@x.my");
    expect(online.res.body.ref).toMatch(/\/0002$/); // jujukan sama dengan permohonan dalam talian
  });

  it("nama wajib; hanya ADMIN/SUPERADMIN; jenis data salah ditolak", async () => {
    const b = await base();
    const { schema } = await schemaOf(b.h, "2.01");
    expect((await b.h.json("POST", "/api/applications/manual", { cookie: b.admin, body: { formCode: "2.01", answers: {} } })).status).toBe(400);
    expect((await b.h.json("POST", "/api/applications/manual", { cookie: b.mes, body: { formCode: "2.01", answers: { [schema.peta.nama]: "A" } } })).status).toBe(403);
    expect((await b.h.json("POST", "/api/applications/manual", { cookie: b.admin, body: { formCode: "2.01", answers: { [schema.peta.nama]: "A", [schema.peta.ic!]: "123" } } })).status).toBe(400);
    expect((await b.h.json("POST", "/api/applications/manual", { cookie: b.admin, body: { formCode: "9.99", answers: { [schema.peta.nama]: "A" } } })).status).toBe(400);
  });

  it("borang luar talian (2.20) boleh didaftar manual", async () => {
    const b = await base();
    const f = await schemaOf(b.h, "2.20");
    const r = await b.h.json<any>("POST", "/api/applications/manual", { cookie: b.admin, body: { formCode: "2.20", answers: { [f.schema.peta.nama]: "PERTUBUHAN A" } } });
    expect(r.status).toBe(200);
  });
});

void SIG;
