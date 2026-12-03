// Logica dell'accesso con codice usa-e-getta, indipendente da Next.js (così è testabile).
// Il codice arriva via email oppure via SMS (Dipendenze.canale): il resto del flusso è identico.
// Qui stanno i controlli anti-abuso: limiti per contatto, per IP e tetto giornaliero di invii.

import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { clienti, type Cliente } from "@/db/schema";
import type { Db } from "@/db/tipi";
import type { Auth } from "./auth";
import { giornoItaliano } from "./config";
import { consumaLimite, pulisciLimitiScaduti, type Limite } from "./limiti";
import { normalizzaEmail } from "./email";
import type { ServizioEmail } from "./posta";
import { normalizzaCellulare } from "./telefono";

const MINUTI = 60;
const ORE = 60 * MINUTI;

export const LIMITI_ACCESSO = {
  invioPerContatto: { max: 3, finestraSecondi: 15 * MINUTI },
  invioPerContattoGiorno: { max: 8, finestraSecondi: 24 * ORE },
  invioPerIp: { max: 5, finestraSecondi: 15 * MINUTI },
  verificaPerContatto: { max: 10, finestraSecondi: 15 * MINUTI },
  verificaPerIp: { max: 20, finestraSecondi: 15 * MINUTI },
} satisfies Record<string, Limite>;

export const MESSAGGI = {
  telefonoNonValido: "Inserisci un numero di cellulare italiano valido",
  emailNonValida: "Inserisci un indirizzo email valido",
  emailUsaEGetta: "Gli indirizzi email temporanei non sono accettati: usa la tua email personale",
  troppiTentativi: "Troppi tentativi. Riprova tra qualche minuto.",
  servizioNonDisponibile: "Servizio momentaneamente non disponibile. Riprova tra poco.",
  codiceNonValido: "Codice non valido o scaduto",
  codiceFormato: "Il codice è composto da 6 cifre",
  consensoMancante: "Per continuare devi accettare l'informativa privacy",
} as const;

export type Canale = "email" | "sms";

export type Dipendenze = {
  db: Db;
  auth: Auth;
  canale: Canale;
  /** Obbligatorio con canale "email" (con gli SMS l'invio è configurato in Better Auth) */
  servizioEmail?: ServizioEmail;
  /** Tetto giornaliero di codici inviati (protegge dai costi e dagli abusi) */
  limiteCodiciGiornaliero: number;
  adesso?: () => Date;
};

export type EsitoAccesso<T = object> = ({ ok: true } & T) | { ok: false; errore: string };

// ── Le sole parti che cambiano tra email e SMS ─────────────────────────────

type Canale_ = {
  normalizza(input: unknown): { ok: true; contatto: string } | { ok: false; errore: string };
  invia(dip: Dipendenze, contatto: string): Promise<unknown>;
  verifica(auth: Auth, contatto: string, codice: string, headers: Headers): Promise<{ headers: Headers; utenteId?: string }>;
};

const CANALI: Record<Canale, Canale_> = {
  email: {
    normalizza(input) {
      const r = normalizzaEmail(input);
      if (r.ok) return { ok: true, contatto: r.email };
      return { ok: false, errore: r.motivo === "usa_e_getta" ? MESSAGGI.emailUsaEGetta : MESSAGGI.emailNonValida };
    },
    async invia(dip, email) {
      if (!dip.servizioEmail) throw new Error("Invio email non configurato");
      // Il codice lo crea Better Auth (salvandone solo l'impronta); l'email la inviamo noi aspettando l'esito
      const codice = await dip.auth.api.createVerificationOTP({ body: { email, type: "sign-in" } });
      await dip.servizioEmail.inviaCodice(email, codice);
    },
    async verifica(auth, email, otp, headers) {
      const r = await auth.api.signInEmailOTP({ body: { email, otp }, headers, returnHeaders: true });
      return { headers: r.headers, utenteId: r.response.user?.id };
    },
  },
  sms: {
    normalizza(input) {
      const telefono = normalizzaCellulare(input);
      return telefono ? { ok: true, contatto: telefono } : { ok: false, errore: MESSAGGI.telefonoNonValido };
    },
    invia: (dip, phoneNumber) => dip.auth.api.sendPhoneNumberOTP({ body: { phoneNumber } }),
    async verifica(auth, phoneNumber, code, headers) {
      const r = await auth.api.verifyPhoneNumber({ body: { phoneNumber, code }, headers, returnHeaders: true });
      return { headers: r.headers, utenteId: r.response.user?.id };
    },
  },
};

