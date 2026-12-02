// Logica dell'accesso con codice SMS, indipendente da Next.js (così è testabile).
// Qui stanno i controlli anti-abuso: limiti per numero, per IP e tetto giornaliero di SMS.

import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { clienti, type Cliente } from "@/db/schema";
import type { Db } from "@/db/tipi";
import type { Auth } from "./auth";
import { giornoItaliano } from "./config";
import { consumaLimite, pulisciLimitiScaduti, type Limite } from "./limiti";
import { normalizzaCellulare } from "./telefono";

const MINUTI = 60;
const ORE = 60 * MINUTI;

export const LIMITI_ACCESSO = {
  invioPerTelefono: { max: 3, finestraSecondi: 15 * MINUTI },
  invioPerTelefonoGiorno: { max: 8, finestraSecondi: 24 * ORE },
  invioPerIp: { max: 5, finestraSecondi: 15 * MINUTI },
  verificaPerTelefono: { max: 10, finestraSecondi: 15 * MINUTI },
  verificaPerIp: { max: 20, finestraSecondi: 15 * MINUTI },
} satisfies Record<string, Limite>;

export const MESSAGGI = {
  telefonoNonValido: "Inserisci un numero di cellulare italiano valido",
  troppiTentativi: "Troppi tentativi. Riprova tra qualche minuto.",
  servizioNonDisponibile: "Servizio momentaneamente non disponibile. Riprova tra poco.",
  codiceNonValido: "Codice non valido o scaduto",
  codiceFormato: "Il codice è composto da 6 cifre",
  consensoMancante: "Per continuare devi accettare l'informativa privacy",
} as const;

export type Dipendenze = {
  db: Db;
  auth: Auth;
  limiteSmsGiornaliero: number;
  adesso?: () => Date;
};

export type EsitoAccesso<T = object> = ({ ok: true } & T) | { ok: false; errore: string };

async function entroILimiti(db: Db, verifiche: [string, Limite][], adesso: Date): Promise<boolean> {
  // Contiamo su TUTTE le chiavi (niente "scorciatoie"), poi decidiamo
  const esiti = [];
  for (const [chiave, limite] of verifiche) esiti.push(await consumaLimite(db, chiave, limite, adesso));
  return esiti.every(Boolean);
}

/** Passo 1: il cliente inserisce il numero, inviamo il codice via SMS. */
export async function richiediCodice(
  dip: Dipendenze,
  input: { telefono: unknown; ip: string | null },
): Promise<EsitoAccesso<{ telefono: string }>> {
  const telefono = normalizzaCellulare(input.telefono);
  if (!telefono) return { ok: false, errore: MESSAGGI.telefonoNonValido };

  const adesso = dip.adesso?.() ?? new Date();
  const verifiche: [string, Limite][] = [
    [`otp-invio:tel:${telefono}`, LIMITI_ACCESSO.invioPerTelefono],
    [`otp-invio:tel-giorno:${telefono}`, LIMITI_ACCESSO.invioPerTelefonoGiorno],
  ];
  if (input.ip) verifiche.push([`otp-invio:ip:${input.ip}`, LIMITI_ACCESSO.invioPerIp]);
  if (!(await entroILimiti(dip.db, verifiche, adesso))) {
    return { ok: false, errore: MESSAGGI.troppiTentativi };
  }

  // Tetto globale: protegge il tuo conto SMS da attacchi automatizzati ("SMS pumping")
  const tetto = { max: dip.limiteSmsGiornaliero, finestraSecondi: 24 * ORE };
  if (!(await consumaLimite(dip.db, `otp-invio:globale:${giornoItaliano(adesso)}`, tetto, adesso))) {
    console.error("ALLARME: raggiunto il tetto giornaliero di SMS di accesso");
    return { ok: false, errore: MESSAGGI.servizioNonDisponibile };
  }

  try {
    await dip.auth.api.sendPhoneNumberOTP({ body: { phoneNumber: telefono } });
  } catch (err) {
    console.error("Invio codice SMS fallito", err instanceof Error ? err.message : err);
    return { ok: false, errore: MESSAGGI.servizioNonDisponibile };
  }
  // Manutenzione: gli SMS sono pochi al giorno, quindi è un buon momento per pulire i contatori scaduti
  await pulisciLimitiScaduti(dip.db, adesso);
  return { ok: true, telefono };
}

/** Passo 2: il cliente inserisce il codice ricevuto. Se è giusto, viene creata la sessione. */
export async function verificaCodice(
  dip: Dipendenze,
  input: { telefono: unknown; codice: unknown; consensoPrivacy: boolean; ip: string | null; headers: Headers },
): Promise<EsitoAccesso<{ headers: Headers; cliente: Cliente }>> {
  const telefono = normalizzaCellulare(input.telefono);
  if (!telefono) return { ok: false, errore: MESSAGGI.telefonoNonValido };
  if (typeof input.codice !== "string" || !/^\d{6}$/.test(input.codice)) {
    return { ok: false, errore: MESSAGGI.codiceFormato };
  }
  if (!input.consensoPrivacy) return { ok: false, errore: MESSAGGI.consensoMancante };

  const adesso = dip.adesso?.() ?? new Date();
  const verifiche: [string, Limite][] = [[`otp-verifica:tel:${telefono}`, LIMITI_ACCESSO.verificaPerTelefono]];
  if (input.ip) verifiche.push([`otp-verifica:ip:${input.ip}`, LIMITI_ACCESSO.verificaPerIp]);
  if (!(await entroILimiti(dip.db, verifiche, adesso))) {
    return { ok: false, errore: MESSAGGI.troppiTentativi };
  }

  let risultato;
  try {
    risultato = await dip.auth.api.verifyPhoneNumber({
      body: { phoneNumber: telefono, code: input.codice },
      headers: input.headers,
      returnHeaders: true,
    });
  } catch (err) {
    if (err instanceof APIError && err.statusCode < 500) return { ok: false, errore: MESSAGGI.codiceNonValido };
    console.error("Verifica codice fallita", err instanceof Error ? err.message : err);
    return { ok: false, errore: MESSAGGI.servizioNonDisponibile };
  }

  const utenteId = risultato.response.user?.id;
  if (!utenteId) return { ok: false, errore: MESSAGGI.servizioNonDisponibile };

  const cliente = await assicuraCliente(dip.db, utenteId, adesso);
  return { ok: true, headers: risultato.headers, cliente };
}

/** Crea la scheda cliente al primo accesso (registrando il consenso privacy). */
export async function assicuraCliente(db: Db, utenteId: string, adesso: Date): Promise<Cliente> {
  await db.insert(clienti).values({ utenteId, consensoPrivacyIl: adesso }).onConflictDoNothing({ target: clienti.utenteId });
  const [cliente] = await db.select().from(clienti).where(eq(clienti.utenteId, utenteId));
  return cliente;
}

export async function clientePerUtente(db: Db, utenteId: string): Promise<Cliente | null> {
  const [cliente] = await db.select().from(clienti).where(eq(clienti.utenteId, utenteId));
  return cliente ?? null;
}
