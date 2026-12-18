import { expect } from "vitest";
import { makeHarness } from "./app";
import { PDF, SIG, connectDrive, openForm, submitFull } from "./apply";

/** Dunia ujian aliran kerja: borang 2.01 dibuka, staff semua role, pegawai, dan pembantu tindakan. */
export async function world() {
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
