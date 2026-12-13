import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import { STATUS_DOT, statusLabel } from "../lib/format";

export function Button({ variant = "primary", size, loading, children, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger"; size?: "sm"; loading?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || loading} className={`btn btn-${variant} ${size === "sm" ? "btn-sm" : ""} ${className}`}>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Spinner({ label = "Memuatkan..." }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-muted py-6 justify-center">
      <Loader2 className="size-5 animate-spin" aria-hidden /> <span>{label}</span>
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Memuatkan" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-10 rounded-lg bg-line/60 animate-pulse" />)}
    </div>
  );
}

export function Alert({ kind = "info", children, className = "" }: { kind?: "info" | "ok" | "warn" | "bad"; children: ReactNode; className?: string }) {
  const Icon = kind === "ok" ? CheckCircle2 : kind === "info" ? Info : AlertTriangle;
  const col = kind === "ok" ? "var(--ok)" : kind === "warn" ? "var(--warn)" : kind === "bad" ? "var(--bad)" : "var(--secondary)";
  return (
    <div role={kind === "bad" ? "alert" : "status"} className={`flex gap-3 p-3 rounded-lg border text-sm ${className}`} style={{ borderColor: col, background: `color-mix(in srgb, ${col} 10%, transparent)` }}>
      <Icon className="size-5 shrink-0" style={{ color: col }} aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <span className="badge" style={{ ["--dot" as string]: STATUS_DOT[status] ?? "var(--muted)" }}>{statusLabel(status)}</span>;
}

export function Field({ label, error, hint, required, children, id }: { label: string; error?: string; hint?: string; required?: boolean; children: ReactNode; id?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}{required && <span className="text-bad" aria-hidden> *</span>}</label>
      {children}
      {hint && !error && <p className="hint">{hint}</p>}
      {error && <p className="err" id={id ? `${id}-err` : undefined}>{error}</p>}
    </div>
  );
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 bg-black/60 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={tid} className={`card w-full ${wide ? "max-w-3xl" : "max-w-lg"} p-5 my-4 outline-none`}>
        <div className="flex items-start justify-between gap-3 mb-3">
          <h2 id={tid} className="text-xl font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Tutup" className="p-1 rounded hover:bg-line/60"><X className="size-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---- Toast: ralat tak hilang sendiri (DBD seksyen 6) ----
interface Toast { id: number; kind: "ok" | "bad" | "info"; msg: string }
const ToastCtx = createContext<{ ok: (m: string) => void; err: (m: string) => void; info: (m: string) => void }>({ ok() {}, err() {}, info() {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const n = useRef(0);
  const dismiss = (id: number) => setItems((x) => x.filter((t) => t.id !== id));
  const add = useCallback((kind: Toast["kind"], msg: string) => {
    const id = ++n.current;
    setItems((x) => [...x, { id, kind, msg }]);
    if (kind !== "bad") setTimeout(() => dismiss(id), 5000);
  }, []);
  const api = { ok: (m: string) => add("ok", m), err: (m: string) => add("bad", m), info: (m: string) => add("info", m) };
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="fixed bottom-3 right-3 left-3 sm:left-auto z-[60] space-y-2 sm:w-96" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="card p-3 flex gap-2 items-start" role={t.kind === "bad" ? "alert" : "status"} style={{ borderColor: t.kind === "bad" ? "var(--bad)" : t.kind === "ok" ? "var(--ok)" : "var(--border)" }}>
            <span className="flex-1 text-sm">{t.msg}</span>
            <button onClick={() => dismiss(t.id)} aria-label="Tutup"><X className="size-4" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ loading: boolean; data?: T; error?: string }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fn().then((data) => alive && setState({ loading: false, data }), (e: Error) => alive && setState({ loading: false, error: e.message }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2 text-sm overflow-x-auto" aria-label="Langkah">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2 shrink-0" aria-current={i === current ? "step" : undefined}>
          <span className="grid place-items-center size-7 rounded-full text-xs font-bold border" style={i <= current ? { background: "var(--primary)", color: "var(--primary-fg)", borderColor: "var(--primary)" } : { borderColor: "var(--border)", color: "var(--muted)" }}>{i + 1}</span>
          <span className={i === current ? "font-semibold" : "text-muted"}>{s}</span>
          {i < steps.length - 1 && <span className="w-4 h-px bg-line" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="text-center text-muted py-10 space-y-3"><p>{children}</p>{action}</div>;
}
