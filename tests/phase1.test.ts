import { describe, expect, it } from "vitest";
import { decrypt, encrypt, hmac, randomOtp, signToken, verifyToken } from "../src/worker/lib/crypto";
import { buildMime, verifyJwtRs256 } from "../src/worker/lib/google";
import { scopeFor } from "../src/worker/lib/auth";
import { b64url, enc } from "../src/worker/lib/util";
import { DATA_KEY, HASH_KEY, makeHarness } from "./helpers/app";

const env = { DATA_KEY, HASH_KEY } as any;

describe("crypto", () => {
  it("AES-GCM: pusing balik, IV rawak, kesan ubah suai", async () => {
    const a = await encrypt(env, "010203-10-1234");
    const b = await encrypt(env, "010203-10-1234");
    expect(a).not.toBe(b);
    expect(a).not.toContain("010203");
    expect(await decrypt(env, a)).toBe("010203-10-1234");
    const [v, iv, ct] = a.split(".");
    const flipped = ct!.slice(0, -4) + (ct!.slice(-4) === "AAAA" ? "BBBB" : "AAAA");
    await expect(decrypt(env, `${v}.${iv}.${flipped}`)).rejects.toThrow();
  });
  it("HMAC deterministik, bergantung pada kunci dan tujuan", async () => {
    expect(await hmac(env, "x")).toBe(await hmac(env, "x"));
    expect(await hmac(env, "x")).not.toBe(await hmac(env, "y"));
    expect(await hmac(env, "x", "a")).not.toBe(await hmac(env, "x", "b"));
    expect(await hmac({ ...env, HASH_KEY: HASH_KEY + "z" }, "x")).not.toBe(await hmac(env, "x"));
  });
  it("token bertanda tangan: tamat tempoh, tujuan, ubah suai", async () => {
    const t = await signToken(env, { p: "semak", exp: Date.now() + 1000, e: "a" });
    expect(await verifyToken(env, t, "semak")).toMatchObject({ e: "a" });
    expect(await verifyToken(env, t, "lain")).toBeNull();
    expect(await verifyToken(env, t, "semak", Date.now() + 5000)).toBeNull();
    expect(await verifyToken(env, t.replace(/^./, (c) => (c === "a" ? "b" : "a")), "semak")).toBeNull();
    expect(await verifyToken(env, "x.y", "semak")).toBeNull();
  });
  it("OTP 6 digit", () => {
    for (let i = 0; i < 50; i++) expect(randomOtp()).toMatch(/^\d{6}$/);
  });
});

describe("JWT RS256", () => {
  async function mk(claims: object, alg = "RS256") {
    const kp = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = (await crypto.subtle.exportKey("jwk", kp.publicKey)) as any;
    const h = b64url(enc.encode(JSON.stringify({ alg, kid: "k1" })));
    const p = b64url(enc.encode(JSON.stringify(claims)));
    const sig = b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, enc.encode(`${h}.${p}`)));
    return { token: `${h}.${p}.${sig}`, jwks: [{ kid: "k1", kty: "RSA", n: jwk.n, e: jwk.e }] };
  }
  const base = { iss: "https://accounts.google.com", aud: "cid", exp: Math.floor(Date.now() / 1000) + 600, email: "a@b.com" };
  const o = { issuers: ["https://accounts.google.com"], audience: "cid" };
  it("sah", async () => { const { token, jwks } = await mk(base); expect((await verifyJwtRs256(token, jwks, o)).email).toBe("a@b.com"); });
  it("menolak audience, issuer, tamat, alg, tandatangan salah", async () => {
    let m = await mk({ ...base, aud: "lain" }); await expect(verifyJwtRs256(m.token, m.jwks, o)).rejects.toThrow();
    m = await mk({ ...base, iss: "https://evil" }); await expect(verifyJwtRs256(m.token, m.jwks, o)).rejects.toThrow();
    m = await mk({ ...base, exp: 1 }); await expect(verifyJwtRs256(m.token, m.jwks, o)).rejects.toThrow();
    m = await mk(base, "none"); await expect(verifyJwtRs256(m.token, m.jwks, o)).rejects.toThrow();
    m = await mk(base); const other = await mk(base);
    await expect(verifyJwtRs256(m.token, other.jwks, o)).rejects.toThrow();
  });
});

