// Assegnazione dei ruoli (cliente, operatore, admin). Si usa dallo script scripts/imposta-ruolo.ts.
import { eq } from "drizzle-orm";
import { clienti, user } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { normalizzaCellulare } from "./telefono";

export const RUOLI = ["cliente", "operatore", "admin"] as const;
export type Ruolo = (typeof RUOLI)[number];

export async function impostaRuolo(db: Db, telefonoGrezzo: string, ruolo: string): Promise<string> {
  if (!RUOLI.includes(ruolo as Ruolo)) throw new Error(`Ruolo non valido. Usa: ${RUOLI.join(", ")}`);
  const telefono = normalizzaCellulare(telefonoGrezzo);
  if (!telefono) throw new Error("Numero di cellulare non valido");

  const [utente] = await db.select({ id: user.id }).from(user).where(eq(user.phoneNumber, telefono));
  if (!utente) throw new Error("Nessun account con questo numero: la persona deve prima accedere al sito una volta");

  const aggiornati = await db
    .update(clienti)
    .set({ ruolo: ruolo as Ruolo })
    .where(eq(clienti.utenteId, utente.id))
    .returning({ id: clienti.id });
  if (aggiornati.length === 0) throw new Error("Account trovato ma senza scheda cliente: deve completare l'accesso");
  return telefono;
}
