// Il percorso completo di uno scontrino caricato:
// salva la foto → legge il testo (OCR) → controlla → registra punti e buoni.
// Se qualcosa va storto dopo il salvataggio, la foto viene eliminata (niente file orfani).

import type { Db } from "@/db/tipi";
import { nuovaChiaveFoto, type ArchivioFoto } from "./archivio-foto";
import type { ScontrinoLetto } from "./ocr";
import { valutaScontrino } from "./regole";
import { registraScontrino, type RisultatoCaricamento } from "./servizio-scontrini";
import type { ImmagineRiconosciuta } from "./sicurezza-http";

export class ErroreArchivio extends Error {}
export class ErroreLettura extends Error {}

export type DipendenzeCaricamento = {
  db: Db;
  archivio: ArchivioFoto;
  leggi: (foto: Buffer, tipo: string) => Promise<ScontrinoLetto>;
  partitaIvaImpianto: string;
  adesso?: () => Date;
};

export async function elaboraScontrino(
  dip: DipendenzeCaricamento,
  input: { clienteId: string; contenuto: Buffer; immagine: ImmagineRiconosciuta },
): Promise<RisultatoCaricamento & { letto: ScontrinoLetto }> {
  const adesso = dip.adesso?.() ?? new Date();
  const chiave = nuovaChiaveFoto(input.immagine.estensione, adesso);

  // 1. Prima la foto: se l'archivio non funziona non paghiamo l'OCR
  try {
    await dip.archivio.salva(chiave, input.contenuto, input.immagine.tipo);
  } catch (err) {
    throw new ErroreArchivio("Salvataggio foto non riuscito", { cause: err });
  }

  try {
    // 2. Lettura
    let letto: ScontrinoLetto;
    try {
      letto = await dip.leggi(input.contenuto, input.immagine.tipo);
    } catch (err) {
      throw new ErroreLettura("Lettura OCR non riuscita", { cause: err });
    }

    // 3. Controlli e registrazione
    const valutazione = valutaScontrino(letto, dip.partitaIvaImpianto, adesso);
    const risultato = await registraScontrino(dip.db, {
      clienteId: input.clienteId,
      letto,
      valutazione,
      fotoChiave: chiave,
      adesso,
    });
    if (risultato.scontrinoId === null) await eliminaSenzaErrori(dip.archivio, chiave);
    return { ...risultato, letto };
  } catch (err) {
    await eliminaSenzaErrori(dip.archivio, chiave);
    throw err;
  }
}

async function eliminaSenzaErrori(archivio: ArchivioFoto, chiave: string): Promise<void> {
  try {
    await archivio.elimina([chiave]);
  } catch (e) {
    // Non blocca il cliente: la manutenzione notturna non la troverebbe, quindi lo registriamo
    console.error("Foto orfana non eliminata:", chiave, e instanceof Error ? e.message : e);
  }
}
