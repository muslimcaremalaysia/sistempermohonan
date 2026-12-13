import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SignaturePad, type SigHandle } from "../../components/SignaturePad";
import { Alert, Button, Field, Skeleton } from "../../components/ui";
import { ApiError, api, post } from "../../lib/api";
import { todayIso, rm } from "../../lib/format";
import { confirmHtml } from "../../lib/templates";

interface Info {
  ref: string; form: string; name: string; applicantType: string; formOfAid: string; cashSen: number | null; items: { name: string; qty: number; unit_sen: number }[];
  itemsValueSen: number | null; purpose: string; supplierName: string | null; needBank: boolean;
}

// S-06: pautan pengesahan /sah/#token. Token berada di hash supaya tidak dihantar ke log pelayan atau Referer.
export default function Confirm() {
  const [token] = useState(() => { const t = location.hash.replace(/^#/, ""); history.replaceState(null, "", location.pathname); return t; });
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!token) { setError("Pautan tidak lengkap."); return; }
    post<Info>("/api/confirm/lookup", { token }).then(setInfo, (e: Error) => setError(e.message));
  }, [token]);
  if (error) return <div className="space-y-3"><Alert kind="bad">{error}</Alert><p className="text-sm text-muted">Jika pautan telah tamat tempoh atau telah digunakan, sila hubungi pejabat MCM.</p><Link className="link" to="/">Laman utama</Link></div>;
  if (!info) return <Skeleton rows={6} />;
  return <Form info={info} token={token} />;
}

