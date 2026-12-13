import { describe, expect, it } from "vitest";
import { makeHarness } from "./helpers/app";
import { PDF, PNG, SIG, connectDrive, fillAnswers, getOtp, openForm, schemaOf, startDraft, submitFull, uploadDoc } from "./helpers/apply";

async function setup(code = "2.01") {
  const h = makeHarness();
  await connectDrive(h);
  await openForm(h, code);
  await h.env.DB.prepare("UPDATE settings SET value = 'admin@mcm.test' WHERE key = 'email_notifikasi_admin'").run();
  return h;
}

describe("OTP (F-03)", () => {
  it("memerlukan Turnstile; respons sama untuk mana-mana e-mel", async () => {
    const h = await setup();
    const { slug } = await schemaOf(h, "2.01");
    h.turnstileOk.value = false;
    expect((await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } })).status).toBe(400);
    h.turnstileOk.value = true;
    const a = await h.json<any>("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } });
    const b = await h.json<any>("POST", "/api/public/otp", { body: { email: "b@x.my", slug, turnstile: "t" } });
    expect(a.body).toEqual(b.body);
  });

  it("OTP dikunci selepas 5 percubaan salah walaupun kod betul kemudian", async () => {
    const h = await setup();
    const { slug } = await schemaOf(h, "2.01");
    await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } });
    const good = await getOtp(h, "a@x.my");
    const wrong = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await h.json("POST", "/api/public/otp/verify", { body: { email: "a@x.my", code: wrong, slug } })).status).toBe(400);
    expect((await h.json("POST", "/api/public/otp/verify", { body: { email: "a@x.my", code: good, slug } })).status).toBe(429);
  });

  it("OTP sekali guna dan kod lama tidak sah selepas kod baharu", async () => {
    const h = await setup();
    const { slug } = await schemaOf(h, "2.01");
    await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } });
    const old = await getOtp(h, "a@x.my");
    await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } });
    const fresh = await getOtp(h, "a@x.my");
    if (old !== fresh) expect((await h.json("POST", "/api/public/otp/verify", { body: { email: "a@x.my", code: old, slug } })).status).toBe(400);
    expect((await h.json("POST", "/api/public/otp/verify", { body: { email: "a@x.my", code: fresh, slug } })).status).toBe(200);
    expect((await h.json("POST", "/api/public/otp/verify", { body: { email: "a@x.my", code: fresh, slug } })).status).toBe(400);
  });

  it("had 5 kod sejam bagi satu e-mel dan had harian keseluruhan", async () => {
    const h = await setup();
    const { slug } = await schemaOf(h, "2.01");
    for (let i = 0; i < 5; i++) expect((await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } })).status).toBe(200);
    expect((await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } })).status).toBe(429);
    await h.env.DB.prepare("UPDATE settings SET value = '5' WHERE key = 'otp_daily_cap'").run();
    expect((await h.json("POST", "/api/public/otp", { body: { email: "z@x.my", slug, turnstile: "t" } })).status).toBe(429);
  });

  it("borang ditutup tidak boleh minta OTP permohonan", async () => {
    const h = await setup();
    const { slug } = await schemaOf(h, "2.13");
    expect((await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, turnstile: "t" } })).status).toBe(400);
  });
});

