"use client";

import { useState } from "react";
import Link from "next/link";

type Risposta = {
  esito?: "approvato" | "in_revisione" | "rifiutato";
  motivi?: string[];
  puntiAccreditati?: number;
  saldo?: number;
  buoniEmessi?: string[];
  letto?: { litri: number | null };
  errore?: string;
};

/** Riduce la foto (lato lungo max 2400 px, JPEG): caricamento più veloce, OCR più economico. */
async function comprimi(file: File): Promise<Blob> {
  const immagine = await createImageBitmap(file);
  const scala = Math.min(1, 2400 / Math.max(immagine.width, immagine.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(immagine.width * scala);
  canvas.height = Math.round(immagine.height * scala);
  canvas.getContext("2d")!.drawImage(immagine, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, ko) =>
    canvas.toBlob((b) => (b ? ok(b) : ko(new Error("Compressione fallita"))), "image/jpeg", 0.85),
  );
}

export function ModuloCaricamento() {
  const [file, setFile] = useState<File | null>(null);
  const [anteprima, setAnteprima] = useState<string | null>(null);
  const [invio, setInvio] = useState(false);
  const [risposta, setRisposta] = useState<Risposta | null>(null);

  function scegli(f: File | undefined) {
    setRisposta(null);
    if (anteprima) URL.revokeObjectURL(anteprima);
    setFile(f ?? null);
    setAnteprima(f ? URL.createObjectURL(f) : null);
  }

  async function invia() {
    if (!file) return;
    setInvio(true);
    setRisposta(null);
    try {
      const dati = new FormData();
      dati.append("foto", await comprimi(file), "scontrino.jpg");
      const res = await fetch("/api/scontrini", { method: "POST", body: dati });
      setRisposta(await res.json());
    } catch {
      setRisposta({ errore: "Connessione assente o errore imprevisto. Riprova." });
    } finally {
      setInvio(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-stone-300 bg-white p-6 text-center">
        {anteprima ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={anteprima} alt="Anteprima dello scontrino" className="max-h-80 rounded-lg" />
        ) : (
          <span className="text-stone-600">Tocca qui per scattare la foto</span>
        )}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => scegli(e.target.files?.[0])}
        />
      </label>

      <button
        type="button"
        onClick={invia}
        disabled={!file || invio}
        className="rounded-xl bg-teal-700 px-5 py-4 text-lg font-medium text-white disabled:bg-stone-300"
      >
        {invio ? "Lettura in corso…" : "Invia scontrino"}
      </button>

      {risposta && <Esito r={risposta} />}
    </div>
  );
}

function Esito({ r }: { r: Risposta }) {
  if (r.errore) {
    return <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{r.errore}</p>;
  }
  if (r.esito === "approvato") {
    return (
      <div role="status" className="rounded-xl bg-teal-50 p-4 text-teal-900">
        <p className="font-medium">+{r.puntiAccreditati} punti!</p>
        <p className="text-sm">
          Abbiamo letto {r.letto?.litri?.toLocaleString("it-IT")} litri. Saldo attuale: {r.saldo} punti.
        </p>
        {r.buoniEmessi && r.buoniEmessi.length > 0 && (
          <p className="mt-2 font-medium">
            Hai ottenuto {r.buoniEmessi.length === 1 ? "un buono" : `${r.buoniEmessi.length} buoni`} per il
            lavaggio esterno gratuito!
          </p>
        )}
        <Link href="/" className="mt-3 inline-block text-sm underline">Torna ai tuoi punti</Link>
      </div>
    );
  }
  const inRevisione = r.esito === "in_revisione";
  return (
    <div role="status" className={`rounded-xl p-4 ${inRevisione ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800"}`}>
      <p className="font-medium">
        {inRevisione ? "Scontrino in verifica: i punti arriveranno dopo il controllo." : "Scontrino non accettato"}
      </p>
      <ul className="mt-1 list-disc pl-5 text-sm">
        {r.motivi?.map((m) => <li key={m}>{m}</li>)}
      </ul>
    </div>
  );
}
