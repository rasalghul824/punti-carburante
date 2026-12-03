import Link from "next/link";
import { Suspense } from "react";
import { richiediOperatore } from "@/lib/sessione";
import { ScannerBuoni } from "./scanner-buoni";

export const metadata = { title: "Area operatore · Punti Carburante" };

async function SoloOperatori() {
  await richiediOperatore();
  return <ScannerBuoni />;
}

export default function PaginaOperatore() {
  return (
    <div className="flex flex-col gap-6">
      <Link href="/" className="text-sm text-teal-700">← Home</Link>
      <header>
        <h1 className="text-2xl font-semibold">Convalida buono lavaggio</h1>
        <p className="mt-1 text-stone-600">Inquadra il QR sul telefono del cliente oppure inserisci il codice.</p>
      </header>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-stone-200" />}>
        <SoloOperatori />
      </Suspense>
    </div>
  );
}
