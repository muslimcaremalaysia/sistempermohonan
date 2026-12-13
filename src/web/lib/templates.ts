import { fmtDate, rm } from "./format";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const BIL_PINDAAN_SURAT = "2 (Ogos 2026)";

export function hijri(d: Date): string {
  try { return new Intl.DateTimeFormat("ms-MY-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" }).format(d); }
  catch { return ""; }
}

export interface LetterData {
  ref: string; lulus: boolean; formOfAid: string | null; cashSen: number | null; items: { name: string; qty: number; unit_sen: number }[]; purpose: string; supplierName: string | null;
  penerimaNama: string; penerimaJawatan: string; penerimaAlamat: string; pegawaiNama: string; pegawaiJawatan: string; sig: string;
  telPejabat: string; telAdmin: string; emelRasmi: string; reportDays: number; reportRequired: boolean; now?: Date;
}

/** Surat maklum balas (diport daripada suratHtml lama; dua muka surat A4). */
export function letterHtml(o: LetterData): string {
  const now = o.now ?? new Date();
  const tick = (c: boolean) => `<span style="display:inline-block;width:14px;height:14px;border:1px solid #000;margin-right:6px;text-align:center;line-height:14px;font-size:12px;vertical-align:middle">${c ? "✓" : ""}</span>`;
  const bentuk = o.formOfAid;
  const wang = o.lulus && (bentuk === "WANG" || bentuk === "WANG_BARANGAN");
  const pb = o.lulus && bentuk === "BAYARAN_PEMBEKAL";
  const brg = o.lulus && (bentuk === "BARANGAN" || bentuk === "WANG_BARANGAN");
  const ul = (t: string, w: number) => `<span style="display:inline-block;min-width:${w}px;border-bottom:1px solid #000;text-align:center;padding:0 6px;font-weight:bold">${esc(t)}</span>`;
  const header = (small: boolean) => `<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:${small ? 16 : 24}px">
    <img src="/logo.png" style="height:${small ? 44 : 64}px">
    <div style="text-align:right"><div style="font-weight:bold;font-size:${small ? 11 : 13}px">MAKLUM BALAS PERMOHONAN SUMBANGAN</div><div style="font-size:${small ? 10 : 12}px">MUSLIM CARE MALAYSIA SOCIETY</div><div style="font-size:10px">Bil. Pindaan : ${BIL_PINDAAN_SURAT}</div>
    ${small ? "" : `<table style="margin-left:auto;margin-top:12px;font-size:12px;text-align:left"><tr><td style="padding-right:12px">Rujukan Kami</td><td>: <b>${esc(o.ref)}</b></td></tr><tr><td>Tarikh</td><td>: ${fmtDate(now.toISOString())}</td></tr><tr><td>Bersamaan</td><td>: ${esc(hijri(now))}</td></tr></table>`}</div></div>`;
  const P = (n: string, t: string) => `<p style="text-align:justify;margin-top:10px">${n}&nbsp;&nbsp;&nbsp;${t}</p>`;
  return `<div style="width:190mm;font-family:Arial,sans-serif;font-size:12.5px;line-height:1.45;color:#000">
    ${header(false)}
    <table style="font-size:12px;margin-bottom:14px"><tr><td style="width:70px">Nama</td><td>: <b>${esc(o.penerimaNama)}</b></td></tr><tr><td>Jawatan</td><td>: ${esc(o.penerimaJawatan || "-")}</td></tr><tr><td style="vertical-align:top">Alamat</td><td>: ${esc(o.penerimaAlamat || "-")}</td></tr></table>
    <p>Tuan/puan,</p>
    <p style="font-weight:bold;margin:10px 0">MAKLUM BALAS PENERIMAAN/PENOLAKAN PERMOHONAN TAJAAN DAN SUMBANGAN DARIPADA MUSLIM CARE MALAYSIA</p>
    <p style="text-align:justify">Adalah dimaklumkan bahawa <i>Muslim Care Malaysia (MCM)</i> dengan ini memaklumkan bahawa permohonan pihak tuan/puan;</p>
    <div style="margin:8px 0 8px 20px"><div>${tick(o.lulus)}<b>DILULUSKAN</b></div><div>${tick(!o.lulus)}<b>TIDAK DILULUSKAN</b></div></div>
    <p>Untuk memberikan sumbangan/tajaan dalam bentuk;</p>
    <div style="margin:8px 0 8px 20px;line-height:2">
      <div>${tick(wang)}<b>WANG</b> berjumlah ${ul(wang ? rm(o.cashSen) : "", 220)}</div>
      <div>${tick(pb)}<b>BAYARAN TERUS KEPADA PEMBEKAL</b> berjumlah ${ul(pb ? rm(o.cashSen) + (o.supplierName ? ` (${o.supplierName})` : "") : "", 220)}</div>
      <div>${tick(brg)}<b>BARANGAN</b> ${ul(brg ? o.items.map((b) => b.name).join(", ") : "", 200)} dengan kuantiti sebanyak ${ul(brg ? o.items.map((b) => String(b.qty)).join(", ") : "", 110)}</div>
    </div>
    <p style="text-align:justify">kepada pihak tuan/puan untuk tujuan ${ul(o.lulus ? o.purpose : "", 420)}</p>
    ${P("2.", "Sumbangan ini akan disalurkan ke dalam akaun peribadi/pertubuhan/pembekal setelah MCM menerima pengesahan penerimaan sumbangan daripada pihak tuan/puan melalui pautan dalam e-mel yang dihantar bersama surat ini.")}
    ${P("3.", "(Jika berkenaan) Pihak <i>MCM</i> berharap pihak tuan/puan mematuhi <i>standard operation procedure</i> (SOP) yang telah ditetapkan oleh pihak berkuasa tempatan serta memastikan setiap panitia dan peserta sentiasa menjaga nama baik <i>MCM</i>.")}
    ${P("4.", `(Jika berkenaan) Pihak tuan/puan mestilah mengemukakan laporan berhubung aktiviti yang dijalankan dalam tempoh <b>${o.reportDays} hari</b> selepas tamat program menggunakan <b>BORANG 13: LAPORAN PENAJAAN PROGRAM</b> yang disediakan.`)}
    <div class="html2pdf__page-break" style="page-break-after:always"></div>
    <div style="padding-top:36px">${header(true)}</div>
    <p style="text-align:justify">Adalah dimaklumkan bahawa semua penerbitan, pengiklanan, bahan promosi atau pengumuman awam yang melibatkan nama atau logo <i>MCM</i> berkaitan dengan sumbangan ini mestilah mendapat kelulusan daripada pihak <i>MCM</i> terlebih dahulu sebelum diterbitkan.</p>
    ${P("5.", "Pihak pemohon diminta untuk <b><i>like, share</i></b> dan <b><i>follow</i></b> media sosial <i>Muslim Care Malaysia Society</i> serta melampirkan gambar tangkapan skrin <i>(screenshot)</i> dalam <b>BORANG 13: LAPORAN PENAJAAN PROGRAM</b>.")}
    ${P("6.", "Pihak pemohon mestilah menjadi rakan strategik <i>Muslim Care Malaysia</i> dan menyalurkan sebahagian kutipan sumbangan Bantuan Kemanusiaan bagi negara-negara yang menjadi lokasi penerima bantuan <i>MCM</i> seperti Palestin, Syria, dan Yaman.")}
    ${P("7.", "Pihak Institusi Pengajian Tinggi (IPT) yang mendapat tajaan atau bantuan daripada <i>Muslim Care Malaysia</i> hendaklah bersetuju untuk menjalinkan kerjasama serta memberi keutamaan kepada <i>MCM</i> dalam melaksanakan program berkaitan Palestin dan Syria.")}
    ${P("8.", `Sekiranya pihak tuan/puan memerlukan maklumat lanjut, sila hubungi Pejabat <i>Muslim Care Malaysia</i> di talian ${esc(o.telPejabat)} atau melalui Bahagian Pentadbiran (admin) di talian ${esc(o.telAdmin)} serta e-mel ke ${esc(o.emelRasmi)}.`)}
    <p style="text-align:justify;margin-top:14px">Kami berharap semoga usaha murni pihak tuan/puan dalam merealisasikan program ini serta mendapat kejayaan dan dinilai sebagai ibadah oleh Allah <i>Subhanahu Wataala</i>.</p>
    <p style="text-align:center;font-weight:bold;margin:18px 0">‘Bantuan Kemanusiaan Merentasi Sempadan’</p>
    <p>Terima kasih.</p><p>Yang Benar,</p>
    <div style="height:80px;width:220px;display:flex;align-items:flex-end">${o.sig ? `<img src="${esc(o.sig)}" style="max-height:80px;max-width:220px">` : ""}</div>
    <div style="border-top:1px solid #000;width:240px;padding-top:4px"><b>${esc(o.pegawaiNama)}</b><br>${esc(o.pegawaiJawatan)}<br>MUSLIM CARE MALAYSIA</div>
  </div>`;
}

