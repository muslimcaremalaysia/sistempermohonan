import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { BUILDER_TYPES } from "../../../shared/forms";
import type { Doc, Field, FieldType, FormSchema, Section } from "../../../shared/types";
import { FormEngine, initialValues } from "../../components/FormEngine";
import { Alert, Button, Field as Fld, Skeleton, useAsync, useToast } from "../../components/ui";
import { ApiError, get, put } from "../../lib/api";
import type { FormMeta } from "./Forms";

const TYPE_LABEL: Record<string, string> = { text: "Teks pendek", upper: "Teks huruf besar", teks: "Teks panjang", nombor: "Nombor", wang: "Jumlah RM", tarikh: "Tarikh", pilih: "Senarai pilihan", radio: "Pilih satu (butang)", semak: "Pilih banyak (kotak)", ic: "No. kad pengenalan", tel: "No. telefon", emel: "E-mel", nota: "Nota (tiada jawapan)", jadual: "Jadual (tetap)" };
const HAS_OPTIONS = ["pilih", "radio", "semak"];
const lines = (a: string[]) => a.join("\n");
const unlines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const newKey = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export default function Builder() {
  const { id = "" } = useParams();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(() => get<{ form: FormMeta; schema: FormSchema; version: number }>(`/api/forms/${id}`), [id]);
  const [s, setS] = useState<FormSchema | null>(null);
  const [dirty, setDirty] = useState(false);
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<"" | "klasik" | "futuristik">("");
  useEffect(() => { if (data) { setS(clone(data.schema)); setDirty(false); setErrs([]); } }, [data]);
  useEffect(() => { const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; addEventListener("beforeunload", h); return () => removeEventListener("beforeunload", h); }, [dirty]);
  if (loading) return <Skeleton rows={8} />;
  if (error || !data || !s) return <Alert kind="bad">{error ?? "Tidak dapat dimuatkan"}</Alert>;

  const upd = (fn: (d: FormSchema) => void) => setS((cur) => { const d = clone(cur!); fn(d); return d; }), mark = () => setDirty(true);
  const change = (fn: (d: FormSchema) => void) => { upd(fn); mark(); };
  const pinned = new Set([s.peta.nama, s.peta.ic, s.peta.noDaftar, s.peta.telefon, s.peta.emel, s.peta.jenis, ...(s.peta.alamat ?? []), ...(s.peta.icLain ?? [])].filter(Boolean) as string[]);
  const used = new Set(s.seksyen.flatMap((x) => x.medan.map((f) => f.jika?.k).filter(Boolean) as string[]));

  const publish = async () => {
    setBusy(true); setErrs([]);
    try {
      const r = await put<{ version: number }>(`/api/forms/${id}/schema`, { schema: s, baseVersion: data.version });
      toast.ok(`Versi ${r.version} diterbitkan. Permohonan lama kekal pada versi asal.`); setDirty(false); reload();
    } catch (e) { setErrs(e instanceof ApiError ? [e.message, ...((e.data?.errors as string[]) ?? [])] : ["Ralat"]); }
    finally { setBusy(false); }
  };

  const move = <T,>(arr: T[], i: number, d: number) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j]!, arr[i]!]; };

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><Link to="/admin/borang" className="text-sm link">← Senarai borang</Link><h1 className="text-2xl font-semibold">Bina borang {data.form.code}</h1><p className="text-sm text-muted">{data.form.name} · versi semasa {data.version} · {data.form.applications} permohonan</p></div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setPreview(preview ? "" : "klasik")}>{preview ? "Tutup pratonton" : "Pratonton"}</Button>
          <Button onClick={publish} loading={busy} disabled={!dirty}>Terbitkan versi baharu</Button>
        </div>
      </div>
      <Alert kind="info">Soalan jadual, soalan bersyarat dan pilihan skim yang sedia ada tidak boleh dicipta atau dibuang di sini. Medan asas (nama, IC/no. pendaftaran, telefon, e-mel, alamat, jenis bantuan) tidak boleh dibuang. Permohonan lama tidak berubah.</Alert>
      {errs.length > 0 && <Alert kind="bad"><ul className="list-disc pl-4">{errs.map((e, i) => <li key={i}>{e}</li>)}</ul></Alert>}

      {preview && (
        <section className="card p-4 space-y-3" aria-label="Pratonton">
          <div className="flex gap-2"><Button size="sm" variant={preview === "klasik" ? "primary" : "secondary"} onClick={() => setPreview("klasik")}>Klasik</Button><Button size="sm" variant={preview === "futuristik" ? "primary" : "secondary"} onClick={() => setPreview("futuristik")}>Futuristik</Button></div>
          <div data-theme={preview} className="p-4 rounded-lg" style={{ background: "var(--bg)", color: "var(--text)" }}>
            <h2 className="text-xl font-semibold">{s.tajuk}</h2><p className="text-muted">{s.subtajuk}</p>
            <div className="mt-4"><FormEngine schema={s} values={initialValues(s)} setValue={() => {}} errors={{}} idPrefix="pv" /></div>
          </div>
        </section>
      )}

      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Maklumat borang</h2>
        <Fld label="Tajuk" id="b-t"><input id="b-t" className="input" value={s.tajuk} onChange={(e) => change((d) => { d.tajuk = e.target.value; })} /></Fld>
        <Fld label="Subtajuk" id="b-st"><input id="b-st" className="input" value={s.subtajuk} onChange={(e) => change((d) => { d.subtajuk = e.target.value; })} /></Fld>
        <Fld label="Pengenalan" id="b-p"><textarea id="b-p" className="input" rows={3} value={s.pengenalan} onChange={(e) => change((d) => { d.pengenalan = e.target.value; })} /></Fld>
        <div className="grid md:grid-cols-3 gap-3">
          <Fld label="Syarat (satu per baris)" id="b-sy"><textarea id="b-sy" className="input" rows={6} value={lines(s.syarat)} onChange={(e) => change((d) => { d.syarat = unlines(e.target.value); })} /></Fld>
          <Fld label="Keutamaan (satu per baris)" id="b-k"><textarea id="b-k" className="input" rows={6} value={lines(s.keutamaan)} onChange={(e) => change((d) => { d.keutamaan = unlines(e.target.value); })} /></Fld>
          <Fld label="Deklarasi (satu per baris)" id="b-d"><textarea id="b-d" className="input" rows={6} value={lines(s.deklarasi)} onChange={(e) => change((d) => { d.deklarasi = unlines(e.target.value); })} /></Fld>
        </div>
      </section>

      {s.seksyen.map((sec, si) => (
        <section key={si} className="card p-4 space-y-3">
          <div className="flex items-end gap-2">
            <div className="flex-1"><Fld label={`Seksyen ${si + 1}`} id={`s${si}`}><input id={`s${si}`} className="input" value={sec.tajuk} onChange={(e) => change((d) => { d.seksyen[si]!.tajuk = e.target.value; })} /></Fld></div>
            <Button size="sm" variant="secondary" aria-label="Naikkan seksyen" disabled={si === 0} onClick={() => change((d) => move(d.seksyen, si, -1))}><ArrowUp className="size-4" /></Button>
            <Button size="sm" variant="secondary" aria-label="Turunkan seksyen" disabled={si === s.seksyen.length - 1} onClick={() => change((d) => move(d.seksyen, si, 1))}><ArrowDown className="size-4" /></Button>
            <Button size="sm" variant="secondary" aria-label="Buang seksyen" disabled={sec.medan.some((f) => pinned.has(f.k) || used.has(f.k))} onClick={() => change((d) => { d.seksyen.splice(si, 1); })}><Trash2 className="size-4" /></Button>
          </div>
          <Fld label="Nota seksyen (pilihan)" id={`sn${si}`}><input id={`sn${si}`} className="input" value={sec.nota ?? ""} onChange={(e) => change((d) => { d.seksyen[si]!.nota = e.target.value || undefined; })} /></Fld>
          <ul className="space-y-3">
            {sec.medan.map((f, fi) => (
              <FieldEditor key={f.k} f={f} locked={pinned.has(f.k) || used.has(f.k)} first={fi === 0} last={fi === sec.medan.length - 1}
                onChange={(fn) => change((d) => fn(d.seksyen[si]!.medan[fi]!))} onMove={(dir) => change((d) => move(d.seksyen[si]!.medan, fi, dir))} onDelete={() => change((d) => { d.seksyen[si]!.medan.splice(fi, 1); })} />
            ))}
          </ul>
          <Button size="sm" variant="secondary" onClick={() => change((d) => { d.seksyen[si]!.medan.push({ k: newKey(), l: "Soalan baharu", t: "text", wajib: false } as Field); })}><Plus className="size-4" aria-hidden /> Tambah soalan</Button>
        </section>
      ))}
      <Button variant="secondary" onClick={() => change((d) => { d.seksyen.push({ tajuk: "Seksyen baharu", medan: [] } as Section); })}><Plus className="size-4" aria-hidden /> Tambah seksyen</Button>

      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Dokumen disokong</h2>
        {s.dokumen.map((dk, i) => (
          <div key={dk.k} className="flex flex-wrap items-center gap-2">
            <input className="input flex-1 min-w-48" aria-label={`Nama dokumen ${i + 1}`} value={dk.l} onChange={(e) => change((d) => { d.dokumen[i]!.l = e.target.value; })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!dk.wajib} onChange={(e) => change((d) => { d.dokumen[i]!.wajib = e.target.checked; })} /> Wajib</label>
            <Button size="sm" variant="secondary" aria-label="Naikkan" disabled={i === 0} onClick={() => change((d) => move(d.dokumen, i, -1))}><ArrowUp className="size-4" /></Button>
            <Button size="sm" variant="secondary" aria-label="Turunkan" disabled={i === s.dokumen.length - 1} onClick={() => change((d) => move(d.dokumen, i, 1))}><ArrowDown className="size-4" /></Button>
            <Button size="sm" variant="secondary" aria-label="Buang dokumen" onClick={() => change((d) => { d.dokumen.splice(i, 1); })}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => change((d) => { d.dokumen.push({ k: newKey(), l: "Dokumen baharu", wajib: false } as Doc); })}><Plus className="size-4" aria-hidden /> Tambah dokumen</Button>
        {s.skim && <p className="hint">Dokumen khusus mengikut skim ({s.skim.pilihan.map((p) => p.v).join(", ")}) diuruskan bersama pilihan skim dan tidak boleh diubah di sini.</p>}
      </section>
    </div>
  );
}

