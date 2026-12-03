// Assegnazione dei ruoli (cliente, operatore, admin). Si usa dallo script scripts/imposta-ruolo.ts.
import { eq } from "drizzle-orm";
import { clienti, user } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { normalizzaEmail } from "./email";
import { normalizzaCellulare } from "./telefono";

export const RUOLI = ["cliente", "operatore", "admin"] as const;
export type Ruolo = (typeof RUOLI)[number];

/** Imposta il ruolo di un account, cercandolo per email o per numero di cellulare. */
export async function impostaRuolo(db: Db, contattoGrezzo: string, ruolo: string): Promise<string> {
  if (!RUOLI.includes(ruolo as Ruolo)) throw new Error(`Ruolo non valido. Usa: ${RUOLI.join(", ")}`);
  const email = contattoGrezzo.includes("@") ? normalizzaEmail(contattoGrezzo) : null;
  const telefono = email ? null : normalizzaCellulare(contattoGrezzo);
  if (email && !email.ok) throw new Error("Email non valida");
  if (!email && !telefono) throw new Error("Email o numero di cellulare non valido");
  const contatto = email?.ok ? email.email : telefono!;

  const [utente] = await db
    .select({ id: user.id })
    .from(user)
    .where(email?.ok ? eq(user.email, contatto) : eq(user.phoneNumber, contatto));
  if (!utente) throw new Error("Nessun account con questo contatto: la persona deve prima accedere al sito una volta");

  const aggiornati = await db
    .update(clienti)
    .set({ ruolo: ruolo as Ruolo })
    .where(eq(clienti.utenteId, utente.id))
    .returning({ id: clienti.id });
  if (aggiornati.length === 0) throw new Error("Account trovato ma senza scheda cliente: deve completare l'accesso");
  return contatto;
}
