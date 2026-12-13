import { Plus, Trash2 } from "lucide-react";
import { useId, type ReactNode } from "react";
import { formatIc, isVisible } from "../../shared/forms";
import type { Answers, AnswerValue, Column, Field, FormSchema } from "../../shared/types";
import { Field as FieldWrap } from "./ui";

/** Nilai awal: baris lalai bagi jadual (cth. prestasi 2.26) */
export function initialValues(schema: FormSchema): Answers {
  const v: Answers = {};
  for (const s of schema.seksyen)
    for (const f of s.medan) {
      if (f.t === "jadual") v[f.k] = (f.asal ?? []).map((r) => ({ ...Object.fromEntries((f.kolum ?? []).map((c) => [c.k, ""])), ...r }));
      else if (f.t === "semak") v[f.k] = [];
      else if (f.t !== "nota") v[f.k] = "";
    }
  if (schema.skim) v[schema.skim.k] = "";
  return v;
}

function fmtIcPartial(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 12);
  return d.length <= 6 ? d : d.length <= 8 ? `${d.slice(0, 6)}-${d.slice(6)}` : formatIc(d);
}

type Setter = (k: string, v: AnswerValue) => void;

function Scalar({ t, value, onChange, id, pilihan, invalid, label, describedBy, readOnly }: {
  t: Field["t"]; value: string; onChange: (v: string) => void; id: string; pilihan?: string[]; invalid: boolean; label: string; describedBy?: string; readOnly?: boolean;
}) {
  const common = { id, "aria-invalid": invalid, "aria-describedby": describedBy, className: "input", readOnly, disabled: readOnly && t === "pilih" } as const;
  switch (t) {
    case "teks":
      return <textarea {...common} rows={4} maxLength={4000} value={value} onChange={(e) => onChange(e.target.value)} />;
    case "pilih":
      return (
        <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">-- Pilih --</option>
          {pilihan?.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      );
    case "tarikh":
      return <input {...common} type="date" value={value} onChange={(e) => onChange(e.target.value)} />;
    case "emel":
      return <input {...common} type="email" autoComplete="email" inputMode="email" maxLength={254} value={value} onChange={(e) => onChange(e.target.value)} />;
    case "tel":
      return <input {...common} type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="01XXXXXXXX" value={value} onChange={(e) => onChange(e.target.value)} />;
    case "ic":
      return <input {...common} type="text" inputMode="numeric" maxLength={14} placeholder="010203-10-1234" value={value} onChange={(e) => onChange(fmtIcPartial(e.target.value))} />;
    case "nombor":
      return <input {...common} type="text" inputMode="decimal" maxLength={14} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))} />;
    case "wang":
      return (
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm pointer-events-none" aria-hidden>RM</span>
          <input {...common} type="text" inputMode="decimal" maxLength={14} className="input tnum !pl-11" aria-label={`${label} (RM)`} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))} />
        </div>
      );
    case "upper":
      return <input {...common} type="text" maxLength={300} style={{ textTransform: "uppercase" }} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />;
    default:
      return <input {...common} type="text" maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} />;
  }
}

function Choice({ f, value, onChange, error, idBase }: { f: Field; value: AnswerValue; onChange: (v: AnswerValue) => void; error?: string; idBase: string }) {
  const multi = f.t === "semak";
  const cur = multi ? (Array.isArray(value) ? (value as string[]) : []) : typeof value === "string" ? value : "";
  const name = useId();
  return (
    <fieldset aria-describedby={error ? `${idBase}-err` : undefined}>
      <legend className="label">{f.l}{f.wajib && <span className="text-bad" aria-hidden> *</span>}</legend>
      <div className={`grid gap-2 ${(f.pilihan?.length ?? 0) > 3 && multi ? "sm:grid-cols-2" : ""}`}>
        {f.pilihan?.map((p) => {
          const on = multi ? (cur as string[]).includes(p) : cur === p;
          return (
            <label key={p} className="flex items-start gap-3 p-3 rounded-lg border cursor-pointer min-h-11" style={{ borderColor: on ? "var(--primary)" : "var(--border)", background: on ? "color-mix(in srgb, var(--primary) 10%, transparent)" : undefined }}>
              <input
                type={multi ? "checkbox" : "radio"} name={name} checked={on} className="mt-1 size-4 accent-[var(--primary)]"
                onChange={() => onChange(multi ? (on ? (cur as string[]).filter((x) => x !== p) : [...(cur as string[]), p]) : p)}
              />
              <span className="text-[15px]">{p}</span>
            </label>
          );
        })}
      </div>
      {error && <p className="err" id={`${idBase}-err`}>{error}</p>}
    </fieldset>
  );
}

