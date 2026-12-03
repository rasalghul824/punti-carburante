"use client";

import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { azioneCercaBuono, azioneConvalidaBuono, type RispostaBuono } from "./azioni";

const bottone = "rounded-xl bg-teal-700 px-5 py-4 text-lg font-medium text-white disabled:bg-stone-300";
const bottoneSecondario = "rounded-xl border border-stone-300 bg-white px-5 py-3 font-medium text-stone-700";

/** Fotocamera + lettura QR (jsQR: funziona su tutti i browser, anche iPhone). */
function useScannerQr(onCodice: (codice: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const flussoRef = useRef<MediaStream | null>(null);
  const [attivo, setAttivo] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  const ferma = useCallback(() => {
    flussoRef.current?.getTracks().forEach((t) => t.stop());
    flussoRef.current = null;
    setAttivo(false);
  }, []);

  const avvia = useCallback(async () => {
    setErrore(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrore("Fotocamera non disponibile su questo dispositivo: inserisci il codice a mano.");
      return;
    }
    try {
      flussoRef.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      setAttivo(true);
    } catch (e) {
      const negato = e instanceof DOMException && e.name === "NotAllowedError";
      setErrore(negato ? "Permesso fotocamera negato: abilitalo nelle impostazioni del browser." : "Impossibile avviare la fotocamera.");
    }
  }, []);

  // Collega il flusso al video e analizza i fotogrammi finché non trova un QR
  useEffect(() => {
    const video = videoRef.current;
    if (!attivo || !video || !flussoRef.current) return;
    video.srcObject = flussoRef.current;
    void video.play();

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    let fermato = false;
    let ultimo = 0;

    const analizza = (t: number) => {
      if (fermato) return;
      if (t - ultimo > 150 && video.readyState === video.HAVE_ENOUGH_DATA) {
        ultimo = t;
        const scala = Math.min(1, 640 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scala);
        canvas.height = Math.round(video.videoHeight * scala);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const qr = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, {
          inversionAttempts: "dontInvert",
        });
        if (qr?.data) {
          ferma();
          onCodice(qr.data);
          return;
        }
      }
      requestAnimationFrame(analizza);
    };
    requestAnimationFrame(analizza);
    return () => {
      fermato = true;
    };
  }, [attivo, ferma, onCodice]);

  useEffect(() => ferma, [ferma]); // spegne la fotocamera uscendo dalla pagina

  return { videoRef, attivo, errore, avvia, ferma };
}

export function ScannerBuoni() {
  const [risposta, setRisposta] = useState<RispostaBuono | null>(null);
  const [inAttesa, avviaTransizione] = useTransition();

  const cerca = useCallback((codice: string) => {
    avviaTransizione(async () => setRisposta(await azioneCercaBuono(codice)));
  }, []);

  const { videoRef, attivo, errore, avvia, ferma } = useScannerQr(cerca);

  function convalida(codice: string) {
    avviaTransizione(async () => setRisposta(await azioneConvalidaBuono(codice)));
  }

  function nuovaScansione() {
    setRisposta(null);
  }

  if (risposta) {
    return (
      <div className="flex flex-col gap-4">
        <Esito r={risposta} />
        {risposta.esito === "valido" && (
          <button type="button" disabled={inAttesa} onClick={() => convalida(risposta.codice)} className={bottone}>
            {inAttesa ? "Convalida…" : "Conferma lavaggio effettuato"}
          </button>
        )}
        <button type="button" onClick={nuovaScansione} className={bottoneSecondario}>
          {risposta.esito === "valido" ? "Annulla" : "Nuova scansione"}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={attivo ? "overflow-hidden rounded-xl bg-black" : "hidden"}>
        <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" aria-label="Anteprima fotocamera" />
      </div>
      {attivo ? (
        <button type="button" onClick={ferma} className={bottoneSecondario}>Chiudi fotocamera</button>
      ) : (
        <button type="button" onClick={avvia} className={bottone}>Scansiona QR</button>
      )}
      {errore && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-900">{errore}</p>}

      <form
        action={(form) => cerca(String(form.get("codice") ?? ""))}
        className="flex flex-col gap-2 border-t border-stone-200 pt-4"
      >
        <label htmlFor="codice" className="font-medium">Oppure inserisci il codice</label>
        <div className="flex gap-2">
          <input
            id="codice"
            name="codice"
            required
            maxLength={40}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-4 py-3 font-mono"
          />
          <button type="submit" disabled={inAttesa} className="rounded-xl bg-stone-800 px-4 py-3 text-white disabled:bg-stone-300">
            Verifica
          </button>
        </div>
      </form>
      {inAttesa && <p className="text-center text-stone-500">Verifica in corso…</p>}
    </div>
  );
}

function Esito({ r }: { r: RispostaBuono }) {
  switch (r.esito) {
    case "valido":
      return (
        <div role="status" className="rounded-xl bg-teal-50 p-5 text-teal-900">
          <p className="text-lg font-semibold">Buono valido</p>
          <p>Cliente {r.cliente} · ottenuto il {r.emessoIl}</p>
          <p className="mt-2 text-sm">Esegui il lavaggio e poi premi conferma.</p>
        </div>
      );
    case "convalidato":
      return (
        <div role="status" className="rounded-xl bg-teal-700 p-5 text-white">
          <p className="text-lg font-semibold">Lavaggio registrato</p>
          <p>Cliente {r.cliente} · {r.usatoIl}</p>
        </div>
      );
    case "usato":
      return (
        <div role="alert" className="rounded-xl bg-red-50 p-5 text-red-800">
          <p className="text-lg font-semibold">Buono già utilizzato</p>
          <p>Cliente {r.cliente} · usato il {r.usatoIl}</p>
        </div>
      );
    case "inesistente":
      return (
        <div role="alert" className="rounded-xl bg-red-50 p-5 text-red-800">
          <p className="text-lg font-semibold">Buono non trovato</p>
          <p>Il codice non corrisponde a nessun buono.</p>
        </div>
      );
    case "errore":
      return <p role="alert" className="rounded-xl bg-red-50 p-5 text-red-800">{r.messaggio}</p>;
  }
}