export interface KewData {
  kod: string; ref: string; penerima: string; idPenerima: string; prog: string; ringkasan: string; manfaat: string; jumlahSen: number;
  akaun: string; bank: string; namaAkaun: string; sahNama: string; sahTarikh: string; lulusNama: string; lulusTarikh: string; sigSah: string; sigLulus: string;
}

/** MCM-KEW-04 Permohonan Peruntukan Dana (diport daripada kewHtml lama). */
export function kewHtml(o: KewData): string {
  const sig = (s: string) => `<td style="height:90px;text-align:center;border:1px solid #000">${s ? `<img src="${esc(s)}" style="max-height:80px;max-width:90%">` : ""}</td>`;
  const cell = "border:1px solid #000;padding:6px 8px";
  const kl = `${cell};background:#e5e7eb;font-weight:bold`;
  return `<div style="width:190mm;font-family:Arial,sans-serif;font-size:12.5px;color:#000">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:18px">
      <img src="/logo.png" style="height:56px"><div style="font-weight:bold;font-size:17px">PERMOHONAN PERUNTUKAN DANA</div><div style="font-weight:bold;font-style:italic">${esc(o.kod)}</div></div>
    <table style="width:100%;border-collapse:collapse">
      <tr><td style="${kl}" colspan="2">Nama Pemohon / Agensi *</td><td style="${cell}"><b>${esc(o.penerima)}</b></td></tr>
      <tr><td style="${kl}" colspan="2">No Kad Pengenalan / No. Pendaftaran Agensi *</td><td style="${cell}">${esc(o.idPenerima || "-")}</td></tr>
      <tr><td style="${kl}" colspan="2">Nama Program / Projek *</td><td style="${cell}"><b>${esc(o.prog)}</b></td></tr>
      <tr><td style="${cell};text-align:center;font-weight:bold;width:5%">1</td><td style="${kl};width:35%">Ringkasan Program / Projek *</td><td style="${cell};height:60px;vertical-align:top">${esc(o.ringkasan)}<br><span style="font-size:11px">Rujukan: ${esc(o.ref)}</span></td></tr>
      <tr><td style="${cell};text-align:center;font-weight:bold">2</td><td style="${kl}">Anggaran Penerima Manfaat *</td><td style="${cell}">${esc(o.manfaat)}</td></tr>
      <tr><td style="${cell};text-align:center;font-weight:bold">3</td><td style="${kl}">Jumlah Permohonan Peruntukan Dana *</td><td style="${cell}"><b>${rm(o.jumlahSen)}</b></td></tr>
      <tr><td rowspan="3" style="${cell};text-align:center;font-weight:bold">4</td><td style="${kl}">Maklumat Akaun Bank * — No. Akaun</td><td style="${cell}"><b>${esc(o.akaun)}</b></td></tr>
      <tr><td style="${kl}">Nama Bank</td><td style="${cell}">${esc(o.bank)}</td></tr>
      <tr><td style="${kl}">Penama</td><td style="${cell}">${esc(o.namaAkaun)}</td></tr>
    </table>
    <p style="font-size:10px;font-style:italic;margin:6px 0 16px">Nota : Maklumat pemohon diambil daripada pangkalan data sistem MCM (pengesahan penerimaan pemohon disimpan dalam folder rujukan).</p>
    <hr style="border-top:1px dashed #000;margin-bottom:10px">
    <p style="font-size:11px;font-style:italic">Untuk kegunaan pejabat Muslim Care Malaysia Society</p>
    <p style="margin:10px 0 14px">Permohonan peruntukan berjumlah RM : <span style="display:inline-block;border:1px solid #000;padding:2px 24px;font-weight:bold">${(o.jumlahSen / 100).toFixed(2)}</span> adalah diluluskan.</p>
    <table style="width:100%;border-collapse:collapse"><tr style="background:#d1d5db"><td style="${cell};text-align:center;font-weight:bold;width:50%">DISAHKAN OLEH,</td><td style="${cell};text-align:center;font-weight:bold">DILULUSKAN OLEH,</td></tr>
      <tr>${sig(o.sigSah)}${sig(o.sigLulus)}</tr>
      <tr><td style="${cell}"><b>Nama :</b> ${esc(o.sahNama)}</td><td style="${cell}"><b>Nama :</b> ${esc(o.lulusNama)}</td></tr>
      <tr><td style="${cell}"><b>Tarikh :</b> ${fmtDate(o.sahTarikh)}</td><td style="${cell}"><b>Tarikh :</b> ${fmtDate(o.lulusTarikh)}</td></tr></table>
  </div>`;
}

