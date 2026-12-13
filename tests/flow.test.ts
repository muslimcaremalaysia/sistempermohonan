import { describe, expect, it } from "vitest";
import { TRANSITIONS, STATUSES } from "../src/shared/status";
import { makeHarness, type Harness } from "./helpers/app";
import { PDF, SIG, connectDrive, openForm, submitFull } from "./helpers/apply";

const hdr = (token: string) => ({ "X-Draft-Token": token });

async function world() {
  const h = makeHarness();
  await connectDrive(h);
  await openForm(h, "2.01");
  await h.env.DB.prepare("UPDATE settings SET value = 'admin@mcm.test' WHERE key = 'email_notifikasi_admin'").run();
  await h.env.DB.prepare("UPDATE settings SET value = 'kew@mcm.test' WHERE key = 'email_kewangan'").run();
  const c = {
    super: await h.login("super@mcm.test", ["SUPERADMIN"]),
    admin: await h.login("admin@mcm.test", ["ADMIN"]),
    mes: await h.login("mes@mcm.test", ["MESYUARAT"]),
    peng: await h.login("peng@mcm.test", ["PENGARAH"]),
    kew: await h.login("kew@mcm.test", ["KEWANGAN"]),
  };
  const officers = (await h.env.DB.prepare("SELECT id, can_sign_letter s, can_verify_kew v, can_approve_kew a FROM officers").all()).results as any[];
  const off = { sign: officers.find((o) => o.s).id, verify: officers.find((o) => o.v).id, approve: officers.find((o) => o.a).id };
  const apply = async (email = "pemohon@x.my") => {
    const r = await submitFull(h, "2.01", email);
    expect(r.res.status).toBe(200);
    const row: any = await h.env.DB.prepare("SELECT id, row_version FROM applications WHERE ref_no = ?").bind(r.res.body.ref).first();
    return { id: row.id as string, ref: r.res.body.ref as string, email };
  };
  const act = (cookie: string, id: string, action: string, body: any = {}) => h.json<any>("POST", `/api/applications/${id}/actions/${action}`, { cookie, body });
  const detail = (cookie: string, id: string) => h.json<any>("GET", `/api/applications/${id}`, { cookie });
  const status = async (id: string) => ((await h.env.DB.prepare("SELECT status FROM applications WHERE id = ?").bind(id).first()) as any).status as string;
  const donation = { formOfAid: "WANG_BARANGAN", cash: "500.00", items: [{ name: "Kerusi roda", qty: 2, unit: "150.50" }], purpose: "Bantuan perubatan" };
  const approve = (id: string, extra: any = {}) => act(c.mes, id, "LULUS", { method: "MESYUARAT", meetingDate: "2026-12-01", donation, ...extra });
  const letter = async (id: string, kind: "SURAT_LULUS" | "SURAT_TIDAK_LULUS") => {
    const up = await h.json<any>("PUT", `/api/applications/${id}/files?kind=SURAT&name=surat.pdf`, { cookie: c.peng, raw: PDF, headers: { "Content-Type": "application/pdf" } });
    expect(up.status).toBe(200);
    return act(c.peng, id, kind, { officerId: off.sign, fileId: up.body.id });
  };
  const tokenFromMail = () => {
    const m = [...h.google.sent].reverse().find((x) => /Maklum balas/.test(x.subject))!;
    return /\/sah\/#([A-Za-z0-9_-]+)/.exec(m.text)![1]!;
  };
  const toTungguPengesahan = async (email?: string) => {
    const a = await apply(email);
    expect((await act(c.admin, a.id, "HANTAR_MESYUARAT")).status).toBe(200);
    expect((await approve(a.id)).status).toBe(200);
    expect((await letter(a.id, "SURAT_LULUS")).status).toBe(200);
    return { ...a, token: tokenFromMail() };
  };
  const confirm = (token: string, o: any = {}) => h.json<any>("POST", "/api/confirm/submit", { body: { token, agreed: true, name: "Pemohon Satu", bankName: "Maybank", accountName: "Pemohon Satu", accountNo: "1234567890", deliveryAddress: "No 1 Jalan Satu", signature: SIG, ...o } });
  return { h, c, off, apply, act, detail, status, approve, letter, tokenFromMail, toTungguPengesahan, confirm, donation };
}