describe("MIME Gmail", () => {
  it("lampiran base64 dan suntikan header dibuang", () => {
    const raw = buildMime({ to: ["a@b.com\r\nBcc: x@y.com"], subject: "Tajuk\r\nBcc: z@z.com", text: "hai", attachments: [{ name: 'a"b.pdf', mime: "application/pdf", bytes: new Uint8Array([1, 2, 3]) }] });
    expect(raw).not.toMatch(/\r\nBcc:/i);
    expect(raw).toContain("Content-Disposition: attachment");
    expect(raw).toContain("AQID");
  });
});

describe("scopeFor", () => {
  it("R-05 tiada jawapan penuh tetapi ada bank; R-03 tiada bank", () => {
    expect(scopeFor(["KEWANGAN"])).toMatchObject({ answers: false, bank: true, fullIc: true });
    expect(scopeFor(["MESYUARAT"])).toMatchObject({ answers: true, bank: false, fullIc: false });
    expect(scopeFor(["PENGARAH"])).toMatchObject({ answers: true, bank: false, fullIc: false });
    expect(scopeFor(["ADMIN"])).toMatchObject({ answers: true, bank: false, fullIc: true, sql: "(1=1)" });
    expect(scopeFor(["SUPERADMIN"]).bank).toBe(true);
    expect(scopeFor(["MESYUARAT"]).fileKinds).not.toContain("KEW04");
    expect(scopeFor(["ADMIN"]).fileKinds).not.toContain("PENGESAHAN");
    expect(scopeFor(["KEWANGAN"]).fileKinds).not.toContain("LAMPIRAN");
    expect(scopeFor([]).sql).toBe("0=1");
  });
});

describe("log masuk staff", () => {
  async function oauth(h: ReturnType<typeof makeHarness>, kind = "login") {
    const r = await h.call("GET", kind === "login" ? "/api/auth/login" : "/api/google/connect", { cookie: kind === "login" ? undefined : await h.login("sa@mcm.test", ["SUPERADMIN"]) });
    const loc = new URL(r.headers.get("location")!);
    const set = r.headers.get("set-cookie")!.split(";")[0]!;
    return { state: loc.searchParams.get("state")!, cookie: set };
  }

  it("SUPERADMIN pertama dari BOOTSTRAP hanya bila users kosong; selepas itu e-mel lain ditolak", async () => {
    const h = makeHarness();
    const a = await oauth(h);
    const cb = await h.call("GET", `/api/auth/callback?code=mock-code&state=${a.state}`, { cookie: a.cookie });
    expect(cb.status).toBe(302);
    expect(cb.headers.get("location")).toBe("/admin");
    const full = cb.headers.getSetCookie().find((x) => x.startsWith("mcm_sid="))!;
    const cookie = full.split(";")[0]!;
    expect((await h.json("GET", "/api/me", { cookie })).body).toMatchObject({ email: "boot@mcm.test", roles: ["SUPERADMIN"] });
    const set = full;
    expect(set).toMatch(/HttpOnly/i); expect(set).toMatch(/Secure/i); expect(set).toMatch(/SameSite=Lax/i);

    h.google.identity = { email: "luar@gmail.com", name: "LUAR" };
    const b = await oauth(h);
    const cb2 = await h.call("GET", `/api/auth/callback?code=mock-code&state=${b.state}`, { cookie: b.cookie });
    expect(cb2.headers.get("location")).toContain("tidak_berdaftar");
    expect(cb2.headers.getSetCookie().join(";")).not.toContain("mcm_sid=");
    // bootstrap tidak boleh berulang walau e-mel sepadan, jika users sudah ada
    await h.env.DB.prepare("DELETE FROM sessions").run();
    await h.env.DB.prepare("UPDATE users SET email = 'lain@mcm.test'").run();
    h.google.identity = { email: "boot@mcm.test", name: "BOOT" };
    const c = await oauth(h);
    const cb3 = await h.call("GET", `/api/auth/callback?code=mock-code&state=${c.state}`, { cookie: c.cookie });
    expect(cb3.headers.get("location")).toContain("tidak_berdaftar");
  });

  it("state tidak sepadan atau tiada kuki ditolak", async () => {
    const h = makeHarness();
    const a = await oauth(h);
    expect((await h.call("GET", "/api/auth/callback?code=x&state=salah", { cookie: a.cookie })).headers.get("location")).toContain("ralat=sesi");
    expect((await h.call("GET", `/api/auth/callback?code=x&state=${a.state}`)).headers.get("location")).toContain("ralat=sesi");
  });

  it("audit direkod dan pengguna dinyahaktif hilang akses serta-merta", async () => {
    const h = makeHarness();
    const sa = await h.login("sa@mcm.test", ["SUPERADMIN"]);
    const staffCookie = await h.login("staf@mcm.test", ["ADMIN"]);
    expect((await h.json("GET", "/api/me", { cookie: staffCookie })).status).toBe(200);
    const users = (await h.json<any>("GET", "/api/users", { cookie: sa })).body.users;
    const staf = users.find((u: any) => u.email === "staf@mcm.test");
    expect((await h.json("PUT", `/api/users/${staf.id}`, { cookie: sa, body: { active: false } })).status).toBe(200);
    expect((await h.json("GET", "/api/me", { cookie: staffCookie })).status).toBe(401);
  });

  it("tanpa sesi 401; peranan salah 403; Origin salah 403", async () => {
    const h = makeHarness();
    expect((await h.json("GET", "/api/users")).status).toBe(401);
    const admin = await h.login("ad@mcm.test", ["ADMIN"]);
    expect((await h.json("GET", "/api/users", { cookie: admin })).status).toBe(403);
    const sa = await h.login("sa@mcm.test", ["SUPERADMIN"]);
    const body = { email: "baru@mcm.test", name: "Baru", roles: ["ADMIN"] };
    expect((await h.json("POST", "/api/users", { cookie: sa, body, origin: null })).status).toBe(403);
    expect((await h.json("POST", "/api/users", { cookie: sa, body, origin: "https://evil.example" })).status).toBe(403);
    expect((await h.json("POST", "/api/users", { cookie: sa, body })).status).toBe(201);
  });
});

