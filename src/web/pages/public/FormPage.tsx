import { CheckCircle2, Download, FileUp, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { applicableDocs, validateAnswers } from "../../../shared/forms";
import type { Answers, FormSchema } from "../../../shared/types";
import { MAX_FILE_BYTES } from "../../../shared/types";
import { FormEngine, initialValues } from "../../components/FormEngine";
import { SignaturePad, type SigHandle } from "../../components/SignaturePad";
import { Turnstile, type TurnstileHandle } from "../../components/Turnstile";
import { Alert, Button, Field, Skeleton, Stepper, useAsync } from "../../components/ui";
import { ApiError, api, get, post, upload } from "../../lib/api";
import { todayIso } from "../../lib/format";

interface PubForm { closed: boolean; slug?: string; code: string; name: string; theme: string; applicantType?: string; schema?: FormSchema }
type Stage = "intro" | "verify" | "fill" | "review" | "done";
type FileState = { name: string; size: number; status: "uploading" | "done" | "error"; error?: string };

export default function FormPage() {
  const { slug = "" } = useParams();
  const { data, error, loading } = useAsync(() => get<PubForm>(`/api/public/forms/${slug}`), [slug]);
  useEffect(() => { if (data?.theme) document.documentElement.dataset.theme = data.theme; return () => { delete document.documentElement.dataset.theme; }; }, [data?.theme]);
  if (loading) return <Skeleton rows={6} />;
  if (error) return <Alert kind="bad">Borang tidak dijumpai. <Link className="underline" to="/">Kembali ke senarai</Link></Alert>;
  if (!data || data.closed || !data.schema) {
    return (
      <div className="card p-6 text-center space-y-3">
        <h1 className="text-xl font-semibold">Permohonan ditutup</h1>
        <p className="text-muted">{data?.name} tidak menerima permohonan buat masa ini.</p>
        <Link to="/" className="btn btn-secondary inline-flex">Lihat borang lain</Link>
      </div>
    );
  }
  return <Wizard form={data as Required<Pick<PubForm, "schema" | "slug" | "code" | "name">> & PubForm} />;
}

function Wizard({ form }: { form: PubForm & { schema: FormSchema; slug: string } }) {
  const { schema } = form;
  const [stage, setStage] = useState<Stage>("intro");
  const [draft, setDraft] = useState<{ token: string; email: string } | null>(null);
  const [values, setValues] = useState<Answers>(() => initialValues(schema));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, FileState>>({});
  const [result, setResult] = useState<{ ref: string; pdf: Blob | null; pdfFailed: boolean } | null>(null);
  const [sessionMsg, setSessionMsg] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const go = (s: Stage) => { setStage(s); top.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const stepIdx = stage === "intro" || stage === "verify" ? 0 : stage === "fill" ? 1 : stage === "review" ? 2 : 3;

  const docs = useMemo(() => applicableDocs(schema, values), [schema, values]);
  const setValue = (k: string, v: Answers[string]) => { setValues((p) => ({ ...p, [k]: v })); setErrors((e) => { if (!e[k]) return e; const { [k]: _, ...rest } = e; return rest; }); };

  const sessionLost = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) { setDraft(null); setSessionMsg("Sesi anda tamat. Sahkan e-mel semula. Jawapan anda masih ada, tetapi dokumen perlu dimuat naik semula."); setFiles({}); setStage("verify"); return true; }
    return false;
  };

  return (
    <div ref={top} className="space-y-6 scroll-mt-20">
      <div>
        <span className="badge">{form.code}</span>
        <h1 className="text-2xl sm:text-3xl font-semibold mt-2">{schema.tajuk}</h1>
        {schema.subtajuk && <p className="text-muted mt-1">{schema.subtajuk}</p>}
      </div>
      <Stepper steps={["Syarat", "Isi borang", "Sahkan", "Siap"]} current={stepIdx} />

      {stage === "intro" && <Intro schema={schema} onStart={() => go("verify")} />}
      {stage === "verify" && sessionMsg && <Alert kind="warn">{sessionMsg}</Alert>}
      {stage === "verify" && <Verify slug={form.slug} onVerified={(token, email) => {
        setDraft({ token, email });
        setSessionMsg("");
        setValues((p) => ({ ...p, [schema.peta.emel]: email }));
        go("fill");
      }} />}
      {stage === "fill" && draft && (
        <>
          {errors._session && <Alert kind="bad">{errors._session}</Alert>}
          <FormEngine schema={schema} values={values} setValue={setValue} errors={errors} readOnlyKeys={[schema.peta.emel]} idPrefix="f">
            <Documents docs={docs} files={files} setFiles={setFiles} token={draft.token} errors={errors} onLost={sessionLost} />
          </FormEngine>
          <div className="flex flex-wrap gap-3 justify-between">
            <Button variant="secondary" onClick={() => go("intro")}>Kembali</Button>
            <Button onClick={() => {
              const v = validateAnswers(schema, values);
              const errs: Record<string, string> = v.ok ? {} : { ...v.errors };
              for (const d of docs) if (d.wajib && files[d.k]?.status !== "done") errs[`dok:${d.k}`] = "Dokumen diperlukan";
              if (Object.keys(files).some((k) => files[k]?.status === "uploading")) errs._session = "Tunggu muat naik fail selesai.";
              setErrors(errs);
              if (Object.keys(errs).length) {
                requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid=true], .err")?.scrollIntoView({ behavior: "smooth", block: "center" }));
                return;
              }
              go("review");
            }}>Seterusnya</Button>
          </div>
        </>
      )}
      {stage === "review" && draft && (
        <Review schema={schema} values={values} docs={docs} files={files} token={draft.token} code={form.code} errors={errors}
          onBack={() => go("fill")} onLost={sessionLost}
          onServerErrors={(e) => { setErrors(e); go("fill"); }}
          onDone={(r) => { setResult(r); go("done"); }} />
      )}
      {stage === "done" && result && <Done res={result} />}
    </div>
  );
}

