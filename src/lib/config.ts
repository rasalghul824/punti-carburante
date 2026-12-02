// Tutte le regole del programma fedeltà in un unico posto.
// Se un domani cambi una regola (es. 600 punti invece di 500), la cambi qui.

export const REGOLE = {
  puntiPerLitro: 1,
  sogliaBuonoLavaggio: 500,
  maxLitriPerScontrino: 100,
  // Lo scontrino va caricato entro queste ore dal rifornimento.
  finestraCaricamentoOre: 2,
  // Tolleranza per orologi della colonnina leggermente avanti.
  tolleranzaFuturoMinuti: 10,
  // litri × prezzo deve dare l'importo, con questa tolleranza.
  tolleranzaImportoEuro: 0.05,
  tolleranzaImportoPercentuale: 0.01,
  fusoOrario: "Europe/Rome",
  maxDimensioneFotoMB: 4,
} as const;

/** Partita IVA del tuo impianto: gli scontrini con un'altra P.IVA vengono rifiutati. */
export function partitaIvaImpianto(): string {
  const piva = process.env.PARTITA_IVA_IMPIANTO?.replace(/\D/g, "");
  if (!piva || piva.length !== 11) {
    throw new Error("PARTITA_IVA_IMPIANTO mancante o non valida (servono 11 cifre)");
  }
  return piva;
}

/** Giorno di calendario in ora italiana, formato AAAA-MM-GG. */
export function giornoItaliano(data: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: REGOLE.fusoOrario,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(data);
}
