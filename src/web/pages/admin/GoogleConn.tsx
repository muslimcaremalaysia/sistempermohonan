import { CheckCircle2, Circle } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Skeleton, useAsync, useToast } from "../../components/ui";
import { get, post, upload } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";

interface Status {
  connected: boolean; email: string | null; status: string | null;
  checklist: { google: boolean; folder: boolean; driveTest: string | null; emailTest: string | null; borang13: boolean; users: boolean };
  outboxPending: number; drive: { usedPct?: number; used?: number; limit?: number } | null;
}
interface OutboxRow { id: string; kind: string; recipient: string; status: string; attempts: number; last_error: string | null; created_at: string }

export default function GoogleConn() {
  const toast = useToast();
  const st = useAsync(() => get<Status>("/api/google/status"), []);
  const ob = useAsync(() => get<{ outbox: OutboxRow[] }>("/api/google/outbox"), []);
  const [busy, setBusy] = useState("");
  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    try { toast.ok(await fn()); st.reload(); ob.reload(); } catch (e) { toast.err((e as Error).message); } finally { setBusy(""); }
  };
  if (st.loading) return <Skeleton rows={6} />;
  if (st.error || !st.data) return <Alert kind="bad">{st.error}</Alert>;
  const d = st.data, c = d.checklist;
  const Item = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
    <li className="flex items-start gap-2">{ok ? <CheckCircle2 className="size-5 text-ok shrink-0" aria-label="Siap" /> : <Circle className="size-5 text-muted shrink-0" aria-label="Belum" />}<span>{children}</span></li>
  );
  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-2xl font-semibold">Sambungan Google</h1>
      {d.status && d.status !== "AKTIF" && <Alert kind="bad">Sambungan Google tidak aktif ({d.status}). Hubungkan semula; e-mel tertunggak akan dihantar semula secara automatik.</Alert>}
      {d.drive?.usedPct != null && d.drive.usedPct >= 80 && <Alert kind="warn">Storan Google Drive telah digunakan {d.drive.usedPct}%.</Alert>}
      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Akaun sistem MCM</h2>
        <p className="text-sm">{d.connected ? <>Disambung sebagai <b>{d.email}</b></> : "Belum disambung."} Gunakan akaun Gmail khas MCM (bukan akaun peribadi) dengan pengesahan 2 langkah.</p>
        <a className="btn btn-primary" href="/api/google/connect">{d.connected ? "Sambung semula" : "Sambung akaun Google"}</a>
      </section>
      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Senarai semak sebelum dibuka</h2>
        <ul className="space-y-2 text-sm">
          <Item ok={c.google}>Akaun Google disambung</Item>
          <Item ok={c.folder}>Folder akar Drive wujud</Item>
          <Item ok={!!c.driveTest}>Ujian Drive 3 MB lulus {c.driveTest && <span className="text-muted">({fmtDateTime(c.driveTest)})</span>}</Item>
          <Item ok={!!c.emailTest}>Ujian e-mel dengan lampiran 3 MB lulus {c.emailTest && <span className="text-muted">({fmtDateTime(c.emailTest)})</span>}</Item>
          <Item ok={c.borang13}>Borang 13 rasmi dimuat naik</Item>
          <Item ok={c.users}>Sekurang-kurangnya seorang pengguna lain didaftarkan</Item>
        </ul>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button variant="secondary" loading={busy === "drive"} disabled={!d.connected} onClick={() => run("drive", async () => { const r = await post<{ ok: boolean }>("/api/google/test-drive"); if (!r.ok) throw new Error("Ujian Drive gagal"); return "Ujian Drive berjaya"; })}>Uji Drive (3 MB)</Button>
          <Button variant="secondary" loading={busy === "mail"} disabled={!d.connected} onClick={() => run("mail", async () => { const r = await post<{ kepada: string }>("/api/google/test-email"); return `E-mel ujian dihantar kepada ${r.kepada}. Semak peti masuk.`; })}>Uji e-mel (3 MB)</Button>
          <label className="btn btn-secondary cursor-pointer">Muat naik Borang 13 (PDF)
            <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run("b13", async () => { await upload("/api/google/borang13", f); return "Borang 13 dimuat naik"; }); }} />
          </label>
        </div>
        <p className="hint">Jika ujian e-mel gagal dengan ralat CPU (Cloudflare 1102), naik taraf ke Workers Paid atau tukar lampiran kepada pautan.</p>
      </section>
      <section className="card p-4 space-y-2">
        <h2 className="font-semibold">E-mel belum berjaya dihantar ({d.outboxPending})</h2>
        {ob.data && ob.data.outbox.length === 0 ? <p className="text-sm text-muted">Tiada.</p> : (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Masa</th><th>Jenis</th><th>Penerima</th><th>Status</th><th>Cubaan</th><th>Ralat</th></tr></thead>
            <tbody>{ob.data?.outbox.map((r) => <tr key={r.id}><td>{fmtDateTime(r.created_at)}</td><td>{r.kind}</td><td className="break-all">{r.recipient}</td><td>{r.status}</td><td className="tnum">{r.attempts}</td><td className="max-w-64 truncate" title={r.last_error ?? ""}>{r.last_error}</td></tr>)}</tbody></table></div>
        )}
      </section>
    </div>
  );
}
