import { Copy, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Empty, Field, Modal, Skeleton, useAsync, useToast } from "../../components/ui";
import { ApiError, get, post, put } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";

export interface FormMeta {
  id: string; code: string; slug: string; name: string; applicantType: string; status: string; online: boolean; openAt: string | null; closeAt: string | null; theme: string;
  refFormat: string; refYear: number; nextNo: number; reportRequired: boolean; reportDays: number; applications: number; version?: number | null;
}
const STATUS_TXT: Record<string, string> = { DRAF: "Draf", BUKA: "Dibuka", TUTUP: "Ditutup" };

// datetime-local <-> ISO (waktu Malaysia, GMT+8)
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(`${v}:00+08:00`).toISOString() : null);

export default function Forms() {
  const { data, loading, error, reload } = useAsync(() => get<{ forms: FormMeta[] }>("/api/forms"), []);
  const toast = useToast();
  const [edit, setEdit] = useState<FormMeta | null>(null);
  const [create, setCreate] = useState(false);
  const link = (f: FormMeta) => `${location.origin}/b/${f.slug}`;
  if (loading) return <Skeleton rows={6} />;
  if (error) return <Alert kind="bad">{error}</Alert>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-semibold">Borang</h1><Button onClick={() => setCreate(true)}><Plus className="size-4" aria-hidden /> Borang baharu</Button></div>
      {data!.forms.length === 0 ? <Empty>Tiada borang.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="tbl"><thead><tr><th>Kod</th><th>Nama</th><th>Status</th><th>Permohonan</th><th>Tutup</th><th>No. seterusnya</th><th><span className="sr-only">Tindakan</span></th></tr></thead>
            <tbody>{data!.forms.map((f) => (
              <tr key={f.id}>
                <td className="tnum">{f.code}</td><td>{f.name}{!f.online && <span className="hint block">Luar talian (daftar manual sahaja)</span>}</td>
                <td>{STATUS_TXT[f.status] ?? f.status}</td><td className="tnum">{f.applications}</td><td>{f.closeAt ? fmtDateTime(f.closeAt) : "-"}</td><td className="tnum">{f.refYear}: {f.nextNo}</td>
                <td className="whitespace-nowrap space-x-2">
                  <Button size="sm" variant="secondary" aria-label={`Tetapan ${f.code}`} onClick={() => setEdit(f)}><Pencil className="size-4" aria-hidden /> Tetapan</Button>
                  <Link className="btn btn-secondary btn-sm" to={`/admin/borang/${f.id}`}>Bina</Link>
                  <Button size="sm" variant="secondary" aria-label={`Salin pautan ${f.code}`} onClick={async () => { await navigator.clipboard?.writeText(link(f)); toast.ok("Pautan disalin"); }}><Copy className="size-4" aria-hidden /></Button>
                </td>
              </tr>))}</tbody></table>
        </div>
      )}
      {edit && <MetaDialog f={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      {create && <CreateDialog forms={data!.forms} onClose={() => setCreate(false)} onDone={() => { setCreate(false); reload(); }} />}
    </div>
  );
}

