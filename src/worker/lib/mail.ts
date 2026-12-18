import type { Env } from "../env";
import { decJson, encJson } from "./crypto";
import { all, getSetting, run, type DB } from "./db";
import type { GoogleApi, MailAttachment } from "./google";
import { isoNow, uuid } from "./util";

export interface Mail { subject: string; text: string; html: string }
export interface AttachRef { name: string; mime: string; driveFileId: string }
interface Payload { subject: string; text: string; html: string; attachments?: AttachRef[] }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function wrap(title: string, paras: string[], footer = "Muslim Care Malaysia Society (MCM)"): { text: string; html: string } {
  const text = `${title}\n\n${paras.join("\n\n")}\n\n${footer}\nE-mel ini dijana oleh sistem. Jangan balas terus.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;max-width:560px"><h2 style="color:#047857;margin:0 0 12px">${esc(title)}</h2>${paras
    .map((p) => `<p style="margin:0 0 12px;line-height:1.5">${esc(p).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`)
    .join("")}<hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0"><p style="font-size:12px;color:#6b7280">${esc(footer)}<br>E-mel ini dijana oleh sistem. Jangan balas terus.</p></div>`;
  return { text, html };
}

export const T = {
  otp(code: string, purpose: "MOHON" | "SEMAK"): Mail {
    const w = wrap("Kod pengesahan anda", [
      `Kod pengesahan untuk ${purpose === "MOHON" ? "menghantar permohonan" : "menyemak status permohonan"}: ${code}`,
      "Kod ini sah selama 10 minit. Jangan kongsikan kod ini dengan sesiapa. Jika anda tidak memintanya, abaikan e-mel ini.",
    ]);
    return { subject: `Kod pengesahan MCM: ${code}`, ...w };
  },
  received(ref: string, form: string, name: string): Mail {
    const w = wrap("Permohonan diterima", [`Salam ${name},`, `Permohonan anda untuk ${form} telah diterima.`, `No. rujukan: ${ref}`, "Simpan nombor ini untuk menyemak status permohonan di laman web kami."]);
    return { subject: `Permohonan diterima: ${ref}`, ...w };
  },
  adminNew(ref: string, form: string, name: string): Mail {
    const w = wrap("Permohonan baharu", [`No. rujukan: ${ref}`, `Borang: ${form}`, `Pemohon: ${name}`]);
    return { subject: `[MCM] Permohonan baharu ${ref}`, ...w };
  },
  docsNeeded(ref: string, name: string, note: string): Mail {
    const w = wrap("Dokumen tambahan diperlukan", [`Salam ${name},`, `Permohonan ${ref} memerlukan maklumat atau dokumen tambahan:`, note, "Sila balas e-mel pejabat MCM dengan dokumen berkenaan."]);
    return { subject: `Dokumen diperlukan: ${ref}`, ...w };
  },
  letter(ref: string, name: string, lulus: boolean, link: string | null, days: number): Mail {
    const paras = [`Salam ${name},`, `Sila rujuk surat maklum balas permohonan ${ref} yang dilampirkan.`];
    if (lulus && link) paras.push(`Untuk meneruskan, sila sahkan penerimaan sumbangan melalui pautan ini (sah ${days} hari, boleh digunakan sekali sahaja):\n${link}`, "Laporan penajaan (Borang 13) dilampirkan jika berkenaan.");
    const w = wrap("Maklum balas permohonan", paras);
    return { subject: `Maklum balas permohonan ${ref}`, ...w };
  },
  confirmReceived(ref: string, name: string, agreed: boolean): Mail {
    const w = wrap("Pengesahan penerimaan diterima", [`No. rujukan: ${ref}`, `Pemohon: ${name}`, `Keputusan pemohon: ${agreed ? "SETUJU" : "TIDAK SETUJU"}`]);
    return { subject: `[MCM] Pengesahan penerimaan ${ref}`, ...w };
  },
  kewApproved(ref: string): Mail {
    const w = wrap("MCM-KEW-04 diluluskan", [`No. rujukan: ${ref}`, "Sila teruskan proses bayaran atau serahan."]);
    return { subject: `[MCM] KEW-04 diluluskan ${ref}`, ...w };
  },
  disbursed(ref: string, name: string, mode: "BAYARAN" | "SERAHAN", report?: { link: string; due: string }): Mail {
    const paras = [`Salam ${name},`, mode === "BAYARAN" ? `Bantuan untuk permohonan ${ref} telah dibayar.` : `Bantuan untuk permohonan ${ref} telah diserahkan.`];
    if (report) paras.push(
      `Permohonan ini memerlukan laporan penajaan (Borang 13). Sila hantar laporan sebelum ${report.due} melalui pautan di bawah. Anda boleh muat turun Borang 13 di halaman yang sama, kemudian muat naik borang yang telah diisi berserta gambar atau resit berkaitan.`,
      report.link,
      "Pautan ini khusus untuk permohonan anda. Jangan kongsikan dengan orang lain.",
    );
    else paras.push("Terima kasih.");
    const w = wrap("Bantuan disalurkan", paras);
    return { subject: `Bantuan disalurkan: ${ref}`, ...w };
  },
  confirmReminder(ref: string, name: string, link: string): Mail {
    const w = wrap("Peringatan: pengesahan penerimaan", [`Salam ${name},`, `Kami belum menerima pengesahan anda bagi permohonan ${ref}. Sila sahkan melalui pautan baharu ini:\n${link}`]);
    return { subject: `Peringatan pengesahan ${ref}`, ...w };
  },
  confirmReminderAdmin(ref: string, name: string): Mail {
    const w = wrap("Pengesahan belum diterima", [`No. rujukan: ${ref}`, `Pemohon: ${name}`, "Tiada pengesahan selepas 3 hari. Peringatan telah dihantar kepada pemohon."]);
    return { subject: `[MCM] Belum disahkan ${ref}`, ...w };
  },
  reportReminder(ref: string, name: string, due: string, link: string): Mail {
    const w = wrap("Peringatan laporan penajaan", [`Salam ${name},`, `Laporan penajaan (Borang 13) bagi ${ref} perlu dikemukakan sebelum ${due}. Sila hantar melalui pautan ini:`, link, "Pautan dalam e-mel sebelum ini tidak lagi sah. Abaikan e-mel ini jika anda telah menghantar laporan."]);
    return { subject: `Peringatan laporan ${ref}`, ...w };
  },
  reportLink(ref: string, name: string, due: string, link: string): Mail {
    const w = wrap("Pautan laporan penajaan", [`Salam ${name},`, `Berikut pautan baharu untuk menghantar laporan penajaan (Borang 13) bagi ${ref}. Tarikh akhir: ${due}.`, link, "Pautan dalam e-mel sebelum ini tidak lagi sah."]);
    return { subject: `Pautan laporan ${ref}`, ...w };
  },
  reportAck(ref: string, name: string, files: number): Mail {
    const w = wrap("Laporan penajaan diterima", [`Salam ${name},`, `Laporan bagi permohonan ${ref} (${files} fail) telah kami terima. Pihak MCM akan menyemak laporan ini dan menghubungi anda jika maklumat tambahan diperlukan.`, "Terima kasih."]);
    return { subject: `Laporan diterima: ${ref}`, ...w };
  },
  reportSubmittedAdmin(ref: string, name: string, files: number): Mail {
    const w = wrap("Laporan penajaan dihantar pemohon", [`No. rujukan: ${ref}`, `Pemohon: ${name}`, `Fail dimuat naik: ${files}`, "Sila semak laporan dalam sistem dan tekan \"Laporan diterima\" jika lengkap."]);
    return { subject: `[MCM] Laporan dihantar ${ref}`, ...w };
  },
  backupReminder(): Mail {
    const w = wrap("Peringatan backup bulanan", ["Sila muat turun backup sistem di Export & Backup dan simpan di tempat berasingan daripada akaun sistem.", "Pastikan salinan DATA_KEY juga disimpan di tempat selamat."]);
    return { subject: "[MCM] Peringatan backup bulanan", ...w };
  },
  driveWarning(pct: number): Mail {
    const w = wrap("Storan Drive hampir penuh", [`Penggunaan storan akaun Google MCM: ${pct}%.`, "Sila padam fail tidak perlu atau tambah storan."]);
    return { subject: `[MCM] Storan Drive ${pct}%`, ...w };
  },
  test(extra: string): Mail {
    const w = wrap("E-mel ujian sistem", ["Jika anda menerima e-mel ini, sambungan Gmail berfungsi.", extra]);
    return { subject: "[MCM] E-mel ujian", ...w };
  },
};

export function splitEmails(s: string): string[] {
  return s.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x));
}
export async function adminRecipients(db: DB): Promise<string[]> { return splitEmails(await getSetting(db, "email_notifikasi_admin")); }
export async function financeRecipients(db: DB): Promise<string[]> { return splitEmails(await getSetting(db, "email_kewangan")); }

