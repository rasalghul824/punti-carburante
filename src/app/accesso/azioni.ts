"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, dipendenzeAccesso } from "@/lib/auth-server";
import { env } from "@/lib/env";
import { ipDaHeaders } from "@/lib/ip";
import { richiediCodice, verificaCodice } from "@/lib/servizio-accesso";
import { mascheraContatto } from "@/lib/contatto";

// Lo stato restituisce anche i valori inseriti: React svuota il modulo dopo ogni invio
// e così l'utente non deve riscriverli in caso di errore.
export type StatoAccesso =
  | { passo: "contatto"; errore?: string; contattoInserito?: string }
  | { passo: "codice"; contatto: string; contattoMascherato: string; errore?: string; consenso?: boolean };

function testoBreve(valore: FormDataEntryValue | null): string {
  return typeof valore === "string" ? valore.slice(0, 254) : "";
}

export async function azioneInviaCodice(_prec: StatoAccesso, form: FormData): Promise<StatoAccesso> {
  const h = await headers();
  const r = await richiediCodice(dipendenzeAccesso(), {
    contatto: form.get("contatto"),
    ip: ipDaHeaders(h, env().IP_HEADER),
  });
  if (!r.ok) return { passo: "contatto", errore: r.errore, contattoInserito: testoBreve(form.get("contatto")) };
  return { passo: "codice", contatto: r.contatto, contattoMascherato: mascheraContatto(r.contatto) };
}

export async function azioneVerificaCodice(prec: StatoAccesso, form: FormData): Promise<StatoAccesso> {
  const h = await headers();
  const consenso = form.get("consenso") === "si";
  const r = await verificaCodice(dipendenzeAccesso(), {
    contatto: form.get("contatto"),
    codice: form.get("codice"),
    consensoPrivacy: consenso,
    ip: ipDaHeaders(h, env().IP_HEADER),
    headers: h,
  });
  if (!r.ok) {
    // Il numero mostrato arriva dallo stato precedente (già normalizzato dal server)
    return prec.passo === "codice" ? { ...prec, errore: r.errore, consenso } : { passo: "contatto", errore: r.errore };
  }
  // Il cookie di sessione viene impostato da Better Auth (plugin nextCookies)
  redirect("/");
}

export async function azioneEsci(): Promise<void> {
  await auth().api.signOut({ headers: await headers() });
  redirect("/accesso");
}
