// Lettura e validazione delle variabili d'ambiente: se manca qualcosa, l'app si ferma
// subito con un messaggio chiaro invece di comportarsi in modo imprevisto.
import * as z from "zod";

const schema = z
  .object({
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET deve avere almeno 32 caratteri"),
    BETTER_AUTH_URL: z.url(),
    // Come arriva il codice di accesso: "email" (oggi) oppure "sms" (in futuro)
    METODO_ACCESSO: z.enum(["email", "sms"]).default("email"),
    EMAIL_PROVIDER: z.enum(["smtp", "console"]).optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORTA: z.coerce.number().int().positive().default(587),
    SMTP_UTENTE: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    EMAIL_MITTENTE: z.string().optional(),
    SMS_PROVIDER: z.enum(["twilio", "console"]).optional(),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_VERIFY_SERVICE_SID: z.string().optional(),
    LIMITE_CODICI_GIORNALIERO: z.coerce.number().int().positive().default(250),
    IP_HEADER: z.string().default("x-forwarded-for"),
    STORAGE_PROVIDER: z.enum(["r2", "locale"]),
    R2_ACCOUNT_ID: z.string().optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_BUCKET: z.string().optional(),
    // "eu" se il bucket R2 ha la giurisdizione Unione Europea; vuoto altrimenti
    R2_GIURISDIZIONE: z.enum(["eu", ""]).optional(),
    FOTO_CONSERVAZIONE_GIORNI: z.coerce.number().int().min(1).max(3650).default(90),
    CRON_SECRET: z.string().min(32, "CRON_SECRET deve avere almeno 32 caratteri").optional(),
  })
  .refine((e) => e.METODO_ACCESSO !== "email" || e.EMAIL_PROVIDER, {
    message: "Con METODO_ACCESSO=email serve EMAIL_PROVIDER (smtp oppure console)",
  })
  .refine(
    (e) => e.EMAIL_PROVIDER !== "smtp" || (e.SMTP_HOST && e.SMTP_UTENTE && e.SMTP_PASSWORD && e.EMAIL_MITTENTE),
    { message: "Con EMAIL_PROVIDER=smtp servono SMTP_HOST, SMTP_UTENTE, SMTP_PASSWORD ed EMAIL_MITTENTE" },
  )
  .refine((e) => e.METODO_ACCESSO !== "sms" || e.SMS_PROVIDER, {
    message: "Con METODO_ACCESSO=sms serve SMS_PROVIDER (twilio oppure console)",
  })
  .refine(
    (e) =>
      e.SMS_PROVIDER !== "twilio" ||
      (e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN && e.TWILIO_VERIFY_SERVICE_SID),
    { message: "Con SMS_PROVIDER=twilio servono TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN e TWILIO_VERIFY_SERVICE_SID" },
  )
  .refine(
    (e) => e.STORAGE_PROVIDER !== "r2" || (e.R2_ACCOUNT_ID && e.R2_ACCESS_KEY_ID && e.R2_SECRET_ACCESS_KEY && e.R2_BUCKET),
    { message: "Con STORAGE_PROVIDER=r2 servono R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_BUCKET" },
  );

export type Env = z.infer<typeof schema>;

/** Solo per i test: valida un oggetto qualsiasi con le stesse regole. */
export function validaEnv(valori: Record<string, string | undefined>) {
  return schema.safeParse(valori);
}

let cache: Env | undefined;

export function env(): Env {
  if (!cache) {
    const r = validaEnv(process.env);
    if (!r.success) {
      throw new Error("Configurazione non valida:\n" + r.error.issues.map((i) => `- ${i.path.join(".") || "env"}: ${i.message}`).join("\n"));
    }
    cache = r.data;
  }
  return cache;
}
