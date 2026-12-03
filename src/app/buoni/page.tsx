import Link from "next/link";
import { Suspense } from "react";
import QRCode from "qrcode";
import { db } from "@/db";
import { formattaDataOra } from "@/lib/formato";
import { buoniDelCliente } from "@/lib/servizio-buoni";
import { richiediCliente } from "@/lib/sessione";

export const metadata = { title: "I miei buoni · Punti Carburante" };

/** "AbCdEfGh..." → "AbCd EfGh ..." per leggerlo e dettarlo più facilmente */
function aGruppi(codice: string): string {
  return codice.match(/.{1,4}/g)!.join(" ");
}

async function ElencoBuoni() {
  const cliente = await richiediCliente();
  const buoni = await buoniDelCliente(db, cliente.id);
  const disponibili = buoni.filter((b) => !b.usatoIl);
  const usati = buoni.filter((b) => b.usatoIl);

  if (buoni.length === 0) {
    return (
      <p className="rounded-xl bg-white p-5 shadow-sm">
        Non hai ancora buoni. Ogni 500 punti ricevi un lavaggio esterno gratuito.
      </p>
    );
  }

  // Il QR contiene solo il codice del buono: generato qui sul server, nessun servizio esterno
  const qr = await Promise.all(
    disponibili.map((b) => QRCode.toDataURL(b.codice, { errorCorrectionLevel: "M", margin: 2, width: 320 })),
  );

  return (
    <div className="flex flex-col gap-6">
      {disponibili.map((b, i) => (
        <section key={b.id} className="flex flex-col items-center gap-3 rounded-xl bg-white p-5 shadow-sm">
          <p className="font-medium text-teal-800">Lavaggio esterno gratuito</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr[i]} alt="Codice QR del buono" width={240} height={240} className="rounded-lg" />
          <p className="font-mono text-sm tracking-wide text-stone-600">{aGruppi(b.codice)}</p>
          <p className="text-xs text-stone-500">Ottenuto il {formattaDataOra(b.emessoIl)}</p>
        </section>
      ))}
      {disponibili.length > 0 && (
        <p className="text-center text-sm text-stone-600">
          Mostra il QR all&apos;operatore al momento del lavaggio. Non condividerlo: chi ha il codice può usarlo.
        </p>
      )}
      {usati.length > 0 && (
        <section>
          <h2 className="mb-2 font-medium">Buoni già usati</h2>
          <ul className="flex flex-col gap-2">
            {usati.map((b) => (
              <li key={b.id} className="rounded-lg bg-stone-100 px-4 py-3 text-sm text-stone-600">
                Usato il {formattaDataOra(b.usatoIl!)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function PaginaBuoni() {
  return (
    <div className="flex flex-col gap-6">
      <Link href="/" className="text-sm text-teal-700">← Torna ai tuoi punti</Link>
      <h1 className="text-2xl font-semibold">I miei buoni</h1>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-stone-200" />}>
        <ElencoBuoni />
      </Suspense>
    </div>
  );
}
