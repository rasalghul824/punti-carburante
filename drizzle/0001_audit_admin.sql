ALTER TABLE "movimenti_punti" ADD COLUMN "autore_id" uuid;--> statement-breakpoint
ALTER TABLE "scontrini" ADD COLUMN "revisionato_da" uuid;--> statement-breakpoint
ALTER TABLE "movimenti_punti" ADD CONSTRAINT "movimenti_punti_autore_id_clienti_id_fk" FOREIGN KEY ("autore_id") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scontrini" ADD CONSTRAINT "scontrini_revisionato_da_clienti_id_fk" FOREIGN KEY ("revisionato_da") REFERENCES "public"."clienti"("id") ON DELETE no action ON UPDATE no action;