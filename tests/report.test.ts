import { describe, expect, it } from "vitest";
import { runCron } from "../src/worker/lib/cron";
import { PDF, PNG } from "./helpers/apply";
import { world } from "./helpers/world";

type W = Awaited<ReturnType<typeof world>>;

/** Bawa satu permohonan 2.01 (laporan wajib) sampai TUNGGU_LAPORAN dan pulangkan token laporan dari e-mel. */
async function toTungguLaporan(w: W, email = "pemohon@x.my") {
  const { h, c } = w;
  const a = await w.toTungguPengesahan(email);
  expect((await w.confirm(a.token)).status).toBe(200);
  const k = await h.json<any>("PUT", `/api/applications/${a.id}/files?kind=KEW04&name=kew04.pdf`, { cookie: c.kew, raw: PDF, headers: { "Content-Type": "application/pdf" } });
  expect((await w.act(c.kew, a.id, "KEW04", { verifiedBy: w.off.verify, verifiedDate: "2026-12-02", approvedBy: w.off.approve, approvedDate: "2026-12-03", fileId: k.body.id })).status).toBe(200);
  expect((await w.act(c.kew, a.id, "BAYARAN_LAPORAN", { paidDate: "2026-12-04", transactionRef: "TX1", deliveredDate: "2026-12-04" })).status).toBe(200);
  expect(await w.status(a.id)).toBe("TUNGGU_LAPORAN");
  return { ...a, rtoken: lastReportToken(w, email) };
}

