// Connessione al database (Neon o qualsiasi PostgreSQL) tramite node-postgres.
import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globale = globalThis as unknown as { pool?: Pool };

// In sviluppo Next.js ricarica i moduli: riusiamo lo stesso pool.
const pool =
  globale.pool ??
  new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
if (process.env.NODE_ENV !== "production") globale.pool = pool;

export const db = drizzle(pool, { schema });
