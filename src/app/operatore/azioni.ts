"use server";

import { db } from "@/db";
import { formattaDataOra } from "@/lib/formato";
import { consumaLimite } from "@/lib/limiti";
import { MESSAGGI_BUONI, cercaBuono, convalidaBuono, puoConvalidare } from "@/lib/servizio-buoni";
import { clienteCorrente } from "@/lib/sessione";

export type RispostaBuono =
  | { esito: "valido"; codice: string; cliente: string; emessoIl: string }
  | { esito: "usato"; cliente: string; usatoIl: string }
  | { esito: "inesistente" }
  | { esito: "convalidato"; cliente: string; usatoIl: string }
  | { esito: "errore"; messaggio: string };

const LIMITE_RICHIESTE = { max: 60, finestraSecondi: 60 };

/** Controlli comuni: operatore collegato e non oltre il limite di richieste. */
async function operatoreAutorizzato() {
  const operatore = await clienteCorrente();
  if (!operatore || !puoConvalidare(operatore)) return null;
  if (!(await consumaLimite(db, `buoni:operatore:${operatore.id}`, LIMITE_RICHIESTE))) return "troppe" as const;
  return operatore;
}

function codicePulito(input: unknown): unknown {
  // Accetta il codice anche se dettato o copiato con spazi
  return typeof input === "string" ? input.replace(/\s/g, "").slice(0, 64) : input;
}

export async function azioneCercaBuono(input: unknown): Promise<RispostaBuono> {
  const operatore = await operatoreAutorizzato();
  if (!operatore) return { esito: "errore", messaggio: MESSAGGI_BUONI.nonAutorizzato };
  if (operatore === "troppe") return { esito: "errore", messaggio: "Troppe richieste, attendi un minuto" };

  const codice = codicePulito(input);
  const r = await cercaBuono(db, operatore, codice);
  if (!r.ok) return { esito: "errore", messaggio: r.errore };
  switch (r.info.stato) {
    case "valido":
      return { esito: "valido", codice: codice as string, cliente: r.info.cliente, emessoIl: formattaDataOra(r.info.emessoIl) };
    case "usato":
      return { esito: "usato", cliente: r.info.cliente, usatoIl: formattaDataOra(r.info.usatoIl) };
    case "inesistente":
      return { esito: "inesistente" };
  }
}

export async function azioneConvalidaBuono(input: unknown): Promise<RispostaBuono> {
  const operatore = await operatoreAutorizzato();
  if (!operatore) return { esito: "errore", messaggio: MESSAGGI_BUONI.nonAutorizzato };
  if (operatore === "troppe") return { esito: "errore", messaggio: "Troppe richieste, attendi un minuto" };

  const r = await convalidaBuono(db, operatore, codicePulito(input));
  if (!r.ok) return { esito: "errore", messaggio: r.errore };
  return { esito: "convalidato", cliente: r.cliente, usatoIl: formattaDataOra(r.usatoIl) };
}