/** Hantar terus tanpa giliran (OTP: kod tidak disimpan dalam outbox). */
export async function sendDirect(env: Env, g: GoogleApi, to: string, m: Mail): Promise<boolean> {
  try {
    await g.sendMail(env, { to: [to], subject: m.subject, text: m.text, html: m.html });
    return true;
  } catch {
    return false;
  }
}

async function deliver(env: Env, g: GoogleApi, to: string, p: Payload): Promise<void> {
  const attachments: MailAttachment[] = [];
  for (const a of p.attachments ?? []) {
    const f = await g.downloadFile(env, a.driveFileId);
    attachments.push({ name: a.name, mime: a.mime, bytes: f.bytes });
  }
  await g.sendMail(env, { to: [to], subject: p.subject, text: p.text, html: p.html, attachments });
}

/** Masuk giliran, cuba hantar sekarang; jika gagal biarkan cron cuba semula (TRD seksyen 5). */
export async function enqueue(env: Env, g: GoogleApi, kind: string, to: string[], m: Mail, attachments: AttachRef[] = []): Promise<void> {
  for (const rcpt of to) {
    const id = uuid();
    const payload: Payload = { subject: m.subject, text: m.text, html: m.html, attachments };
    await run(env.DB, "INSERT INTO email_outbox (id, kind, recipient, payload_enc, status, attempts, created_at) VALUES (?, ?, ?, ?, 'PENDING', 0, ?)", id, kind, rcpt, await encJson(env, payload), isoNow());
    await attempt(env, g, id, rcpt, payload);
  }
}

