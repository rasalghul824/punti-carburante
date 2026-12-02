// Piccoli controlli di sicurezza per le richieste HTTP (funzioni pure, testabili).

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

const FIRME: { tipo: string; estensione: string; corrisponde: (b: Uint8Array) => boolean }[] = [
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
export function tipoImmagine(contenuto: Uint8Array): { tipo: string; estensione: string } | null {
  if (contenuto.length < 12) return null;
  const trovato = FIRME.find((f) => f.corrisponde(contenuto));
  return trovato ? { tipo: trovato.tipo, estensione: trovato.estensione } : null;
}
