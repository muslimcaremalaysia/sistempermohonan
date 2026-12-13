import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Field, Modal, Skeleton, useAsync, useToast } from "../../components/ui";
import { get, post, put } from "../../lib/api";

interface Officer { id: string; name: string; position: string; canSignLetter: boolean; canVerifyKew: boolean; canApproveKew: boolean; active: boolean }
const SETTING_FIELDS: { k: string; l: string; hint?: string; type?: "text" | "number" | "area" }[] = [
  { k: "app_url", l: "URL sistem", hint: "Cth. https://permohonan.example.org. Digunakan dalam pautan e-mel." },
  { k: "email_rasmi", l: "E-mel rasmi MCM (dipaparkan pada notis & surat)" },
  { k: "email_kewangan", l: "E-mel pasukan kewangan", hint: "Boleh lebih daripada satu, asingkan dengan koma." },
  { k: "email_notifikasi_admin", l: "E-mel notifikasi admin", hint: "Boleh lebih daripada satu, asingkan dengan koma." },
  { k: "telefon_pejabat", l: "Telefon pejabat" },
  { k: "telefon_admin", l: "Telefon admin" },
  { k: "kod_borang_kewangan", l: "Kod borang kewangan (KEW-04)" },
  { k: "repeat_months", l: "Tempoh amaran pemohon berulang (bulan)", type: "number" },
  { k: "confirm_link_days", l: "Tempoh sah pautan pengesahan (hari)", type: "number" },
  { k: "report_reminder_days", l: "Peringatan laporan sebelum tarikh akhir (hari)", type: "number" },
  { k: "overdue_days", l: "Kes dianggap tertunggak selepas (hari)", type: "number" },
  { k: "otp_daily_cap", l: "Had harian penghantaran OTP", type: "number" },
  { k: "retention_years", l: "Tempoh simpanan data (tahun)", type: "number", hint: "Kosongkan sehingga MCM memutuskan." },
  { k: "notis_privasi", l: "Notis privasi (teks)", type: "area", hint: "Perlu kelulusan MCM sebelum borang dibuka." },
];

export default function SettingsPage() {
  const toast = useToast();
  const st = useAsync(() => get<{ settings: Record<string, string>; borang13: boolean }>("/api/settings"), []);
  const off = useAsync(() => get<{ officers: Officer[] }>("/api/officers"), []);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<Officer | "baru" | null>(null);
  useEffect(() => { if (st.data) setVals(st.data.settings); }, [st.data]);
  if (st.loading || off.loading) return <Skeleton rows={8} />;
  if (st.error) return <Alert kind="bad">{st.error}</Alert>;
  const save = async () => { setErr(""); try { await put("/api/settings", vals); toast.ok("Tetapan disimpan"); st.reload(); } catch (e) { setErr((e as Error).message); } };
  return (
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-2xl font-semibold">Pegawai & tetapan</h1>
      <section className="card p-4 space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Pegawai penandatangan</h2><Button size="sm" onClick={() => setEdit("baru")}><Plus className="size-4" aria-hidden /> Tambah</Button></div>
        <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Nama</th><th>Jawatan</th><th>Surat</th><th>Sah KEW-04</th><th>Lulus KEW-04</th><th>Status</th><th /></tr></thead>
          <tbody>{off.data?.officers.map((o) => <tr key={o.id}><td>{o.name}</td><td>{o.position}</td><td>{o.canSignLetter ? "Ya" : ""}</td><td>{o.canVerifyKew ? "Ya" : ""}</td><td>{o.canApproveKew ? "Ya" : ""}</td><td>{o.active ? "Aktif" : "Tidak aktif"}</td><td><Button size="sm" variant="secondary" onClick={() => setEdit(o)}>Ubah</Button></td></tr>)}</tbody></table></div>
        <p className="hint">Sahkan nama dan jawatan pegawai sebelum sistem digunakan; ia dicetak pada surat dan KEW-04.</p>
      </section>
      <section className="card p-4 space-y-3">
        <h2 className="font-semibold">Tetapan sistem</h2>
        <div className="grid md:grid-cols-2 gap-3">
          {SETTING_FIELDS.map((f) => (
            <div key={f.k} className={f.type === "area" ? "md:col-span-2" : ""}>
              <Field label={f.l} id={`st-${f.k}`} hint={f.hint}>
                {f.type === "area" ? <textarea id={`st-${f.k}`} className="input" rows={8} value={vals[f.k] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [f.k]: e.target.value }))} />
                  : <input id={`st-${f.k}`} className="input" inputMode={f.type === "number" ? "numeric" : undefined} value={vals[f.k] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [f.k]: e.target.value }))} />}
              </Field>
            </div>
          ))}
        </div>
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end"><Button onClick={save}>Simpan tetapan</Button></div>
      </section>
      {edit && <OfficerDialog o={edit === "baru" ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); off.reload(); }} />}
    </div>
  );
}

function OfficerDialog({ o, onClose, onDone }: { o: Officer | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [s, setS] = useState({ name: o?.name ?? "", position: o?.position ?? "", canSignLetter: o?.canSignLetter ?? false, canVerifyKew: o?.canVerifyKew ?? false, canApproveKew: o?.canApproveKew ?? false, active: o?.active ?? true });
  const [err, setErr] = useState("");
  const chk = (k: keyof typeof s, l: string) => <label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={!!s[k]} onChange={(e) => setS({ ...s, [k]: e.target.checked })} /> {l}</label>;
  return (
    <Modal open title={o ? "Ubah pegawai" : "Tambah pegawai"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Nama" id="o-n"><input id="o-n" className="input" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
        <Field label="Jawatan" id="o-p"><input id="o-p" className="input" value={s.position} onChange={(e) => setS({ ...s, position: e.target.value })} /></Field>
        {chk("canSignLetter", "Boleh tandatangan surat")}{chk("canVerifyKew", "Boleh mengesahkan KEW-04")}{chk("canApproveKew", "Boleh meluluskan KEW-04")}{chk("active", "Aktif")}
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button disabled={!s.name || !s.position} onClick={async () => { try { if (o) await put(`/api/officers/${o.id}`, s); else await post("/api/officers", s); toast.ok("Disimpan"); onDone(); } catch (e) { setErr((e as Error).message); } }}>Simpan</Button></div>
      </div>
    </Modal>
  );
}
