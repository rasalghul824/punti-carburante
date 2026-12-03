// Uso:  npm run ruolo -- mario@esempio.it operatore     (oppure il numero di cellulare)
// Ruoli: cliente, operatore (convalida i buoni), admin (anche pannello di gestione).
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import type { Db } from "../src/db/tipi";
import { impostaRuolo } from "../src/lib/ruoli";

async function main() {
  const [contatto, ruolo] = process.argv.slice(2);
  if (!contatto || !ruolo) {
    console.error("Uso: npm run ruolo -- <email o cellulare> <cliente|operatore|admin>");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const db = drizzle(pool, { schema }) as unknown as Db;
    const trovato = await impostaRuolo(db, contatto, ruolo);
    console.log(`Fatto: ${trovato} ora ha il ruolo "${ruolo}".`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Errore:", err instanceof Error ? err.message : err);
  process.exit(1);
});
