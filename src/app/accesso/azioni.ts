"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, dipendenzeAccesso } from "@/lib/auth-server";
import { env } from "@/lib/env";
import { ipDaHeaders } from "@/lib/ip";
import { richiediCodice, verificaCodice } from "@/lib/servizio-accesso";
import { mascheraCellulare } from "@/lib/telefono";

// Lo stato restituisce anche i valori inseriti: React svuota il modulo dopo ogni invio
// e così l'utente non deve riscriverli in caso di errore.
export type StatoAccesso =
  | { passo: "telefono"; errore?: string; telefonoInserito?: string }
  | { passo: "codice"; telefono: string; telefonoMascherato: string; errore?: string; consenso?: boolean };

function testoBreve(valore: FormDataEntryValue | null): string {
  return typeof valore === "string" ? valore.slice(0, 25) : "";
}

export async function azioneInviaCodice(_prec: StatoAccesso, form: FormData): Promise<StatoAccesso> {
  const h = await headers();
  const r = await richiediCodice(dipendenzeAccesso(), {
    telefono: form.get("telefono"),
    ip: ipDaHeaders(h, env().IP_HEADER),
  });
  if (!r.ok) return { passo: "telefono", errore: r.errore, telefonoInserito: testoBreve(form.get("telefono")) };
  return { passo: "codice", telefono: r.telefono, telefonoMascherato: mascheraCellulare(r.telefono) };
}

export async function azioneVerificaCodice(prec: StatoAccesso, form: FormData): Promise<StatoAccesso> {
  const h = await headers();
  const consenso = form.get("consenso") === "si";
  const r = await verificaCodice(dipendenzeAccesso(), {
    telefono: form.get("telefono"),
    codice: form.get("codice"),
    consensoPrivacy: consenso,
    ip: ipDaHeaders(h, env().IP_HEADER),
    headers: h,
  });
  if (!r.ok) {
    // Il numero mostrato arriva dallo stato precedente (già normalizzato dal server)
    return prec.passo === "codice" ? { ...prec, errore: r.errore, consenso } : { passo: "telefono", errore: r.errore };
  }
  // Il cookie di sessione viene impostato da Better Auth (plugin nextCookies)
  redirect("/");
}

export async function azioneEsci(): Promise<void> {
  await auth().api.signOut({ headers: await headers() });
  redirect("/accesso");
}
