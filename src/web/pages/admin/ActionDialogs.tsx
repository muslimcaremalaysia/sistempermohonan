import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SignaturePad, type SigHandle } from "../../components/SignaturePad";
import { Alert, Button, Field, Modal, useAsync, useToast } from "../../components/ui";
import { get, post, upload } from "../../lib/api";
import { fromSen, rm, todayIso, toSen } from "../../lib/format";
import { htmlToPdfBlob } from "../../lib/pdf";
import { kewHtml, letterHtml } from "../../lib/templates";

export interface Detail { app: any; schema: any; answers: any; donation: any; confirmation: any; payment: any; report: any; files: any[]; decisions: any[]; history: any[]; repeat: any[]; can: any; actions: any[]; canOverride: boolean }
export interface DialogProps { id: string; detail: Detail; action: string; onClose: () => void; onDone: () => void }

const LABEL: Record<string, string> = {
  HANTAR_MESYUARAT: "Hantar ke mesyuarat", MINTA_DOKUMEN: "Minta dokumen tambahan", LENGKAP: "Dokumen lengkap, hantar ke mesyuarat",
  SEMAKAN_SEMULA: "Minta semakan semula", LULUS: "Lulus", TIDAK_LULUS: "Tidak lulus", PULANG_PENGARAH: "Pulangkan ke mesyuarat",
  SURAT_LULUS: "Tandatangan surat (lulus)", SURAT_TIDAK_LULUS: "Tandatangan surat (tidak lulus)", PULANG_KEWANGAN: "Pulangkan ke mesyuarat",
  KEW04: "MCM-KEW-04 / tiada implikasi", BAYARAN_LAPORAN: "Rekod bayaran / serahan (tunggu laporan)", BAYARAN_SELESAI: "Rekod bayaran / serahan (selesai)", LAPORAN_DITERIMA: "Laporan diterima",
};
export const actionLabel = (a: string) => LABEL[a] ?? a;

function useRun(id: string, action: string, onDone: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (body: Record<string, unknown>, ok = "Tindakan berjaya") => {
    setBusy(true); setErr("");
    try { await post(`/api/applications/${id}/actions/${action}`, body); toast.ok(ok); onDone(); return true; }
    catch (e) { setErr((e as Error).message); return false; }
    finally { setBusy(false); }
  };
  return { busy, setBusy, err, setErr, run };
}

async function putFile(id: string, kind: string, label: string, blob: Blob, name: string): Promise<string> {
  const r = await upload<{ id: string }>(`/api/applications/${id}/files?kind=${kind}&label=${encodeURIComponent(label)}&name=${encodeURIComponent(name)}`, blob.type ? blob : new Blob([blob], { type: "application/pdf" }));
  return r.id;
}

function NoteDialog({ id, detail, action, onClose, onDone }: DialogProps) {
  const t = detail.actions.find((a) => a.action === action);
  const { busy, err, run } = useRun(id, action, onDone);
  const [note, setNote] = useState("");
  const [email, setEmail] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const mail = action === "MINTA_DOKUMEN" || action === "SEMAKAN_SEMULA";
  return (
    <Modal open title={actionLabel(action)} onClose={onClose}>
      <div className="space-y-3">
        <Field label={t?.noteRequired ? "Catatan (wajib)" : "Catatan (pilihan)"} id="n-note"><textarea id="n-note" className="input" rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {mail && <label className="flex gap-2 items-center"><input type="checkbox" className="size-5" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Hantar catatan ini kepada pemohon melalui e-mel</label>}
        {action === "LAPORAN_DITERIMA" && <Field label="Fail laporan (PDF/JPG/PNG, pilihan)" id="n-file"><input id="n-file" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>}
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button loading={busy} onClick={async () => {
            let fileId: string | undefined;
            if (file) { try { fileId = await putFile(id, "LAPORAN", "laporan", file, file.name); } catch (e) { alert((e as Error).message); return; } }
            await run({ note, sendEmail: mail && email, rowVersion: detail.app.rowVersion, fileId }, "Tindakan berjaya");
          }}>Sahkan</Button></div>
      </div>
    </Modal>
  );
}