function MetaDialog({ f, onClose, onDone }: { f: FormMeta; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [s, setS] = useState({ name: f.name, status: f.status, online: f.online, openAt: toLocal(f.openAt), closeAt: toLocal(f.closeAt), theme: f.theme, refFormat: f.refFormat, nextNo: String(f.nextNo), reportRequired: f.reportRequired, reportDays: String(f.reportDays) });
  const [err, setErr] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr([]);
    try {
      await put(`/api/forms/${f.id}`, { name: s.name, status: s.status, online: s.online, openAt: fromLocal(s.openAt), closeAt: fromLocal(s.closeAt), theme: s.theme, refFormat: s.refFormat, nextNo: Number(s.nextNo), reportRequired: s.reportRequired, reportDays: Number(s.reportDays) });
      toast.ok("Tetapan disimpan"); onDone();
    } catch (e) { const a = e instanceof ApiError ? [e.message, ...(((e.data?.errors as string[]) ?? []))] : ["Ralat"]; setErr(a); } finally { setBusy(false); }
  };
  const set = (k: string, v: unknown) => setS((x) => ({ ...x, [k]: v }));
  return (
    <Modal open wide title={`Tetapan ${f.code}`} onClose={onClose}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Nama" id="m-n"><input id="m-n" className="input" value={s.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Status" id="m-s"><select id="m-s" className="input" value={s.status} onChange={(e) => set("status", e.target.value)}><option value="DRAF">Draf</option><option value="BUKA">Dibuka</option><option value="TUTUP">Ditutup</option></select></Field>
        <Field label="Buka pada" id="m-o"><input id="m-o" type="datetime-local" className="input" value={s.openAt} onChange={(e) => set("openAt", e.target.value)} /></Field>
        <Field label="Tutup pada" id="m-c"><input id="m-c" type="datetime-local" className="input" value={s.closeAt} onChange={(e) => set("closeAt", e.target.value)} /></Field>
        <Field label="Theme awam" id="m-t"><select id="m-t" className="input" value={s.theme} onChange={(e) => set("theme", e.target.value)}><option value="futuristik">Futuristik</option><option value="klasik">Klasik</option></select></Field>
        <Field label="Borang dalam talian" id="m-l" hint="Matikan jika permohonan hanya didaftar manual (cth. 2.20)."><select id="m-l" className="input" value={s.online ? "1" : "0"} onChange={(e) => set("online", e.target.value === "1")}><option value="1">Ya</option><option value="0">Tidak</option></select></Field>
        <Field label="Format no. rujukan" id="m-r" hint="Mesti ada {N}; {YYYY} = tahun."><input id="m-r" className="input tnum" value={s.refFormat} onChange={(e) => set("refFormat", e.target.value)} /></Field>
        <Field label="No. seterusnya" id="m-x" hint="Tidak boleh dikurangkan selepas ada permohonan."><input id="m-x" inputMode="numeric" className="input tnum" value={s.nextNo} onChange={(e) => set("nextNo", e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label="Perlu laporan penajaan" id="m-p"><select id="m-p" className="input" value={s.reportRequired ? "1" : "0"} onChange={(e) => set("reportRequired", e.target.value === "1")}><option value="0">Tidak</option><option value="1">Ya</option></select></Field>
        <Field label="Hari laporan selepas bayaran" id="m-d"><input id="m-d" inputMode="numeric" className="input tnum" value={s.reportDays} onChange={(e) => set("reportDays", e.target.value.replace(/\D/g, ""))} /></Field>
      </div>
      {err.length > 0 && <Alert kind="bad" className="mt-3"><ul className="list-disc pl-4">{err.map((e, i) => <li key={i}>{e}</li>)}</ul></Alert>}
      <div className="flex justify-end gap-2 mt-4"><Button variant="secondary" onClick={onClose}>Batal</Button><Button onClick={save} loading={busy}>Simpan</Button></div>
    </Modal>
  );
}

function CreateDialog({ forms, onClose, onDone }: { forms: FormMeta[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [s, setS] = useState({ code: "", name: "", refFormat: "", applicantType: "INDIVIDU", copyFrom: "", startNo: "1" });
  const [err, setErr] = useState("");
  const set = (k: string, v: string) => setS((x) => ({ ...x, [k]: v }));
  return (
    <Modal open title="Borang baharu" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Kod (cth. 2.30)" id="c-c"><input id="c-c" className="input tnum" value={s.code} onChange={(e) => set("code", e.target.value)} /></Field>
        <Field label="Nama borang" id="c-n"><input id="c-n" className="input" value={s.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Format no. rujukan" id="c-r" hint="Contoh: MCMS/2.30/{YYYY}/{N}"><input id="c-r" className="input tnum" value={s.refFormat} placeholder={s.code ? `MCMS/${s.code}/{YYYY}/{N}` : ""} onChange={(e) => set("refFormat", e.target.value)} /></Field>
        <Field label="Jenis pemohon" id="c-t"><select id="c-t" className="input" value={s.applicantType} onChange={(e) => set("applicantType", e.target.value)}><option value="INDIVIDU">Individu</option><option value="ORGANISASI">Organisasi</option></select></Field>
        <Field label="Salin daripada borang (pilihan)" id="c-f"><select id="c-f" className="input" value={s.copyFrom} onChange={(e) => set("copyFrom", e.target.value)}><option value="">-- Borang kosong --</option>{forms.map((f) => <option key={f.id} value={f.id}>{f.code} {f.name}</option>)}</select></Field>
        <Field label="No. permulaan" id="c-s"><input id="c-s" inputMode="numeric" className="input tnum" value={s.startNo} onChange={(e) => set("startNo", e.target.value.replace(/\D/g, ""))} /></Field>
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button disabled={!s.code || !s.name} onClick={async () => {
            try { await post("/api/forms", { ...s, refFormat: s.refFormat || `MCMS/${s.code}/{YYYY}/{N}`, copyFrom: s.copyFrom || undefined, startNo: Number(s.startNo) || 1 }); toast.ok("Borang dicipta (status Draf)"); onDone(); }
            catch (e) { setErr((e as Error).message); }
          }}>Cipta</Button></div>
      </div>
    </Modal>
  );
}
