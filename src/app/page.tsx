import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { REGOLE } from "@/lib/config";
import { clienteCorrente } from "@/lib/sessione";
import { mascheraCellulare } from "@/lib/telefono";
import { azioneEsci } from "./accesso/azioni";

async function Saldo() {
  await connection(); // dati personali: sempre letti al momento della richiesta
  const cliente = await clienteCorrente();

  if (!cliente) {
    return (
      <section className="flex flex-col gap-4 rounded-xl bg-white p-5 shadow-sm">
        <p>Accedi con il tuo numero di cellulare per vedere i tuoi punti e caricare gli scontrini.</p>
        <Link href="/accesso" className="rounded-xl bg-teal-700 px-5 py-4 text-center text-lg font-medium text-white">
          Accedi o registrati
        </Link>
      </section>
    );
  }

  const soglia = REGOLE.sogliaBuonoLavaggio;
  const percentuale = Math.min(100, Math.round((cliente.saldoPunti / soglia) * 100));
  const mancano = Math.max(0, soglia - cliente.saldoPunti);

  return (
    <section className="rounded-xl bg-white p-5 shadow-sm">
      <p className="text-sm text-stone-500">I tuoi punti</p>
      <p className="mt-1 text-4xl font-semibold">{cliente.saldoPunti}</p>
      <div className="mt-4 h-3 overflow-hidden rounded-full bg-stone-200" aria-hidden="true">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${percentuale}%` }} />
      </div>
      <p className="mt-2 text-sm text-stone-600">
        Mancano {mancano} punti al prossimo lavaggio esterno gratuito.
      </p>
      <form action={azioneEsci} className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-sm text-stone-500">
        <span>{mascheraCellulare(cliente.telefono)}</span>
        <button type="submit" className="text-teal-700 underline">Esci</button>
      </form>
    </section>
  );
}

export default function Home() {
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Punti Carburante</h1>
        <p className="mt-1 text-stone-600">
          1 litro = 1 punto. A {REGOLE.sogliaBuonoLavaggio} punti il lavaggio esterno è gratis.
        </p>
      </header>

      <Suspense fallback={<div className="h-36 animate-pulse rounded-xl bg-stone-200" />}>
        <Saldo />
      </Suspense>

      <Link
        href="/carica"
        className="rounded-xl bg-teal-700 px-5 py-4 text-center text-lg font-medium text-white active:bg-teal-800"
      >
        Carica lo scontrino
      </Link>

      <p className="text-center text-sm text-stone-500">
        Puoi caricare 1 scontrino al giorno, entro {REGOLE.finestraCaricamentoOre} ore dal rifornimento.
      </p>
    </div>
  );
}
