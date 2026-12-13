import { describe, expect, it } from "vitest";
import { makeHarness } from "./helpers/app";

async function setForm(h: ReturnType<typeof makeHarness>, code: string, patch: Record<string, unknown>) {
  const sets = Object.keys(patch).map((k) => `${k} = ?`).join(", ");
  await h.env.DB.prepare(`UPDATE forms SET ${sets} WHERE code = ?`).bind(...Object.values(patch), code).run();
}

describe("F-01: papar borang yang dibuka sahaja", () => {
  it("semua borang DRAF pada mulanya: senarai kosong dan pautan terus 404", async () => {
    const h = makeHarness();
    expect((await h.json<any>("GET", "/api/public/forms")).body.forms).toEqual([]);
    expect((await h.json("GET", "/api/public/forms/untukmu-siswa")).status).toBe(404);
  });

  it("BUKA muncul; TUTUP hilang dari senarai dan pautan terus papar ditutup", async () => {
    const h = makeHarness();
    await setForm(h, "2.13", { status: "BUKA" });
    await setForm(h, "2.01", { status: "BUKA" });
    const list = (await h.json<any>("GET", "/api/public/forms")).body.forms;
    expect(list.map((f: any) => f.code)).toEqual(["2.01", "2.13"]);
    const det = (await h.json<any>("GET", "/api/public/forms/untukmu-siswa")).body;
    expect(det.closed).toBe(false);
    expect(det.schema.seksyen.length).toBe(3);
    await setForm(h, "2.13", { status: "TUTUP" });
    expect((await h.json<any>("GET", "/api/public/forms")).body.forms.map((f: any) => f.code)).toEqual(["2.01"]);
    expect((await h.json<any>("GET", "/api/public/forms/untukmu-siswa")).body).toMatchObject({ closed: true });
  });

  it("tarikh buka/tutup dihormati", async () => {
    const h = makeHarness();
    await setForm(h, "2.01", { status: "BUKA", open_at: new Date(Date.now() + 86400000).toISOString() });
    expect((await h.json<any>("GET", "/api/public/forms")).body.forms).toEqual([]);
    expect((await h.json<any>("GET", "/api/public/forms/home2live")).body.closed).toBe(true);
    await setForm(h, "2.01", { open_at: null, close_at: new Date(Date.now() - 1000).toISOString() });
    expect((await h.json<any>("GET", "/api/public/forms")).body.forms).toEqual([]);
    await setForm(h, "2.01", { close_at: new Date(Date.now() + 86400000).toISOString() });
    expect((await h.json<any>("GET", "/api/public/forms")).body.forms.length).toBe(1);
  });

  it("borang luar talian (2.20) tidak didedahkan walau BUKA", async () => {
    const h = makeHarness();
    await setForm(h, "2.20", { status: "BUKA" });
    expect((await h.json<any>("GET", "/api/public/forms")).body.forms).toEqual([]);
    expect((await h.json("GET", "/api/public/forms/ringkasan-bencana")).status).toBe(404);
  });

  it("notis privasi dipaparkan", async () => {
    const h = makeHarness();
    const b = (await h.json<any>("GET", "/api/public/privacy")).body;
    expect(b.text).toContain("Notis Privasi");
    expect(b.telefon).toBeTruthy();
  });
});
