// Buoni lavaggio: elenco per il cliente, verifica e convalida da parte dell'operatore.

import { and, desc, eq, isNull } from "drizzle-orm";
import { buoni, clienti, user, type Buono, type Cliente } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { contattoUtente, mascheraContatto } from "./contatto";

// I codici sono generati da nuovoCodiceBuono(): 22 caratteri base64url (128 bit casuali)
const FORMA_CODICE = /^[A-Za-z0-9_-]{22}$/;

export function codiceBuonoValido(codice: unknown): codice is string {
  return typeof codice === "string" && FORMA_CODICE.test(codice);
}

export function puoConvalidare(persona: Pick<Cliente, "ruolo">): boolean {
  return persona.ruolo === "operatore" || persona.ruolo === "admin";
}

export async function buoniDelCliente(db: Db, clienteId: string): Promise<Buono[]> {
  return db.select().from(buoni).where(eq(buoni.clienteId, clienteId)).orderBy(desc(buoni.emessoIl));
}

export async function contaBuoniDisponibili(db: Db, clienteId: string): Promise<number> {
  const righe = await db
    .select({ id: buoni.id })
    .from(buoni)
    .where(and(eq(buoni.clienteId, clienteId), isNull(buoni.usatoIl)));
  return righe.length;
}

export type InfoBuono =
  | { stato: "valido"; emessoIl: Date; cliente: string }
  | { stato: "usato"; emessoIl: Date; usatoIl: Date; cliente: string }
  | { stato: "inesistente" };

export type EsitoOperatore<T> = ({ ok: true } & T) | { ok: false; errore: string };

export const MESSAGGI_BUONI = {
  nonAutorizzato: "Non hai i permessi per convalidare i buoni",
  formato: "Codice non valido: controlla di averlo copiato per intero",
  inesistente: "Buono non trovato",
  giaUsato: "Questo buono è già stato utilizzato",
  proprio: "Non puoi convalidare un tuo buono: chiedi a un altro operatore",
} as const;

async function leggiBuono(db: Db, codice: string) {
  const [riga] = await db
    .select({ buono: buoni, phoneNumber: user.phoneNumber, email: user.email })
    .from(buoni)
    .innerJoin(clienti, eq(clienti.id, buoni.clienteId))
    .innerJoin(user, eq(user.id, clienti.utenteId))
    .where(eq(buoni.codice, codice));
  return riga;
}

/** All'operatore il contatto del cliente appare solo in parte */
const nomeCliente = (u: { phoneNumber: string | null; email: string }) => mascheraContatto(contattoUtente(u));

/** L'operatore inquadra il QR: mostriamo lo stato del buono SENZA convalidarlo. */
export async function cercaBuono(db: Db, operatore: Cliente, codice: unknown): Promise<EsitoOperatore<{ info: InfoBuono }>> {
  if (!puoConvalidare(operatore)) return { ok: false, errore: MESSAGGI_BUONI.nonAutorizzato };
  if (!codiceBuonoValido(codice)) return { ok: false, errore: MESSAGGI_BUONI.formato };

  const riga = await leggiBuono(db, codice);
  if (!riga) return { ok: true, info: { stato: "inesistente" } };
  const cliente = nomeCliente(riga);
  const { emessoIl, usatoIl } = riga.buono;
  return { ok: true, info: usatoIl ? { stato: "usato", emessoIl, usatoIl, cliente } : { stato: "valido", emessoIl, cliente } };
}

/**
 * Convalida il buono (lavaggio effettuato). L'aggiornamento è atomico:
 * anche se due operatori premono insieme, il buono viene usato UNA volta sola.
 */
export async function convalidaBuono(
  db: Db,
  operatore: Cliente,
  codice: unknown,
  adesso: Date = new Date(),
): Promise<EsitoOperatore<{ usatoIl: Date; cliente: string }>> {
  if (!puoConvalidare(operatore)) return { ok: false, errore: MESSAGGI_BUONI.nonAutorizzato };
  if (!codiceBuonoValido(codice)) return { ok: false, errore: MESSAGGI_BUONI.formato };

  const riga = await leggiBuono(db, codice);
  if (!riga) return { ok: false, errore: MESSAGGI_BUONI.inesistente };
  if (riga.buono.clienteId === operatore.id) return { ok: false, errore: MESSAGGI_BUONI.proprio };

  const aggiornati = await db
    .update(buoni)
    .set({ usatoIl: adesso, validatoDa: operatore.id })
    .where(and(eq(buoni.codice, codice), isNull(buoni.usatoIl)))
    .returning({ usatoIl: buoni.usatoIl });
  if (aggiornati.length === 0) return { ok: false, errore: MESSAGGI_BUONI.giaUsato };

  return { ok: true, usatoIl: aggiornati[0].usatoIl!, cliente: nomeCliente(riga) };
}
