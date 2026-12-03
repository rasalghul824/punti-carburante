import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/db";
import { REGOLE } from "@/lib/config";
import { eAdmin } from "@/lib/servizio-admin";
import { contaBuoniDisponibili, puoConvalidare } from "@/lib/servizio-buoni";
import { ultimiScontrini } from "@/lib/servizio-scontrini";
import { formattaDataOra } from "@/lib/formato";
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

  const [buoniDisponibili, scontrini] = await Promise.all([
    contaBuoniDisponibili(db, cliente.id),
    ultimiScontrini(db, cliente.id),
  ]);
  const soglia = REGOLE.sogliaBuonoLavaggio;
  const percentuale = Math.min(100, Math.round((cliente.saldoPunti / soglia) * 100));
  const mancano = Math.max(0, soglia - cliente.saldoPunti);

  return (
    <>
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <p className="text-sm text-stone-500">I tuoi punti</p>
        <p className="mt-1 text-4xl font-semibold">{cliente.saldoPunti}</p>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-stone-200" aria-hidden="true">
          <div className="h-full rounded-full bg-teal-600" style={{ width: `${percentuale}%` }} />
        </div>
        <p className="mt-2 text-sm text-stone-600">Mancano {mancano} punti al prossimo lavaggio esterno gratuito.</p>
        <Link
          href="/buoni"
          className={`mt-4 block rounded-lg px-4 py-3 text-center font-medium ${buoniDisponibili > 0 ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-700"}`}
        >
          {buoniDisponibili > 0
            ? `Hai ${buoniDisponibili === 1 ? "1 lavaggio gratuito" : `${buoniDisponibili} lavaggi gratuiti`}: mostra il QR`
            : "I miei buoni"}
        </Link>
        {puoConvalidare(cliente) && (
          <Link
            href="/operatore"
            className="mt-2 block rounded-lg bg-stone-800 px-4 py-3 text-center font-medium text-white"
          >
            Area operatore: convalida buoni
          </Link>
        )}
        {eAdmin(cliente) && (
          <Link
            href="/admin"
            className="mt-2 block rounded-lg bg-stone-800 px-4 py-3 text-center font-medium text-white"
          >
            Pannello amministrazione
          </Link>
        )}
        <form
          action={azioneEsci}
          className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-sm text-stone-500"
        >
          <span>{mascheraCellulare(cliente.telefono)}</span>
          <button type="submit" className="text-teal-700 underline">
            Esci
          </button>
        </form>
      </section>
      {scontrini.length > 0 && <UltimiScontrini righe={scontrini} />}
    </>
  );
}

const ETICHETTE = {
  approvato: { testo: "Approvato", stile: "bg-teal-100 text-teal-900" },
  in_revisione: { testo: "In verifica", stile: "bg-amber-100 text-amber-900" },
  rifiutato: { testo: "Non accettato", stile: "bg-red-100 text-red-800" },
} as const;

function UltimiScontrini({ righe }: { righe: Awaited<ReturnType<typeof ultimiScontrini>> }) {
  return (
    <section>
      <h2 className="mb-2 font-medium">I tuoi ultimi scontrini</h2>
      <ul className="flex flex-col divide-y divide-stone-100 rounded-xl bg-white text-sm shadow-sm">
        {righe.map((s) => (
          <li key={s.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${ETICHETTE[s.stato].stile}`}>
                {ETICHETTE[s.stato].testo}
              </span>
              <span className="ml-2 text-stone-500">{formattaDataOra(s.caricatoIl)}</span>
              {s.stato !== "approvato" && s.motivi.length > 0 && (
                <span className="mt-1 block text-xs text-stone-600">{s.motivi.join(" · ")}</span>
              )}
            </span>
            {s.puntiAccreditati > 0 && <span className="font-semibold text-teal-700">+{s.puntiAccreditati}</span>}
          </li>
        ))}
      </ul>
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
