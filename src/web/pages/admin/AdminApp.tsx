import { BarChart3, ClipboardList, FilePlus2, FileText, Download, LayoutDashboard, LogOut, Menu, Plug, ScrollText, Settings as Cog, Users as UsersIcon, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { Alert, Button, Skeleton, useAsync } from "../../components/ui";
import { get, post } from "../../lib/api";
import { SessionGate, has, useMe } from "../../lib/session";
import ApplicationDetail from "./ApplicationDetail";
import Applications from "./Applications";
import Audit from "./Audit";
import Builder from "./Builder";
import Dashboard from "./Dashboard";
import ExportPage from "./Export";
import Forms from "./Forms";
import GoogleConn from "./GoogleConn";
import Register from "./Register";
import SettingsPage from "./Settings";
import UsersPage from "./Users";

function Login() {
  const q = new URLSearchParams(location.search);
  const { data } = useAsync(() => get<{ env: string }>("/api/config"), []);
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const nav = useNavigate();
  const msg: Record<string, string> = { tidak_berdaftar: "E-mel ini belum didaftarkan sebagai pengguna. Hubungi pentadbir.", ralat: "Log masuk gagal. Cuba lagi.", dinyahaktif: "Akaun ini telah dinyahaktifkan." };
  return (
    <div className="min-h-dvh grid place-items-center p-4">
      <div className="card p-6 w-full max-w-sm space-y-4 text-center">
        <img src="/logo.png" alt="Muslim Care Malaysia" className="h-12 mx-auto" />
        <h1 className="text-xl font-semibold">Log masuk staff</h1>
        {q.get("ralat") && <Alert kind="bad">{msg[q.get("ralat")!] ?? msg.ralat}</Alert>}
        <a href="/api/auth/login" className="btn btn-primary w-full">Log masuk dengan Google</a>
        {data?.env === "local" && (
          <form className="text-left space-y-2 border-t border-line pt-4" onSubmit={async (e) => { e.preventDefault(); try { await post("/api/dev/login", { email }); nav("/admin"); location.reload(); } catch (x) { setErr((x as Error).message); } }}>
            <p className="hint">Mod pembangunan sahaja</p>
            <input className="input" type="email" placeholder="e-mel pengguna" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mel dev" />
            <Button type="submit" variant="secondary" className="w-full">Log masuk (dev)</Button>
            {err && <p className="err">{err}</p>}
          </form>
        )}
        <Link to="/" className="text-sm link">Kembali ke laman awam</Link>
      </div>
    </div>
  );
}

function Shell() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  useEffect(() => { document.documentElement.dataset.theme = "klasik"; return () => { delete document.documentElement.dataset.theme; }; }, []);
  const items: { to: string; label: string; icon: typeof Cog; show: boolean }[] = [
    { to: "/admin", label: "Dashboard", icon: LayoutDashboard, show: true },
    { to: "/admin/permohonan", label: "Permohonan", icon: ClipboardList, show: true },
    { to: "/admin/daftar", label: "Daftar manual", icon: FilePlus2, show: has(me, "ADMIN") },
    { to: "/admin/borang", label: "Borang", icon: FileText, show: has(me, "ADMIN") },
    { to: "/admin/export", label: "Export & backup", icon: Download, show: has(me, "ADMIN", "KEWANGAN") },
    { to: "/admin/pengguna", label: "Pengguna", icon: UsersIcon, show: has(me, "SUPERADMIN") && me.roles.includes("SUPERADMIN") },
    { to: "/admin/tetapan", label: "Pegawai & tetapan", icon: Cog, show: me.roles.includes("SUPERADMIN") },
    { to: "/admin/google", label: "Sambungan Google", icon: Plug, show: me.roles.includes("SUPERADMIN") },
    { to: "/admin/audit", label: "Audit log", icon: ScrollText, show: me.roles.includes("SUPERADMIN") },
  ];
  const links = (
    <nav aria-label="Menu utama" className="space-y-1">
      {items.filter((i) => i.show).map((i) => (
        <NavLink key={i.to} to={i.to} end={i.to === "/admin"} onClick={() => setOpen(false)}
          className={({ isActive }) => `flex items-center gap-3 px-3 min-h-11 rounded-lg text-[15px] ${isActive ? "font-semibold" : "hover:bg-line/50"}`}
          style={({ isActive }) => (isActive ? { background: "color-mix(in srgb, var(--primary) 14%, transparent)", color: "var(--primary)" } : undefined)}>
          <i.icon className="size-5 shrink-0" aria-hidden /> {i.label}
        </NavLink>
      ))}
    </nav>
  );
  return (
    <div className="min-h-dvh md:flex">
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-3 h-14 border-b border-line bg-surface">
        <button aria-label="Buka menu" onClick={() => setOpen(true)} className="p-2"><Menu className="size-6" /></button>
        <img src="/logo.png" alt="MCM" className="h-8" />
        <span className="w-10" />
      </header>
      {open && <div className="md:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setOpen(false)} />}
      <aside className={`fixed md:sticky top-0 z-50 h-dvh w-64 shrink-0 bg-surface border-r border-line p-3 flex flex-col gap-4 transition-transform ${open ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
        <div className="flex items-center justify-between"><img src="/logo.png" alt="Muslim Care Malaysia" className="h-9" /><button className="md:hidden p-1" aria-label="Tutup menu" onClick={() => setOpen(false)}><X className="size-5" /></button></div>
        <div className="flex-1 overflow-y-auto">{links}</div>
        <div className="border-t border-line pt-3 text-sm">
          <div className="font-medium truncate">{me.name}</div>
          <div className="text-muted text-xs truncate">{me.email}</div>
          <div className="text-muted text-xs mt-1">{me.roles.join(", ")}</div>
          <button className="mt-2 inline-flex items-center gap-2 text-sm link" onClick={async () => { await post("/api/auth/logout").catch(() => undefined); nav("/admin/login"); location.reload(); }}><LogOut className="size-4" aria-hidden /> Log keluar</button>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-4 md:p-6 max-w-[1400px]">
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="permohonan" element={<Applications />} />
          <Route path="permohonan/:id" element={<ApplicationDetail />} />
          <Route path="daftar" element={<Register />} />
          <Route path="borang" element={<Forms />} />
          <Route path="borang/:id" element={<Builder />} />
          <Route path="export" element={<ExportPage />} />
          <Route path="pengguna" element={<UsersPage />} />
          <Route path="tetapan" element={<SettingsPage />} />
          <Route path="google" element={<GoogleConn />} />
          <Route path="audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route path="*" element={<SessionGate fallback={<Navigate to="/admin/login" replace />}><Shell /></SessionGate>} />
    </Routes>
  );
}
void BarChart3; void Skeleton;
