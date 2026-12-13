import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import SignaturePadLib from "signature_pad";

export interface SigHandle { isEmpty(): boolean; clear(): void; toDataURL(): string }

/** Ruang tandatangan penuh lebar, kanvas putih supaya jelas pada kedua-dua theme. */
export const SignaturePad = forwardRef<SigHandle, { label?: string; onChange?: (empty: boolean) => void }>(function SignaturePad({ label = "Tandatangan", onChange }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<SignaturePadLib | null>(null);
  useEffect(() => {
    const c = canvas.current!;
    const p = new SignaturePadLib(c, { penColor: "#111827", backgroundColor: "#ffffff" });
    pad.current = p;
    const resize = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const data = p.isEmpty() ? null : p.toData();
      c.width = c.offsetWidth * ratio;
      c.height = c.offsetHeight * ratio;
      c.getContext("2d")!.scale(ratio, ratio);
      p.clear();
      if (data) p.fromData(data);
    };
    resize();
    window.addEventListener("resize", resize);
    p.addEventListener("endStroke", () => onChange?.(p.isEmpty()));
    return () => { window.removeEventListener("resize", resize); p.off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useImperativeHandle(ref, () => ({
    isEmpty: () => pad.current?.isEmpty() ?? true,
    clear: () => { pad.current?.clear(); onChange?.(true); },
    toDataURL: () => pad.current?.toDataURL("image/png") ?? "",
  }));
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="label !mb-0">{label}</span>
        <button type="button" className="text-sm link" onClick={() => { pad.current?.clear(); onChange?.(true); }}>Padam</button>
      </div>
      <canvas ref={canvas} aria-label={`${label}: lukis dengan jari atau tetikus`} className="w-full h-44 rounded-lg border-2 border-dashed border-field bg-white touch-none" />
      <p className="hint">Lukis tandatangan anda dalam kotak di atas menggunakan jari atau tetikus.</p>
    </div>
  );
});
