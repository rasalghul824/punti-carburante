import Link from "next/link";
import { Suspense } from "react";
import { richiediCliente } from "@/lib/sessione";
import { ModuloCaricamento } from "./modulo-caricamento";

export const metadata = { title: "Carica scontrino · Punti Carburante" };

/** Pagina riservata: senza accesso si viene mandati a /accesso. */
async function SoloClienti() {
  await richiediCliente();
  return <ModuloCaricamento />;
}

export default function PaginaCarica() {
  return (
    <div className="flex flex-col gap-6">
      <Link href="/" className="text-sm text-teal-700">
        ← Torna ai tuoi punti
      </Link>
      <header>
        <h1 className="text-2xl font-semibold">Carica lo scontrino</h1>
        <p className="mt-1 text-stone-600">
          Fotografa lo scontrino intero, ben illuminato e dritto. Assicurati che litri, data e numero
          operazione siano leggibili.
        </p>
      </header>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-stone-200" />}>
        <SoloClienti />
      </Suspense>
    </div>
  );
}
