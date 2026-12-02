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
	"telefono" text NOT NULL,
	"nome" text,
	"ruolo" "ruolo" DEFAULT 'cliente' NOT NULL,
	"saldo_punti" integer DEFAULT 0 NOT NULL,
	"consenso_privacy_il" timestamp with time zone,
	"creato_il" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clienti_saldo_non_negativo" CHECK ("clienti"."saldo_punti" >= 0)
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
ALTER TABLE "buoni" ADD CONSTRAINT "buoni_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buoni" ADD CONSTRAINT "buoni_validato_da_clienti_id_fk" FOREIGN KEY ("validato_da") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_scontrino_id_scontrini_id_fk" FOREIGN KEY ("scontrino_id") REFERENCES "public"."scontrini"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_buono_id_buoni_id_fk" FOREIGN KEY ("buono_id") REFERENCES "public"."buoni"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scontrini" ADD CONSTRAINT "scontrini_cliente_id_clienti_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "buoni_codice_unico" ON "buoni" USING btree ("codice");--> statement-breakpoint
CREATE UNIQUE INDEX "clienti_telefono_unico" ON "clienti" USING btree ("telefono");--> statement-breakpoint
CREATE INDEX "movimenti_cliente_idx" ON "movimenti_punti" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scontrini_operazione_unica" ON "scontrini" USING btree ("numero_operazione","data_ora_rifornimento") WHERE "scontrini"."stato" <> 'rifiutato';--> statement-breakpoint
CREATE UNIQUE INDEX "scontrini_uno_al_giorno" ON "scontrini" USING btree ("cliente_id","giorno_caricamento") WHERE "scontrini"."stato" <> 'rifiutato';--> statement-breakpoint
CREATE INDEX "scontrini_stato_idx" ON "scontrini" USING btree ("stato");