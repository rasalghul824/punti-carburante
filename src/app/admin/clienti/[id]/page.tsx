import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/db";
import { formattaDataOra } from "@/lib/formato";
import { dettaglioCliente } from "@/lib/servizio-admin";
import { richiediAdmin } from "@/lib/sessione";
import { ModuloRettifica } from "../../moduli";

export const metadata = { title: "Scheda cliente · Amministrazione" };

const TIPI_MOVIMENTO = {
  accredito_scontrino: "Scontrino",
  emissione_buono: "Buono lavaggio",
  rettifica: "Rettifica",
} as const;

const STATI = { approvato: "Approvato", in_revisione: "In revisione", rifiutato: "Rifiutato" } as const;

async function Scheda({ params }: { params: PageProps<"/admin/clienti/[id]">["params"] }) {
  await richiediAdmin();
  const { id } = await params;
  const d = await dettaglioCliente(db, id);
  if (!d) notFound();

  return (
    <>
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <p className="text-lg font-semibold">{d.contatto}</p>
        <p className="text-sm text-stone-500">Ruolo: {d.cliente.ruolo} · iscritto il {formattaDataOra(d.cliente.creatoIl)}</p>
        <p className="mt-2 text-3xl font-semibold">{d.cliente.saldoPunti} punti</p>
        <p className="text-sm text-stone-600">
          Buoni: {d.buoni.filter((b) => !b.usatoIl).length} da usare, {d.buoni.filter((b) => b.usatoIl).length} usati
        </p>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">Rettifica punti</h2>
        <ModuloRettifica clienteId={d.cliente.id} />
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Movimenti punti</h2>
        {d.movimenti.length === 0 ? (
          <p className="text-sm text-stone-500">Nessun movimento.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-stone-100 rounded-xl bg-white text-sm shadow-sm">
            {d.movimenti.map((m) => (
              <li key={m.id} className="flex justify-between gap-3 px-4 py-2">
                <span>
                  {TIPI_MOVIMENTO[m.tipo]}
                  {m.nota && <span className="block text-xs text-stone-500">{m.nota}</span>}
                  <span className="block text-xs text-stone-400">{formattaDataOra(m.creatoIl)}</span>
                </span>
                <span className={`font-semibold ${m.punti < 0 ? "text-red-700" : "text-teal-700"}`}>
                  {m.punti > 0 ? "+" : ""}{m.punti}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Ultimi scontrini</h2>
        {d.scontrini.length === 0 ? (
          <p className="text-sm text-stone-500">Nessuno scontrino.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-stone-100 rounded-xl bg-white text-sm shadow-sm">
            {d.scontrini.map((s) => (
              <li key={s.id} className="flex justify-between gap-3 px-4 py-2">
                <span>
                  {STATI[s.stato]} · {s.litri?.replace(".", ",") ?? "—"} L
                  {s.motivi.length > 0 && <span className="block text-xs text-stone-500">{s.motivi.join("; ")}</span>}
                  <span className="block text-xs text-stone-400">{formattaDataOra(s.caricatoIl)}</span>
                </span>
                <span>{s.puntiAccreditati} pt</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function PaginaCliente(props: PageProps<"/admin/clienti/[id]">) {
  return (
    <>
      <Link href="/admin/clienti" className="text-sm text-teal-700">← Tutti i clienti</Link>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-stone-200" />}>
        <Scheda params={props.params} />
      </Suspense>
    </>
  );
}
