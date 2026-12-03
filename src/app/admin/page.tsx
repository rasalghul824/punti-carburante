import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/db";
import { statistiche } from "@/lib/servizio-admin";
import { richiediAdmin } from "@/lib/sessione";

export const metadata = { title: "Amministrazione · Punti Carburante" };

async function Riepilogo() {
  await richiediAdmin();
  const s = await statistiche(db);
  const riquadri = [
    { etichetta: "Scontrini da revisionare", valore: s.inRevisione, href: "/admin/revisione", evidenzia: s.inRevisione > 0 },
    { etichetta: "Clienti iscritti", valore: s.clienti, href: "/admin/clienti" },
    { etichetta: "Buoni da usare", valore: s.buoniDisponibili },
    { etichetta: "Lavaggi gratuiti ultimi 30 giorni", valore: s.buoniUsati30Giorni, href: "/admin/buoni" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3">
      {riquadri.map((r) => {
        const contenuto = (
          <>
            <p className="text-3xl font-semibold">{r.valore}</p>
            <p className="text-sm">{r.etichetta}</p>
          </>
        );
        const stile = `rounded-xl p-4 shadow-sm ${r.evidenzia ? "bg-amber-100 text-amber-900" : "bg-white"}`;
        return r.href ? <Link key={r.etichetta} href={r.href} className={stile}>{contenuto}</Link> : <div key={r.etichetta} className={stile}>{contenuto}</div>;
      })}
    </div>
  );
}

export default function PaginaAdmin() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Amministrazione</h1>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-stone-200" />}>
        <Riepilogo />
      </Suspense>
    </>
  );
}
