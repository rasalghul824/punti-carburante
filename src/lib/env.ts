// Lettura e validazione delle variabili d'ambiente: se manca qualcosa, l'app si ferma
// subito con un messaggio chiaro invece di comportarsi in modo imprevisto.
import * as z from "zod";

const schema = z
  .object({
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET deve avere almeno 32 caratteri"),
    BETTER_AUTH_URL: z.url(),
    SMS_PROVIDER: z.enum(["twilio", "console"]),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_VERIFY_SERVICE_SID: z.string().optional(),
    LIMITE_SMS_GIORNALIERO: z.coerce.number().int().positive().default(300),
    IP_HEADER: z.string().default("x-forwarded-for"),
  })
  .refine(
    (e) =>
      e.SMS_PROVIDER !== "twilio" ||
      (e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN && e.TWILIO_VERIFY_SERVICE_SID),
    { message: "Con SMS_PROVIDER=twilio servono TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN e TWILIO_VERIFY_SERVICE_SID" },
  );

export type Env = z.infer<typeof schema>;

let cache: Env | undefined;

export function env(): Env {
  if (!cache) {
    const r = schema.safeParse(process.env);
    if (!r.success) {
      throw new Error("Configurazione non valida:\n" + r.error.issues.map((i) => `- ${i.path.join(".") || "env"}: ${i.message}`).join("\n"));
    }
    cache = r.data;
  }
  return cache;
}