function lastReportToken(w: W, email: string): string {
  const m = [...w.h.google.sent].reverse().find((x) => x.to.includes(email) && /\/laporan\/#/.test(x.text));
  expect(m, "e-mel dengan pautan laporan").toBeTruthy();
  return /\/laporan\/#([A-Za-z0-9_-]+)/.exec(m!.text)![1]!;
}

const up = (w: W, token: string, bytes: Uint8Array = PDF, mime = "application/pdf", name = "borang13.pdf") =>
  w.h.json<any>("PUT", `/api/report/file?name=${encodeURIComponent(name)}`, { raw: bytes, headers: { "Content-Type": mime, "X-Report-Token": token } });
const lookup = (w: W, token: string) => w.h.json<any>("POST", "/api/report/lookup", { body: { token } });
const submit = (w: W, token: string, note = "") => w.h.json<any>("POST", "/api/report/submit", { body: { token, note } });

describe("laporan penajaan oleh pemohon (Pilihan B)", () => {
  it("e-mel bantuan disalurkan ada pautan; pemohon upload, buang, hantar; kes kekal TUNGGU_LAPORAN sehingga staff terima", async () => {
    const w = await world();
    const { h, c } = w;
    const a = await toTungguLaporan(w);

    const disb = [...h.google.sent].reverse().find((m) => /Bantuan disalurkan/.test(m.subject))!;
    expect(disb.text).toContain("18/12/2026");

    const l = await lookup(w, a.rtoken);
    expect(l.status).toBe(200);
    expect(l.body).toMatchObject({ ref: a.ref, dueDate: "18/12/2026", submittedAt: null, files: [], maxFiles: 10 });

    expect((await submit(w, a.rtoken)).status).toBe(400); // tiada fail
    expect((await up(w, "x".repeat(40))).status).toBe(400); // token palsu
    expect((await up(w, a.rtoken, new TextEncoder().encode("bukan pdf"), "application/pdf")).status).toBe(400);

    const f1 = await up(w, a.rtoken);
    const f2 = await up(w, a.rtoken, PNG, "image/png", "gambar.png");
    expect(f1.status).toBe(200);
    expect(f2.status).toBe(200);
    expect((await h.json("DELETE", `/api/report/file/${f2.body.id}`, { headers: { "X-Report-Token": a.rtoken } })).status).toBe(200);
    expect((await lookup(w, a.rtoken)).body.files).toHaveLength(1);

    // Fail masuk folder permohonan di Drive dan ditanda dimuat naik oleh pemohon
    const row: any = await h.env.DB.prepare("SELECT f.drive_file_id, f.uploaded_by, a.drive_folder_id FROM files f JOIN applications a ON a.id = f.application_id WHERE f.id = ?").bind(f1.body.id).first();
    expect(row.uploaded_by).toBe("pemohon");
    expect(h.google.files.get(row.drive_file_id)!.parent).toBe(row.drive_folder_id);

    h.google.sent.length = 0;
    const s = await submit(w, a.rtoken, "Rumah siap dibaiki");
    expect(s.status).toBe(200);
    expect(await w.status(a.id)).toBe("TUNGGU_LAPORAN"); // staff masih perlu semak
    expect(h.google.sent.some((m) => m.to.includes("admin@mcm.test") && /Laporan dihantar/.test(m.subject))).toBe(true);
    expect(h.google.sent.some((m) => m.to.includes(a.email) && /Laporan diterima/.test(m.subject))).toBe(true);

    // Fail yang telah dihantar tidak boleh dibuang; hantar semula tanpa fail baharu ditolak
    expect((await h.json("DELETE", `/api/report/file/${f1.body.id}`, { headers: { "X-Report-Token": a.rtoken } })).status).toBe(400);
    expect((await submit(w, a.rtoken)).status).toBe(400);
    // Fail tambahan dibenarkan
    expect((await up(w, a.rtoken, PNG, "image/png", "tambahan.png")).status).toBe(200);
    expect((await submit(w, a.rtoken)).status).toBe(200);

    const d = await w.detail(c.admin, a.id);
    expect(d.body.report.submitted_at).toBeTruthy();
    expect(d.body.report.submit_note).toBe("Rumah siap dibaiki");

    expect((await w.act(c.admin, a.id, "LAPORAN_DITERIMA", { note: "Lengkap" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("SELESAI");
    expect((await lookup(w, a.rtoken)).status).toBe(400); // pautan tamat selepas diterima
    expect((await up(w, a.rtoken)).status).toBe(400);
  });

  it("muat turun Borang 13 melalui pautan", async () => {
    const w = await world();
    const a = await toTungguLaporan(w);
    expect((await lookup(w, a.rtoken)).body.hasBorang13).toBe(false);
    expect((await w.h.json("POST", "/api/report/borang13", { body: { token: a.rtoken } })).status).toBe(404);
    w.h.google.files.set("b13", { name: "Borang13.pdf", mime: "application/pdf", bytes: PDF, parent: "root" });
    await w.h.env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('borang13_file_id', 'b13')").run();
    const r = await w.h.call("POST", "/api/report/borang13", { body: { token: a.rtoken } });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/pdf");
    expect(r.headers.get("Content-Disposition")).toMatch(/attachment/);
    expect((await w.h.call("POST", "/api/report/borang13", { body: { token: "y".repeat(40) } })).status).toBe(400);
  });

  it("staff hantar semula pautan: pautan lama batal, baharu berfungsi; hanya ADMIN", async () => {
    const w = await world();
    const a = await toTungguLaporan(w);
    expect((await w.h.json("POST", `/api/applications/${a.id}/report-link`, { cookie: w.c.mes })).status).toBe(403);
    expect((await w.h.json("POST", `/api/applications/${a.id}/report-link`, { cookie: w.c.admin })).status).toBe(200);
    const fresh = lastReportToken(w, a.email);
    expect(fresh).not.toBe(a.rtoken);
    expect((await lookup(w, a.rtoken)).status).toBe(400);
    expect((await lookup(w, fresh)).status).toBe(200);
    const audit: any = await w.h.env.DB.prepare("SELECT detail FROM audit_log WHERE application_id = ? AND action = 'REPORT' ORDER BY rowid DESC LIMIT 1").bind(a.id).first();
    expect(audit.detail).not.toContain(fresh);
  });

  it("token disimpan sebagai hash sahaja; cron tidak ingatkan pemohon yang telah hantar", async () => {
    const w = await world();
    const a = await toTungguLaporan(w);
    const t: any = await w.h.env.DB.prepare("SELECT token_hash FROM report_tokens WHERE application_id = ? AND revoked_at IS NULL").bind(a.id).first();
    expect(t.token_hash).not.toBe(a.rtoken);
    expect(t.token_hash).toMatch(/^[0-9a-f]{64}$/);

    await up(w, a.rtoken);
    expect((await submit(w, a.rtoken)).status).toBe(200);
    await w.h.env.DB.prepare("UPDATE reports SET due_date = ? WHERE application_id = ?").bind(new Date().toISOString().slice(0, 10), a.id).run();
    w.h.google.sent.length = 0;
    await runCron(w.h.env, { google: w.h.google, verifyTurnstile: async () => true });
    expect(w.h.google.sent.filter((m) => /Peringatan laporan/.test(m.subject))).toHaveLength(0);
  });
});