function Table({ f, value, onChange, error, idBase }: { f: Field; value: AnswerValue; onChange: (v: AnswerValue) => void; error?: string; idBase: string }) {
  const rows = (Array.isArray(value) ? value : []) as Record<string, string>[];
  const cols = f.kolum ?? [];
  const blank = () => Object.fromEntries(cols.map((c) => [c.k, ""])) as Record<string, string>;
  const set = (i: number, c: Column, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [c.k]: v } : r)));
  return (
    <div>
      <p className="label">{f.l}{f.wajib && <span className="text-bad" aria-hidden> *</span>}</p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-lg border border-line p-3 relative">
            <div className="grid sm:grid-cols-2 gap-3">
              {cols.map((c) => (
                <FieldWrap key={c.k} label={c.l} id={`${idBase}-${i}-${c.k}`}>
                  <Scalar t={c.t} value={r[c.k] ?? ""} id={`${idBase}-${i}-${c.k}`} pilihan={c.pilihan} invalid={false} label={c.l} onChange={(v) => set(i, c, v)} />
                </FieldWrap>
              ))}
            </div>
            <button type="button" className="mt-2 text-sm text-bad inline-flex items-center gap-1" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Buang baris ${i + 1}`}>
              <Trash2 className="size-4" aria-hidden /> Buang baris
            </button>
          </div>
        ))}
      </div>
      {rows.length < 50 && (
        <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => onChange([...rows, blank()])}>
          <Plus className="size-4" aria-hidden /> Tambah baris
        </button>
      )}
      {error && <p className="err" id={`${idBase}-err`}>{error}</p>}
    </div>
  );
}

export function FieldInput({ f, value, onChange, error, idPrefix, readOnly }: { f: Field; value: AnswerValue | undefined; onChange: (v: AnswerValue) => void; error?: string; idPrefix: string; readOnly?: boolean }) {
  const id = `${idPrefix}-${f.k}`;
  if (f.t === "nota") return <p className="hint md:col-span-2">{f.nota ?? f.l}</p>;
  if (f.t === "radio" || f.t === "semak") return <Choice f={f} value={value ?? (f.t === "semak" ? [] : "")} onChange={onChange} error={error} idBase={id} />;
  if (f.t === "jadual") return <Table f={f} value={value ?? []} onChange={onChange} error={error} idBase={id} />;
  return (
    <FieldWrap label={f.l} id={id} error={error} required={f.wajib} hint={f.nota}>
      <Scalar t={f.t} value={typeof value === "string" ? value : ""} id={id} pilihan={f.pilihan} invalid={!!error} label={f.l} describedBy={error ? `${id}-err` : undefined} readOnly={readOnly} onChange={(v) => onChange(v)} />
    </FieldWrap>
  );
}

/** Render semua seksyen dan skim daripada definisi borang (F-02). Medan `jika` disembunyikan bila syarat tidak dipenuhi. */
export function FormEngine({ schema, values, setValue, errors, idPrefix = "f", readOnlyKeys = [], children }: {
  schema: FormSchema; values: Answers; setValue: Setter; errors: Record<string, string>; idPrefix?: string; readOnlyKeys?: string[]; children?: ReactNode;
}) {
  return (
    <div className="space-y-6">
      {schema.skim && (
        <section className="card p-4 sm:p-6">
          <Choice
            f={{ k: schema.skim.k, l: schema.skim.l, t: "radio", wajib: schema.skim.wajib !== false, pilihan: schema.skim.pilihan.map((p) => p.v) }}
            value={values[schema.skim.k] ?? ""} onChange={(v) => setValue(schema.skim!.k, v)} error={errors[schema.skim.k]} idBase={`${idPrefix}-${schema.skim.k}`}
          />
        </section>
      )}
      {schema.seksyen.map((s, i) => {
        const visible = s.medan.filter((f) => isVisible(f, values));
        if (visible.length === 0) return null;
        return (
          <section key={i} className="card p-4 sm:p-6" aria-labelledby={`${idPrefix}-s${i}`}>
            <h2 id={`${idPrefix}-s${i}`} className="text-lg font-semibold mb-1">{s.tajuk}</h2>
            {s.nota && <p className="hint mb-3">{s.nota}</p>}
            <div className="grid md:grid-cols-2 gap-4 mt-3">
              {visible.map((f) => {
                const full = f.penuh || f.t === "teks" || f.t === "jadual" || f.t === "radio" || f.t === "semak" || f.t === "nota";
                return (
                  <div key={f.k} className={full ? "md:col-span-2" : ""}>
                    <FieldInput f={f} value={values[f.k]} onChange={(v) => setValue(f.k, v)} error={errors[f.k]} idPrefix={idPrefix} readOnly={readOnlyKeys.includes(f.k)} />
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {children}
    </div>
  );
}
