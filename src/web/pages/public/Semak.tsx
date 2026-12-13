import { useEffect, useRef, useState } from "react";
import { Turnstile, type TurnstileHandle } from "../../components/Turnstile";
import { Alert, Button, Empty, Field, StatusBadge } from "../../components/ui";
import { api, post } from "../../lib/api";
import { fmtDate } from "../../lib/format";

interface Row { ref: string; form: string; status: string; statusLabel: string; submittedAt: string; updatedAt: string; note: string | null }

export default function Semak() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ts, setTs] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const tsRef = useRef<TurnstileHandle>(null);
  const [token, setToken] = useState("");
  useEffect(() => { if (!token) return; const t = setTimeout(() => { setRows(null); setToken(""); setSent(false); setCode(""); setErr("Sesi semakan tamat. Sahkan semula."); }, 14 * 60_000); return () => clearTimeout(t); }, [token]);

  const send = async () => {
    setBusy(true); setErr("");
    try { await post("/api/public/otp", { email, purpose: "SEMAK", turnstile: ts }); setSent(true); }
    catch (e) { setErr((e as Error).message); }
    finally { tsRef.current?.reset(); setBusy(false); }
  };
  const verify = async () => {
    setBusy(true); setErr("");
    try {
      const v = await post<{ token: string }>("/api/public/otp/verify", { email, code, purpose: "SEMAK" });
      const r = await api<{ applications: Row[] }>("GET", "/api/public/semak", undefined, { "X-Semak-Token": v.token });
      setToken(v.token); setRows(r.applications);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  if (rows) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Status permohonan</h1>
        {rows.length === 0 && <Empty>Tiada permohonan dijumpai untuk e-mel ini.</Empty>}
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.ref} className="card p-4 space-y-2">
              <div className="flex flex-wrap justify-between gap-2"><span className="font-semibold tnum break-all">{r.ref}</span><StatusBadge status={r.status} /></div>
              <div className="text-sm text-muted">{r.form} · dihantar {fmtDate(r.submittedAt)} · kemas kini {fmtDate(r.updatedAt)}</div>
              {r.note && <Alert kind="warn">{r.note}</Alert>}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="card p-4 sm:p-6 space-y-4 max-w-lg">
      <h1 className="text-xl font-semibold">Semak status permohonan</h1>
      <p className="text-sm text-muted">Masukkan e-mel yang digunakan semasa memohon. Kami akan hantar kod 6 digit.</p>
      <Field label="Alamat e-mel" id="s-email"><input id="s-email" className="input" type="email" autoComplete="email" inputMode="email" value={email} disabled={sent} onChange={(e) => setEmail(e.target.value)} /></Field>
      {!sent && <><Turnstile ref={tsRef} onToken={setTs} /><Button loading={busy} disabled={!email.includes("@") || !ts} onClick={send}>Hantar kod</Button></>}
      {sent && (
        <>
          <Field label="Kod pengesahan" id="s-code"><input id="s-code" className="input tnum tracking-[0.4em] text-center text-lg" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
          <div className="flex gap-3"><Button loading={busy} disabled={code.length !== 6} onClick={verify}>Semak</Button><Button variant="secondary" onClick={() => { setSent(false); setCode(""); }}>Tukar e-mel</Button></div>
        </>
      )}
      {err && <Alert kind="bad">{err}</Alert>}
    </div>
  );
}
