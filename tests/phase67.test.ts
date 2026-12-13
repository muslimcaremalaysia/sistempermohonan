import { describe, expect, it } from "vitest";
import { makeHarness } from "./helpers/app";
import { SIG, connectDrive, openForm, schemaOf, submitFull, startDraft, uploadDoc, fillAnswers } from "./helpers/apply";
import { applicableDocs } from "../src/shared/forms";

async function base() {
  const h = makeHarness();
  await connectDrive(h);
  await openForm(h, "2.01");
  return { h, admin: await h.login("admin@mcm.test", ["ADMIN"]), sup: await h.login("sup@mcm.test", ["SUPERADMIN"]), mes: await h.login("mes@mcm.test", ["MESYUARAT"]), kew: await h.login("kew@mcm.test", ["KEWANGAN"]) };
}

describe("urus borang (F-15, S-15/S-16)", () => {
  it("cipta borang baharu: kod unik, format {N} wajib, skema asas dikunci, kekal DRAF dan tersembunyi", async () => {
    const b = await base();
    const mk = (body: any) => b.h.json<any>("POST", "/api/forms", { cookie: b.admin, body });
    expect((await mk({ code: "9.01", name: "x", refFormat: "TANPA-NOMBOR" })).status).toBe(400);
    expect((await mk({ code: "2.01", name: "x", refFormat: "A/{N}" })).status).toBe(409);
    expect((await mk({ code: "bad code!", name: "x", refFormat: "A/{N}" })).status).toBe(400);
    const r = await mk({ code: "9.01", name: "Bantuan Ujian", refFormat: "MCMS/9.01/{YYYY}/{N}", applicantType: "ORGANISASI", startNo: 50 });
    expect(r.status).toBe(200);
    expect(r.body.slug).toBe("bantuan-ujian");
    expect((await b.h.json("GET", `/api/public/forms/${r.body.slug}`)).status).toBe(404);
    const d = await b.h.json<any>("GET", `/api/forms/${r.body.id}`, { cookie: b.admin });
    expect(d.body.form.nextNo).toBe(50);
    expect(d.body.schema.peta.noDaftar).toBe("noDaftar");
    expect(d.body.version).toBe(1);
  });

  it("hanya ADMIN/SUPERADMIN; role lain 403; tanpa sesi 401", async () => {
    const b = await base();
    expect((await b.h.json("GET", "/api/forms", { cookie: b.mes })).status).toBe(403);
    expect((await b.h.json("GET", "/api/forms", { cookie: b.kew })).status).toBe(403);
    expect((await b.h.json("GET", "/api/forms")).status).toBe(401);
    expect((await b.h.json("GET", "/api/forms", { cookie: b.admin })).status).toBe(200);
  });

  it("salin borang, buka, tutup; tarikh tutup sebelum buka ditolak; nombor tak boleh dikurangkan selepas ada permohonan", async () => {
    const b = await base();
    const id = (await b.h.json<any>("POST", "/api/forms", { cookie: b.admin, body: { code: "9.02", name: "Salinan", refFormat: "S/{N}", copyFrom: "frm-2.13" } })).body.id;
    const put = (body: any, fid = id) => b.h.json<any>("PUT", `/api/forms/${fid}`, { cookie: b.admin, body });
    expect((await put({ status: "BUKA" })).status).toBe(200);
    expect((await b.h.json<any>("GET", "/api/public/forms", {})).body.forms.map((f: any) => f.code)).toContain("9.02");
    expect((await put({ openAt: "2026-12-10T00:00:00Z", closeAt: "2026-12-01T00:00:00Z" })).status).toBe(400);
    expect((await put({ status: "TUTUP" })).status).toBe(200);
    expect((await b.h.json<any>("GET", "/api/public/forms")).body.forms.map((f: any) => f.code)).not.toContain("9.02");
    expect((await put({ theme: "neon" })).status).toBe(400);
    expect((await put({ theme: "klasik", refFormat: "TIADA" })).status).toBe(400);
    await submitFull(b.h, "2.01", "a@x.my");
    expect((await put({ nextNo: 1 }, "frm-2.01")).status).toBe(400);
    expect((await put({ nextNo: 40 }, "frm-2.01")).status).toBe(200);
    const nxt = await submitFull(b.h, "2.01", "b@x.my");
    expect(nxt.res.body.ref).toMatch(/\/0040$/);
  });

  it("semua borang seed lulus lint apabila disimpan semula (pembina boleh ubah borang sedia ada)", async () => {
    const b = await base();
    for (const code of ["2.01", "2.02", "2.03", "2.04", "2.13", "2.20", "2.26"]) {
      const { schema } = await schemaOf(b.h, code);
      const r = await b.h.json<any>("PUT", `/api/forms/frm-${code}/schema`, { cookie: b.admin, body: { schema } });
      expect(r.status, `${code}: ${JSON.stringify(r.body)}`).toBe(200);
    }
  });

  it("versi baharu: permohonan lama kekal ikut versi asal; borang baharu guna versi terkini", async () => {
    const b = await base();
    const old = await submitFull(b.h, "2.01", "a@x.my");
    const { schema } = await schemaOf(b.h, "2.01");
    const next = structuredClone(schema);
    next.seksyen[0]!.medan.push({ k: "medanBaharu", l: "Medan baharu", t: "text" });
    const r = await b.h.json<any>("PUT", "/api/forms/frm-2.01/schema", { cookie: b.admin, body: { schema: next, baseVersion: 1 } });
    expect(r.body.version).toBe(2);
    const apps = (await b.h.env.DB.prepare("SELECT form_version_id FROM applications").all()).results as any[];
    expect(apps[0].form_version_id).toBe("fv-2.01-1");
    const fresh = await submitFull(b.h, "2.01", "c@x.my", { medanBaharu: "ada" });
    expect(fresh.res.status).toBe(200);
    const row: any = await b.h.env.DB.prepare("SELECT form_version_id FROM applications WHERE ref_no = ?").bind(fresh.res.body.ref).first();
    expect(row.form_version_id).not.toBe("fv-2.01-1");
    expect(old.res.status).toBe(200);
    // baseVersion lapuk
    expect((await b.h.json("PUT", "/api/forms/frm-2.01/schema", { cookie: b.admin, body: { schema: next, baseVersion: 1 } })).status).toBe(409);
  });

  it("lint menolak: soalan jadual/jika/skim baharu, kunci berulang, peta rosak, pilihan kosong, jenis tak dibenarkan", async () => {
    const b = await base();
    const { schema } = await schemaOf(b.h, "2.13");
    const put = async (mut: (s: any) => void) => {
      const s = structuredClone(schema);
      mut(s);
      return b.h.json<any>("PUT", "/api/forms/frm-2.13/schema", { cookie: b.admin, body: { schema: s } });
    };
    expect((await put((s) => s.seksyen[0].medan.push({ k: "jb", l: "J", t: "jadual", kolum: [{ k: "a", l: "A", t: "text" }] }))).status).toBe(400);
    expect((await put((s) => s.seksyen[0].medan.push({ k: "jk", l: "J", t: "text", jika: { k: s.peta.nama, v: ["X"] } }))).status).toBe(400);
    expect((await put((s) => s.seksyen[0].medan.push({ ...s.seksyen[0].medan[0] }))).status).toBe(400);
    expect((await put((s) => { s.peta.nama = "tiada"; })).status).toBe(400);
    expect((await put((s) => s.seksyen[0].medan.push({ k: "pl", l: "P", t: "pilih", pilihan: [] }))).status).toBe(400);
    expect((await put((s) => s.seksyen[0].medan.push({ k: "bad key", l: "P", t: "text" }))).status).toBe(400);
    expect((await put((s) => s.seksyen[0].medan.push({ k: "ok1", l: "OK", t: "text" }))).status).toBe(200);
  });

  it("tidak boleh dibuka jika definisi rosak", async () => {
    const b = await base();
    await b.h.env.DB.prepare("UPDATE form_versions SET schema_json = '{\"tajuk\":\"\",\"seksyen\":[]}' WHERE id = 'fv-2.02-1'").run();
    const r = await b.h.json<any>("PUT", "/api/forms/frm-2.02", { cookie: b.admin, body: { status: "BUKA" } });
    expect(r.status).toBe(400);
  });
});