describe("pengguna, pegawai, tetapan", () => {
  it("tidak boleh nyahaktif diri sendiri atau SUPERADMIN terakhir; e-mel berulang; peranan tidak sah", async () => {
    const h = makeHarness();
    const sa = await h.login("sa@mcm.test", ["SUPERADMIN"]);
    const me = (await h.json<any>("GET", "/api/me", { cookie: sa })).body;
    expect((await h.json("PUT", `/api/users/${me.id}`, { cookie: sa, body: { active: false } })).status).toBe(400);
    expect((await h.json("PUT", `/api/users/${me.id}`, { cookie: sa, body: { roles: ["ADMIN"] } })).status).toBe(400);
    expect((await h.json("POST", "/api/users", { cookie: sa, body: { email: "SA@mcm.test", name: "x", roles: ["ADMIN"] } })).status).toBe(409);
    expect((await h.json("POST", "/api/users", { cookie: sa, body: { email: "x@mcm.test", name: "x", roles: ["BOS"] } })).status).toBe(400);
    expect((await h.json("POST", "/api/users", { cookie: sa, body: { email: "bukan-emel", name: "x", roles: ["ADMIN"] } })).status).toBe(400);
  });

  it("tetapan: hanya kunci dibenarkan dan nilai disahkan", async () => {
    const h = makeHarness();
    const sa = await h.login("sa@mcm.test", ["SUPERADMIN"]);
    expect((await h.json("PUT", "/api/settings", { cookie: sa, body: { borang13_file_id: "x" } })).status).toBe(400);
    expect((await h.json("PUT", "/api/settings", { cookie: sa, body: { email_kewangan: "bukan emel" } })).status).toBe(400);
    expect((await h.json("PUT", "/api/settings", { cookie: sa, body: { repeat_months: "0" } })).status).toBe(400);
    expect((await h.json("PUT", "/api/settings", { cookie: sa, body: { email_kewangan: "k1@mcm.test, K2@mcm.test", repeat_months: "3" } })).status).toBe(200);
    const s = (await h.json<any>("GET", "/api/settings", { cookie: sa })).body.settings;
    expect(s.email_kewangan).toBe("k1@mcm.test, k2@mcm.test");
    expect(s.repeat_months).toBe("3");
    const adm = await h.login("ad@mcm.test", ["ADMIN"]);
    expect((await h.json("PUT", "/api/settings", { cookie: adm, body: { repeat_months: "3" } })).status).toBe(403);
  });

  it("pegawai: semua staff boleh baca, hanya SUPERADMIN ubah", async () => {
    const h = makeHarness();
    const adm = await h.login("ad@mcm.test", ["ADMIN"]);
    const list = (await h.json<any>("GET", "/api/officers", { cookie: adm })).body.officers;
    expect(list.length).toBe(2);
    expect((await h.json("POST", "/api/officers", { cookie: adm, body: { name: "x", position: "y" } })).status).toBe(403);
  });
});

