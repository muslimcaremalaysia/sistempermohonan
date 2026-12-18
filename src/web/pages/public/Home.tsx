import { ArrowRight, CalendarClock, MailCheck, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { Alert, Empty, Skeleton, useAsync } from "../../components/ui";
import { get } from "../../lib/api";
import { fmtDate } from "../../lib/format";

interface PubForm { slug: string; code: string; name: string; theme: string; tajuk: string; subtajuk: string; closeAt: string | null }

export default function Home() {
  const { data, error, loading } = useAsync(() => get<{ forms: PubForm[] }>("/api/public/forms"), []);
  return (
    <div className="space-y-8">
      <section className="rounded-2xl px-5 py-7 sm:px-8 sm:py-10 text-white" style={{ background: "linear-gradient(135deg, #065f46, #047857 55%, #0f766e)" }}>
        <h1 className="text-2xl sm:text-3xl font-semibold">Permohonan Bantuan</h1>
        <p className="mt-2 max-w-2xl text-white/90">Pilih program bantuan yang ingin dimohon. Anda akan diminta mengesahkan e-mel dengan kod 6 digit sebelum mengisi borang.</p>
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/90">
          <span className="inline-flex items-center gap-2"><MailCheck className="size-4" aria-hidden /> Sahkan e-mel</span>
          <span className="inline-flex items-center gap-2"><CalendarClock className="size-4" aria-hidden /> Isi dan muat naik dokumen</span>
          <Link to="/semak" className="inline-flex items-center gap-2 underline underline-offset-4"><Search className="size-4" aria-hidden /> Semak status permohonan</Link>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Program dibuka</h2>
        {loading && <Skeleton rows={3} />}
        {error && <Alert kind="bad">Maaf, senarai borang tidak dapat dimuatkan. Sila cuba sebentar lagi.</Alert>}
        {data && data.forms.length === 0 && <Empty>Permohonan ditutup buat masa ini. Sila semak semula kemudian.</Empty>}
        {data && data.forms.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2">
            {data.forms.map((f) => (
              <li key={f.slug}>
                <Link to={`/b/${f.slug}`} className="card p-5 flex flex-col h-full text-text hover:shadow-lg hover:-translate-y-0.5 transition group border-l-4" style={{ borderLeftColor: "var(--primary)" }}>
                  <span className="text-xs font-semibold tracking-wide text-primary">BORANG {f.code}</span>
                  <h3 className="text-lg font-semibold mt-1 leading-snug">{f.tajuk || f.name}</h3>
                  {f.subtajuk && <p className="text-sm text-muted mt-1">{f.subtajuk}</p>}
                  <div className="mt-auto pt-4 flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">{f.closeAt ? `Tutup ${fmtDate(f.closeAt)}` : ""}</span>
                    <span className="btn btn-primary btn-sm">Mohon <ArrowRight className="size-4 group-hover:translate-x-0.5 transition" aria-hidden /></span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