function Intro({ schema, onStart }: { schema: FormSchema; onStart: () => void }) {
  return (
    <div className="card p-4 sm:p-6 space-y-5">
      {schema.pengenalan && <p className="whitespace-pre-line">{schema.pengenalan}</p>}
      {schema.syarat.length > 0 && <section><h2 className="font-semibold mb-2">Syarat kelayakan</h2><ul className="list-disc pl-5 space-y-1">{schema.syarat.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      {schema.keutamaan.length > 0 && <section><h2 className="font-semibold mb-2">Keutamaan</h2><ul className="list-disc pl-5 space-y-1">{schema.keutamaan.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      <section>
        <h2 className="font-semibold mb-2">Dokumen yang perlu disediakan</h2>
        <ul className="list-disc pl-5 space-y-1">{schema.dokumen.map((d) => <li key={d.k}>{d.l}{!d.wajib && <span className="text-muted"> (jika berkenaan)</span>}</li>)}</ul>
        <p className="hint mt-2">Format PDF, JPG atau PNG. Maksimum 3 MB setiap fail.</p>
      </section>
      <Alert kind="info">Anda akan diminta mengesahkan e-mel dengan kod 6 digit sebelum mengisi borang. Maklumat anda dilindungi mengikut <Link to="/privasi" className="underline">Notis Privasi</Link>.</Alert>
      <Button onClick={onStart}>Mula permohonan</Button>
    </div>
  );
}

function Verify({ slug, onVerified }: { slug: string; onVerified: (token: string, email: string) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ts, setTs] = useState("");
  const [cool, setCool] = useState(0);
  const tsRef = useRef<TurnstileHandle>(null);
  useEffect(() => { if (cool <= 0) return; const t = setTimeout(() => setCool(cool - 1), 1000); return () => clearTimeout(t); }, [cool]);
  const sendCode = async () => {
    setBusy(true); setErr("");
    try { await post("/api/public/otp", { email, slug, purpose: "MOHON", turnstile: ts }); setSent(true); setCool(60); }
    catch (e) { setErr((e as Error).message); }
    finally { tsRef.current?.reset(); setBusy(false); }
  };
  const verify = async () => {
    setBusy(true); setErr("");
    try { const r = await post<{ draftToken: string; verifiedEmail: string }>("/api/public/otp/verify", { email, code, slug, purpose: "MOHON" }); onVerified(r.draftToken, r.verifiedEmail); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="card p-4 sm:p-6 space-y-4 max-w-lg">
      <h2 className="text-lg font-semibold">Sahkan e-mel anda</h2>
      <Field label="Alamat e-mel" id="v-email" hint="Kod pengesahan dan maklum balas permohonan akan dihantar ke e-mel ini.">
        <input id="v-email" className="input" type="email" inputMode="email" autoComplete="email" value={email} disabled={sent} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      {!sent && (
        <>
          <Turnstile ref={tsRef} onToken={setTs} />
          <Button loading={busy} disabled={!email.includes("@") || !ts} onClick={sendCode}>Hantar kod</Button>
        </>
      )}
      {sent && (
        <>
          <Alert kind="ok">Kod 6 digit telah dihantar ke {email}. Semak juga folder spam. Kod sah 10 minit.</Alert>
          <Field label="Kod pengesahan" id="v-code">
            <input id="v-code" className="input tnum tracking-[0.4em] text-center text-lg" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <div className="flex flex-wrap gap-3 items-center">
            <Button loading={busy} disabled={code.length !== 6} onClick={verify}>Sahkan</Button>
            <button type="button" className="link text-sm" onClick={() => { setSent(false); setCode(""); setErr(""); }} disabled={cool > 0}>{cool > 0 ? `Hantar semula dalam ${cool}s` : "Hantar kod baharu / tukar e-mel"}</button>
          </div>
        </>
      )}
      {err && <Alert kind="bad">{err}</Alert>}
    </div>
  );
}

function Documents({ docs, files, setFiles, token, errors, onLost }: {
  docs: { k: string; l: string; wajib?: boolean }[]; files: Record<string, FileState>; setFiles: React.Dispatch<React.SetStateAction<Record<string, FileState>>>;
  token: string; errors: Record<string, string>; onLost: (e: unknown) => boolean;
}) {
  const pick = async (key: string, file: File) => {
    const ok = /^(application\/pdf|image\/jpeg|image\/png)$/.test(file.type) || /\.(pdf|jpe?g|png)$/i.test(file.name);
    const patch = (s: FileState) => setFiles((p) => ({ ...p, [key]: s }));
    if (!ok) return patch({ name: file.name, size: file.size, status: "error", error: "Hanya PDF, JPG atau PNG" });
    if (file.size > MAX_FILE_BYTES) return patch({ name: file.name, size: file.size, status: "error", error: "Melebihi 3 MB" });
    patch({ name: file.name, size: file.size, status: "uploading" });
    try {
      await upload(`/api/public/draft/files?key=${encodeURIComponent(key)}&name=${encodeURIComponent(file.name)}`, file, { "X-Draft-Token": token });
      patch({ name: file.name, size: file.size, status: "done" });
    } catch (e) {
      if (onLost(e)) return;
      patch({ name: file.name, size: file.size, status: "error", error: (e as Error).message });
    }
  };
  const remove = async (key: string) => {
    try { await api("DELETE", `/api/public/draft/files?key=${encodeURIComponent(key)}`, undefined, { "X-Draft-Token": token }); } catch (e) { if (onLost(e)) return; }
    setFiles((p) => { const { [key]: _, ...r } = p; return r; });
  };
  return (
    <section className="card p-4 sm:p-6" aria-labelledby="dok-h">
      <h2 id="dok-h" className="text-lg font-semibold mb-1">Dokumen sokongan</h2>
      <p className="hint mb-4">PDF, JPG atau PNG, maksimum 3 MB setiap fail. Fail dimuat naik serta-merta apabila dipilih.</p>
      <ul className="space-y-3">
        {docs.map((d) => {
          const st = files[d.k]; const er = errors[`dok:${d.k}`];
          return (
            <li key={d.k} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[15px]">{d.l}{d.wajib && <span className="text-bad" aria-hidden> *</span>}</span>
                {st?.status === "done" && <span className="inline-flex items-center gap-1 text-ok text-sm"><CheckCircle2 className="size-4" aria-hidden /> {st.name}</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="btn btn-secondary btn-sm cursor-pointer">
                  <FileUp className="size-4" aria-hidden /> {st ? "Tukar fail" : "Pilih fail"}
                  <input type="file" className="sr-only" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(d.k, f); e.target.value = ""; }} />
                </label>
                {st?.status === "uploading" && <span className="text-sm text-muted inline-flex items-center gap-1"><RotateCw className="size-4 animate-spin" aria-hidden /> Memuat naik {st.name}...</span>}
                {st && st.status !== "uploading" && <button type="button" className="text-sm text-bad inline-flex items-center gap-1" onClick={() => void remove(d.k)}><Trash2 className="size-4" aria-hidden /> Buang</button>}
              </div>
              {st?.status === "error" && <p className="err">{st.name}: {st.error}. Cuba pilih fail semula.</p>}
              {er && st?.status !== "error" && <p className="err">{er}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Review({ schema, values, docs, files, token, code, errors, onBack, onLost, onServerErrors, onDone }: {
  schema: FormSchema; values: Answers; docs: { k: string; l: string }[]; files: Record<string, FileState>; token: string; code: string; errors: Record<string, string>;
  onBack: () => void; onLost: (e: unknown) => boolean; onServerErrors: (e: Record<string, string>) => void; onDone: (r: { ref: string; pdf: Blob | null; pdfFailed: boolean }) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [health, setHealth] = useState(false);
  const [sigEmpty, setSigEmpty] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sig = useRef<SigHandle>(null);
  const can = consent && (!schema.healthConsent || health) && !sigEmpty && !busy;
  void errors;

  const submit = async () => {
    setBusy(true); setErr("");
    const signature = sig.current!.toDataURL();
    let ref = "", uploadToken = "";
    try {
      const r = await api<{ ref: string; uploadToken: string }>("POST", "/api/public/draft/finalize", { answers: values, consent, healthConsent: health, signature }, { "X-Draft-Token": token });
      ref = r.ref; uploadToken = r.uploadToken;
    } catch (e) {
      setBusy(false);
      if (onLost(e)) return;
      if (e instanceof ApiError && e.data && (e.data as any).errors) { onServerErrors((e.data as any).errors); return; }
      setErr((e as Error).message); return;
    }
    // Permohonan sudah diterima. Jana PDF dalam pelayar dan muat naik; kegagalan tidak membatalkan permohonan.
    let pdf: Blob | null = null; let pdfFailed = false;
    try {
      const { buildPdfHtml, htmlToPdfBlob } = await import("../../lib/pdf");
      const nama = String(values[schema.peta.nama] ?? "");
      pdf = await htmlToPdfBlob(buildPdfHtml(schema, values, { ref, code, signature, tarikh: todayIso(), namaPenandatangan: nama, docs: docs.filter((d) => files[d.k]?.status === "done").map((d) => ({ label: d.l, name: files[d.k]!.name })) }));
      try { await upload("/api/public/applications/pdf", pdf, { "X-Upload-Token": uploadToken }); }
      catch { await upload("/api/public/applications/pdf", pdf, { "X-Upload-Token": uploadToken }); }
    } catch { pdfFailed = true; }
    onDone({ ref, pdf, pdfFailed });
  };

  return (
    <div className="space-y-6">
      <div className="card p-4 sm:p-6">
        <h2 className="text-lg font-semibold mb-3">Semak dan akui</h2>
        <p className="hint mb-3">Pastikan maklumat betul. Pilih "Kembali" untuk membetulkan.</p>
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {schema.skim && <div className="sm:col-span-2"><dt className="text-muted">{schema.skim.l}</dt><dd className="font-medium">{String(values[schema.skim.k] ?? "")}</dd></div>}
          {schema.seksyen.flatMap((s) => s.medan).filter((f) => f.t !== "nota" && f.t !== "jadual" && values[f.k] && String(values[f.k]).length > 0 && (!f.jika || (f.jika.v as string[]).includes(String(values[f.jika.k] ?? "")))).slice(0, 14).map((f) => (
            <div key={f.k}><dt className="text-muted">{f.l}</dt><dd className="font-medium break-words">{Array.isArray(values[f.k]) ? (values[f.k] as string[]).join(", ") : String(values[f.k])}</dd></div>
          ))}
        </dl>
        <p className="hint mt-3">{docs.filter((d) => files[d.k]?.status === "done").length} dokumen dimuat naik.</p>
      </div>
      <div className="card p-4 sm:p-6 space-y-4">
        <h2 className="text-lg font-semibold">Pengakuan</h2>
        <ol className="list-decimal pl-5 space-y-2 text-sm">{schema.deklarasi.map((x, i) => <li key={i}>{x}</li>)}</ol>
        <label className="flex gap-3 items-start min-h-11"><input type="checkbox" className="mt-1 size-5 accent-[var(--primary)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Saya mengaku maklumat di atas benar dan bersetuju dengan <Link to="/privasi" target="_blank" className="underline">Notis Privasi</Link>.</span></label>
        {schema.healthConsent && <label className="flex gap-3 items-start min-h-11"><input type="checkbox" className="mt-1 size-5 accent-[var(--primary)]" checked={health} onChange={(e) => setHealth(e.target.checked)} /><span>Saya bersetuju maklumat kesihatan saya dikumpul dan diproses untuk menilai permohonan ini.</span></label>}
        <SignaturePad ref={sig} label="Tandatangan pemohon" onChange={setSigEmpty} />
      </div>
      {err && <Alert kind="bad">{err}</Alert>}
      <div className="flex flex-wrap gap-3 justify-between">
        <Button variant="secondary" onClick={onBack} disabled={busy}>Kembali</Button>
        <Button onClick={submit} loading={busy} disabled={!can}>{busy ? "Menghantar..." : "Hantar permohonan"}</Button>
      </div>
    </div>
  );
}

function Done({ res }: { res: { ref: string; pdf: Blob | null; pdfFailed: boolean } }) {
  const url = useMemo(() => (res.pdf ? URL.createObjectURL(res.pdf) : null), [res.pdf]);
  return (
    <div className="card p-6 text-center space-y-4 max-w-xl mx-auto">
      <CheckCircle2 className="size-12 mx-auto text-ok" aria-hidden />
      <h2 className="text-xl font-semibold">Permohonan diterima</h2>
      <p>No. rujukan anda</p>
      <p className="text-2xl font-bold tnum break-all select-all" data-testid="ref">{res.ref}</p>
      <p className="text-sm text-muted">Satu e-mel pengesahan telah dihantar. Simpan nombor ini untuk menyemak status.</p>
      {url && <a className="btn btn-primary inline-flex" href={url} download={`borang-${res.ref.replace(/\//g, "-")}.pdf`}><Download className="size-4" aria-hidden /> Muat turun salinan PDF</a>}
      {res.pdfFailed && <Alert kind="warn">Salinan PDF tidak dapat dijana, tetapi permohonan anda telah diterima. Pihak MCM akan menghubungi anda jika perlu.</Alert>}
      <div><Link to="/semak" className="link">Semak status permohonan</Link></div>
    </div>
  );
}
