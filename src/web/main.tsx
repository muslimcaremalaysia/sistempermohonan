import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

function App() {
  const [health, setHealth] = useState<string>("...");
  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json() as Promise<{ ok: boolean; env: string }>)
      .then((j) => setHealth(`${j.ok ? "OK" : "GAGAL"} (${j.env})`))
      .catch(() => setHealth("tak dapat hubungi API"));
  }, []);
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-3xl font-semibold">Sistem Permohonan Bantuan MCM</h1>
      <p className="mt-2 text-base">Fasa 0: rangka projek. Status API: {health}</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
