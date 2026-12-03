// Chi è il cliente che sta facendo la richiesta? (lettura della sessione dal cookie)
import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import type { Cliente } from "@/db/schema";
import { auth } from "./auth-server";
import { contattoUtente } from "./contatto";
import { clientePerUtente } from "./servizio-accesso";
import { eAdmin } from "./servizio-admin";
import { puoConvalidare } from "./servizio-buoni";

/** Il cliente collegato, con il suo contatto (email, oppure cellulare dopo la migrazione agli SMS) */
export type ClienteConContatto = Cliente & { contatto: string };

/** Il cliente collegato, oppure null. Una sola lettura per richiesta (grazie a cache). */
export const clienteCorrente = cache(async (): Promise<ClienteConContatto | null> => {
  // Prima leggiamo gli header: rende la pagina dinamica (mai pre-generata durante la build)
  const intestazioni = await headers();
  const sessione = await auth().api.getSession({ headers: intestazioni });
  if (!sessione) return null;
  const cliente = await clientePerUtente(db, sessione.user.id);
  return cliente ? { ...cliente, contatto: contattoUtente({ phoneNumber: sessione.user.phoneNumber ?? null, email: sessione.user.email }) } : null;
});

/** Per le pagine riservate: se non c'è un cliente collegato, manda alla pagina di accesso. */
export async function richiediCliente(): Promise<ClienteConContatto> {
  const cliente = await clienteCorrente();
  if (!cliente) redirect("/accesso");
  return cliente;
}

/** Per le pagine degli operatori: chi non lo è vede "pagina non trovata" (non riveliamo che esiste). */
export async function richiediOperatore(): Promise<ClienteConContatto> {
  const cliente = await richiediCliente();
  if (!puoConvalidare(cliente)) notFound();
  return cliente;
}

/** Per il pannello di amministrazione: solo il ruolo admin. */
export async function richiediAdmin(): Promise<ClienteConContatto> {
  const cliente = await richiediCliente();
  if (!eAdmin(cliente)) notFound();
  return cliente;
}