describe("hantar permohonan (F-03, F-04, F-05)", () => {
  it("aliran penuh: rujukan, data disulitkan, fail dipindah, e-mel dihantar", async () => {
    const h = await setup();
    const { res, answers, schema } = await submitFull(h, "2.01", "pemohon@x.my");
    expect(res.status).toBe(200);
    expect(res.body.ref).toMatch(/^MCMS\/2\.01\/\d{4}\/0001$/);
    const row: any = await h.env.DB.prepare("SELECT * FROM applications WHERE ref_no = ?").bind(res.body.ref).first();
    expect(row.status).toBe("BARU");
    expect(row.source).toBe("ONLINE");
    const icPlain = String(answers[schema.peta.ic!]).replace(/\D/g, "");
    expect(row.ic_enc).toMatch(/^v1\./);
    expect(row.ic_enc).not.toContain(icPlain);
    expect(row.ic_last4).toBe(icPlain.slice(-4));
    expect(row.answers_enc).toMatch(/^v1\./);
    expect(JSON.stringify(row)).not.toContain(icPlain);
    expect(row.consent_at).toBeTruthy();
    const files: any[] = (await h.env.DB.prepare("SELECT * FROM files WHERE application_id = ?").bind(row.id).all()).results;
    expect(files.length).toBeGreaterThan(0);
    expect(files.every((f) => f.draft_id === null)).toBe(true);
    const idents: any[] = (await h.env.DB.prepare("SELECT kind FROM app_identifiers WHERE application_id = ?").bind(row.id).all()).results;
    expect(new Set(idents.map((i) => i.kind))).toEqual(new Set(["IC", "TEL", "EMEL", "NAMA"]));
    const to = h.google.sent.map((m) => m.to[0]);
    expect(to).toContain("pemohon@x.my");
    expect(to).toContain("admin@mcm.test");
    const draftFolder = [...h.google.folders.values()].find((f) => f.name === res.body.ref.replace(/\//g, "-"));
    expect(draftFolder).toBeTruthy();
  });

  it("20 permohonan serentak mendapat 20 nombor rujukan unik (F-05)", async () => {
    const h = await setup();
    const { slug, schema } = await schemaOf(h, "2.01");
    const drafts = [];
    for (let i = 0; i < 20; i++) {
      const email = `p${i}@x.my`;
      const token = await startDraft(h, slug, email);
      const answers = fillAnswers(schema, email);
      for (const d of [...schema.dokumen, ...(schema.skim?.pilihan[0]?.dok ?? [])]) if (d.wajib) await uploadDoc(h, token, d.k);
      drafts.push({ token, answers });
    }
    const rs = await Promise.all(drafts.map((d) => h.json<any>("POST", "/api/public/draft/finalize", { headers: { "X-Draft-Token": d.token }, body: { answers: d.answers, consent: true, healthConsent: true, signature: SIG } })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    const refs = rs.map((r) => r.body.ref);
    expect(new Set(refs).size).toBe(20);
    const nums = refs.map((r) => Number(r.split("/").pop())).sort((a, b) => a - b);
    expect(nums).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("nombor rujukan reset ke 0001 bila tahun bertukar", async () => {
    const h = await setup();
    await h.env.DB.prepare("UPDATE forms SET ref_year = 2020, next_no = 57 WHERE code = '2.01'").run();
    const { res } = await submitFull(h, "2.01", "a@x.my");
    expect(res.body.ref).toMatch(/\/0001$/);
    const f: any = await h.env.DB.prepare("SELECT ref_year, next_no FROM forms WHERE code = '2.01'").first();
    expect(f.next_no).toBe(2);
    expect(f.ref_year).toBeGreaterThan(2020);
  });

  it("dokumen wajib tertinggal ditolak dengan ralat per dokumen", async () => {
    const h = await setup();
    const { slug, schema } = await schemaOf(h, "2.01");
    const token = await startDraft(h, slug, "a@x.my");
    const r = await h.json<any>("POST", "/api/public/draft/finalize", { headers: { "X-Draft-Token": token }, body: { answers: fillAnswers(schema, "a@x.my"), consent: true, healthConsent: true, signature: SIG } });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.errors).some((k) => k.startsWith("dok:"))).toBe(true);
  });

  it("e-mel dalam borang mesti sama dengan e-mel yang disahkan", async () => {
    const h = await setup();
    const { res } = await submitFull(h, "2.01", "a@x.my", { [(await schemaOf(h, "2.01")).schema.peta.emel]: "lain@x.my" });
    expect(res.status).toBe(400);
    expect(Object.values(res.body.errors).join(" ")).toContain("sama dengan e-mel");
  });

  it("tanpa persetujuan atau tandatangan ditolak", async () => {
    const h = await setup();
    const { slug, schema } = await schemaOf(h, "2.01");
    const token = await startDraft(h, slug, "a@x.my");
    for (const d of [...schema.dokumen, ...(schema.skim?.pilihan[0]?.dok ?? [])]) if (d.wajib) await uploadDoc(h, token, d.k);
    const answers = fillAnswers(schema, "a@x.my");
    const r = await h.json<any>("POST", "/api/public/draft/finalize", { headers: { "X-Draft-Token": token }, body: { answers, consent: false, healthConsent: false, signature: "x" } });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.errors)).toEqual(expect.arrayContaining(["_consent", "_signature"]));
  });

  it("hantar dua kali dengan draf sama: kedua ditolak dan hanya satu permohonan", async () => {
    const h = await setup();
    const { token, answers } = await submitFull(h, "2.01", "a@x.my");
    const again = await h.json("POST", "/api/public/draft/finalize", { headers: { "X-Draft-Token": token }, body: { answers, consent: true, healthConsent: true, signature: SIG } });
    expect(again.status).toBe(409);
    expect(((await h.env.DB.prepare("SELECT COUNT(*) n FROM applications").first()) as any).n).toBe(1);
  });

  it("tanpa token draf: 401; token palsu: 401", async () => {
    const h = await setup();
    expect((await h.json("POST", "/api/public/draft/finalize", { body: {} })).status).toBe(401);
    expect((await h.json("PUT", "/api/public/draft/files?key=x", { raw: PDF, headers: { "X-Draft-Token": "palsu" } })).status).toBe(401);
  });
});

describe("muat naik fail (F-04)", () => {
  it("menolak >3 MB, HTML bernama .pdf, jenis tidak dikenali, kunci dokumen tidak wujud", async () => {
    const h = await setup();
    const { slug, schema } = await schemaOf(h, "2.01");
    const token = await startDraft(h, slug, "a@x.my");
    const key = schema.dokumen[0]!.k;
    const big = new Uint8Array(4 * 1024 * 1024); big.set(PDF);
    expect((await uploadDoc(h, token, key, big)).status).toBe(400);
    expect((await uploadDoc(h, token, key, new TextEncoder().encode("<html><script>alert(1)</script></html>"))).status).toBe(400);
    expect((await uploadDoc(h, token, key, PDF, "image/png")).status).toBe(400);
    expect((await uploadDoc(h, token, "tiada_kunci")).status).toBe(400);
    expect((await uploadDoc(h, token, key, PNG, "image/png")).status).toBe(200);
  });

  it("fail baharu bagi kunci sama menggantikan yang lama dan memadam di Drive", async () => {
    const h = await setup();
    const { slug, schema } = await schemaOf(h, "2.01");
    const token = await startDraft(h, slug, "a@x.my");
    const key = schema.dokumen[0]!.k;
    await uploadDoc(h, token, key);
    const before = h.google.files.size;
    await uploadDoc(h, token, key, PNG, "image/png");
    expect(h.google.files.size).toBe(before);
    const list = await h.json<any>("GET", "/api/public/draft/files", { headers: { "X-Draft-Token": token } });
    expect(list.body.files).toHaveLength(1);
  });

  it("had 3 MB tepat dibenarkan", async () => {
    const h = await setup();
    const { slug, schema } = await schemaOf(h, "2.01");
    const token = await startDraft(h, slug, "a@x.my");
    const ok = new Uint8Array(3 * 1024 * 1024); ok.set(PDF);
    expect((await uploadDoc(h, token, schema.dokumen[0]!.k, ok)).status).toBe(200);
  });
});

describe("PDF borang dan semak status (F-06)", () => {
  it("PDF dimuat naik dengan token bertanda tangan, sekali sahaja", async () => {
    const h = await setup();
    const { res } = await submitFull(h, "2.01", "a@x.my");
    const hdr = { "X-Upload-Token": res.body.uploadToken, "Content-Type": "application/pdf" };
    expect((await h.json("PUT", "/api/public/applications/pdf", { raw: PDF, headers: hdr })).status).toBe(200);
    expect((await h.json("PUT", "/api/public/applications/pdf", { raw: PDF, headers: hdr })).status).toBe(409);
    expect((await h.json("PUT", "/api/public/applications/pdf", { raw: PDF, headers: { ...hdr, "X-Upload-Token": "palsu.palsu" } })).status).toBe(403);
    const f: any = await h.env.DB.prepare("SELECT kind FROM files WHERE kind = 'BORANG_PDF'").first();
    expect(f).toBeTruthy();
  });

  it("semak status: hanya permohonan e-mel sendiri, tiada data peribadi", async () => {
    const h = await setup();
    const a = await submitFull(h, "2.01", "a@x.my");
    await submitFull(h, "2.01", "b@x.my");
    await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", purpose: "SEMAK", turnstile: "t" } });
    const v = await h.json<any>("POST", "/api/public/otp/verify", { body: { email: "a@x.my", purpose: "SEMAK", code: await getOtp(h, "a@x.my") } });
    expect(v.status).toBe(200);
    const list = await h.json<any>("GET", "/api/public/semak", { headers: { "X-Semak-Token": v.body.token } });
    expect(list.body.applications).toHaveLength(1);
    expect(list.body.applications[0].ref).toBe(a.res.body.ref);
    expect(list.body.applications[0].statusLabel).toBeTruthy();
    expect(JSON.stringify(list.body)).not.toMatch(/"(ic|phone|email|answers|address)/i);
    expect((await h.json("GET", "/api/public/semak")).status).toBe(401);
    expect((await h.json("GET", "/api/public/semak", { headers: { "X-Semak-Token": v.body.token.replace(/.$/, "x") } })).status).toBe(401);
  });

  it("OTP MOHON tidak boleh digunakan untuk semak (purpose berasingan)", async () => {
    const h = await setup();
    const { slug } = await schemaOf(h, "2.01");
    await h.json("POST", "/api/public/otp", { body: { email: "a@x.my", slug, purpose: "MOHON", turnstile: "t" } });
    const code = await getOtp(h, "a@x.my");
    expect((await h.json("POST", "/api/public/otp/verify", { body: { email: "a@x.my", purpose: "SEMAK", code } })).status).toBe(400);
  });
});
