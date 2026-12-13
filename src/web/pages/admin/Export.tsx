import { useState } from "react";
import { STATUSES, STATUS_LABEL } from "../../../shared/status";
import { Alert, Button, Field, useAsync, useToast } from "../../components/ui";
import { get } from "../../lib/api";
import { todayIso } from "../../lib/format";
import { useMe } from "../../lib/session";

type Rec = Record<string, string | number | null>;
interface Res { generatedAt: string; count: number; rows: Rec[] }

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export default function ExportPage() {
  const me = useMe();
  const toast = useToast();
  const forms = useAsync(() => get<{ forms: { code: string; name: string }[] }>("/api/forms").catch(() => ({ forms: [] as { code: string; name: string }[] })), []);
  const [f, setF] = useState({ status: "", form: "", from: "", to: "", answers: false });
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const canAnswers = !me.roles.every((r) => r === "KEWANGAN");

  const load = async () => {
    setBusy("load"); setErr(""); setRes(null);
    const q = new URLSearchParams();
    if (f.status) q.set("status", f.status); if (f.form) q.set("form", f.form); if (f.from) q.set("from", f.from); if (f.to) q.set("to", f.to);
    if (f.answers && f.form) q.set("answers", "1");
    try { setRes(await get<Res>(`/api/export?${q}`)); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };
  const cols = res?.rows[0] ? Object.keys(res.rows[0]) : [];
  const stamp = `${todayIso()}`;

  const csv = () => {
    const line = (r: unknown[]) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",");
    save(new Blob(["﻿" + [line(cols), ...res!.rows.map((r) => line(cols.map((c) => r[c])))].join("\r\n")], { type: "text/csv;charset=utf-8" }), `permohonan-${stamp}.csv`);
  };
  const excel = async () => {
    setBusy("xlsx");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Permohonan");
      ws.addRow(cols).font = { bold: true };
      for (const r of res!.rows) ws.addRow(cols.map((c) => r[c] ?? ""));
      ws.columns.forEach((c) => { c.width = 22; });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      save(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `permohonan-${stamp}.xlsx`);
    } catch (e) { toast.err((e as Error).message); } finally { setBusy(""); }
  };
  const pdf = async () => {
    setBusy("pdf");
    try {
      const keep = ["No. Rujukan", "Nama", "Status", "Tarikh Hantar", "Bentuk Bantuan", "Wang (RM)", "Tarikh Bayar"].filter((c) => cols.includes(c));
      const html = `<div style="width:277mm;font-family:Arial,sans-serif;font-size:10px"><h2>Senarai permohonan (${esc(stamp)})</h2><table style="width:100%;border-collapse:collapse"><tr>${keep.map((c) => `<th style="border:1px solid #888;padding:3px;text-align:left">${esc(c)}</th>`).join("")}</tr>${res!.rows.map((r) => `<tr>${keep.map((c) => `<td style="border:1px solid #888;padding:3px">${esc(r[c])}</td>`).join("")}</tr>`).join("")}</table></div>`;
      const { htmlToPdfBlob } = await import("../../lib/pdf");
      save(await htmlToPdfBlob(html), `permohonan-${stamp}.pdf`);
    } catch (e) { toast.err((e as Error).message); } finally { setBusy(""); }
  };
  const backup = async () => {
    setBusy("bk");
    try { const r = await fetch("/api/backup", { credentials: "same-origin" }); if (!r.ok) throw new Error("Backup gagal"); save(await r.blob(), `mcm-backup-${stamp}.json`); toast.ok("Backup dimuat turun. Simpan di tempat selamat."); }
    catch (e) { toast.err((e as Error).message); } finally { setBusy(""); }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Export & backup</h1>
      <section className="card p-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Status" id="x-s"><select id="x-s" className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Semua</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field>
          <Field label="Borang" id="x-f"><select id="x-f" className="input" value={f.form} onChange={(e) => setF({ ...f, form: e.target.value, answers: false })}><option value="">Semua</option>{forms.data?.forms.map((x) => <option key={x.code} value={x.code}>{x.code} {x.name}</option>)}</select></Field>
          <Field label="Dari" id="x-a"><input id="x-a" type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Hingga" id="x-b"><input id="x-b" type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <div className="flex items-end"><Button className="w-full" onClick={load} loading={busy === "load"}>Sediakan data</Button></div>
        </div>
        {canAnswers && <label className="flex items-center gap-2 text-sm min-h-11"><input type="checkbox" disabled={!f.form} checked={f.answers} onChange={(e) => setF({ ...f, answers: e.target.checked })} /> Sertakan jawapan borang (pilih satu borang dahulu; IC dimask)</label>}
        {err && <Alert kind="bad">{err}</Alert>}
        {res && (
          <div className="space-y-2">
            <Alert kind="ok">{res.count} rekod sedia untuk dimuat turun. Aktiviti ini direkodkan dalam audit log.</Alert>
            <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={csv} disabled={!res.count}>CSV</Button><Button variant="secondary" onClick={excel} loading={busy === "xlsx"} disabled={!res.count}>Excel</Button><Button variant="secondary" onClick={pdf} loading={busy === "pdf"} disabled={!res.count}>PDF</Button></div>
          </div>
        )}
      </section>
      {me.roles.includes("SUPERADMIN") && (
        <section className="card p-4 space-y-2">
          <h2 className="font-semibold">Backup data</h2>
          <p className="text-sm text-muted">Fail JSON mengandungi semua jadual penting. Medan sulit kekal disulitkan dan hanya boleh dibuka dengan DATA_KEY. Simpan backup dan DATA_KEY di tempat berasingan. Lakukan sebulan sekali.</p>
          <Button variant="secondary" onClick={backup} loading={busy === "bk"}>Muat turun backup</Button>
        </section>
      )}
    </div>
  );
}