describe("dashboard, export, audit, backup (F-16, F-17, F-20)", () => {
  it("dashboard selaras dengan senarai dan eksport; dihad mengikut role", async () => {
    const b = await base();
    for (let i = 0; i < 4; i++) await submitFull(b.h, "2.01", `u${i}@x.my`);
    const id = ((await b.h.env.DB.prepare("SELECT id FROM applications LIMIT 1").first()) as any).id;
    await b.h.json("POST", `/api/applications/${id}/actions/HANTAR_MESYUARAT`, { cookie: b.admin, body: {} });
    const dash = (await b.h.json<any>("GET", "/api/dashboard", { cookie: b.admin })).body;
    const list = (await b.h.json<any>("GET", "/api/applications", { cookie: b.admin })).body;
    const exp = (await b.h.json<any>("GET", "/api/export", { cookie: b.admin })).body;
    expect(dash.total).toBe(4);
    expect(list.total).toBe(dash.total);
    expect(exp.count).toBe(dash.total);
    expect(dash.byStatus.find((s: any) => s.status === "BARU").n).toBe(3);
    expect(dash.byStatus.find((s: any) => s.status === "MESYUARAT").n).toBe(1);
    expect(dash.byStatus.reduce((s: number, r: any) => s + r.n, 0)).toBe(dash.total);
    expect(dash.byForm[0].n).toBe(4);
    const mes = (await b.h.json<any>("GET", "/api/dashboard", { cookie: b.mes })).body;
    expect(mes.total).toBe(1);
    expect(mes.warnings).toEqual([]);
    expect(dash.warnings.map((w: any) => w.kind)).toEqual(expect.arrayContaining(["TETAPAN", "BORANG13"]));
    expect((await b.h.json("GET", "/api/export", { cookie: b.mes })).status).toBe(403);
    expect((await b.h.json<any>("GET", "/api/export", { cookie: b.kew })).body.count).toBe(0);
  });

  it("dashboard: wang diluluskan vs disalurkan dan kes tertunggak", async () => {
    const b = await base();
    const a1 = await submitFull(b.h, "2.01", "a@x.my");
    const a2 = await submitFull(b.h, "2.01", "b@x.my");
    const ids = ((await b.h.env.DB.prepare("SELECT id FROM applications ORDER BY ref_no").all()).results as any[]).map((r) => r.id);
    const ins = (id: string, cash: number) => b.h.env.DB.prepare("INSERT INTO donations (application_id, form_of_aid, cash_sen, purpose, updated_at) VALUES (?, 'WANG', ?, 'x', ?)").bind(id, cash, new Date().toISOString()).run();
    await ins(ids[0], 100000); await ins(ids[1], 50000);
    await b.h.env.DB.prepare("UPDATE applications SET status = 'TUNGGU_BAYARAN'").run();
    await b.h.env.DB.prepare("INSERT INTO payments (application_id, no_financial_impact, approved_sen, paid_date, updated_at) VALUES (?, 0, 100000, '2026-12-01', ?)").bind(ids[0], new Date().toISOString()).run();
    await b.h.env.DB.prepare("UPDATE applications SET status = 'TUNGGU_BAYARAN', updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(ids[1]).run();
    const d = (await b.h.json<any>("GET", "/api/dashboard", { cookie: b.admin })).body;
    expect(d.money).toEqual({ approvedSen: 150000, disbursedSen: 100000 });
    expect(d.overdue.total).toBe(1);
    expect(d.overdue.rows[0].id).toBe(ids[1]);
    void a1; void a2;
  });

  it("eksport: IC dimask, formula dineutralkan, lajur jawapan hanya untuk satu borang dan role yang dibenarkan, diaudit", async () => {
    const b = await base();
    const { schema } = await schemaOf(b.h, "2.01");
    await submitFull(b.h, "2.01", "a@x.my", { [schema.peta.nama]: "=1+1", [schema.peta.ic!]: "800101-01-5555", alasan: "@SUM(A1)" });
    const e = (await b.h.json<any>("GET", "/api/export?form=2.01&answers=1", { cookie: b.admin })).body;
    const r = e.rows[0];
    expect(r.Nama).toBe("'=1+1");
    expect(r["IC (mask)"]).toBe("******-**-5555");
    expect(JSON.stringify(e)).not.toContain("800101-01-5555");
    expect(r["Nama Penuh (seperti MyKad)"]).toBe("'=1+1");
    expect(r["Nyatakan alasan permohonan"]).toBe("'@SUM(A1)");
    expect(Object.keys((await b.h.json<any>("GET", "/api/export", { cookie: b.admin })).body.rows[0])).not.toContain("Nyatakan alasan permohonan");
    expect((await b.h.env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'EXPORT'").first() as any).n).toBe(2);
    // R-05 tidak pernah dapat jawapan walaupun diminta
    await b.h.env.DB.prepare("UPDATE applications SET status = 'TUNGGU_KEWANGAN'").run();
    const k = (await b.h.json<any>("GET", "/api/export?form=2.01&answers=1", { cookie: b.kew })).body;
    expect(k.count).toBe(1);
    expect(Object.keys(k.rows[0])).not.toContain("Nyatakan alasan permohonan");
    expect(k.rows[0].Skim).toBeUndefined();
  });

  it("audit log: hanya SUPERADMIN; boleh tapis; merekod tindakan sensitif", async () => {
    const b = await base();
    const a = await submitFull(b.h, "2.01", "a@x.my");
    const id = ((await b.h.env.DB.prepare("SELECT id FROM applications").first()) as any).id;
    await b.h.json("GET", `/api/applications/${id}/ic`, { cookie: b.admin });
    expect((await b.h.json("GET", "/api/audit", { cookie: b.admin })).status).toBe(403);
    const all = (await b.h.json<any>("GET", "/api/audit", { cookie: b.sup })).body;
    expect(all.rows.map((r: any) => r.action)).toEqual(expect.arrayContaining(["SUBMIT", "REVEAL_IC"]));
    const f = (await b.h.json<any>("GET", "/api/audit?action=REVEAL_IC", { cookie: b.sup })).body;
    expect(f.total).toBe(1);
    expect(f.rows[0].actor).toBe("admin@mcm.test");
    expect(f.rows[0].ref).toBe(a.res.body.ref);
    expect(JSON.stringify(all)).not.toMatch(/\d{6}-?\d{2}-?\d{4}/);
  });

  it("backup: hanya SUPERADMIN; medan sulit kekal disulitkan; tiada token Google/sesi/OTP", async () => {
    const b = await base();
    await submitFull(b.h, "2.01", "a@x.my");
    expect((await b.h.json("GET", "/api/backup", { cookie: b.admin })).status).toBe(403);
    const r = await b.h.call("GET", "/api/backup", { cookie: b.sup });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("mcm-backup-");
    const j: any = JSON.parse(await r.text());
    expect(j.tables.applications).toHaveLength(1);
    expect(j.tables.applications[0].ic_enc).toMatch(/^v1\./);
    expect(j.tables.applications[0].answers_enc).toMatch(/^v1\./);
    expect(Object.keys(j.tables)).not.toContain("google_connection");
    expect(Object.keys(j.tables)).not.toContain("sessions");
    expect(Object.keys(j.tables)).not.toContain("otp_codes");
    expect(JSON.stringify(j)).not.toContain("mock-refresh");
    expect(j.tables.forms.length).toBe(7);
  });
});

void SIG; void startDraft; void uploadDoc; void fillAnswers; void applicableDocs;