async function entroILimiti(db: Db, verifiche: [string, Limite][], adesso: Date): Promise<boolean> {
  // Contiamo su TUTTE le chiavi (niente "scorciatoie"), poi decidiamo
  const esiti = [];
  for (const [chiave, limite] of verifiche) esiti.push(await consumaLimite(db, chiave, limite, adesso));
  return esiti.every(Boolean);
}

/** Passo 1: il cliente inserisce email o cellulare, inviamo il codice. */
export async function richiediCodice(
  dip: Dipendenze,
  input: { contatto: unknown; ip: string | null },
): Promise<EsitoAccesso<{ contatto: string }>> {
  const canale = CANALI[dip.canale];
  const n = canale.normalizza(input.contatto);
  if (!n.ok) return { ok: false, errore: n.errore };
  const { contatto } = n;

  const adesso = dip.adesso?.() ?? new Date();
  const verifiche: [string, Limite][] = [
    [`otp-invio:${dip.canale}:${contatto}`, LIMITI_ACCESSO.invioPerContatto],
    [`otp-invio:${dip.canale}-giorno:${contatto}`, LIMITI_ACCESSO.invioPerContattoGiorno],
  ];
  if (input.ip) verifiche.push([`otp-invio:ip:${input.ip}`, LIMITI_ACCESSO.invioPerIp]);
  if (!(await entroILimiti(dip.db, verifiche, adesso))) {
    return { ok: false, errore: MESSAGGI.troppiTentativi };
  }

  // Tetto globale: protegge da attacchi automatizzati (e dai costi, con gli SMS)
  const tetto = { max: dip.limiteCodiciGiornaliero, finestraSecondi: 24 * ORE };
  if (!(await consumaLimite(dip.db, `otp-invio:globale:${giornoItaliano(adesso)}`, tetto, adesso))) {
    console.error("ALLARME: raggiunto il tetto giornaliero di codici di accesso");
    return { ok: false, errore: MESSAGGI.servizioNonDisponibile };
  }

  try {
    await canale.invia(dip, contatto);
  } catch (err) {
    console.error(`Invio codice (${dip.canale}) fallito`, err instanceof Error ? err.message : err);
    return { ok: false, errore: MESSAGGI.servizioNonDisponibile };
  }
  // Manutenzione: gli invii sono pochi al giorno, quindi è un buon momento per pulire i contatori scaduti
  await pulisciLimitiScaduti(dip.db, adesso);
  return { ok: true, contatto };
}

/** Passo 2: il cliente inserisce il codice ricevuto. Se è giusto, viene creata la sessione. */
export async function verificaCodice(
  dip: Dipendenze,
  input: { contatto: unknown; codice: unknown; consensoPrivacy: boolean; ip: string | null; headers: Headers },
): Promise<EsitoAccesso<{ headers: Headers; cliente: Cliente }>> {
  const canale = CANALI[dip.canale];
  const n = canale.normalizza(input.contatto);
  if (!n.ok) return { ok: false, errore: n.errore };
  const { contatto } = n;
  if (typeof input.codice !== "string" || !/^\d{6}$/.test(input.codice)) {
    return { ok: false, errore: MESSAGGI.codiceFormato };
  }
  if (!input.consensoPrivacy) return { ok: false, errore: MESSAGGI.consensoMancante };

  const adesso = dip.adesso?.() ?? new Date();
  const verifiche: [string, Limite][] = [[`otp-verifica:${dip.canale}:${contatto}`, LIMITI_ACCESSO.verificaPerContatto]];
  if (input.ip) verifiche.push([`otp-verifica:ip:${input.ip}`, LIMITI_ACCESSO.verificaPerIp]);
  if (!(await entroILimiti(dip.db, verifiche, adesso))) {
    return { ok: false, errore: MESSAGGI.troppiTentativi };
  }

  let risultato;
  try {
    risultato = await canale.verifica(dip.auth, contatto, input.codice, input.headers);
  } catch (err) {
    if (err instanceof APIError && err.statusCode < 500) return { ok: false, errore: MESSAGGI.codiceNonValido };
    console.error("Verifica codice fallita", err instanceof Error ? err.message : err);
    return { ok: false, errore: MESSAGGI.servizioNonDisponibile };
  }
  if (!risultato.utenteId) return { ok: false, errore: MESSAGGI.servizioNonDisponibile };

  const cliente = await assicuraCliente(dip.db, risultato.utenteId, adesso);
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
