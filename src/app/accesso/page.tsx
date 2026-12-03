import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { env } from "@/lib/env";
import { clienteCorrente } from "@/lib/sessione";
import { ModuloAccesso } from "./modulo-accesso";

export const metadata = { title: "Accedi · Punti Carburante" };

const INTRO = {
  email: "Inserisci la tua email: ti mandiamo un codice di accesso. Niente password da ricordare.",
  sms: "Inserisci il tuo numero di cellulare: ti mandiamo un codice via SMS. Niente password da ricordare.",
} as const;

/** Legge la configurazione al momento della richiesta (mai durante la build). */
async function Accesso() {
  await connection();
  if (await clienteCorrente()) redirect("/");
  const canale = env().METODO_ACCESSO;
  return (
    <>
      <p className="text-stone-600">{INTRO[canale]}</p>
      <ModuloAccesso canale={canale} />
    </>
  );
}

export default function PaginaAccesso() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Accedi</h1>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-stone-200" />}>
        <Accesso />
      </Suspense>
    </div>
  );
}
