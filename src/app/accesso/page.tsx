import { Suspense } from "react";
import { redirect } from "next/navigation";
import { clienteCorrente } from "@/lib/sessione";
import { ModuloAccesso } from "./modulo-accesso";

export const metadata = { title: "Accedi · Punti Carburante" };

async function GiaCollegato() {
  if (await clienteCorrente()) redirect("/");
  return null;
}

export default function PaginaAccesso() {
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Accedi</h1>
        <p className="mt-1 text-stone-600">
          Inserisci il tuo numero di cellulare: ti mandiamo un codice via SMS. Niente password da ricordare.
        </p>
      </header>
      <Suspense>
        <GiaCollegato />
      </Suspense>
      <ModuloAccesso />
    </div>
  );
}
