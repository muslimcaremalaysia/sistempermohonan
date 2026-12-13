import { isVisible } from "../../shared/forms";
import type { Answers, FormSchema } from "../../shared/types";
import { fmtDate } from "./format";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface PdfMeta { ref: string; code: string; signature: string; docs: { label: string; name: string }[]; tarikh: string; namaPenandatangan: string }

function cell(f: { t: string; kolum?: { k: string; l: string }[] }, v: unknown): string {
  if (Array.isArray(v)) {
    if (f.t === "jadual") return (v as Record<string, string>[]).map((r, i) => `${i + 1}. ` + (f.kolum ?? []).map((c) => `${c.l}: ${r[c.k] ?? ""}`).join("; ")).join("\n");
    return (v as string[]).join(", ");
  }
  return String(v ?? "");
}

/** Templat borang A4 (diport daripada borang lama): tajuk, seksyen, lampiran, pengakuan dan tandatangan. */
export function buildPdfHtml(schema: FormSchema, answers: Answers, m: PdfMeta): string {
  const row = (l: string, v: string) => `<tr><td style="width:36%;font-weight:bold;vertical-align:top">${esc(l)}</td><td>${esc(v).replace(/\n/g, "<br>")}</td></tr>`;
  let body = "";
  if (schema.skim) body += `<div class="sec">Jenis Bantuan</div><table>${row(schema.skim.l, String(answers[schema.skim.k] ?? "-"))}</table>`;
  for (const s of schema.seksyen) {
    const rows = s.medan
      .filter((f) => f.t !== "nota" && isVisible(f, answers))
      .map((f) => { const v = cell(f, answers[f.k]); return v ? row(f.l, v) : ""; })
      .join("");
    if (rows) body += `<div class="sec">${esc(s.tajuk)}</div><table>${rows}</table>`;
  }
  return `<div style="width:190mm;font-family:Arial,sans-serif;font-size:11px;color:#000;line-height:1.35">
  <style>.sec{background:#e5e7eb;font-weight:bold;padding:4px 6px;margin:10px 0 0;text-transform:uppercase;font-size:11px}table{width:100%;border-collapse:collapse}td{border:1px solid #999;padding:4px 6px}</style>
  <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:12px">
    <img src="/logo.png" style="height:60px"><div style="font-weight:bold;font-size:15px;text-transform:uppercase;margin-top:6px">${esc(schema.tajuk)}</div>
    <div style="font-size:11px">MUSLIM CARE MALAYSIA SOCIETY · Kod Borang ${esc(m.code)}</div>
    <div style="font-size:11px;margin-top:4px">No. Rujukan: <b>${esc(m.ref)}</b> · Tarikh: ${esc(fmtDate(m.tarikh))}</div>
  </div>
  ${body}
  <div class="sec">Lampiran Dokumen</div>
  <table>${m.docs.length ? m.docs.map((d, i) => `<tr><td style="width:24px">${i + 1}</td><td>${esc(d.label)} — ${esc(d.name)}</td></tr>`).join("") : "<tr><td>Tiada lampiran</td></tr>"}</table>
  <div class="sec">Pengakuan &amp; Persetujuan</div>
  <ol style="font-size:10px;padding-left:16px;margin:6px 0 10px">${schema.deklarasi.map((x) => `<li style="margin-bottom:3px;text-align:justify">${esc(x)}</li>`).join("")}</ol>
  <table><tr><td style="width:50%"><div style="height:70px"><img src="${esc(m.signature)}" style="max-height:68px;max-width:220px"></div><b>Tandatangan Pemohon</b><br>Nama: ${esc(m.namaPenandatangan)}<br>Tarikh: ${esc(fmtDate(m.tarikh))}</td></tr></table>
  <div style="text-align:center;font-size:9px;color:#555;margin-top:10px;border-top:1px dashed #999;padding-top:6px">Borang janaan komputer melalui Sistem Permohonan Bantuan Muslim Care Malaysia.</div></div>`;
}

/** html2pdf dimuat apabila perlu sahaja (saiz bundle). */
export async function htmlToPdfBlob(html: string): Promise<Blob> {
  const mod = (await import("html2pdf.js")) as unknown as { default: () => any };
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;background:#fff";
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    const img = host.querySelector("img");
    if (img && !img.complete) await new Promise((r) => { img.onload = img.onerror = () => r(null); });
    return await mod.default().set({ margin: 10, image: { type: "jpeg", quality: 0.92 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: "mm", format: "a4", orientation: "portrait" } }).from(host.firstElementChild).outputPdf("blob");
  } finally {
    host.remove();
  }
}
