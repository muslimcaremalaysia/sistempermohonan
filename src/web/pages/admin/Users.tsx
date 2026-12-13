import { Plus } from "lucide-react";
import { useState } from "react";
import { ROLES, type Role } from "../../../shared/types";
import { Alert, Button, Field, Modal, Skeleton, useAsync, useToast } from "../../components/ui";
import { get, post, put } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { useMe } from "../../lib/session";

interface U { id: string; email: string; name: string; roles: Role[]; active: boolean; last_login_at: string | null }
const ROLE_TXT: Record<Role, string> = { SUPERADMIN: "Superadmin", ADMIN: "Admin", MESYUARAT: "Mesyuarat", PENGARAH: "Pengarah", KEWANGAN: "Kewangan" };

export default function UsersPage() {
  const me = useMe();
  const { data, loading, error, reload } = useAsync(() => get<{ users: U[] }>("/api/users"), []);
  const [edit, setEdit] = useState<U | "baru" | null>(null);
  if (loading) return <Skeleton rows={6} />;
  if (error) return <Alert kind="bad">{error}</Alert>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-semibold">Pengguna</h1><Button onClick={() => setEdit("baru")}><Plus className="size-4" aria-hidden /> Tambah pengguna</Button></div>
      <p className="text-sm text-muted">Pengguna mesti didaftarkan di sini sebelum boleh log masuk dengan akaun Google.</p>
      <div className="card overflow-x-auto">
        <table className="tbl"><thead><tr><th>Nama</th><th>E-mel</th><th>Peranan</th><th>Status</th><th>Log masuk terakhir</th><th><span className="sr-only">Tindakan</span></th></tr></thead>
          <tbody>{data!.users.map((u) => (
            <tr key={u.id}><td>{u.name}</td><td className="break-all">{u.email}</td><td>{u.roles.map((r) => ROLE_TXT[r]).join(", ")}</td><td>{u.active ? "Aktif" : "Dinyahaktif"}</td><td>{u.last_login_at ? fmtDateTime(u.last_login_at) : "-"}</td>
              <td><Button size="sm" variant="secondary" onClick={() => setEdit(u)}>Ubah</Button></td></tr>))}</tbody></table>
      </div>
      {edit && <UserDialog u={edit === "baru" ? null : edit} self={edit !== "baru" && edit.id === me.id} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function UserDialog({ u, self, onClose, onDone }: { u: U | null; self: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState(u?.email ?? "");
  const [name, setName] = useState(u?.name ?? "");
  const [roles, setRoles] = useState<Role[]>(u?.roles ?? ["ADMIN"]);
  const [active, setActive] = useState(u?.active ?? true);
  const [err, setErr] = useState("");
  const tog = (r: Role) => setRoles((x) => (x.includes(r) ? x.filter((y) => y !== r) : [...x, r]));
  return (
    <Modal open title={u ? "Ubah pengguna" : "Tambah pengguna"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="E-mel Google" id="u-e"><input id="u-e" type="email" className="input" disabled={!!u} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Nama" id="u-n"><input id="u-n" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <fieldset><legend className="text-sm font-medium mb-1">Peranan</legend>
          <div className="grid grid-cols-2 gap-2">{ROLES.map((r) => <label key={r} className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={roles.includes(r)} disabled={self && r === "SUPERADMIN"} onChange={() => tog(r)} /> {ROLE_TXT[r]}</label>)}</div></fieldset>
        {u && <label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={active} disabled={self} onChange={(e) => setActive(e.target.checked)} /> Aktif</label>}
        {err && <Alert kind="bad">{err}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button disabled={!name || roles.length === 0 || (!u && !email)} onClick={async () => {
            try { if (u) await put(`/api/users/${u.id}`, { name, roles, active }); else await post("/api/users", { email, name, roles }); toast.ok("Disimpan"); onDone(); }
            catch (e) { setErr((e as Error).message); }
          }}>Simpan</Button></div>
      </div>
    </Modal>
  );
}
