import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSeed } from "../scripts/gen-seed.mjs";

const JENIS = ["text", "upper", "ic", "tel", "emel", "nombor", "wang", "tarikh", "pilih", "radio", "semak", "teks", "jadual", "nota"];
const seed = buildSeed();

function kunciMedan(schema) {
  const keys = new Set();
  for (const s of schema.seksyen) for (const m of s.medan) keys.add(m.k);
  if (schema.skim) keys.add(schema.skim.k);
  return keys;
}

describe("0002_seed", () => {
  it("ada 7 borang dengan kod, slug dan id unik", () => {
    expect(seed.forms.map((f) => f.code)).toEqual(["2.01", "2.02", "2.03", "2.04", "2.13", "2.20", "2.26"]);
    expect(new Set(seed.forms.map((f) => f.slug)).size).toBe(7);
    expect(new Set(seed.forms.map((f) => f.formId)).size).toBe(7);
  });

  it("jadual laporan dan online ikut BSD 6", () => {
    const row = (c) => seed.forms.find((f) => f.code === c);
    expect([row("2.01").report, row("2.01").days]).toEqual([1, 14]);
    expect([row("2.04").report, row("2.13").report]).toEqual([0, 0]);
    expect([row("2.20").report, row("2.20").days, row("2.20").online]).toEqual([1, 7, 0]);
    expect(seed.forms.filter((f) => f.online === 0).map((f) => f.code)).toEqual(["2.20"]);
  });

  for (const f of seed.forms.filter((x) => x.schema.seksyen.length > 0)) {
    describe(`borang ${f.code}`, () => {
      const keys = kunciMedan(f.schema);
      const medan = f.schema.seksyen.flatMap((s) => s.medan);

      it("kunci medan unik dan jenis sah", () => {
        const semua = medan.map((m) => m.k);
        expect(new Set(semua).size).toBe(semua.length);
        for (const m of medan) expect(JENIS).toContain(m.t ?? "skim");
      });

      it("peta merujuk medan yang wujud", () => {
        const { alamat, icLain = [], ...lain } = f.schema.peta;
        for (const [nama, k] of Object.entries(lain)) {
          if (k) expect(keys.has(k), `peta.${nama}=${k}`).toBe(true);
        }
        for (const k of [...alamat, ...icLain]) expect(keys.has(k), `peta ${k}`).toBe(true);
        expect(f.schema.peta.nama).toBeTruthy();
        expect(f.schema.peta.jenis).toBeTruthy();
      });

      it("medan bersyarat (jika) merujuk medan yang wujud", () => {
        for (const m of medan) if (m.jika) expect(keys.has(m.jika.k), `${m.k} jika ${m.jika.k}`).toBe(true);
      });

      it("pilihan wujud untuk pilih/radio/semak dan kolum untuk jadual", () => {
        for (const m of medan) {
          if (["pilih", "radio", "semak"].includes(m.t)) expect(m.pilihan?.length, m.k).toBeGreaterThan(0);
          if (m.t === "jadual") expect(m.kolum?.length, m.k).toBeGreaterThan(0);
        }
      });

      it("ada dokumen wajib dan deklarasi (kecuali borang luar talian, daftar manual sahaja)", () => {
        if (f.online === 0) return;
        expect(f.schema.dokumen.some((d) => d.wajib)).toBe(true);
        expect(f.schema.deklarasi.length).toBeGreaterThan(0);
      });
    });
  }

  it("healthConsent hanya untuk borang yang ada medan kesihatan", () => {
    for (const f of seed.forms) {
      const ada = f.schema.seksyen.some((s) => s.medan.some((m) => m.k === "tahapKesihatan"));
      expect(f.schema.healthConsent, f.code).toBe(ada);
    }
  });

  it("tiada e-mel pembangun dalam seed", () => {
    expect(seed.sql).not.toMatch(/annurprosolutions/i);
    expect(seed.settings.find(([k]) => k === "email_kewangan")[1]).toBe("");
  });

  it("migrations/0002_seed.sql sama dengan hasil generator", () => {
    expect(readFileSync(new URL("../migrations/0002_seed.sql", import.meta.url), "utf8")).toBe(seed.sql);
  });
});