function Form({ info, token }: { info: Info; token: string }) {
  const [agreed, setAgreed] = useState<boolean | null>(null);
  const [v, setV] = useState({ name: info.name, position: "", orgRegNo: "", bankName: "", accountName: info.name, accountNo: "", iban: "", swift: "", deliveryAddress: "", reason: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ref: string; pdfFailed: boolean; pdf: Blob | null } | null>(null);
  const sig = useRef<SigHandle>(null);
  const set = (k: string, val: string) => setV((s) => ({ ...s, [k]: val }));
  const org = info.applicantType === "ORGANISASI";
  const needAddr = info.formOfAid === "BARANGAN" || info.formOfAid === "WANG_BARANGAN";

  const summary = [
    ...(info.cashSen ? [`Wang tunai ${rm(info.cashSen)}`] : []),
    ...info.items.map((i) => `${i.name} x${i.qty} @ ${rm(i.unit_sen)}`),
    ...(info.supplierName ? [`Bayaran terus kepada pembekal: ${info.supplierName}`] : []),
    ...(info.purpose ? [`Tujuan: ${info.purpose}`] : []),
  ];

  const submit = async () => {
    if (agreed === null) { setMsg("Sila pilih setuju atau tidak setuju."); return; }
    if (agreed && sig.current?.isEmpty()) { setErrs({ signature: "Tandatangan diperlukan" }); return; }
    setBusy(true); setMsg(""); setErrs({});
    try {
      const signature = agreed ? sig.current!.toDataURL() : undefined;
      const r = await post<{ ref: string; uploadToken: string }>("/api/confirm/submit", { token, agreed, ...v, signature });
      let pdf: Blob | null = null, pdfFailed = false;
      try {
        const { htmlToPdfBlob } = await import("../../lib/pdf");
        pdf = await htmlToPdfBlob(confirmHtml({
          ref: r.ref, form: info.form, agreed, name: v.name.toUpperCase(), position: v.position, orgRegNo: v.orgRegNo, summary, bankName: v.bankName, accountName: v.accountName.toUpperCase(),
          accountNo: v.accountNo, address: v.deliveryAddress, reason: v.reason, sig: signature ?? "", tarikh: todayIso(),
        }));
        await api("PUT", "/api/confirm/pdf", pdf, { "X-Upload-Token": r.uploadToken, "Content-Type": "application/pdf" });
      } catch { pdfFailed = true; }
      setDone({ ref: r.ref, pdf, pdfFailed });
    } catch (e) {
      if (e instanceof ApiError) { setMsg(e.message); setErrs((e.data?.errors as Record<string, string>) ?? {}); } else setMsg("Ralat. Cuba lagi.");
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="space-y-4 max-w-xl mx-auto text-center">
        <Alert kind="ok">Terima kasih. Maklum balas anda bagi permohonan <b className="tnum">{done.ref}</b> telah diterima.</Alert>
        <p className="text-sm text-muted">{agreed ? "Pasukan kewangan akan memproses sumbangan. Anda akan dihubungi sekiranya perlu." : "Permohonan ditutup mengikut maklum balas anda."}</p>
        {done.pdf && <a className="btn btn-secondary" href={URL.createObjectURL(done.pdf)} download={`pengesahan-${done.ref.replace(/[\\/]/g, "-")}.pdf`}>Muat turun salinan PDF</a>}
        {done.pdfFailed && <p className="hint">Salinan PDF tidak dapat dijana. Maklum balas anda tetap direkodkan.</p>}
      </div>
    );
  }

  const E = (k: string) => errs[k];
  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div><h1 className="text-2xl font-semibold">Pengesahan penerimaan sumbangan</h1><p className="text-muted text-sm">{info.form} · No. rujukan <span className="tnum">{info.ref}</span></p></div>
      <section className="card p-4 space-y-1">
        <h2 className="font-semibold">Sumbangan yang diluluskan</h2>
        <ul className="list-disc pl-5 text-sm">{summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
        {info.itemsValueSen ? <p className="text-sm">Jumlah nilai barangan: <b>{rm(info.itemsValueSen)}</b></p> : null}
      </section>
      <fieldset className="card p-4 space-y-2"><legend className="font-semibold px-1">Keputusan anda</legend>
        <label className="flex items-center gap-2 min-h-11"><input type="radio" name="agree" checked={agreed === true} onChange={() => setAgreed(true)} /> Saya bersetuju menerima sumbangan ini</label>
        <label className="flex items-center gap-2 min-h-11"><input type="radio" name="agree" checked={agreed === false} onChange={() => setAgreed(false)} /> Saya tidak bersetuju / tidak memerlukannya</label>
      </fieldset>
      {agreed !== null && (
        <section className="card p-4 grid md:grid-cols-2 gap-3">
          <Field label={org ? "Nama wakil organisasi" : "Nama penuh"} id="c-n" error={E("name")} required><input id="c-n" className="input" value={v.name} onChange={(e) => set("name", e.target.value)} /></Field>
          {org && <Field label="Jawatan" id="c-p"><input id="c-p" className="input" value={v.position} onChange={(e) => set("position", e.target.value)} /></Field>}
          {org && <Field label="No. pendaftaran organisasi" id="c-o"><input id="c-o" className="input" value={v.orgRegNo} onChange={(e) => set("orgRegNo", e.target.value)} /></Field>}
          {!agreed && <div className="md:col-span-2"><Field label="Sebab" id="c-r" error={E("reason")} required><textarea id="c-r" className="input" rows={3} value={v.reason} onChange={(e) => set("reason", e.target.value)} /></Field></div>}
          {agreed && info.needBank && (<>
            <Field label="Nama bank" id="c-b" error={E("bankName")} required><input id="c-b" className="input" value={v.bankName} onChange={(e) => set("bankName", e.target.value)} /></Field>
            <Field label="Nama pemegang akaun" id="c-a" error={E("accountName")} required><input id="c-a" className="input" value={v.accountName} onChange={(e) => set("accountName", e.target.value)} /></Field>
            <Field label="No. akaun" id="c-x" error={E("accountNo")} required><input id="c-x" inputMode="numeric" className="input tnum" value={v.accountNo} onChange={(e) => set("accountNo", e.target.value.replace(/[^\d\s-]/g, ""))} /></Field>
            <Field label="IBAN (jika ada)" id="c-i"><input id="c-i" className="input" value={v.iban} onChange={(e) => set("iban", e.target.value)} /></Field>
            <Field label="SWIFT (jika ada)" id="c-w"><input id="c-w" className="input" value={v.swift} onChange={(e) => set("swift", e.target.value)} /></Field>
          </>)}
          {agreed && needAddr && <div className="md:col-span-2"><Field label="Alamat penghantaran barangan" id="c-d" error={E("deliveryAddress")} required><textarea id="c-d" className="input" rows={3} value={v.deliveryAddress} onChange={(e) => set("deliveryAddress", e.target.value)} /></Field></div>}
          {agreed && <div className="md:col-span-2"><SignaturePad ref={sig} label="Tandatangan" />{E("signature") && <p className="err">{E("signature")}</p>}</div>}
        </section>
      )}
      {msg && <Alert kind="bad">{msg}</Alert>}
      {agreed !== null && <div className="flex justify-end"><Button onClick={submit} loading={busy}>Hantar pengesahan</Button></div>}
      <p className="hint">Pautan ini hanya boleh digunakan sekali. Maklumat bank disulitkan dan hanya dilihat oleh pasukan kewangan.</p>
    </div>
  );
}
