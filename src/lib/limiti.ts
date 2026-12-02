// Limiti di frequenza salvati nel database: funzionano anche con più server in parallelo.

import { lt, sql } from "drizzle-orm";
import { limitiRichieste } from "@/db/schema";
import type { Db } from "@/db/tipi";

export type Limite = { max: number; finestraSecondi: number };

/**
 * Conta una richiesta per `chiave` e dice se è ancora entro il limite.
 * L'operazione è atomica: due richieste simultanee non possono "rubarsi" il conteggio.
 */
export async function consumaLimite(
  db: Db,
  chiave: string,
  { max, finestraSecondi }: Limite,
  adesso: Date = new Date(),
): Promise<boolean> {
  const scadenza = new Date(adesso.getTime() + finestraSecondi * 1000);
  const t = limitiRichieste;
  const [riga] = await db
    .insert(t)
    .values({ chiave, conteggio: 1, scadeIl: scadenza })
    .onConflictDoUpdate({
      target: t.chiave,
      set: {
        conteggio: sql`CASE WHEN ${t.scadeIl} <= ${adesso} THEN 1 ELSE ${t.conteggio} + 1 END`,
        scadeIl: sql`CASE WHEN ${t.scadeIl} <= ${adesso} THEN ${scadenza} ELSE ${t.scadeIl} END`,
      },
    })
    .returning({ conteggio: t.conteggio });
  return riga.conteggio <= max;
}

/** Elimina i contatori scaduti (da chiamare ogni tanto). */
export async function pulisciLimitiScaduti(db: Db, adesso: Date = new Date()): Promise<void> {
  await db.delete(limitiRichieste).where(lt(limitiRichieste.scadeIl, adesso));
}