async function attempt(env: Env, g: GoogleApi, id: string, to: string, p: Payload): Promise<boolean> {
  try {
    await deliver(env, g, to, p);
    await run(env.DB, "UPDATE email_outbox SET status = 'SENT', attempts = attempts + 1, sent_at = ?, last_error = NULL WHERE id = ?", isoNow(), id);
    return true;
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "ralat").slice(0, 200);
    await run(env.DB, "UPDATE email_outbox SET status = 'FAILED', attempts = attempts + 1, last_error = ? WHERE id = ?", msg, id);
    return false;
  }
}

/** Cron: cuba semula e-mel gagal (maksimum 5 percubaan). */
export async function retryOutbox(env: Env, g: GoogleApi): Promise<{ tried: number; sent: number }> {
  const rows = await all<{ id: string; recipient: string; payload_enc: string }>(
    env.DB, "SELECT id, recipient, payload_enc FROM email_outbox WHERE status IN ('PENDING','FAILED') AND attempts < 5 ORDER BY created_at LIMIT 20",
  );
  let sent = 0;
  for (const r of rows) {
    const p = await decJson<Payload>(env, r.payload_enc);
    if (p && (await attempt(env, g, r.id, r.recipient, p))) sent++;
  }
  return { tried: rows.length, sent };
}
