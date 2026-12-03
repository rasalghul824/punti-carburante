import { Suspense } from "react";
import { db } from "@/db";
import { formattaDataOra } from "@/lib/formato";
import { scontriniInRevisione } from "@/lib/servizio-admin";
import { richiediAdmin } from "@/lib/sessione";
import { ModuloRevisione } from "../moduli";

export const metadata = { title: "Scontrini da revisionare · Amministrazione" };

const euro = (v: string | null) => (v === null ? "—" : `${v.replace(".", ",")} €`);

async function Elenco() {
  await richiediAdmin();
  const righe = await scontriniInRevisione(db);
  if (righe.length === 0) {
    return <p className="rounded-xl bg-white p-5 shadow-sm">Nessuno scontrino da revisionare.</p>;
  }

  return (
    <ul className="flex flex-col gap-5">
      {righe.map(({ scontrino: s, contatto }) => (
        <li key={s.id} className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-medium">{contatto} · caricato il {formattaDataOra(s.caricatoIl)}</p>
            <ul className="list-disc pl-5 text-amber-800">
              {s.motivi.map((m) => <li key={m}>{m}</li>)}
            </ul>
          </div>
          {s.fotoChiave ? (
            <a href={`/api/admin/foto/${s.id}`} target="_blank" rel="noopener">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/admin/foto/${s.id}`} alt="Foto dello scontrino" className="max-h-96 w-full rounded-lg bg-stone-100 object-contain" />
            </a>
          ) : (
            <p className="rounded-lg bg-stone-100 p-3 text-sm text-stone-600">Foto non disponibile</p>
          )}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
            <dt className="text-stone-500">Litri letti</dt><dd>{s.litri?.replace(".", ",") ?? "—"}</dd>
            <dt className="text-stone-500">Prezzo/litro</dt><dd>{euro(s.prezzoLitro)}</dd>
            <dt className="text-stone-500">Importo</dt><dd>{euro(s.importo)}</dd>
            <dt className="text-stone-500">Data rifornimento</dt><dd>{s.dataOraRifornimento ? formattaDataOra(s.dataOraRifornimento) : "—"}</dd>
            <dt className="text-stone-500">N. operazione</dt><dd>{s.numeroOperazione ?? "—"}</dd>
            <dt className="text-stone-500">P.IVA</dt><dd>{s.partitaIva ?? "—"}</dd>
          </dl>
          <ModuloRevisione scontrinoId={s.id} litriLetti={s.litri} />
        </li>
      ))}
    </ul>
  );
}

export default function PaginaRevisione() {
  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold">Scontrini da revisionare</h1>
        <p className="mt-1 text-sm text-stone-600">Dal più vecchio. Controlla la foto, correggi i litri se serve, poi approva o rifiuta.</p>
      </header>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-stone-200" />}>
        <Elenco />
      </Suspense>
    </>
  );
}
