import { Suspense } from "react";
import { db } from "@/db";
import { formattaDataOra } from "@/lib/formato";
import { buoniConvalidati } from "@/lib/servizio-admin";
import { richiediAdmin } from "@/lib/sessione";

export const metadata = { title: "Buoni usati · Amministrazione" };

async function Elenco() {
  await richiediAdmin();
  const righe = await buoniConvalidati(db);
  if (righe.length === 0) return <p className="rounded-xl bg-white p-5 shadow-sm">Nessun buono ancora usato.</p>;
  return (
    <ul className="flex flex-col divide-y divide-stone-100 rounded-xl bg-white text-sm shadow-sm">
      {righe.map((b) => (
        <li key={b.id} className="px-4 py-3">
          <p className="font-medium">{formattaDataOra(b.usatoIl!)}</p>
          <p className="text-stone-600">Cliente {b.cliente} · convalidato da {b.operatore ?? "—"}</p>
          <p className="text-xs text-stone-400">Buono ottenuto il {formattaDataOra(b.emessoIl)}</p>
        </li>
      ))}
    </ul>
  );
}

export default function PaginaBuoniUsati() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Lavaggi gratuiti effettuati</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-stone-200" />}>
        <Elenco />
      </Suspense>
    </>
  );
}