export interface ConfirmPdfData { ref: string; form: string; agreed: boolean; name: string; position: string; orgRegNo: string; summary: string[]; bankName: string; accountName: string; accountNo: string; address: string; reason: string; sig: string; tarikh: string }

/** Surat pengesahan & penerimaan sumbangan (dijana di pelayar pemohon dan dimuat naik). */
export function confirmHtml(o: ConfirmPdfData): string {
  const row = (l: string, v: string) => (v ? `<tr><td style="border:1px solid #999;padding:5px 8px;width:36%;font-weight:bold">${esc(l)}</td><td style="border:1px solid #999;padding:5px 8px">${esc(v)}</td></tr>` : "");
  return `<div style="width:190mm;font-family:Arial,sans-serif;font-size:12.5px;color:#000;line-height:1.4">
    <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:14px"><img src="/logo.png" style="height:56px"><div style="font-weight:bold;font-size:15px;margin-top:6px">SURAT PENGESAHAN DAN PENERIMAAN SUMBANGAN</div><div style="font-size:11px">No. Rujukan: <b>${esc(o.ref)}</b> · ${esc(o.form)} · Tarikh: ${fmtDate(o.tarikh)}</div></div>
    <p style="margin-bottom:8px"><b>Keputusan pemohon: ${o.agreed ? "SETUJU MENERIMA" : "TIDAK SETUJU"}</b></p>
    <table style="width:100%;border-collapse:collapse">${row("Nama", o.name)}${row("Jawatan", o.position)}${row("No. Pendaftaran", o.orgRegNo)}${o.summary.map((s, i) => row(i === 0 ? "Sumbangan" : "", s)).join("")}
      ${o.agreed ? row("Nama Bank", o.bankName) + row("Nama Pemegang Akaun", o.accountName) + row("No. Akaun", o.accountNo) + row("Alamat Penghantaran", o.address) : row("Sebab", o.reason)}</table>
    ${o.agreed ? `<p style="margin-top:14px;text-align:justify">Saya mengesahkan bahawa maklumat di atas adalah benar dan bersetuju menerima sumbangan yang diluluskan oleh Muslim Care Malaysia Society mengikut syarat-syarat dalam surat maklum balas.</p><div style="height:80px;margin-top:10px"><img src="${esc(o.sig)}" style="max-height:78px"></div><div style="border-top:1px solid #000;width:240px;padding-top:4px"><b>${esc(o.name)}</b></div>` : ""}
  </div>`;
}
