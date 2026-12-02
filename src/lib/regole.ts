// Controlli sullo scontrino letto. Funzioni "pure": niente database, facili da testare.
// I controlli che hanno bisogno del database (1 al giorno, scontrino già usato)
// sono in servizio-scontrini.ts e sono garantiti anche dagli indici unici.

import { REGOLE } from "./config";
import type { ScontrinoLetto } from "./ocr";

export type Esito = "approvato" | "in_revisione" | "rifiutato";

export type Valutazione = {
  esito: Esito;
  motivi: string[]; // spiegazioni leggibili, mostrate al cliente / nel pannello admin
};

export function valutaScontrino(
  s: ScontrinoLetto,
  pivaImpianto: string,
  adesso: Date = new Date(),
): Valutazione {
  const rifiuti: string[] = [];
  const dubbi: string[] = [];

  // 1. Deve essere uno scontrino del tuo impianto
  if (!s.partitaIva) dubbi.push("Partita IVA non leggibile");
  else if (s.partitaIva !== pivaImpianto) rifiuti.push("Lo scontrino non è di questo impianto");

  // 2. Litri sensati
  if (s.litri === null) dubbi.push("Litri non leggibili");
  else if (s.litri <= 0) rifiuti.push("Litri non validi");
  else if (s.litri > REGOLE.maxLitriPerScontrino)
    dubbi.push(`Più di ${REGOLE.maxLitriPerScontrino} litri: serve una verifica`);

  // 3. Caricato entro la finestra di tempo
  if (!s.dataOra) {
    dubbi.push("Data e ora non leggibili");
  } else {
    const diffMs = adesso.getTime() - s.dataOra.getTime();
    if (diffMs < -REGOLE.tolleranzaFuturoMinuti * 60_000) {
      rifiuti.push("La data dello scontrino è nel futuro");
    } else if (diffMs > REGOLE.finestraCaricamentoOre * 3_600_000) {
      rifiuti.push(`Lo scontrino va caricato entro ${REGOLE.finestraCaricamentoOre} ore dal rifornimento`);
    }
  }

  // 4. Numero operazione: serve per evitare che lo stesso scontrino sia usato due volte
  if (!s.numeroOperazione) dubbi.push("Numero operazione non leggibile");

  // 5. Coerenza: litri × prezzo ≈ importo
  if (s.litri !== null && s.prezzoLitro !== null && s.importo !== null) {
    const atteso = s.litri * s.prezzoLitro;
    const tolleranza = Math.max(REGOLE.tolleranzaImportoEuro, s.importo * REGOLE.tolleranzaImportoPercentuale);
    if (Math.abs(atteso - s.importo) > tolleranza) dubbi.push("Litri, prezzo e importo non tornano");
  } else {
    dubbi.push("Prezzo o importo non leggibili");
  }

  if (rifiuti.length > 0) return { esito: "rifiutato", motivi: rifiuti };
  if (dubbi.length > 0) return { esito: "in_revisione", motivi: dubbi };
  return { esito: "approvato", motivi: [] };
}

/** 1 litro = 1 punto, arrotondato per difetto (42,35 L → 42 punti). */
export function calcolaPunti(litri: number): number {
  return Math.floor(litri * REGOLE.puntiPerLitro);
}
