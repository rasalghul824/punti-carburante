// Uso:  npm run ruolo -- 3331234567 operatore
// Ruoli: cliente, operatore (convalida i buoni), admin (anche pannello di gestione).
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import type { Db } from "../src/db/tipi";
import { impostaRuolo } from "../src/lib/ruoli";

async function main() {
  const [telefono, ruolo] = process.argv.slice(2);
  if (!telefono || !ruolo) {
    console.error("Uso: npm run ruolo -- <cellulare> <cliente|operatore|admin>");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const db = drizzle(pool, { schema }) as unknown as Db;
    const numero = await impostaRuolo(db, telefono, ruolo);
    console.log(`Fatto: ${numero} ora ha il ruolo "${ruolo}".`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Errore:", err instanceof Error ? err.message : err);
  process.exit(1);
});
