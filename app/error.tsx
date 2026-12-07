"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [reported, setReported] = useState(false);
  useEffect(() => {
    let active = true;
    setReported(false);
    fetch("/api/monitoring/errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ message: error.message, digest: error.digest, path: window.location.pathname }),
    }).then(response => { if (active) setReported(response.ok); }).catch(() => undefined);
    return () => { active = false; };
  }, [error]);

  return (
    <main className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-6">
      <section className="max-w-lg text-center bg-[#141414] border border-red-900/60 rounded-2xl p-8">
        <p className="text-red-400 text-xs font-black uppercase tracking-widest" role="status">{reported ? "Incidente registrado" : "Operación interrumpida"}</p>
        <h1 className="text-2xl font-black uppercase mt-3">No pudimos completar esta operación</h1>
        <p className="text-gray-400 text-sm mt-3">Puedes intentar nuevamente o volver a tus torneos. No se han eliminado tus datos.</p>
        <button onClick={reset} className="mt-6 bg-[#D4A017] text-black px-6 py-3 rounded-xl font-black uppercase text-xs">Reintentar</button>
        <Link href="/dashboard/torneos" className="mt-4 block text-sm text-gray-300 underline underline-offset-4">Volver a Mis Torneos</Link>
        <details className="mt-6 text-left text-xs text-gray-400">
          <summary className="cursor-pointer">Detalle técnico</summary>
          <p className="mt-3 break-words rounded-lg border border-gray-700 p-3 font-mono">{error.message.slice(0, 1000)}{error.digest ? ` (${error.digest})` : ""}</p>
        </details>
      </section>
    </main>
  );
}
