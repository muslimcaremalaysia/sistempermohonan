import { describe, expect, it } from "vitest";
import { makeHarness } from "./helpers/app";
import { connectDrive, openForm, schemaOf, submitFull } from "./helpers/apply";

describe("susunan folder Drive ikut pemohon", () => {
  it("permohonan berulang oleh IC sama masuk satu folder pemohon; setiap permohonan subfolder sendiri", async () => {
    const h = makeHarness();
    await connectDrive(h);
    await openForm(h, "2.01");
    const { schema } = await schemaOf(h, "2.01");
    const ic = "850505-05-7777";
    const a = await submitFull(h, "2.01", "a@x.my", { [schema.peta.nama]: "AHMAD BIN ALI", [schema.peta.ic!]: ic });
    const b = await submitFull(h, "2.01", "a@x.my", { [schema.peta.nama]: "Ahmad Ali", [schema.peta.ic!]: "850505057777" });
    const c = await submitFull(h, "2.01", "c@x.my", { [schema.peta.nama]: "SITI", [schema.peta.ic!]: "900101-01-1111" });
    for (const r of [a, b, c]) expect(r.res.status).toBe(200);

    const folders = [...h.google.folders.entries()];
    const byName = (n: string) => folders.filter(([, f]) => f.name === n);
    const pemohon = byName("Pemohon");
    expect(pemohon).toHaveLength(1);
    const ahmad = folders.filter(([, f]) => f.parent === pemohon[0]![0] && f.name.endsWith("- 7777"));
    expect(ahmad).toHaveLength(1);
    expect(ahmad[0]![1].name).toBe("AHMAD BIN ALI - 7777");
    expect(ahmad[0]![1].name).not.toContain("850505");
    const refs = folders.filter(([, f]) => f.parent === ahmad[0]![0]).map(([, f]) => f.name).sort();
    expect(refs).toEqual([a.res.body.ref, b.res.body.ref].map((r: string) => r.replace(/\//g, "-")).sort());
    // dokumen berada dalam folder permohonan
    const refFolderIds = new Set(folders.filter(([, f]) => f.parent === ahmad[0]![0]).map(([id]) => id));
    const docs = [...h.google.files.values()].filter((f) => refFolderIds.has(f.parent));
    expect(docs.length).toBeGreaterThan(0);
    // pemohon lain folder sendiri
    expect(folders.some(([, f]) => f.parent === pemohon[0]![0] && f.name === "SITI - 1111")).toBe(true);
    // tiada folder draf yang tertinggal di bawah Draf
    const draf = byName("Draf (belum dihantar)")[0]![0];
    expect(folders.filter(([, f]) => f.parent === draf)).toHaveLength(0);
  });

  it("daftar manual tanpa IC masuk folder TANPA IC", async () => {
    const h = makeHarness();
    await connectDrive(h);
    const admin = await h.login("admin@mcm.test", ["ADMIN"]);
    const { schema } = await schemaOf(h, "2.01");
    const r = await h.json<any>("POST", "/api/applications/manual", { cookie: admin, body: { formCode: "2.01", answers: { [schema.peta.nama]: "TANPA IC" } } });
    expect(r.status).toBe(200);
    const PDFB = new TextEncoder().encode("%PDF-1.4\n%%EOF");
    const up = await h.call("PUT", `/api/applications/${r.body.id}/files?kind=LAMPIRAN&label=x&name=a.pdf`, { cookie: admin, headers: { "Content-Type": "application/pdf" }, raw: PDFB });
    expect(up.status).toBe(200);
    const folders = [...h.google.folders.entries()];
    const tanpa = folders.find(([, f]) => f.name === "TANPA IC")!;
    expect(folders.some(([, f]) => f.parent === tanpa[0] && f.name === r.body.ref.replace(/\//g, "-"))).toBe(true);
  });
});
