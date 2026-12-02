// Chi è il cliente che sta facendo la richiesta?
// ⚠️ PROVVISORIO: il login vero (OTP via SMS) arriva nel prossimo step.
// Per ora, SOLO in sviluppo, usiamo un cliente di prova definito in .env.
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { clienti, type Cliente } from "@/db/schema";

export async function clienteCorrente(): Promise<Cliente | null> {
  if (process.env.NODE_ENV === "production") return null; // nessun accesso finché non c'è il login

  const telefono = process.env.DEV_CLIENTE_TELEFONO;
  if (!telefono) return null;

  const [esistente] = await db.select().from(clienti).where(eq(clienti.telefono, telefono));
  if (esistente) return esistente;
  const [nuovo] = await db.insert(clienti).values({ telefono, nome: "Cliente di prova" }).returning();
  return nuovo;
}
