import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Empty, Skeleton, useAsync, Alert } from "../../components/ui";
import { get } from "../../lib/api";

interface PubForm { slug: string; code: string; name: string; theme: string; tajuk: string; subtajuk: string; closeAt: string | null }

export default function Home() {
  const { data, error, loading } = useAsync(() => get<{ forms: PubForm[] }>("/api/public/forms"), []);
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-semibold">Permohonan Bantuan</h1>
      <p className="text-muted mt-2 max-w-2xl">Pilih program bantuan yang ingin dimohon. Anda akan diminta mengesahkan emel sebelum menghantar permohonan.</p>
      <div className="mt-6">
        {loading && <Skeleton rows={3} />}
        {error && <Alert kind="bad">Maaf, senarai borang tidak dapat dimuatkan. Sila cuba sebentar lagi.</Alert>}
        {data && data.forms.length === 0 && <Empty>Permohonan ditutup buat masa ini. Sila semak semula kemudian.</Empty>}
        {data && data.forms.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2">
            {data.forms.map((f) => (
              <li key={f.slug}>
                <Link to={`/borang/${f.slug}`} className="card p-5 block h-full hover:shadow-lg transition group" data-theme={f.theme}>
                  <span className="badge">{f.code}</span>
                  <h2 className="text-lg font-semibold mt-2">{f.tajuk || f.name}</h2>
                  <p className="text-sm text-muted mt-1">{f.subtajuk}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">Mohon <ArrowRight className="size-4 group-hover:translate-x-0.5 transition" aria-hidden /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