function FieldEditor({ f, locked, first, last, onChange, onMove, onDelete }: {
  f: Field; locked: boolean; first: boolean; last: boolean; onChange: (fn: (f: Field) => void) => void; onMove: (d: number) => void; onDelete: () => void;
}) {
  const builderType = BUILDER_TYPES.includes(f.t);
  return (
    <li className="border border-line rounded-lg p-3 space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-56"><Fld label="Soalan" id={`l-${f.k}`}><input id={`l-${f.k}`} className="input" value={f.l} onChange={(e) => onChange((x) => { x.l = e.target.value; })} /></Fld></div>
        <div className="w-52"><Fld label="Jenis" id={`t-${f.k}`}>
          <select id={`t-${f.k}`} className="input" value={f.t} disabled={!builderType || locked} onChange={(e) => onChange((x) => { x.t = e.target.value as FieldType; if (!HAS_OPTIONS.includes(x.t)) delete x.pilihan; else x.pilihan ??= ["Pilihan 1"]; })}>
            {!builderType && <option value={f.t}>{TYPE_LABEL[f.t] ?? f.t}</option>}
            {BUILDER_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select></Fld></div>
        <Button size="sm" variant="secondary" aria-label="Naikkan" disabled={first} onClick={() => onMove(-1)}><ArrowUp className="size-4" /></Button>
        <Button size="sm" variant="secondary" aria-label="Turunkan" disabled={last} onClick={() => onMove(1)}><ArrowDown className="size-4" /></Button>
        <Button size="sm" variant="secondary" aria-label="Buang soalan" disabled={locked} title={locked ? "Medan asas atau dirujuk soalan lain" : undefined} onClick={onDelete}><Trash2 className="size-4" /></Button>
      </div>
      {f.t !== "nota" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.wajib} onChange={(e) => onChange((x) => { x.wajib = e.target.checked; })} /> Wajib dijawab</label>}
      {f.t === "nota" && <Fld label="Teks nota" id={`n-${f.k}`}><textarea id={`n-${f.k}`} className="input" rows={2} value={f.nota ?? ""} onChange={(e) => onChange((x) => { x.nota = e.target.value; })} /></Fld>}
      {HAS_OPTIONS.includes(f.t) && <Fld label="Pilihan (satu per baris)" id={`o-${f.k}`}><textarea id={`o-${f.k}`} className="input" rows={4} value={lines(f.pilihan ?? [])} onChange={(e) => onChange((x) => { x.pilihan = unlines(e.target.value); })} /></Fld>}
      {f.jika && <p className="hint">Soalan bersyarat: dipaparkan bila “{f.jika.k}” = {f.jika.v.join(" / ")}</p>}
      <p className="hint tnum">Kunci: {f.k}{locked ? " (medan asas / dirujuk)" : ""}</p>
    </li>
  );
}