function ItemRows({ items, setItems }: { items: { name: string; qty: string; unit: string }[]; setItems: (v: { name: string; qty: string; unit: string }[]) => void }) {
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[1fr_5rem_7rem_auto] gap-2 items-end">
          <Field label={i === 0 ? "Barangan" : ""} id={`it-n${i}`}><input id={`it-n${i}`} className="input" value={it.name} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></Field>
          <Field label={i === 0 ? "Kuantiti" : ""} id={`it-q${i}`}><input id={`it-q${i}`} className="input tnum" inputMode="numeric" value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, "") } : x)))} /></Field>
          <Field label={i === 0 ? "Harga seunit (RM)" : ""} id={`it-u${i}`}><input id={`it-u${i}`} className="input tnum" inputMode="decimal" value={it.unit} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, unit: e.target.value.replace(/[^\d.]/g, "") } : x)))} /></Field>
          <button type="button" aria-label="Buang barangan" className="p-2 text-bad" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
        </div>
      ))}
      <Button type="button" size="sm" variant="secondary" onClick={() => setItems([...items, { name: "", qty: "1", unit: "" }])}><Plus className="size-4" /> Tambah barangan</Button>
    </div>
  );
}

function ApproveDialog({ id, detail, action, onClose, onDone }: DialogProps) {
  const lulus = action === "LULUS";
  const { busy, err, run } = useRun(id, action, onDone);
  const [method, setMethod] = useState("MESYUARAT");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const d = detail.donation;
  const [form, setForm] = useState<string>(d?.formOfAid ?? "WANG");
  const [cash, setCash] = useState(d?.cashSen ? fromSen(d.cashSen) : "");
  const [items, setItems] = useState<{ name: string; qty: string; unit: string }[]>(d?.items?.length ? d.items.map((i: any) => ({ name: i.name, qty: String(i.qty), unit: fromSen(i.unit_sen) })) : [{ name: "", qty: "1", unit: "" }]);
  const [purpose, setPurpose] = useState(d?.purpose ?? "");
  const [sup, setSup] = useState({ name: d?.supplierName ?? "", bank: d?.supplierBank ?? "", account: "", invoice: d?.supplierInvoice ?? "" });
  const needCash = ["WANG", "WANG_BARANGAN", "BAYARAN_PEMBEKAL"].includes(form);
  const needItems = ["BARANGAN", "WANG_BARANGAN"].includes(form);
  const total = (needCash ? toSen(cash || 0) : 0) + (needItems ? items.reduce((s, i) => s + Number(i.qty || 0) * toSen(i.unit || 0), 0) : 0);
  return (
    <Modal open wide title={actionLabel(action)} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Kaedah keputusan" id="a-m"><select id="a-m" className="input" value={method} onChange={(e) => setMethod(e.target.value)}><option value="MESYUARAT">Mesyuarat</option><option value="EDARAN">Edaran</option><option value="LAIN">Lain-lain</option></select></Field>
          <Field label="Tarikh keputusan" id="a-d"><input id="a-d" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label={lulus ? "Catatan (pilihan)" : "Catatan (wajib)"} id="a-n"><textarea id="a-n" className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {lulus && (
          <fieldset className="border border-line rounded-lg p-3 space-y-3">
            <legend className="px-1 font-semibold">Butiran sumbangan</legend>
            <Field label="Bentuk sumbangan" id="a-f"><select id="a-f" className="input" value={form} onChange={(e) => setForm(e.target.value)}>
              <option value="WANG">Wang</option><option value="BARANGAN">Barangan</option><option value="WANG_BARANGAN">Wang dan barangan</option><option value="BAYARAN_PEMBEKAL">Bayaran terus kepada pembekal</option></select></Field>
            {needCash && <Field label="Jumlah wang (RM)" id="a-c"><input id="a-c" className="input tnum" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ""))} /></Field>}
            {needItems && <ItemRows items={items} setItems={setItems} />}
            {form === "BAYARAN_PEMBEKAL" && (
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Nama pembekal" id="s-n"><input id="s-n" className="input" value={sup.name} onChange={(e) => setSup({ ...sup, name: e.target.value })} /></Field>
                <Field label="Bank pembekal" id="s-b"><input id="s-b" className="input" value={sup.bank} onChange={(e) => setSup({ ...sup, bank: e.target.value })} /></Field>
                <Field label="No. akaun pembekal" id="s-a"><input id="s-a" className="input tnum" inputMode="numeric" value={sup.account} onChange={(e) => setSup({ ...sup, account: e.target.value })} /></Field>
                <Field label="No. invois (pilihan)" id="s-i"><input id="s-i" className="input" value={sup.invoice} onChange={(e) => setSup({ ...sup, invoice: e.target.value })} /></Field>
              </div>
            )}
            <Field label="Tujuan sumbangan" id="a-p"><input id="a-p" className="input" maxLength={500} value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
            <p className="text-sm">Jumlah keseluruhan: <b className="tnum">{rm(total)}</b></p>
          </fieldset>
        )}
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button loading={busy} onClick={() => run({
            method, meetingDate: date, note, rowVersion: detail.app.rowVersion,
            donation: lulus ? { formOfAid: form, cash, items: needItems ? items : [], purpose, supplierName: sup.name, supplierBank: sup.bank, supplierAccount: sup.account, supplierInvoice: sup.invoice } : undefined,
          })}>Simpan keputusan</Button></div>
      </div>
    </Modal>
  );
}

