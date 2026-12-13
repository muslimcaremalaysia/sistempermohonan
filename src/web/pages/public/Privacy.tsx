import { Skeleton, useAsync } from "../../components/ui";
import { get } from "../../lib/api";

export default function Privacy() {
  const { data, loading } = useAsync(() => get<{ text: string | null; emel: string | null; telefon: string | null }>("/api/public/privacy"), []);
  return (
    <article className="max-w-2xl">
      <h1 className="text-2xl font-semibold mb-4">Notis Privasi</h1>
      {loading && <Skeleton rows={5} />}
      {data && (
        <>
          <div className="whitespace-pre-line leading-relaxed">{data.text}</div>
          <p className="mt-6 text-sm text-muted">Hubungi kami: {data.emel} {data.telefon && `· ${data.telefon}`}</p>
        </>
      )}
    </article>
  );
}
