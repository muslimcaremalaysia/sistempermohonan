import { Repeat, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { STATUSES, STATUS_LABEL } from "../../../shared/status";
import { Alert, Button, Empty, Skeleton, StatusBadge, useAsync } from "../../components/ui";
import { get } from "../../lib/api";
import { fmtDate } from "../../lib/format";

interface Row { id: string; ref: string; formCode: string; form: string; name: string; status: string; submittedAt: string; pic: string | null; source: string; icMasked: string | null; repeat: boolean }
interface Res { page: number; pageSize: number; total: number; rows: Row[] }

export default function Applications() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const qs = sp.toString();
  const { data, error, loading } = useAsync(() => get<Res>(`/api/applications?${qs}`), [qs]);
  const forms = useAsync(() => get<{ forms: { code: string; name: string }[] }>("/api/forms").catch(() => ({ forms: [] as { code: string; name: string }[] })), []);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete("page"); setSp(n); };
  useEffect(() => { const t = setTimeout(() => { if ((sp.get("q") ?? "") !== q) set("q", q.trim()); }, 400); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = Number(sp.get("page") ?? "1");
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = [...sp.keys()].some((k) => k !== "page");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Permohonan</h1>
      <div className="card p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama, no. rujukan, IC, telefon, e-mel" aria-label="Carian" />
        </div>
        <select className="input" aria-label="Status" value={sp.get("status") ?? ""} onChange={(e) => set("status", e.target.value)}>
          <option value="">Semua status</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select className="input" aria-label="Borang" value={sp.get("form") ?? ""} onChange={(e) => set("form", e.target.value)}>
          <option value="">Semua borang</option>
          {forms.data?.forms.map((f) => <option key={f.code} value={f.code}>{f.code} {f.name}</option>)}
        </select>
        <div className="flex gap-2 min-w-0"><input type="date" className="input min-w-0" aria-label="Dari tarikh" value={sp.get("from") ?? ""} onChange={(e) => set("from", e.target.value)} /><input type="date" className="input min-w-0" aria-label="Hingga tarikh" value={sp.get("to") ?? ""} onChange={(e) => set("to", e.target.value)} /></div>
      </div>
      {error && <Alert kind="bad">{error}</Alert>}
      {loading && <Skeleton rows={6} />}
      {data && data.rows.length === 0 && <Empty action={filtered ? <Button variant="secondary" onClick={() => { setQ(""); setSp(new URLSearchParams()); }}>Buang tapisan</Button> : undefined}>Tiada permohonan untuk tapisan ini.</Empty>}
      {data && data.rows.length > 0 && (
        <>
          <div className="card overflow-hidden">
            <table className="tbl stack">
              <thead><tr><th>No. Rujukan</th><th>Pemohon</th><th>Borang</th><th>Status</th><th>Tarikh</th><th>PIC</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td data-l="No. Rujukan"><Link className="link tnum" to={`/admin/permohonan/${r.id}`}>{r.ref}</Link>{r.source === "MANUAL" && <span className="badge ml-2">Manual</span>}</td>
                    <td data-l="Pemohon">{r.name}{r.repeat && <span className="inline-flex items-center gap-1 ml-2 text-xs font-semibold" style={{ color: "var(--warn)" }} title="Pemohon berulang dalam tempoh amaran"><Repeat className="size-3.5" aria-hidden />Berulang</span>}<div className="text-xs text-muted tnum">{r.icMasked}</div></td>
                    <td data-l="Borang">{r.formCode}</td>
                    <td data-l="Status"><StatusBadge status={r.status} /></td>
                    <td data-l="Tarikh" className="tnum">{fmtDate(r.submittedAt)}</td>
                    <td data-l="PIC" className="text-muted">{r.pic ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">{data.total} permohonan</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => { const n = new URLSearchParams(sp); n.set("page", String(page - 1)); setSp(n); }}>Sebelum</Button>
              <span className="tnum">{page} / {pages}</span>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => { const n = new URLSearchParams(sp); n.set("page", String(page + 1)); setSp(n); }}>Seterusnya</Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
