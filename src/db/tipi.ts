// Tipo "generico" del database: lo usano i servizi, così funzionano sia con
// node-postgres (app vera) sia con PGlite (test automatici).
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<PgQueryResultHKT, typeof schema, any>;