describe("laluan penuh BARU -> SELESAI (F-09 hingga F-14)", () => {
  it("lulus, pengesahan, KEW-04, bayaran, laporan, selesai", async () => {
    const w = await world();
    const { h, c } = w;
    const a = await w.apply();
    expect((await w.act(c.admin, a.id, "HANTAR_MESYUARAT")).status).toBe(200);
    expect(await w.status(a.id)).toBe("MESYUARAT");
    expect((await w.approve(a.id)).status).toBe(200);
    expect(await w.status(a.id)).toBe("TUNGGU_PENGARAH");
    expect((await w.letter(a.id, "SURAT_LULUS")).status).toBe(200);
    expect(await w.status(a.id)).toBe("TUNGGU_PENGESAHAN");

    const mail = [...h.google.sent].reverse().find((x) => /Maklum balas/.test(x.subject))!;
    expect(mail.to).toEqual([a.email]);
    expect(mail.attachments?.length).toBe(1);
    const token = w.tokenFromMail();

    const look = await h.json<any>("POST", "/api/confirm/lookup", { body: { token } });
    expect(look.status).toBe(200);
    expect(look.body).toMatchObject({ formOfAid: "WANG_BARANGAN", cashSen: 50000, itemsValueSen: 30100, needBank: true });
    const done = await w.confirm(token);
    expect(done.status).toBe(200);
    expect(await w.status(a.id)).toBe("TUNGGU_KEWANGAN");
    expect((await w.confirm(token)).status).toBe(400); // pautan sekali guna
    expect((await h.json("PUT", "/api/confirm/pdf", { raw: PDF, headers: { "X-Upload-Token": done.body.uploadToken, "Content-Type": "application/pdf" } })).status).toBe(200);
    expect(h.google.sent.some((m) => m.to.includes("kew@mcm.test") && /Pengesahan penerimaan/.test(m.subject))).toBe(true);

    // Kewangan: KEW-04
    const kewFile = await h.json<any>("PUT", `/api/applications/${a.id}/files?kind=KEW04&name=kew04.pdf`, { cookie: c.kew, raw: PDF, headers: { "Content-Type": "application/pdf" } });
    expect(kewFile.status).toBe(200);
    const k = await w.act(c.kew, a.id, "KEW04", { verifiedBy: w.off.verify, verifiedDate: "2026-12-02", approvedBy: w.off.approve, approvedDate: "2026-12-03", fileId: kewFile.body.id });
    expect(k.status).toBe(200);
    expect(await w.status(a.id)).toBe("TUNGGU_BAYARAN");
    const pay: any = await h.env.DB.prepare("SELECT approved_sen, account_no_enc FROM payments WHERE application_id = ?").bind(a.id).first();
    expect(pay.approved_sen).toBe(80100);
    expect(pay.account_no_enc).toMatch(/^v1\./);

    // 2.01 memerlukan laporan: BAYARAN_SELESAI ditolak, BAYARAN_LAPORAN diterima
    expect((await w.act(c.kew, a.id, "BAYARAN_SELESAI", { paidDate: "2026-12-04", transactionRef: "TX1", deliveredDate: "2026-12-04" })).status).toBe(400);
    expect((await w.act(c.kew, a.id, "BAYARAN_LAPORAN", { paidDate: "2026-12-04", transactionRef: "" , deliveredDate: "2026-12-04" })).status).toBe(400);
    expect((await w.act(c.kew, a.id, "BAYARAN_LAPORAN", { paidDate: "2026-12-04", transactionRef: "TX1", deliveredDate: "2026-12-04" })).status).toBe(200);
    const rep: any = await h.env.DB.prepare("SELECT due_date FROM reports WHERE application_id = ?").bind(a.id).first();
    expect(rep.due_date).toBe("2026-12-18");
    expect(h.google.sent.some((m) => m.to.includes(a.email) && /Bantuan disalurkan/.test(m.subject))).toBe(true);
    expect((await w.act(c.admin, a.id, "LAPORAN_DITERIMA", { note: "Diterima" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("SELESAI");

    const hist = (await w.detail(c.admin, a.id)).body.history.filter((x: any) => x.action === "STATUS").map((x: any) => x.detail.to);
    expect(hist).toEqual(["MESYUARAT", "TUNGGU_PENGARAH", "TUNGGU_PENGESAHAN", "TUNGGU_KEWANGAN", "TUNGGU_BAYARAN", "TUNGGU_LAPORAN", "SELESAI"]);
  });

  it("cabang: tidak lulus -> surat tidak lulus -> DITOLAK tanpa pautan pengesahan", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    expect((await w.act(w.c.mes, a.id, "TIDAK_LULUS", { method: "EDARAN", meetingDate: "2026-12-01" })).status).toBe(400); // catatan wajib
    expect((await w.act(w.c.mes, a.id, "TIDAK_LULUS", { method: "EDARAN", meetingDate: "2026-12-01", note: "Tidak layak" })).status).toBe(200);
    expect((await w.letter(a.id, "SURAT_LULUS")).status).toBe(400); // jenis surat tak sepadan
    expect((await w.letter(a.id, "SURAT_TIDAK_LULUS")).status).toBe(200);
    expect(await w.status(a.id)).toBe("DITOLAK");
    const m = [...w.h.google.sent].reverse().find((x) => /Maklum balas/.test(x.subject))!;
    expect(m.text).not.toContain("/sah/#");
    expect((await w.h.env.DB.prepare("SELECT COUNT(*) n FROM confirm_tokens").first() as any).n).toBe(0);
  });

  it("cabang: minta dokumen -> semakan semula -> lengkap; mesyuarat minta semakan semula", async () => {
    const w = await world();
    const a = await w.apply();
    expect((await w.act(w.c.admin, a.id, "MINTA_DOKUMEN", {})).status).toBe(400);
    expect((await w.act(w.c.admin, a.id, "MINTA_DOKUMEN", { note: "Sila hantar slip gaji", sendEmail: true })).status).toBe(200);
    expect(w.h.google.sent.some((m) => m.to.includes(a.email) && /Dokumen diperlukan/.test(m.subject))).toBe(true);
    expect((await w.detail(w.c.admin, a.id)).body.app.latestNote).toBe("Sila hantar slip gaji");
    expect((await w.act(w.c.admin, a.id, "LENGKAP")).status).toBe(200);
    expect((await w.act(w.c.mes, a.id, "SEMAKAN_SEMULA", { note: "Pendapatan tidak jelas" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("SEMAKAN_SEMULA");
  });

  it("cabang: pemohon tidak setuju -> TIDAK_SETUJU (sebab wajib)", async () => {
    const w = await world();
    const a = await w.toTungguPengesahan();
    expect((await w.confirm(a.token, { agreed: false })).status).toBe(400);
    expect((await w.h.env.DB.prepare("SELECT used_at FROM confirm_tokens").first() as any).used_at).toBeNull();
    expect((await w.confirm(a.token, { agreed: false, reason: "Sudah dapat bantuan lain" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("TIDAK_SETUJU");
  });

  it("cabang: pengarah pulangkan ke mesyuarat; kewangan pulangkan ke mesyuarat (sebab wajib)", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    await w.approve(a.id);
    expect((await w.act(w.c.peng, a.id, "PULANG_PENGARAH", {})).status).toBe(400);
    expect((await w.act(w.c.peng, a.id, "PULANG_PENGARAH", { note: "Jumlah perlu disemak" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("MESYUARAT");
    await w.approve(a.id);
    await w.letter(a.id, "SURAT_LULUS");
    await w.confirm(w.tokenFromMail());
    expect((await w.act(w.c.kew, a.id, "PULANG_KEWANGAN", { note: "Akaun salah" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("MESYUARAT");
  });
});

describe("mesin status (AFD seksyen 4)", () => {
  it("setiap pasangan (status, tindakan) yang tidak sah ditolak 409/400 dan status tidak berubah", async () => {
    const w = await world();
    const a = await w.apply();
    const actions = [...new Set(TRANSITIONS.map((t) => t.action))];
    for (const s of STATUSES) {
      for (const act of actions) {
        const valid = TRANSITIONS.some((t) => t.action === act && t.from === s && t.roles[0] !== "SISTEM");
        if (valid) continue;
        await w.h.env.DB.prepare("UPDATE applications SET status = ? WHERE id = ?").bind(s, a.id).run();
        const r = await w.act(w.c.super, a.id, act, { note: "ujian", method: "MESYUARAT", meetingDate: "2026-12-01" });
        expect([400, 409], `${s} + ${act}`).toContain(r.status);
        expect(await w.status(a.id), `${s} + ${act}`).toBe(s);
      }
    }
  });

  it("role salah ditolak 403 untuk setiap tindakan", async () => {
    const w = await world();
    const a = await w.apply();
    await w.h.env.DB.prepare("UPDATE applications SET status = 'BARU' WHERE id = ?").bind(a.id).run();
    expect((await w.act(w.c.mes, a.id, "HANTAR_MESYUARAT")).status).toBe(403);
    expect((await w.act(w.c.kew, a.id, "HANTAR_MESYUARAT")).status).toBe(403);
    expect((await w.act(w.c.peng, a.id, "HANTAR_MESYUARAT")).status).toBe(403);
    await w.h.env.DB.prepare("UPDATE applications SET status = 'MESYUARAT' WHERE id = ?").bind(a.id).run();
    expect((await w.act(w.c.admin, a.id, "LULUS", { method: "MESYUARAT", meetingDate: "2026-12-01", donation: w.donation })).status).toBe(403);
  });

  it("dua tindakan serentak: satu berjaya, satu 409 (kunci optimistik)", async () => {
    const w = await world();
    const a = await w.apply();
    const [r1, r2] = await Promise.all([w.act(w.c.admin, a.id, "HANTAR_MESYUARAT", { rowVersion: 1 }), w.act(w.c.admin, a.id, "MINTA_DOKUMEN", { note: "x yz", rowVersion: 1 })]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
  });

  it("rowVersion lapuk ditolak 409 dengan mesej Muat semula", async () => {
    const w = await world();
    const a = await w.apply();
    const r = await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT", { rowVersion: 99 });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("Muat semula");
  });

  it("override: hanya SUPERADMIN, sebab wajib, direkod; kemudian kes ikut skop", async () => {
    const w = await world();
    const a = await w.apply();
    const call = (cookie: string, body: any) => w.h.json<any>("POST", `/api/applications/${a.id}/override`, { cookie, body });
    expect((await call(w.c.admin, { status: "SELESAI", note: "sebab panjang" })).status).toBe(403);
    expect((await call(w.c.super, { status: "SELESAI" })).status).toBe(400);
    expect((await call(w.c.super, { status: "TIDAK_WUJUD", note: "sebab panjang" })).status).toBe(400);
    expect((await call(w.c.super, { status: "TUNGGU_BAYARAN", note: "Pembetulan data lama" })).status).toBe(200);
    expect(await w.status(a.id)).toBe("TUNGGU_BAYARAN");
    expect((await w.detail(w.c.kew, a.id)).status).toBe(200); // kini dalam skop kewangan
  });
});

describe("skop role dan data sensitif (BSD seksyen 4, R-01 hingga R-05)", () => {
  it("senarai dan butiran ikut skop; kewangan tak nampak BARU; mesyuarat tak nampak BARU", async () => {
    const w = await world();
    const a = await w.apply();
    expect((await w.h.json<any>("GET", "/api/applications", { cookie: w.c.admin })).body.total).toBe(1);
    expect((await w.h.json<any>("GET", "/api/applications", { cookie: w.c.mes })).body.total).toBe(0);
    expect((await w.h.json<any>("GET", "/api/applications", { cookie: w.c.kew })).body.total).toBe(0);
    expect((await w.detail(w.c.mes, a.id)).status).toBe(403);
    expect((await w.detail(w.c.kew, a.id)).status).toBe(403);
    expect((await w.detail(w.c.peng, a.id)).status).toBe(403);
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    expect((await w.h.json<any>("GET", "/api/applications", { cookie: w.c.mes })).body.total).toBe(1);
    expect((await w.detail(w.c.mes, a.id)).status).toBe(200);
    expect((await w.detail(w.c.kew, a.id)).status).toBe(403);
  });

  it("tanpa sesi 401 pada semua laluan staff; id tidak wujud 404", async () => {
    const w = await world();
    for (const p of ["/api/applications", "/api/applications/x", "/api/files/x", "/api/pics"]) expect((await w.h.json("GET", p)).status).toBe(401);
    expect((await w.h.json("GET", "/api/applications/tiada", { cookie: w.c.admin })).status).toBe(404);
  });

  it("IC dimask dalam butiran; IC penuh hanya R-01/R-02/R-05 dan diaudit; R-03/R-04 tak boleh", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    const d = await w.detail(w.c.admin, a.id);
    expect(d.body.app.icMasked).toMatch(/^\*{6}-\*\*-\d{4}$/);
    expect(JSON.stringify(d.body)).not.toMatch(/\b\d{6}-?\d{2}-?\d{4}\b/);
    const full = await w.h.json<any>("GET", `/api/applications/${a.id}/ic`, { cookie: w.c.admin });
    expect(full.status).toBe(200);
    expect(full.body.ic).toMatch(/^\d{12}$/);
    expect((await w.h.env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'REVEAL_IC'").first() as any).n).toBe(1);
    expect((await w.h.json("GET", `/api/applications/${a.id}/ic`, { cookie: w.c.mes })).status).toBe(403);
    // R-03 nampak jawapan tetapi IC (pemohon dan pasangan) kekal dimask
    const dm = await w.detail(w.c.mes, a.id);
    expect(dm.body.answers.icPemohon).toMatch(/^\*{6}-\*\*-\d{4}$/);
    expect(dm.body.answers.psgIC).toMatch(/^\*{6}-\*\*-\d{4}$/);
    expect(JSON.stringify(dm.body)).not.toContain(full.body.ic.slice(0, 6));
    expect(Object.keys(full.body.others)).toContain("psgIC");
  });

  it("bank: R-02 dan R-03 tak boleh; R-05 boleh dan diaudit; akaun pembekal hanya 4 digit akhir untuk bukan bank", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    await w.approve(a.id, { donation: { formOfAid: "BAYARAN_PEMBEKAL", cash: "1000", purpose: "Bil hospital", supplierName: "Hospital A", supplierBank: "CIMB", supplierAccount: "7000123456", supplierInvoice: "INV1" } });
    await w.letter(a.id, "SURAT_LULUS");
    // butiran sumbangan: R-03 nampak 4 digit sahaja
    const dm = await w.detail(w.c.mes, a.id);
    expect(dm.body.donation.supplierAccount).toBeNull();
    expect(dm.body.donation.supplierAccountLast4).toBe("3456");
    expect(JSON.stringify(dm.body)).not.toContain("7000123456");
    await w.confirm(w.tokenFromMail(), { bankName: undefined });
    expect((await w.h.json("GET", `/api/applications/${a.id}/bank`, { cookie: w.c.admin })).status).toBe(403);
    expect((await w.h.json("GET", `/api/applications/${a.id}/bank`, { cookie: w.c.mes })).status).toBe(403);
    const kb = await w.h.json<any>("GET", `/api/applications/${a.id}/bank`, { cookie: w.c.kew });
    expect(kb.status).toBe(200);
    expect((await w.h.env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'REVEAL_BANK'").first() as any).n).toBe(1);
    const dk = await w.detail(w.c.kew, a.id);
    expect(dk.body.answers).toBeNull(); // R-05 tiada jawapan borang
    expect(dk.body.schema).toBeNull();
    expect(dk.body.donation.supplierAccount).toBe("7000123456");
  });

  it("muat turun fail ikut jenis role; direkod; kandungan sepadan", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    const files = (await w.detail(w.c.admin, a.id)).body.files;
    expect(files.length).toBeGreaterThan(0);
    const r = await w.h.call("GET", `/api/files/${files[0].id}`, { cookie: w.c.admin });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("attachment");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PDF);
    expect((await w.h.env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'FILE_DOWNLOAD'").first() as any).n).toBe(1);
    expect((await w.h.json("GET", `/api/files/${files[0].id}`, { cookie: w.c.kew })).status).toBe(403);
    expect((await w.h.json("GET", `/api/files/${files[0].id}`)).status).toBe(401);
  });

  it("muat naik staff mengikut role: kewangan tak boleh SURAT; pengarah tak boleh KEW04; PDF palsu ditolak", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    await w.approve(a.id);
    const up = (cookie: string, kind: string, raw: Uint8Array = PDF) => w.h.json("PUT", `/api/applications/${a.id}/files?kind=${kind}&name=x.pdf`, { cookie, raw, headers: { "Content-Type": "application/pdf" } });
    expect((await up(w.c.kew, "SURAT")).status).toBe(403);
    expect((await up(w.c.peng, "KEW04")).status).toBe(403);
    expect((await up(w.c.peng, "SURAT", new TextEncoder().encode("<html>"))).status).toBe(400);
    expect((await up(w.c.peng, "SURAT")).status).toBe(200);
  });

  it("carian: ikut IC, e-mel, nama, rujukan; amaran pemohon berulang", async () => {
    const w = await world();
    const a = await w.apply("a@x.my");
    const ic = (await w.h.json<any>("GET", `/api/applications/${a.id}/ic`, { cookie: w.c.admin })).body.ic;
    const q = async (term: string) => (await w.h.json<any>("GET", `/api/applications?q=${encodeURIComponent(term)}`, { cookie: w.c.admin })).body.total;
    expect(await q(ic)).toBe(1);
    expect(await q(`${ic.slice(0, 6)}-${ic.slice(6, 8)}-${ic.slice(8)}`)).toBe(1);
    expect(await q("a@x.my")).toBe(1);
    expect(await q("tiada@x.my")).toBe(0);
    expect(await q("UJI UJIAN")).toBeGreaterThanOrEqual(1);
    expect(await q(a.ref)).toBe(1);
    expect(await q("%")).toBe(0);
    // permohonan kedua dengan IC sama dalam 6 bulan => lencana berulang
    const { schema } = await (await import("./helpers/apply")).schemaOf(w.h, "2.01");
    const b = await submitFull(w.h, "2.01", "b@x.my", { [schema.peta.ic!]: ic });
    expect(b.res.status).toBe(200);
    const list = (await w.h.json<any>("GET", "/api/applications", { cookie: w.c.admin })).body.rows;
    expect(list.every((r: any) => r.repeat)).toBe(true);
    const det = await w.detail(w.c.admin, a.id);
    expect(det.body.repeat.map((r: any) => r.ref)).toContain(b.res.body.ref);
  });

  it("tapisan status dan halaman 25 baris", async () => {
    const w = await world();
    for (let i = 0; i < 27; i++) await w.apply(`u${i}@x.my`);
    const p1 = (await w.h.json<any>("GET", "/api/applications?status=BARU", { cookie: w.c.admin })).body;
    expect(p1.total).toBe(27);
    expect(p1.rows).toHaveLength(25);
    const p2 = (await w.h.json<any>("GET", "/api/applications?status=BARU&page=2", { cookie: w.c.admin })).body;
    expect(p2.rows).toHaveLength(2);
    expect((await w.h.json<any>("GET", "/api/applications?status=SELESAI", { cookie: w.c.admin })).body.total).toBe(0);
  }, 30000);

  it("sumbangan: validasi butiran (wang, barangan, pembekal)", async () => {
    const w = await world();
    const a = await w.apply();
    await w.act(w.c.admin, a.id, "HANTAR_MESYUARAT");
    const bad = async (donation: any) => (await w.approve(a.id, { donation })).status;
    expect(await bad({ formOfAid: "WANG", cash: "0", purpose: "x" })).toBe(400);
    expect(await bad({ formOfAid: "WANG", cash: "100" })).toBe(400); // tujuan wajib
    expect(await bad({ formOfAid: "BARANGAN", items: [], purpose: "x" })).toBe(400);
    expect(await bad({ formOfAid: "BARANGAN", items: [{ name: "A", qty: 0, unit: "1" }], purpose: "x" })).toBe(400);
    expect(await bad({ formOfAid: "BAYARAN_PEMBEKAL", cash: "10", purpose: "x", supplierName: "A" })).toBe(400);
    expect(await bad({ formOfAid: "LAIN", cash: "10", purpose: "x" })).toBe(400);
    expect(await bad({ formOfAid: "WANG", cash: "-5", purpose: "x" })).toBe(400);
    expect(await w.status(a.id)).toBe("MESYUARAT");
    expect((await w.approve(a.id, { donation: { formOfAid: "BARANGAN", items: [{ name: "Beras", qty: 3, unit: "20" }], purpose: "Makanan" } })).status).toBe(200);
    expect(((await w.h.env.DB.prepare("SELECT items_value_sen v FROM donations WHERE application_id = ?").bind(a.id).first()) as any).v).toBe(6000);
  });

  it("pautan pengesahan: tamat tempoh, dibatalkan (surat baharu), token palsu", async () => {
    const w = await world();
    const a = await w.toTungguPengesahan();
    expect((await w.h.json("POST", "/api/confirm/lookup", { body: { token: "palsu-palsu-palsu-palsu-palsu" } })).status).toBe(400);
    await w.h.env.DB.prepare("UPDATE confirm_tokens SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    expect((await w.h.json("POST", "/api/confirm/lookup", { body: { token: a.token } })).status).toBe(400);
    expect((await w.confirm(a.token)).status).toBe(400);
    expect(await w.status(a.id)).toBe("TUNGGU_PENGESAHAN");
  });

  it("pengesahan: bank wajib bagi WANG; PDF pengesahan sekali sahaja", async () => {
    const w = await world();
    const a = await w.toTungguPengesahan();
    const r = await w.confirm(a.token, { accountNo: "12", bankName: "" });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.errors)).toEqual(expect.arrayContaining(["accountNo", "bankName"]));
    const ok = await w.confirm(a.token);
    expect(ok.status).toBe(200);
    const hd = { "X-Upload-Token": ok.body.uploadToken, "Content-Type": "application/pdf" };
    expect((await w.h.json("PUT", "/api/confirm/pdf", { raw: PDF, headers: hd })).status).toBe(200);
    expect((await w.h.json("PUT", "/api/confirm/pdf", { raw: PDF, headers: hd })).status).toBe(409);
  });
});