function useOfficers() { return useAsync(() => get<{ officers: any[] }>("/api/officers"), []); }

function LetterDialog({ id, detail, action, onClose, onDone }: DialogProps) {
  const lulus = action === "SURAT_LULUS";
  const offs = useOfficers();
  const cfg = useAsync(() => get<{ settings: Record<string, string> }>("/api/letter-info").catch(() => ({ settings: {} as Record<string, string> })), []);
  const { busy, setBusy, err, setErr, run } = useRun(id, action, onDone);
  const a = detail.app;
  const [off, setOff] = useState("");
  const [r, setR] = useState({ nama: a.name, jawatan: "", alamat: a.address ?? "" });
  const [empty, setEmpty] = useState(true);
  const sig = useRef<SigHandle>(null);
  const signers = (offs.data?.officers ?? []).filter((o) => o.active && o.canSignLetter);
  const officer = signers.find((o) => o.id === off);
  const build = () => letterHtml({
    ref: a.ref, lulus, formOfAid: detail.donation?.formOfAid ?? null, cashSen: detail.donation?.cashSen ?? null, items: detail.donation?.items ?? [], purpose: detail.donation?.purpose ?? "", supplierName: detail.donation?.supplierName ?? null,
    penerimaNama: r.nama.toUpperCase(), penerimaJawatan: r.jawatan.toUpperCase(), penerimaAlamat: r.alamat.toUpperCase(), pegawaiNama: officer?.name ?? "", pegawaiJawatan: officer?.position ?? "",
    sig: sig.current && !sig.current.isEmpty() ? sig.current.toDataURL() : "", telPejabat: cfg.data?.settings.telefon_pejabat ?? "", telAdmin: cfg.data?.settings.telefon_admin ?? "", emelRasmi: cfg.data?.settings.email_rasmi ?? "",
    reportDays: a.form.reportDays, reportRequired: a.form.reportRequired,
  });
  const preview = async () => { setBusy(true); try { const b = await htmlToPdfBlob(build()); window.open(URL.createObjectURL(b), "_blank"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const send = async () => {
    if (!officer) return setErr("Pilih pegawai penandatangan.");
    if (empty) return setErr("Sila turunkan tandatangan.");
    setBusy(true); setErr("");
    try {
      const pdf = await htmlToPdfBlob(build());
      const fileId = await putFile(id, "SURAT", "surat", pdf, `surat-${a.ref.replace(/\//g, "-")}.pdf`);
      setBusy(false);
      await run({ officerId: officer.id, fileId, rowVersion: a.rowVersion }, lulus ? "Surat dihantar dan pautan pengesahan dikirim kepada pemohon" : "Surat penolakan dihantar");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Modal open wide title={actionLabel(action)} onClose={onClose}>
      <div className="space-y-3">
        {!a.email && <Alert kind="warn">Pemohon tiada e-mel. Surat akan direkod tetapi tidak dapat dihantar melalui e-mel.</Alert>}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Nama penerima surat" id="l-n"><input id="l-n" className="input" value={r.nama} onChange={(e) => setR({ ...r, nama: e.target.value })} /></Field>
          <Field label="Jawatan penerima" id="l-j"><input id="l-j" className="input" value={r.jawatan} onChange={(e) => setR({ ...r, jawatan: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Alamat penerima" id="l-a"><textarea id="l-a" className="input" rows={2} value={r.alamat} onChange={(e) => setR({ ...r, alamat: e.target.value })} /></Field></div>
          <Field label="Pegawai penandatangan" id="l-o"><select id="l-o" className="input" value={off} onChange={(e) => setOff(e.target.value)}><option value="">-- Pilih --</option>{signers.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.position})</option>)}</select></Field>
        </div>
        <SignaturePad ref={sig} label="Tandatangan pegawai" onChange={setEmpty} />
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button><Button variant="secondary" loading={busy} onClick={preview}>Pratonton PDF</Button><Button loading={busy} onClick={send}>Tandatangan dan hantar</Button></div>
      </div>
    </Modal>
  );
}

function KewDialog({ id, detail, action, onClose, onDone }: DialogProps) {
  const offs = useOfficers();
  const cfg = useAsync(() => get<{ settings: Record<string, string> }>("/api/letter-info").catch(() => ({ settings: {} as Record<string, string> })), []);
  const bank = useAsync(() => get<any>(`/api/applications/${id}/bank`).catch(() => null), [id]);
  const { busy, setBusy, err, setErr, run } = useRun(id, action, onDone);
  const a = detail.app; const d = detail.donation;
  const total = (d?.cashSen ?? 0) + (d?.itemsValueSen ?? 0);
  const [none, setNone] = useState(false);
  const [f, setF] = useState({ prog: d?.purpose ?? "", ringkasan: d?.purpose ?? "", manfaat: "1", sah: "", sahT: todayIso(), lulus: "", lulusT: todayIso() });
  const [e1, setE1] = useState(true); const [e2, setE2] = useState(true);
  const s1 = useRef<SigHandle>(null); const s2 = useRef<SigHandle>(null);
  const supplier = d?.formOfAid === "BAYARAN_PEMBEKAL";
  const acct = supplier ? { penerima: d.supplierName, bank: d.supplierBank, akaun: d.supplierAccount ?? "", nama: d.supplierName } : { penerima: bank.data?.confirmation?.accountName ?? a.name, bank: bank.data?.confirmation?.bankName ?? "", akaun: bank.data?.confirmation?.accountNo ?? "", nama: bank.data?.confirmation?.accountName ?? "" };
  const sahO = (offs.data?.officers ?? []).filter((o) => o.active && o.canVerifyKew);
  const lulusO = (offs.data?.officers ?? []).filter((o) => o.active && o.canApproveKew);
  const build = () => kewHtml({ kod: cfg.data?.settings.kod_borang_kewangan ?? "MCM-KEW-04", ref: a.ref, penerima: acct.penerima ?? "", idPenerima: a.orgRegNo ?? a.icMasked ?? "", prog: f.prog.toUpperCase(), ringkasan: f.ringkasan.toUpperCase(), manfaat: f.manfaat, jumlahSen: total, akaun: acct.akaun, bank: acct.bank, namaAkaun: acct.nama ?? "", sahNama: sahO.find((o) => o.id === f.sah)?.name ?? "", sahTarikh: f.sahT, lulusNama: lulusO.find((o) => o.id === f.lulus)?.name ?? "", lulusTarikh: f.lulusT, sigSah: s1.current && !s1.current.isEmpty() ? s1.current.toDataURL() : "", sigLulus: s2.current && !s2.current.isEmpty() ? s2.current.toDataURL() : "" });
  const submit = async () => {
    if (!f.sah || !f.lulus) return setErr("Pilih pegawai pengesah dan pelulus.");
    if (!none && (e1 || e2)) return setErr("Kedua-dua tandatangan diwajibkan.");
    setBusy(true); setErr("");
    try {
      let fileId: string | undefined;
      if (!none) fileId = await putFile(id, "KEW04", "kew04", await htmlToPdfBlob(build()), `kew04-${a.ref.replace(/\//g, "-")}.pdf`);
      setBusy(false);
      await run({ noFinancialImpact: none, verifiedBy: f.sah, verifiedDate: f.sahT, approvedBy: f.lulus, approvedDate: f.lulusT, fileId, rowVersion: a.rowVersion }, "KEW-04 direkod");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Modal open wide title={actionLabel(action)} onClose={onClose}>
      <div className="space-y-3">
        <div className="card p-3 text-sm"><b>Sumbangan diluluskan:</b> {d?.formOfAid} · <b className="tnum">{rm(total)}</b>{d?.items?.length ? ` · ${d.items.map((i: any) => `${i.name} x${i.qty}`).join(", ")}` : ""}<br /><b>Penerima:</b> {acct.penerima} · {acct.bank} · <span className="tnum">{acct.akaun}</span></div>
        <label className="flex gap-2 items-center"><input type="checkbox" className="size-5" checked={none} onChange={(e) => setNone(e.target.checked)} /> Tiada implikasi kewangan (tiada borang KEW-04)</label>
        {!none && <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Nama program / projek" id="k-p"><input id="k-p" className="input" value={f.prog} onChange={(e) => setF({ ...f, prog: e.target.value })} /></Field>
          <Field label="Anggaran penerima manfaat" id="k-m"><input id="k-m" className="input" value={f.manfaat} onChange={(e) => setF({ ...f, manfaat: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Ringkasan program" id="k-r"><textarea id="k-r" className="input" rows={2} value={f.ringkasan} onChange={(e) => setF({ ...f, ringkasan: e.target.value })} /></Field></div>
        </div>}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Disahkan oleh" id="k-s"><select id="k-s" className="input" value={f.sah} onChange={(e) => setF({ ...f, sah: e.target.value })}><option value="">-- Pilih --</option>{sahO.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          <Field label="Tarikh pengesahan" id="k-st"><input id="k-st" type="date" className="input" value={f.sahT} onChange={(e) => setF({ ...f, sahT: e.target.value })} /></Field>
          <Field label="Diluluskan oleh" id="k-l"><select id="k-l" className="input" value={f.lulus} onChange={(e) => setF({ ...f, lulus: e.target.value })}><option value="">-- Pilih --</option>{lulusO.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          <Field label="Tarikh kelulusan" id="k-lt"><input id="k-lt" type="date" className="input" value={f.lulusT} onChange={(e) => setF({ ...f, lulusT: e.target.value })} /></Field>
        </div>
        {!none && <div className="grid sm:grid-cols-2 gap-3"><SignaturePad ref={s1} label="Tandatangan pengesah" onChange={setE1} /><SignaturePad ref={s2} label="Tandatangan pelulus" onChange={setE2} /></div>}
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          {!none && <Button variant="secondary" loading={busy} onClick={async () => { setBusy(true); try { window.open(URL.createObjectURL(await htmlToPdfBlob(build())), "_blank"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}>Pratonton PDF</Button>}
          <Button loading={busy} onClick={submit}>Simpan dan luluskan</Button></div>
      </div>
    </Modal>
  );
}

function PayDialog({ id, detail, action, onClose, onDone }: DialogProps) {
  const d = detail.donation;
  const hasCash = (d?.cashSen ?? 0) > 0 && !detail.payment?.noFinancialImpact;
  const hasItems = (d?.itemsValueSen ?? 0) > 0;
  const { busy, setBusy, err, setErr, run } = useRun(id, action, onDone);
  const [paid, setPaid] = useState(todayIso()); const [trx, setTrx] = useState(""); const [del, setDel] = useState(todayIso());
  const [receipt, setReceipt] = useState<File | null>(null); const [proof, setProof] = useState<File | null>(null);
  useEffect(() => setErr(""), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open title={actionLabel(action)} onClose={onClose}>
      <div className="space-y-3">
        {hasCash && <div className="space-y-3"><div className="grid sm:grid-cols-2 gap-3"><Field label="Tarikh bayaran" id="p-d"><input id="p-d" type="date" className="input" value={paid} onChange={(e) => setPaid(e.target.value)} /></Field><Field label="No. rujukan transaksi" id="p-t"><input id="p-t" className="input" value={trx} onChange={(e) => setTrx(e.target.value)} /></Field></div>
          <Field label="Resit transaksi (PDF/JPG/PNG)" id="p-r"><input id="p-r" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} /></Field></div>}
        {hasItems && <div className="space-y-3"><Field label="Tarikh serahan barangan" id="p-s"><input id="p-s" type="date" className="input" value={del} onChange={(e) => setDel(e.target.value)} /></Field>
          <Field label="Bukti serahan (gambar / borang terima)" id="p-b"><input id="p-b" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setProof(e.target.files?.[0] ?? null)} /></Field></div>}
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button loading={busy} onClick={async () => {
            setBusy(true); setErr("");
            try {
              const receiptFileId = receipt ? await putFile(id, "RESIT", "resit", receipt, receipt.name) : undefined;
              const handoverFileId = proof ? await putFile(id, "SERAHAN", "serahan", proof, proof.name) : undefined;
              setBusy(false);
              await run({ paidDate: hasCash ? paid : undefined, transactionRef: trx, deliveredDate: hasItems ? del : undefined, receiptFileId, handoverFileId, rowVersion: detail.app.rowVersion }, "Direkod");
            } catch (e) { setErr((e as Error).message); setBusy(false); }
          }}>Simpan</Button></div>
      </div>
    </Modal>
  );
}

export function ActionDialog(p: DialogProps) {
  switch (p.action) {
    case "LULUS": case "TIDAK_LULUS": return <ApproveDialog {...p} />;
    case "SURAT_LULUS": case "SURAT_TIDAK_LULUS": return <LetterDialog {...p} />;
    case "KEW04": return <KewDialog {...p} />;
    case "BAYARAN_LAPORAN": case "BAYARAN_SELESAI": return <PayDialog {...p} />;
    default: return <NoteDialog {...p} />;
  }
}
