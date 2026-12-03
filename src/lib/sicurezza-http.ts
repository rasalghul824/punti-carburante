// Piccoli controlli di sicurezza per le richieste HTTP (funzioni pure, testabili).
import { timingSafeEqual } from "node:crypto";

/**
 * Difesa contro richieste da altri siti (CSRF): la richiesta deve dichiarare
 * di provenire dalla nostra stessa origine.
 */
export function richiestaStessaOrigine(headers: Headers, origineAttesa: string): boolean {
  const sito = headers.get("sec-fetch-site");
  if (sito && sito !== "same-origin") return false;
  const origine = headers.get("origin");
  return origine !== null && origine === new URL(origineAttesa).origin;
}

export type ImmagineRiconosciuta = { tipo: string; estensione: "jpg" | "png" | "webp" };

const FIRME: (ImmagineRiconosciuta & { corrisponde: (b: Uint8Array) => boolean })[] = [
  { tipo: "image/jpeg", estensione: "jpg", corrisponde: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    tipo: "image/png",
    estensione: "png",
    corrisponde: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x),
  },
  {
    tipo: "image/webp",
    estensione: "webp",
    corrisponde: (b) =>
      String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP",
  },
];

/**
 * Riconosce il tipo di immagine dai primi byte del file (non ci fidiamo
 * del tipo dichiarato dal browser, che si può falsificare).
 */
export function tipoImmagine(contenuto: Uint8Array): ImmagineRiconosciuta | null {
  if (contenuto.length < 12) return null;
  const trovato = FIRME.find((f) => f.corrisponde(contenuto));
  return trovato ? { tipo: trovato.tipo, estensione: trovato.estensione } : null;
}

/**
 * Controlla l'header "Authorization: Bearer <segreto>" con un confronto a tempo costante
 * (non rivela quanti caratteri sono giusti). Senza segreto configurato rifiuta sempre.
 */
export function bearerValido(intestazione: string | null, segreto: string | undefined): boolean {
  if (!segreto || !intestazione) return false;
  const atteso = Buffer.from(`Bearer ${segreto}`);
  const ricevuto = Buffer.from(intestazione);
  return ricevuto.length === atteso.length && timingSafeEqual(ricevuto, atteso);
}
