-- Installazione completa del database di Punti Carburante.
-- Da eseguire UNA SOLA VOLTA su un database vuoto (editor SQL di Neon).
BEGIN;

-- 0000_iniziale
CREATE TYPE "public"."ruolo" AS ENUM('cliente', 'operatore', 'admin');

CREATE TYPE "public"."stato_scontrino" AS ENUM('approvato', 'in_revisione', 'rifiutato');

CREATE TYPE "public"."tipo_movimento" AS ENUM('accredito_scontrino', 'emissione_buono', 'rettifica');

CREATE TABLE "buoni" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"codice" text NOT NULL,
	"emesso_il" timestamp with time zone DEFAULT now() NOT NULL,
	"usato_il" timestamp with time zone,
	"validato_da" uuid
);


CREATE TABLE "clienti" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"utente_id" text NOT NULL,
	"nome" text,
	"ruolo" "ruolo" DEFAULT 'cliente' NOT NULL,
	"saldo_punti" integer DEFAULT 0 NOT NULL,
	"consenso_privacy_il" timestamp with time zone NOT NULL,
	"creato_il" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clienti_saldo_non_negativo" CHECK ("clienti"."saldo_punti" >= 0)
);


CREATE TABLE "limiti_richieste" (
	"chiave" text PRIMARY KEY NOT NULL,
	"conteggio" integer NOT NULL,
	"scade_il" timestamp with time zone NOT NULL
);


CREATE TABLE "movimenti_punti" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"tipo" "tipo_movimento" NOT NULL,
	"punti" integer NOT NULL,
	"scontrino_id" uuid,
	"buono_id" uuid,
	"nota" text,
	"creato_il" timestamp with time zone DEFAULT now() NOT NULL
);


CREATE TABLE "scontrini" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"stato" "stato_scontrino" NOT NULL,
	"motivi" text[] DEFAULT '{}'::text[] NOT NULL,
	"numero_operazione" text,
	"data_ora_rifornimento" timestamp with time zone,
	"litri" numeric(7, 2),
	"prezzo_litro" numeric(6, 3),
	"importo" numeric(8, 2),
	"carburante" text,
	"partita_iva" text,
	"testo_ocr" text,
	"giorno_caricamento" date NOT NULL,
	"punti_accreditati" integer DEFAULT 0 NOT NULL,
	"foto_chiave" text,
	"caricato_il" timestamp with time zone DEFAULT now() NOT NULL,
	"revisionato_il" timestamp with time zone,
	CONSTRAINT "scontrini_punti_non_negativi" CHECK ("scontrini"."punti_accreditati" >= 0)
);


CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);


CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);


CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"phone_number" text,
	"phone_number_verified" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_phone_number_unique" UNIQUE("phone_number")
);


CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE "buoni" ADD CONSTRAINT "buoni_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "buoni" ADD CONSTRAINT "buoni_validato_da_clienti_id_fk" FOREIGN KEY ("validato_da") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "clienti" ADD CONSTRAINT "clienti_utente_id_user_id_fk" FOREIGN KEY ("utente_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;

ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_scontrino_id_scontrini_id_fk" FOREIGN KEY ("scontrino_id") REFERENCES "public"."scontrini"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_buono_id_buoni_id_fk" FOREIGN KEY ("buono_id") REFERENCES "public"."buoni"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "scontrini" ADD CONSTRAINT "scontrini_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;

CREATE UNIQUE INDEX "buoni_codice_unico" ON "buoni" USING btree ("codice");

CREATE UNIQUE INDEX "clienti_utente_unico" ON "clienti" USING btree ("utente_id");

CREATE INDEX "movimenti_cliente_idx" ON "movimenti_punti" USING btree ("cliente_id");

CREATE UNIQUE INDEX "scontrini_operazione_unica" ON "scontrini" USING btree ("numero_operazione","data_ora_rifornimento") WHERE "scontrini"."stato" <> 'rifiutato';

CREATE UNIQUE INDEX "scontrini_uno_al_giorno" ON "scontrini" USING btree ("cliente_id","giorno_caricamento") WHERE "scontrini"."stato" <> 'rifiutato';

CREATE INDEX "scontrini_stato_idx" ON "scontrini" USING btree ("stato");

CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");

CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");

CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");
-- registro migrazione 0000_iniziale
CREATE SCHEMA IF NOT EXISTS drizzle;
CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint);
INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('a00b0cdad5e42c817805bcb36760ab4582327900817e2c56581ce54a7214108c', 1796243037187);

-- 0001_audit_admin
ALTER TABLE "movimenti_punti" ADD COLUMN "autore_id" uuid;

ALTER TABLE "scontrini" ADD COLUMN "revisionato_da" uuid;

ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_autore_id_clienti_id_fk" FOREIGN KEY ("autore_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "scontrini" ADD CONSTRAINT "scontrini_revisionato_da_clienti_id_fk" FOREIGN KEY ("revisionato_da") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;
-- registro migrazione 0001_audit_admin
INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('2a9bc0cba0ae6295aaf36d53a782064a223a38e353a83596dd6c141828240d1a', 1796313067194);
COMMIT;