describe("sambungan Google", () => {
  it("callback simpan refresh token disulitkan, cipta folder, ujian Drive/e-mel/Borang 13", async () => {
    const h = makeHarness();
    const sa = await h.login("sa@mcm.test", ["SUPERADMIN"]);
    const r = await h.call("GET", "/api/google/connect", { cookie: sa });
    const loc = new URL(r.headers.get("location")!);
    const cookie = `${sa}; ${r.headers.get("set-cookie")!.split(";")[0]}`;
    const cb = await h.call("GET", `/api/google/callback?code=mock-code&state=${loc.searchParams.get("state")}`, { cookie });
    expect(cb.headers.get("location")).toBe("/admin/google?ok=1");
    const row = await h.env.DB.prepare("SELECT * FROM google_connection").first<any>();
    expect(row.status).toBe("AKTIF");
    expect(row.refresh_token_enc).not.toContain("mock-refresh");
    expect(await decrypt(env, row.refresh_token_enc)).toBe("mock-refresh");
    expect(row.root_folder_id).toBeTruthy();

    expect((await h.json<any>("POST", "/api/google/test-drive", { cookie: sa })).body).toMatchObject({ ok: true, bait: 3 * 1024 * 1024 });
    expect((await h.json("POST", "/api/google/test-email", { cookie: sa })).status).toBe(200);
    expect(h.google.sent.at(-1)!.attachments![0]!.bytes.length).toBe(3 * 1024 * 1024);
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2]);
    expect((await h.json("PUT", "/api/google/borang13", { cookie: sa, raw: pdf, headers: { "content-type": "application/pdf" } })).status).toBe(200);
    expect((await h.json("PUT", "/api/google/borang13", { cookie: sa, raw: new TextEncoder().encode("<html>"), headers: { "content-type": "application/pdf" } })).status).toBe(400);
    const st = (await h.json<any>("GET", "/api/google/status", { cookie: sa })).body;
    expect(st.checklist).toMatchObject({ google: true, folder: true, borang13: true });
    expect(st.checklist.driveTest && st.checklist.emailTest).toBeTruthy();
  });

  it("tanpa refresh token atau skop kurang ditolak; ADMIN tak boleh akses", async () => {
    const h = makeHarness();
    const sa = await h.login("sa@mcm.test", ["SUPERADMIN"]);
    const start = async () => {
      const r = await h.call("GET", "/api/google/connect", { cookie: sa });
      return { state: new URL(r.headers.get("location")!).searchParams.get("state"), cookie: `${sa}; ${r.headers.get("set-cookie")!.split(";")[0]}` };
    };
    h.google.refreshToken = undefined;
    let s = await start();
    expect((await h.call("GET", `/api/google/callback?code=c&state=${s.state}`, { cookie: s.cookie })).headers.get("location")).toContain("tiada_refresh");
    h.google.refreshToken = "x"; h.google.scope = "openid email";
    s = await start();
    expect((await h.call("GET", `/api/google/callback?code=c&state=${s.state}`, { cookie: s.cookie })).headers.get("location")).toContain("skop");
    const adm = await h.login("ad@mcm.test", ["ADMIN"]);
    expect((await h.json("GET", "/api/google/status", { cookie: adm })).status).toBe(403);
  });
});
