CREATE TYPE "public"."ruolo" AS ENUM('cliente', 'operatore', 'admin');--> statement-breakpoint
CREATE TYPE "public"."stato_scontrino" AS ENUM('approvato', 'in_revisione', 'rifiutato');--> statement-breakpoint
CREATE TYPE "public"."tipo_movimento" AS ENUM('accredito_scontrino', 'emissione_buono', 'rettifica');--> statement-breakpoint
CREATE TABLE "buoni" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"codice" text NOT NULL,
	"emesso_il" timestamp with time zone DEFAULT now() NOT NULL,
	"usato_il" timestamp with time zone,
	"validato_da" uuid
);
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TABLE "limiti_richieste" (
	"chiave" text PRIMARY KEY NOT NULL,
	"conteggio" integer NOT NULL,
	"scade_il" timestamp with time zone NOT NULL
);
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "buoni" ADD CONSTRAINT "buoni_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buoni" ADD CONSTRAINT "buoni_validato_da_clienti_id_fk" FOREIGN KEY ("validato_da") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clienti" ADD CONSTRAINT "clienti_utente_id_user_id_fk" FOREIGN KEY ("utente_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_scontrino_id_scontrini_id_fk" FOREIGN KEY ("scontrino_id") REFERENCES "public"."scontrini"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_buono_id_buoni_id_fk" FOREIGN KEY ("buono_id") REFERENCES "public"."buoni"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scontrini" ADD CONSTRAINT "scontrini_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "buoni_codice_unico" ON "buoni" USING btree ("codice");--> statement-breakpoint
CREATE UNIQUE INDEX "clienti_utente_unico" ON "clienti" USING btree ("utente_id");--> statement-breakpoint
CREATE INDEX "movimenti_cliente_idx" ON "movimenti_punti" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scontrini_operazione_unica" ON "scontrini" USING btree ("numero_operazione","data_ora_rifornimento") WHERE "scontrini"."stato" <> 'rifiutato';--> statement-breakpoint
CREATE UNIQUE INDEX "scontrini_uno_al_giorno" ON "scontrini" USING btree ("cliente_id","giorno_caricamento") WHERE "scontrini"."stato" <> 'rifiutato';--> statement-breakpoint
CREATE INDEX "scontrini_stato_idx" ON "scontrini" USING btree ("stato");--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");