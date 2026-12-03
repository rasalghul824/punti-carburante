// Genera drizzle/installazione-completa.sql: tutte le migrazioni in un unico file da incollare
// nell'editor SQL di Neon. Registra anche le migrazioni come "già applicate", così in futuro
// `npm run db:migra` applicherà solo quelle nuove.
// Uso: node scripts/genera-sql-installazione.mjs
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
const parti = [
  "-- Installazione completa del database di Punti Carburante.",
  "-- Da eseguire UNA SOLA VOLTA su un database vuoto (editor SQL di Neon).",
  "BEGIN;",
];
for (const voce of journal.entries) {
  const sql = readFileSync(`drizzle/${voce.tag}.sql`, "utf8");
  const hash = createHash("sha256").update(sql).digest("hex");
  parti.push(`\n-- ${voce.tag}`, sql.split("--> statement-breakpoint").join("\n"));
  parti.push(`-- registro migrazione ${voce.tag}`, `__REGISTRA__('${hash}', ${voce.when})`);
}
parti.push("COMMIT;");

const testo = parti
  .join("\n")
  .replace(
    "__REGISTRA__",
    'CREATE SCHEMA IF NOT EXISTS drizzle;\nCREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);\n__REGISTRA__',
  )
  .replaceAll(/__REGISTRA__\('([0-9a-f]+)', (\d+)\)/g, `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('$1', $2);`);
writeFileSync("drizzle/installazione-completa.sql", testo + "\n");
console.log("Creato drizzle/installazione-completa.sql");
