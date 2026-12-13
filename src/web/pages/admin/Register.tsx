import { Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Answers, FormSchema } from "../../../shared/types";
import { FormEngine, initialValues } from "../../components/FormEngine";
import { Alert, Button, Field, Skeleton, useAsync, useToast } from "../../components/ui";
import { ApiError, get, post, upload } from "../../lib/api";
import { todayIso } from "../../lib/format";

interface FormRow { id: string; code: string; name: string; status: string }

export default function Register() {
  const toast = useToast();
  const forms = useAsync(() => get<{ forms: FormRow[] }>("/api/forms"), []);
  const [formId, setFormId] = useState("");
  const [schema, setSchema] = useState<FormSchema | null>(null);
  const [code, setCode] = useState("");
  const [values, setValues] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; ref: string } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!formId) { setSchema(null); return; }
    let alive = true;
    get<{ form: FormRow; schema: FormSchema }>(`/api/forms/${formId}`).then((r) => {
      if (!alive) return;
      setSchema(r.schema); setCode(r.form.code); setValues(initialValues(r.schema)); setErrors({}); setErr("");
    }, (e: Error) => setErr(e.message));
    return () => { alive = false; };
  }, [formId]);

  if (forms.loading) return <Skeleton rows={5} />;
  if (done && schema) return <Uploads done={done} schema={schema} onAgain={() => { setDone(null); setValues(initialValues(schema)); }} />;

  const submit = async () => {
    setBusy(true); setErr(""); setErrors({});
    try {
      const r = await post<{ id: string; ref: string }>("/api/applications/manual", { formCode: code, answers: values, submittedDate: date });
      toast.ok(`Didaftar: ${r.ref}`);
      setDone(r);
    } catch (e) {
      if (e instanceof ApiError) { setErr(e.message); setErrors((e.data?.errors as Record<string, string>) ?? {}); } else setErr("Ralat. Cuba lagi.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <h1 className="text-2xl font-semibold">Daftar permohonan manual</h1>
      <p className="text-sm text-muted">Untuk permohonan kertas atau WhatsApp. Hanya nama pemohon wajib; dokumen boleh dimuat naik selepas didaftarkan.</p>
      <div className="card p-4 grid sm:grid-cols-2 gap-4">
        <Field label="Borang" id="rg-f"><select id="rg-f" className="input" value={formId} onChange={(e) => setFormId(e.target.value)}><option value="">-- Pilih borang --</option>{forms.data?.forms.map((f) => <option key={f.id} value={f.id}>{f.code} {f.name}</option>)}</select></Field>
        <Field label="Tarikh permohonan diterima" id="rg-d"><input id="rg-d" type="date" className="input" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {err && <Alert kind="bad">{err}</Alert>}
      {schema && (
        <>
          <FormEngine schema={schema} values={values} setValue={(k, v) => setValues((s) => ({ ...s, [k]: v }))} errors={errors} idPrefix="rg" />
          <div className="flex justify-end"><Button onClick={submit} loading={busy}>Daftar permohonan</Button></div>
        </>
      )}
    </div>
  );
}

function Uploads({ done, schema, onAgain }: { done: { id: string; ref: string }; schema: FormSchema; onAgain: () => void }) {
  const toast = useToast();
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const docs = [...schema.dokumen, ...(schema.skim?.pilihan.flatMap((p) => p.dok ?? []) ?? [])];
  const uniq = docs.filter((d, i) => docs.findIndex((x) => x.k === d.k) === i);
  return (
    <div className="space-y-4 max-w-3xl">
      <Alert kind="ok">Permohonan didaftarkan. No. rujukan: <b className="tnum">{done.ref}</b></Alert>
      <div className="card p-4 space-y-2">
        <h2 className="font-semibold">Muat naik dokumen (pilihan)</h2>
        {uniq.length === 0 && <p className="text-sm text-muted">Borang ini tiada senarai dokumen.</p>}
        {uniq.map((d) => (
          <div key={d.k} className="flex items-center justify-between gap-2 text-sm py-1 border-b border-line/60">
            <span>{d.l}{sent[d.k] && <span className="ml-2 text-ok">✓</span>}</span>
            <label className="btn btn-secondary btn-sm cursor-pointer"><Upload className="size-4" aria-hidden /> Pilih fail
              <input type="file" className="sr-only" accept=".pdf,.jpg,.jpeg,.png" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
                try { await upload(`/api/applications/${done.id}/files?kind=LAMPIRAN&label=${encodeURIComponent(d.k)}&name=${encodeURIComponent(f.name)}`, f); setSent((s) => ({ ...s, [d.k]: true })); }
                catch (x) { toast.err((x as Error).message); }
              }} />
            </label>
          </div>
        ))}
      </div>
      <div className="flex gap-2"><Link className="btn btn-primary" to={`/admin/permohonan/${done.id}`}>Buka permohonan</Link><Button variant="secondary" onClick={onAgain}>Daftar lagi</Button></div>
    </div>
  );
}
