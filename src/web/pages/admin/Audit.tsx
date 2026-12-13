import { useState } from "react";
import { Alert, Button, Field, Skeleton, useAsync } from "../../components/ui";
import { get } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";

interface Res { page: number; total: number; actions: string[]; rows: { id: number; at: string; actor: string; action: string; ref: string | null; detail: unknown }[] }

export default function Audit() {
  const [f, setF] = useState({ actor: "", action: "", ref: "", from: "", to: "" });
  const [q, setQ] = useState({ ...f, page: 1 });
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v !== 0).map(([k, v]) => [k, String(v)])).toString();
  const { data, loading, error } = useAsync(() => get<Res>(`/api/audit?${qs}`), [qs]);
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <form className="card p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => { e.preventDefault(); setQ({ ...f, page: 1 }); }}>
        <Field label="Pengguna" id="a-u"><input id="a-u" className="input" value={f.actor} onChange={(e) => set("actor", e.target.value)} /></Field>
        <Field label="Tindakan" id="a-a"><select id="a-a" className="input" value={f.action} onChange={(e) => set("action", e.target.value)}><option value="">Semua</option>{data?.actions.map((a) => <option key={a}>{a}</option>)}</select></Field>
        <Field label="No. rujukan" id="a-r"><input id="a-r" className="input" value={f.ref} onChange={(e) => set("ref", e.target.value)} /></Field>
        <Field label="Dari" id="a-f"><input id="a-f" type="date" className="input" value={f.from} onChange={(e) => set("from", e.target.value)} /></Field>
        <Field label="Hingga" id="a-t"><input id="a-t" type="date" className="input" value={f.to} onChange={(e) => set("to", e.target.value)} /></Field>
        <div className="flex items-end"><Button type="submit" className="w-full">Cari</Button></div>
      </form>
      {error && <Alert kind="bad">{error}</Alert>}
      {loading && !data ? <Skeleton rows={8} /> : (
        <div className="card overflow-x-auto">
          <table className="tbl"><thead><tr><th>Masa</th><th>Pengguna</th><th>Tindakan</th><th>Rujukan</th><th>Butiran</th></tr></thead>
            <tbody>{data?.rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap">{fmtDateTime(r.at)}</td><td className="break-all">{r.actor}</td><td>{r.action}</td><td className="tnum">{r.ref}</td><td className="text-xs break-all max-w-xs">{r.detail ? JSON.stringify(r.detail) : ""}</td></tr>)}</tbody></table>
        </div>
      )}
      <div className="flex items-center justify-between text-sm"><span>{data?.total ?? 0} rekod</span>
        <div className="flex gap-2"><Button size="sm" variant="secondary" disabled={q.page <= 1} onClick={() => setQ({ ...q, page: q.page - 1 })}>Sebelum</Button><span className="self-center tnum">{q.page} / {pages}</span><Button size="sm" variant="secondary" disabled={q.page >= pages} onClick={() => setQ({ ...q, page: q.page + 1 })}>Seterusnya</Button></div></div>
    </div>
  );
}
