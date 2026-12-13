import { AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { Alert, Skeleton, StatusBadge, useAsync } from "../../components/ui";
import { get } from "../../lib/api";
import { fmtDate, rm } from "../../lib/format";

interface Dash {
  total: number; byStatus: { status: string; label: string; n: number }[]; byForm: { code: string; name: string; n: number }[]; byMonth: { m: string; n: number }[];
  money: { approvedSen: number; disbursedSen: number }; overdue: { days: number; total: number; rows: { id: string; ref: string; status: string; name: string; since: string }[] };
  reportsOverdue: number; warnings: { kind: string; text: string }[];
}

function Bars({ rows, label }: { rows: { k: string; l: string; n: number }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul aria-label={label} className="space-y-2">
      {rows.map((r) => (
        <li key={r.k} className="grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-2 text-sm">
          <span className="truncate" title={r.l}>{r.l}</span>
          <span className="h-3 rounded bg-line/60 overflow-hidden"><span className="block h-full rounded" style={{ width: `${(r.n / max) * 100}%`, background: "var(--primary)" }} /></span>
          <span className="tnum text-right font-medium">{r.n}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Dashboard() {
  const { data, error, loading } = useAsync(() => get<Dash>("/api/dashboard"), []);
  if (loading) return <Skeleton rows={6} />;
  if (error || !data) return <Alert kind="bad">{error ?? "Gagal memuatkan dashboard"}</Alert>;
  const pending = data.byStatus.filter((s) => ["BARU", "MESYUARAT", "TUNGGU_PENGARAH", "TUNGGU_KEWANGAN", "TUNGGU_BAYARAN"].includes(s.status));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      {data.warnings.map((w) => <Alert key={w.text} kind="bad"><AlertTriangle className="inline size-4 mr-1" aria-hidden />{w.text}</Alert>)}
      <section aria-label="Ringkasan" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { l: "Jumlah permohonan", v: String(data.total) },
          { l: "Diluluskan (RM)", v: rm(data.money.approvedSen) },
          { l: "Disalurkan (RM)", v: rm(data.money.disbursedSen) },
          { l: `Tertunggak > ${data.overdue.days} hari`, v: String(data.overdue.total), warn: data.overdue.total > 0 },
        ].map((k) => (
          <div key={k.l} className="card p-4">
            <div className="text-sm text-muted">{k.l}</div>
            <div className="text-2xl font-semibold tnum mt-1" style={k.warn ? { color: "var(--warn)" } : undefined}>{k.v}</div>
          </div>
        ))}
      </section>
      {data.reportsOverdue > 0 && <Alert kind="warn">{data.reportsOverdue} laporan penajaan telah melepasi tarikh akhir.</Alert>}
      <div className="grid lg:grid-cols-2 gap-4">
        <section className="card p-4"><h2 className="font-semibold mb-3">Mengikut status</h2><Bars label="Permohonan mengikut status" rows={data.byStatus.map((s) => ({ k: s.status, l: s.label, n: s.n }))} /></section>
        <section className="card p-4"><h2 className="font-semibold mb-3">Mengikut borang</h2><Bars label="Permohonan mengikut borang" rows={data.byForm.map((f) => ({ k: f.code, l: `${f.code} ${f.name}`, n: f.n }))} /></section>
        <section className="card p-4"><h2 className="font-semibold mb-3">Setiap bulan (12 bulan)</h2><Bars label="Permohonan mengikut bulan" rows={data.byMonth.map((m) => ({ k: m.m, l: m.m, n: m.n }))} /></section>
        <section className="card p-4">
          <h2 className="font-semibold mb-3">Kes tertunggak</h2>
          {data.overdue.rows.length === 0 ? <p className="text-muted text-sm">Tiada kes tertunggak.</p> : (
            <ul className="divide-y divide-line">
              {data.overdue.rows.map((r) => (
                <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Link className="link tnum" to={`/admin/permohonan/${r.id}`}>{r.ref}</Link>
                  <StatusBadge status={r.status} />
                  <span className="text-muted">sejak {fmtDate(r.since)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className="text-sm text-muted">Menunggu tindakan: {pending.map((p) => `${p.label} ${p.n}`).join(" · ")}</p>
    </div>
  );
}
