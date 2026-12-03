// Pulizia periodica (una volta al giorno):
//  - foto degli scontrini più vecchie del periodo di conservazione (privacy);
//  - contatori anti-abuso, codici SMS e sessioni scaduti.
// Le foto degli scontrini ancora "in revisione" vengono conservate finché non li controlli.

import { and, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { scontrini, session, verification } from "@/db/schema";
import type { Db } from "@/db/tipi";
import type { ArchivioFoto } from "./archivio-foto";
import { pulisciLimitiScaduti } from "./limiti";

const BLOCCO = 500;
const MAX_BLOCCHI = 20; // massimo 10.000 foto per esecuzione: tempi sempre limitati

export type EsitoManutenzione = { fotoEliminate: number };

export async function eseguiManutenzione(
  db: Db,
  archivio: ArchivioFoto,
  opzioni: { giorniConservazione: number; adesso?: Date },
): Promise<EsitoManutenzione> {
  const adesso = opzioni.adesso ?? new Date();
  const limite = new Date(adesso.getTime() - opzioni.giorniConservazione * 86_400_000);
  let fotoEliminate = 0;

  for (let i = 0; i < MAX_BLOCCHI; i++) {
    const vecchie = await db
      .select({ id: scontrini.id, chiave: scontrini.fotoChiave })
      .from(scontrini)
      .where(and(isNotNull(scontrini.fotoChiave), lt(scontrini.caricatoIl, limite), ne(scontrini.stato, "in_revisione")))
      .limit(BLOCCO);
    if (vecchie.length === 0) break;

    // Prima si cancellano i file, poi il riferimento: se la cancellazione fallisce, si riprova domani
    await archivio.elimina(vecchie.map((v) => v.chiave!));
    await db
      .update(scontrini)
      .set({ fotoChiave: null })
      .where(inArray(scontrini.id, vecchie.map((v) => v.id)));
    fotoEliminate += vecchie.length;
  }

  await pulisciLimitiScaduti(db, adesso);
  await db.delete(verification).where(lt(verification.expiresAt, adesso));
  await db.delete(session).where(lt(session.expiresAt, adesso));

  return { fotoEliminate };
}
