import { CheckCircle2, Download, FileText, FileUp, RotateCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Field, Skeleton } from "../../components/ui";
import { ApiError, api, post, upload } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";

interface RFile { id: string; name: string; size: number; at: string; removable: boolean }
interface Info { ref: string; form: string; name: string; dueDate: string; late: boolean; submittedAt: string | null; files: RFile[]; hasBorang13: boolean; maxFiles: number }

const MAX = 3 * 1024 * 1024;
const OK_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Pautan laporan penajaan /laporan/#token. Token di hash supaya tidak masuk log pelayan atau Referer.
export default function Report() {
  const [token] = useState(() => { const t = location.hash.replace(/^#/, ""); history.replaceState(null, "", location.pathname); return t; });
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => post<Info>("/api/report/lookup", { token }).then(setInfo, (e: Error) => setError(e.message)), [token]);
  useEffect(() => { if (!token) setError("Pautan tidak lengkap."); else void load(); }, [token, load]);
  if (error) return <div className="space-y-3"><Alert kind="bad">{error}</Alert><p className="text-sm text-muted">Jika laporan telah diterima oleh MCM atau pautan telah tamat, sila hubungi pejabat MCM untuk pautan baharu.</p><Link className="link" to="/">Laman utama</Link></div>;
  if (!info) return <Skeleton rows={6} />;
  return <ReportForm info={info} token={token} reload={load} />;
}

function ReportForm({ info, token, reload }: { info: Info; token: string; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const pending = info.files.filter((f) => f.removable).length;
  const full = info.files.length >= info.maxFiles;

  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    setMsg(null);
    for (const f of Array.from(list)) {
      if (!OK_TYPES.includes(f.type)) { setMsg({ kind: "bad", text: `${f.name}: hanya PDF, JPG atau PNG.` }); continue; }
      if (f.size > MAX) { setMsg({ kind: "bad", text: `${f.name}: saiz melebihi 3 MB.` }); continue; }
      setBusy(`Memuat naik ${f.name}...`);
      try { await upload(`/api/report/file?name=${encodeURIComponent(f.name)}`, f, { "X-Report-Token": token }); }
      catch (e) { setMsg({ kind: "bad", text: `${f.name}: ${(e as Error).message}` }); break; }
    }
    setBusy(null);
    await reload();
  };

  const remove = async (f: RFile) => {
    setBusy(`Membuang ${f.name}...`); setMsg(null);
    try { await api("DELETE", `/api/report/file/${encodeURIComponent(f.id)}`, undefined, { "X-Report-Token": token }); }
    catch (e) { setMsg({ kind: "bad", text: (e as Error).message }); }
    setBusy(null);
    await reload();
  };

  const borang13 = async () => {
    setBusy("Memuat turun Borang 13..."); setMsg(null);
    try {
      const res = await fetch("/api/report/borang13", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      if (!res.ok) { const d = await res.json().catch(() => ({})) as { error?: string }; throw new ApiError(res.status, d.error ?? "Gagal memuat turun."); }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = "Borang-13-Laporan-Penajaan.pdf"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { setMsg({ kind: "bad", text: (e as Error).message }); }
    setBusy(null);
  };

  const submit = async () => {
    setBusy("Menghantar laporan..."); setMsg(null);
    try { await post("/api/report/submit", { token, note }); setDone(true); setNote(""); await reload(); }
    catch (e) { setMsg({ kind: "bad", text: (e as Error).message }); }
    setBusy(null);
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-muted">Laporan penajaan (Borang 13)</p>
        <h1 className="text-xl sm:text-2xl font-semibold">{info.form}</h1>
        <p className="text-sm mt-1">No. rujukan <span className="font-semibold tnum">{info.ref}</span> · {info.name}</p>
      </div>

      {done && <Alert kind="ok"><b>Laporan dihantar.</b> Terima kasih. Salinan pengesahan telah dihantar ke e-mel anda. Pihak MCM akan menyemak laporan ini.</Alert>}
      {!done && info.submittedAt && <Alert kind="ok">Laporan telah dihantar pada {fmtDateTime(info.submittedAt)} dan sedang disemak oleh MCM. Anda masih boleh menambah fail jika perlu.</Alert>}
      {!info.submittedAt && (info.late
        ? <Alert kind="warn">Tarikh akhir laporan ({info.dueDate}) telah lepas. Sila hantar secepat mungkin.</Alert>
        : <Alert kind="info">Sila hantar laporan sebelum <b>{info.dueDate}</b>.</Alert>)}

      <section className="card p-4 sm:p-6 space-y-3">
        <h2 className="text-lg font-semibold">1. Isi Borang 13</h2>
        <p className="text-sm">Borang 13 telah dilampirkan bersama surat kelulusan. Jika anda tiada salinan, muat turun di sini, isi dan tandatangan, kemudian imbas atau ambil gambar yang jelas.</p>
        {info.hasBorang13
          ? <Button variant="secondary" size="sm" onClick={borang13} disabled={!!busy}><Download className="size-4" aria-hidden /> Muat turun Borang 13</Button>
          : <p className="hint">Borang 13 belum disediakan dalam sistem. Sila hubungi pejabat MCM.</p>}
      </section>

      <section className="card p-4 sm:p-6 space-y-3" aria-labelledby="up-h">
        <h2 id="up-h" className="text-lg font-semibold">2. Muat naik laporan</h2>
        <p className="hint">Borang 13 yang telah diisi, berserta gambar, resit atau bukti penggunaan bantuan. PDF, JPG atau PNG, maksimum 3 MB setiap fail, sehingga {info.maxFiles} fail.</p>
        {info.files.length > 0 && (
          <ul className="space-y-2">
            {info.files.map((f) => (
              <li key={f.id} className="rounded-lg border border-line p-3 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 min-w-0 text-[15px]"><FileText className="size-4 shrink-0 text-muted" aria-hidden /><span className="break-all">{f.name}</span><span className="text-xs text-muted shrink-0">{kb(f.size)}</span></span>
                {f.removable
                  ? <button type="button" className="text-sm text-bad inline-flex items-center gap-1" disabled={!!busy} onClick={() => void remove(f)}><Trash2 className="size-4" aria-hidden /> Buang</button>
                  : <span className="inline-flex items-center gap-1 text-ok text-sm"><CheckCircle2 className="size-4" aria-hidden /> Dihantar</span>}
              </li>
            ))}
          </ul>
        )}
        {!full && (
          <label className={`btn btn-secondary btn-sm cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
            <FileUp className="size-4" aria-hidden /> Pilih fail
            <input type="file" multiple className="sr-only" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(e) => { const l = e.target.files; void pick(l).finally(() => { e.target.value = ""; }); }} />
          </label>
        )}
        {full && <p className="hint">Had {info.maxFiles} fail telah dicapai.</p>}
      </section>

      <section className="card p-4 sm:p-6 space-y-3">
        <h2 className="text-lg font-semibold">3. Hantar</h2>
        <Field label="Catatan kepada MCM (pilihan)" id="r-note">
          <textarea id="r-note" className="input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {busy && <p className="text-sm text-muted inline-flex items-center gap-1"><RotateCw className="size-4 animate-spin" aria-hidden /> {busy}</p>}
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <Button onClick={submit} disabled={!!busy || pending === 0}>{info.submittedAt ? "Hantar fail tambahan" : "Hantar laporan"}</Button>
        {pending === 0 && !info.submittedAt && <p className="hint">Muat naik sekurang-kurangnya satu fail dahulu.</p>}
      </section>
    </div>
  );
}
