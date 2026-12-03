// Schema del database (PostgreSQL) con Drizzle ORM.
// Le regole più importanti (scontrino usato una volta sola, 1 scontrino al giorno,
// saldo mai negativo, buono usato una volta sola) sono imposte DAL DATABASE stesso,
// così valgono anche se due richieste arrivano nello stesso istante.

import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./schema-auth";

export * from "./schema-auth";

export const ruoloEnum = pgEnum("ruolo", ["cliente", "operatore", "admin"]);

export const statoScontrinoEnum = pgEnum("stato_scontrino", [
  "approvato",
  "in_revisione",
  "rifiutato",
]);

export const tipoMovimentoEnum = pgEnum("tipo_movimento", [
  "accredito_scontrino", // punti guadagnati con un rifornimento
  "emissione_buono", // 500 punti scalati per un buono lavaggio
  "rettifica", // correzione manuale dal pannello admin
]);

// ── Clienti ──────────────────────────────────────────────────────────────
export const clienti = pgTable(
  "clienti",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Collegamento all'account di accesso (il telefono verificato sta in user.phoneNumber)
    utenteId: text("utente_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    nome: text("nome"),
    ruolo: ruoloEnum("ruolo").notNull().default("cliente"),
    // Saldo "di comodo": la verità è la somma dei movimenti_punti.
    saldoPunti: integer("saldo_punti").notNull().default(0),
    consensoPrivacyIl: timestamp("consenso_privacy_il", { withTimezone: true }).notNull(),
    creatoIl: timestamp("creato_il", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("clienti_utente_unico").on(t.utenteId),
    check("clienti_saldo_non_negativo", sql`${t.saldoPunti} >= 0`),
  ],
);

// ── Scontrini ────────────────────────────────────────────────────────────
export const scontrini = pgTable(
  "scontrini",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => clienti.id),
    stato: statoScontrinoEnum("stato").notNull(),
    motivi: text("motivi").array().notNull().default(sql`'{}'::text[]`),

    // Dati letti dall'OCR (possono mancare se la lettura è incerta)
    numeroOperazione: text("numero_operazione"),
    dataOraRifornimento: timestamp("data_ora_rifornimento", { withTimezone: true }),
    litri: numeric("litri", { precision: 7, scale: 2 }),
    prezzoLitro: numeric("prezzo_litro", { precision: 6, scale: 3 }),
    importo: numeric("importo", { precision: 8, scale: 2 }),
    carburante: text("carburante"),
    partitaIva: text("partita_iva"),
    testoOcr: text("testo_ocr"),

    // Giorno (ora italiana) del caricamento: serve per il limite di 1 al giorno
    giornoCaricamento: date("giorno_caricamento").notNull(),
    puntiAccreditati: integer("punti_accreditati").notNull().default(0),
    fotoChiave: text("foto_chiave"), // percorso del file nello storage
    caricatoIl: timestamp("caricato_il", { withTimezone: true }).notNull().defaultNow(),
    revisionatoIl: timestamp("revisionato_il", { withTimezone: true }),
    // Amministratore che ha approvato/rifiutato a mano (registro di chi fa cosa)
    revisionatoDa: uuid("revisionato_da").references((): AnyPgColumn => clienti.id),
  },
  (t) => [
    // Ogni scontrino vale UNA volta sola, anche da account diversi.
    // (Gli scontrini rifiutati non bloccano: potrebbero essere letture sbagliate.)
    uniqueIndex("scontrini_operazione_unica")
      .on(t.numeroOperazione, t.dataOraRifornimento)
      .where(sql`${t.stato} <> 'rifiutato'`),
    // Massimo 1 scontrino al giorno per cliente (approvati o in revisione).
    uniqueIndex("scontrini_uno_al_giorno")
      .on(t.clienteId, t.giornoCaricamento)
      .where(sql`${t.stato} <> 'rifiutato'`),
    index("scontrini_stato_idx").on(t.stato),
    check("scontrini_punti_non_negativi", sql`${t.puntiAccreditati} >= 0`),
  ],
);

// ── Movimenti punti (lo storico: ogni + e ogni −) ─────────────────────────
export const movimentiPunti = pgTable(
  "movimenti_punti",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => clienti.id),
    tipo: tipoMovimentoEnum("tipo").notNull(),
    punti: integer("punti").notNull(), // positivo = accredito, negativo = scalo
    scontrinoId: uuid("scontrino_id").references(() => scontrini.id),
    buonoId: uuid("buono_id").references(() => buoni.id),
    nota: text("nota"),
    // Chi ha registrato il movimento a mano (rettifiche e approvazioni dal pannello admin)
    autoreId: uuid("autore_id").references(() => clienti.id),
    creatoIl: timestamp("creato_il", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("movimenti_cliente_idx").on(t.clienteId)],
);

// ── Buoni lavaggio ───────────────────────────────────────────────────────
export const buoni = pgTable(
  "buoni",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => clienti.id),
    // Codice casuale lungo: è ciò che finisce nel QR. Impossibile da indovinare.
    codice: text("codice").notNull(),
    emessoIl: timestamp("emesso_il", { withTimezone: true }).notNull().defaultNow(),
    usatoIl: timestamp("usato_il", { withTimezone: true }),
    validatoDa: uuid("validato_da").references(() => clienti.id), // operatore
  },
  (t) => [uniqueIndex("buoni_codice_unico").on(t.codice)],
);

// ── Limiti di frequenza ─────────────────────────────────────────────────
// Contatori per gli anti-abuso (invio SMS, tentativi di accesso)
export const limitiRichieste = pgTable("limiti_richieste", {
  chiave: text("chiave").primaryKey(),
  conteggio: integer("conteggio").notNull(),
  scadeIl: timestamp("scade_il", { withTimezone: true }).notNull(),
});

export type Cliente = typeof clienti.$inferSelect;
export type Scontrino = typeof scontrini.$inferSelect;
export type Buono = typeof buoni.$inferSelect;
