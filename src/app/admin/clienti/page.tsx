import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/db";
import { formattaDataOra } from "@/lib/formato";
import { elencoClienti } from "@/lib/servizio-admin";
import { richiediAdmin } from "@/lib/sessione";

export const metadata = { title: "Clienti · Amministrazione" };

async function Elenco({ searchParams }: { searchParams: PageProps<"/admin/clienti">["searchParams"] }) {
  await richiediAdmin();
  const { q } = await searchParams;
  const ricerca = typeof q === "string" ? q : "";
  const clienti = await elencoClienti(db, ricerca);

  return (
    <>
      <form className="flex gap-2">
        <input name="q" defaultValue={ricerca} inputMode="numeric" placeholder="Cerca per numero (anche solo le ultime cifre)" maxLength={20} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2" />
        <button type="submit" className="rounded-lg bg-stone-800 px-4 py-2 text-white">Cerca</button>
      </form>
      {clienti.length === 0 ? (
        <p className="rounded-xl bg-white p-5 shadow-sm">Nessun cliente trovato.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-stone-100 rounded-xl bg-white shadow-sm">
          {clienti.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/clienti/${c.id}`} className="flex items-center justify-between gap-3 px-4 py-3">
                <span>
                  <span className="font-medium">{c.telefono}</span>
                  {c.ruolo !== "cliente" && <span className="ml-2 rounded-full bg-stone-200 px-2 text-xs">{c.ruolo}</span>}
                  <span className="block text-xs text-stone-500">dal {formattaDataOra(c.creatoIl)}</span>
                </span>
                <span className="font-semibold">{c.saldo} pt</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function PaginaClienti(props: PageProps<"/admin/clienti">) {
  return (
    <>
      <h1 className="text-2xl font-semibold">Clienti</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-stone-200" />}>
        <Elenco searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
