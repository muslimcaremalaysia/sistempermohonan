import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { get } from "../lib/api";

declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void; remove: (id?: string) => void } }
}

let scriptP: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptP ??= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true; s.onload = () => res(); s.onerror = () => { scriptP = null; rej(new Error("Turnstile gagal dimuatkan")); };
    document.head.appendChild(s);
  });
  return scriptP;
}

export interface TurnstileHandle { reset(): void }

/** Widget Cloudflare Turnstile. Token dihantar ke induk melalui onToken (kosong bila tamat/ralat). */
export const Turnstile = forwardRef<TurnstileHandle, { onToken: (t: string) => void }>(function Turnstile({ onToken }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<string | undefined>(undefined);
  useImperativeHandle(ref, () => ({ reset: () => { onToken(""); if (window.turnstile) window.turnstile.reset(id.current); } }));
  useEffect(() => {
    let dead = false;
    (async () => {
      const cfg = await get<{ turnstileSiteKey: string }>("/api/config");
      if (!cfg.turnstileSiteKey) return;
      await loadScript();
      if (dead || !box.current || !window.turnstile) return;
      id.current = window.turnstile.render(box.current, {
        sitekey: cfg.turnstileSiteKey, language: "ms", theme: "auto",
        callback: (t: string) => onToken(t), "expired-callback": () => onToken(""), "error-callback": () => onToken(""),
      });
    })().catch(() => undefined);
    return () => { dead = true; if (id.current && window.turnstile) window.turnstile.remove(id.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={box} className="min-h-[65px]" />;
});
