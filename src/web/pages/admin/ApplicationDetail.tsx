import { Download, Eye, FileText, Upload } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { STATUSES, STATUS_LABEL } from "../../../shared/status";
import { Alert, Button, Field, Modal, Skeleton, StatusBadge, useAsync, useToast } from "../../components/ui";
import { ApiError, get, post, put, upload } from "../../lib/api";
import { fmtDate, fmtDateTime, rm } from "../../lib/format";
import { has, useMe } from "../../lib/session";
import { ActionDialog, actionLabel, type Detail } from "./ActionDialogs";

const AID: Record<string, string> = { WANG: "Wang", BARANGAN: "Barangan", WANG_BARANGAN: "Wang dan barangan", BAYARAN_PEMBEKAL: "Bayaran terus kepada pembekal" };
const HIST: Record<string, string> = { SUBMIT: "Permohonan dihantar", STATUS: "Status", PIC: "PIC ditetapkan", DECISION: "Keputusan", CONFIRM: "Pengesahan pemohon", PAYMENT: "Kewangan", FILE_UPLOAD: "Fail dimuat naik", MANUAL_REGISTER: "Didaftar manual", REPORT: "Laporan", FILE_DELETE: "Fail dibuang" };

function Card({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return <section className="card p-4 min-w-0"><div className="flex items-center justify-between gap-2 mb-3"><h2 className="font-semibold">{title}</h2>{right}</div>{children}</section>;
}
const Row = ({ l, v }: { l: string; v: React.ReactNode }) => (v === null || v === undefined || v === "" ? null : <div className="grid sm:grid-cols-[11rem_1fr] gap-x-3 py-1 text-sm"><dt className="text-muted">{l}</dt><dd className="break-words">{v}</dd></div>);

export default function ApplicationDetail() {
  const { id = "" } = useParams();
  const me = useMe();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => get<Detail>(`/api/applications/${id}`), [id]);
  const pics = useAsync(() => (has(me, "ADMIN") ? get<{ pics: { email: string; name: string }[] }>("/api/pics") : Promise.resolve({ pics: [] })), []);
  const [dialog, setDialog] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ title: string; rows: [string, string][] } | null>(null);
  const [override, setOverride] = useState(false);
  if (loading) return <Skeleton rows={8} />;
  if (error || !data) return <Alert kind="bad">{error ?? "Tidak dapat memuatkan"} <Link className="underline" to="/admin/permohonan">Kembali</Link></Alert>;
  const { app, schema, answers } = data;
  const done = () => { setDialog(null); reload(); };
  const fields = schema?.seksyen?.flatMap((s: any) => s.medan) ?? [];
  const showIc = async () => { try { const r = await get<{ ic: string; others: Record<string, string> }>(`/api/applications/${id}/ic`); setReveal({ title: "No. kad pengenalan (direkodkan)", rows: [["Pemohon", r.ic], ...Object.entries(r.others).map(([k, v]) => [fields.find((f: any) => f.k === k)?.l ?? k, v] as [string, string])] }); } catch (e) { toast.err((e as Error).message); } };
  const showBank = async () => {
    try {
      const r = await get<any>(`/api/applications/${id}/bank`);
      const rows: [string, string][] = [];
      if (r.confirmation) rows.push(["Bank (pengesahan)", r.confirmation.bankName ?? ""], ["Nama akaun", r.confirmation.accountName ?? ""], ["No. akaun", r.confirmation.accountNo ?? ""], ["IBAN", r.confirmation.iban ?? ""], ["SWIFT", r.confirmation.swift ?? ""], ["Alamat penghantaran", r.confirmation.deliveryAddress ?? ""]);
      if (r.payment) rows.push(["Bank (bayaran)", r.payment.bankName ?? ""], ["No. akaun bayaran", r.payment.accountNo ?? ""]);
      setReveal({ title: "Maklumat bank (direkodkan)", rows: rows.filter((x) => x[1]) });
    } catch (e) { toast.err((e as Error).message); }
  };
  const resendReport = async () => {
    if (!confirm("Hantar pautan laporan baharu ke e-mel pemohon? Pautan lama akan dibatalkan.")) return;
    try { await post(`/api/applications/${id}/report-link`); toast.ok("Pautan laporan dihantar"); reload(); } catch (e) { toast.err((e as Error).message); }
  };
  const answerRows = answers && schema ? [
    ...(schema.skim && answers[schema.skim.k] ? [[schema.skim.l, answers[schema.skim.k]] as [string, any]] : []),
    ...schema.seksyen.flatMap((s: any) => s.medan.filter((f: any) => f.t !== "nota" && answers[f.k] !== undefined && answers[f.k] !== "" && !(Array.isArray(answers[f.k]) && answers[f.k].length === 0)).map((f: any) => [f.l, answers[f.k], f] as [string, any, any])),
  ] : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><Link to="/admin/permohonan" className="text-sm link">← Senarai</Link><h1 className="text-2xl font-semibold tnum break-all">{app.ref}</h1><p className="text-muted text-sm">{app.form.code} {app.form.name} · {app.source === "MANUAL" ? "Daftar manual" : "Dalam talian"} · dihantar {fmtDateTime(app.submittedAt)}</p></div>
        <StatusBadge status={app.status} />
      </div>
      {app.latestNote && <Alert kind="info"><b>Catatan terkini:</b> {app.latestNote}</Alert>}
      {data.repeat.length > 0 && <Alert kind="warn"><b>Pemohon berulang:</b> {data.repeat.map((r: any) => <Link key={r.id} className="underline mr-3" to={`/admin/permohonan/${r.id}`}>{r.ref} ({STATUS_LABEL[r.status as keyof typeof STATUS_LABEL] ?? r.status}, {fmtDate(r.submittedAt)})</Link>)}</Alert>}

      <Card title="Tindakan">
        <div className="flex flex-wrap gap-2">
          {data.actions.map((a: any) => <Button key={a.action} onClick={() => setDialog(a.action)}>{actionLabel(a.action)}</Button>)}
          {data.canOverride && <Button variant="secondary" onClick={() => setOverride(true)}>Override status (R-01)</Button>}
          {data.actions.length === 0 && !data.canOverride && <span className="text-sm text-muted">Tiada tindakan untuk anda pada status ini.</span>}
        </div>
        {has(me, "ADMIN") && (
          <div className="mt-3 max-w-xs"><Field label="PIC" id="pic"><select id="pic" className="input" value={app.pic ?? ""} onChange={async (e) => { try { await put(`/api/applications/${id}/pic`, { pic: e.target.value || null }); toast.ok("PIC dikemas kini"); reload(); } catch (x) { toast.err((x as Error).message); } }}>
            <option value="">-- Tiada --</option>{pics.data?.pics.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}</select></Field></div>
        )}
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Pemohon" right={<div className="flex gap-2">{data.can.revealIc && <Button size="sm" variant="secondary" onClick={showIc}><Eye className="size-4" /> IC penuh</Button>}{data.can.revealBank && <Button size="sm" variant="secondary" onClick={showBank}><Eye className="size-4" /> Bank</Button>}</div>}>
          <dl>
            <Row l="Nama" v={app.name} /><Row l="No. KP" v={app.icMasked} /><Row l="No. pendaftaran" v={app.orgRegNo} /><Row l="Telefon" v={app.phone} /><Row l="E-mel" v={app.email} />
            <Row l="Alamat" v={app.address} /><Row l="Jenis bantuan" v={app.aidType} /><Row l="Persetujuan PDPA" v={app.consentAt ? fmtDateTime(app.consentAt) : "Tiada (daftar manual)"} /><Row l="Persetujuan kesihatan" v={app.healthConsent ? "Ya" : ""} />
          </dl>
        </Card>
        <Card title="Dokumen">
          {data.files.length === 0 ? <p className="text-sm text-muted">Tiada dokumen yang boleh anda lihat.</p> : (
            <ul className="divide-y divide-line">
              {data.files.map((f: any) => (
                <li key={f.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate"><FileText className="inline size-4 mr-1" aria-hidden />{f.kind === "LAMPIRAN" ? (schema?.dokumen?.find((d: any) => d.k === f.label)?.l ?? schema?.skim?.pilihan?.flatMap((p: any) => p.dok ?? []).find((d: any) => d.k === f.label)?.l ?? f.label) : f.kind}</span>
                  <span className="flex gap-3 shrink-0"><a className="link" target="_blank" rel="noreferrer" href={`/api/files/${f.id}?inline=1`}>Buka</a><a className="link" href={`/api/files/${f.id}`}><Download className="inline size-4" aria-label="Muat turun" /></a></span>
                </li>
              ))}
            </ul>
          )}
          {has(me, "ADMIN") && <ManualUpload id={id} onDone={reload} />}
        </Card>
      </div>

      {data.donation && (
        <Card title="Sumbangan diluluskan">
          <dl><Row l="Bentuk" v={AID[data.donation.formOfAid]} /><Row l="Wang" v={data.donation.cashSen ? rm(data.donation.cashSen) : ""} />
            <Row l="Barangan" v={data.donation.items?.length ? data.donation.items.map((i: any) => `${i.name} x${i.qty} @ ${rm(i.unit_sen)}`).join("; ") + ` (${rm(data.donation.itemsValueSen)})` : ""} />
            <Row l="Tujuan" v={data.donation.purpose} /><Row l="Pembekal" v={data.donation.supplierName ? `${data.donation.supplierName}, ${data.donation.supplierBank}, akaun ****${data.donation.supplierAccountLast4 ?? ""}` : ""} /></dl>
        </Card>
      )}
      {data.confirmation && <Card title="Pengesahan pemohon"><dl><Row l="Keputusan" v={data.confirmation.agreed ? "Setuju" : "Tidak setuju"} /><Row l="Sebab" v={data.confirmation.reason} /><Row l="Nama" v={data.confirmation.name} /><Row l="Jawatan" v={data.confirmation.position} /><Row l="Tarikh" v={fmtDateTime(data.confirmation.createdAt)} /></dl></Card>}
      {data.payment && <Card title="Kewangan"><dl><Row l="Tiada implikasi kewangan" v={data.payment.noFinancialImpact ? "Ya" : ""} /><Row l="Diluluskan KEW-04" v={data.payment.approvedSen != null ? rm(data.payment.approvedSen) : ""} /><Row l="Penerima" v={data.payment.payee} /><Row l="Disahkan" v={data.payment.verifiedBy ? `${data.payment.verifiedBy} (${fmtDate(data.payment.verifiedDate)})` : ""} /><Row l="Diluluskan" v={data.payment.approvedBy ? `${data.payment.approvedBy} (${fmtDate(data.payment.approvedDate)})` : ""} /><Row l="Tarikh bayar" v={data.payment.paidDate && fmtDate(data.payment.paidDate)} /><Row l="No. transaksi" v={data.payment.transactionRef} /><Row l="Tarikh serah" v={data.payment.deliveredDate && fmtDate(data.payment.deliveredDate)} /></dl></Card>}
      {data.report && (
        <Card title="Laporan penajaan" right={app.status === "TUNGGU_LAPORAN" && has(me, "ADMIN") && app.email ? <Button size="sm" variant="secondary" onClick={resendReport}>Hantar semula pautan</Button> : undefined}>
          <dl>
            <Row l="Tarikh akhir" v={fmtDate(data.report.due_date)} />
            <Row l="Dihantar pemohon" v={data.report.submitted_at ? `${fmtDateTime(data.report.submitted_at)} (fail di bahagian Dokumen, jenis Laporan)` : "Belum"} />
            <Row l="Catatan pemohon" v={data.report.submit_note} />
            <Row l="Diterima staff" v={data.report.received_at ? `${fmtDateTime(data.report.received_at)}${data.report.received_by ? ` oleh ${data.report.received_by}` : ""}` : "Belum"} />
          </dl>
          {app.status === "TUNGGU_LAPORAN" && data.report.submitted_at && <p className="hint mt-2">Semak fail laporan, kemudian tekan "Laporan diterima" jika lengkap.</p>}
        </Card>
      )}

      {answers && schema && (
        <Card title="Jawapan borang">
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
            {answerRows.map(([l, v, f]: any, i: number) => (
              <div key={i} className={`py-1.5 text-sm border-b border-line/60 min-w-0 ${f?.t === "jadual" || f?.t === "teks" ? "md:col-span-2" : ""}`}>
                <dt className="text-muted">{l}</dt>
                <dd className="break-words whitespace-pre-line">{Array.isArray(v) ? (f?.t === "jadual" ? <JadualView f={f} rows={v} /> : v.join(", ")) : f?.t === "wang" ? rm(Math.round(Number(v) * 100)) : f?.t === "tarikh" ? fmtDate(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}

      <Card title="Sejarah">
        <ol className="space-y-2 text-sm">
          {data.history.map((h: any, i: number) => (
            <li key={i} className="flex flex-wrap gap-x-3"><span className="tnum text-muted">{fmtDateTime(h.at)}</span><span>{h.actor}</span>
              <span>{h.action === "STATUS" ? `${actionLabel(h.detail?.action ?? "")}: ${STATUSES.includes(h.detail?.from) ? STATUS_LABEL[h.detail.from as keyof typeof STATUS_LABEL] : ""} → ${STATUS_LABEL[h.detail?.to as keyof typeof STATUS_LABEL] ?? h.detail?.to}` : HIST[h.action] ?? h.action}{h.detail?.note ? ` — ${h.detail.note}` : ""}</span></li>
          ))}
        </ol>
        {data.decisions.length > 0 && <div className="mt-4 border-t border-line pt-3 space-y-1 text-sm"><h3 className="font-semibold">Keputusan</h3>{data.decisions.map((d: any) => <p key={d.id}>{fmtDate(d.created_at)} · {d.stage}: <b>{d.decision}</b>{d.method ? ` (${d.method}${d.meeting_date ? ", " + fmtDate(d.meeting_date) : ""})` : ""}{d.officer_name ? ` · ${d.officer_name}, ${d.officer_position}` : ""}{d.note ? ` — ${d.note}` : ""}</p>)}</div>}
      </Card>

      {dialog && <ActionDialog id={id} detail={data} action={dialog} onClose={() => setDialog(null)} onDone={done} />}
      {reveal && <Modal open title={reveal.title} onClose={() => setReveal(null)}><dl>{reveal.rows.map(([l, v]) => <Row key={l} l={l} v={<span className="tnum select-all">{v}</span>} />)}</dl><p className="hint mt-3">Paparan ini direkodkan dalam audit log.</p></Modal>}
      {override && <OverrideDialog id={id} rowVersion={app.rowVersion} current={app.status} onClose={() => setOverride(false)} onDone={() => { setOverride(false); reload(); }} />}
    </div>
  );
}

function JadualView({ f, rows }: { f: any; rows: Record<string, string>[] }) {
  return (
    <div className="overflow-x-auto"><table className="tbl"><thead><tr>{f.kolum.map((c: any) => <th key={c.k}>{c.l}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{f.kolum.map((c: any) => <td key={c.k}>{r[c.k]}</td>)}</tr>)}</tbody></table></div>
  );
}

function ManualUpload({ id, onDone }: { id: string; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <label className="btn btn-secondary btn-sm mt-3 cursor-pointer inline-flex"><Upload className="size-4" aria-hidden /> {busy ? "Memuat naik..." : "Tambah dokumen"}
      <input type="file" className="sr-only" accept=".pdf,.jpg,.jpeg,.png" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
        setBusy(true);
        try { await upload(`/api/applications/${id}/files?kind=LAMPIRAN&label=tambahan&name=${encodeURIComponent(f.name)}`, f); toast.ok("Dokumen dimuat naik"); onDone(); }
        catch (x) { toast.err((x as Error).message); } finally { setBusy(false); }
      }} />
    </label>
  );
}

function OverrideDialog({ id, rowVersion, current, onClose, onDone }: { id: string; rowVersion: number; current: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal open title="Override status" onClose={onClose}>
      <div className="space-y-3">
        <Alert kind="warn">Tindakan ini melangkau aliran biasa dan direkodkan dalam audit log.</Alert>
        <Field label="Status baharu" id="o-s"><select id="o-s" className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">-- Pilih --</option>{STATUSES.filter((s) => s !== current).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field>
        <Field label="Sebab (wajib)" id="o-n"><textarea id="o-n" className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button variant="danger" disabled={!status || note.trim().length < 5} onClick={async () => { try { await post(`/api/applications/${id}/override`, { status, note, rowVersion }); toast.ok("Status ditukar"); onDone(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Ralat"); } }}>Tukar status</Button></div>
      </div>
    </Modal>
  );
}
