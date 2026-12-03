// Database PostgreSQL in memoria (PGlite) con le migrazioni reali, per i test.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";

export async function creaDbDiTest(): Promise<Db> {
  const client = new PGlite();
  // Le migrazioni elencate nel registro di Drizzle, nell'ordine giusto
  const registro = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string }[] };
  for (const { tag } of registro.entries) {
    await client.exec(readFileSync(`drizzle/${tag}.sql`, "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  return drizzle(client, { schema }) as unknown as Db;
}

let contatore = 0;
/** Crea un utente + cliente direttamente nel database. */
export async function creaCliente(db: Db, telefono?: string) {
  contatore++;
  const tel = telefono ?? `+39333000${String(contatore).padStart(4, "0")}`;
  const id = `utente-${contatore}-${Math.random().toString(36).slice(2)}`;
  await db.insert(schema.user).values({ id, name: "Test", email: `${id}@telefono.invalid`, phoneNumber: tel, phoneNumberVerified: true });
  const [c] = await db.insert(schema.clienti).values({ utenteId: id, consensoPrivacyIl: new Date() }).returning();
  return c;
}
