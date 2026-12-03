// Configurazione di Better Auth: accesso con codice usa-e-getta (via email oppure SMS), niente password.
// Entrambi i canali sono configurati; quale si usa lo decide METODO_ACCESSO (src/lib/servizio-accesso.ts).
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, phoneNumber } from "better-auth/plugins";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";
import type { ServizioOtp } from "./sms";
import { normalizzaCellulare } from "./telefono";

export type OpzioniAuth = {
  db: Db;
  /** Invio codici via SMS (obbligatorio se METODO_ACCESSO=sms) */
  servizioOtp?: ServizioOtp;
  segreto: string;
  urlBase: string;
  produzione: boolean;
  headerIp: string;
};

const GIORNO = 60 * 60 * 24;

const CODICE = { lunghezza: 6, durataSecondi: 5 * 60, tentativi: 3 } as const;

function nonConfigurato(canale: string): never {
  throw new Error(`Canale ${canale} non configurato`);
}

export function creaAuth(o: OpzioniAuth) {
  const verifica = o.servizioOtp?.verifica?.bind(o.servizioOtp);

  return betterAuth({
    database: drizzleAdapter(o.db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    secret: o.segreto,
    baseURL: o.urlBase,
    trustedOrigins: [o.urlBase],
    emailAndPassword: { enabled: false },
    session: { expiresIn: 30 * GIORNO, updateAge: GIORNO },
    // I limiti di frequenza sono gestiti dal nostro codice (src/lib/servizio-accesso.ts)
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    advanced: {
      cookiePrefix: "pc",
      useSecureCookies: o.produzione,
      ipAddress: { ipAddressHeaders: [o.headerIp] },
    },
    plugins: [
      emailOTP({
        otpLength: CODICE.lunghezza,
        expiresIn: CODICE.durataSecondi,
        allowedAttempts: CODICE.tentativi,
        storeOTP: "hashed", // nel database solo l'impronta del codice: illeggibile anche in caso di furto
        // Non usato: il codice viene creato con createVerificationOTP e l'email la inviamo noi,
        // aspettando l'esito (Better Auth la invierebbe "in sottofondo", ignorando gli errori).
        sendVerificationOTP: async () => {
          throw new Error("Invio email gestito da servizio-accesso.ts");
        },
      }),
      phoneNumber({
        otpLength: CODICE.lunghezza,
        expiresIn: CODICE.durataSecondi,
        allowedAttempts: CODICE.tentativi,
        phoneNumberValidator: (n) => normalizzaCellulare(n) === n,
        sendOTP: ({ phoneNumber: telefono, code }) => (o.servizioOtp ?? nonConfigurato("sms")).invia(telefono, code),
        ...(verifica && { verifyOTP: ({ phoneNumber: telefono, code }) => verifica(telefono, code) }),
        signUpOnVerification: {
          // Better Auth richiede un'email: ne usiamo una tecnica, non raggiungibile (.invalid)
          getTempEmail: (telefono) => `${telefono.replace(/\D/g, "")}@telefono.invalid`,
          getTempName: () => "Cliente",
        },
      }),
      nextCookies(), // deve restare l'ultimo plugin
    ],
  });
}

export type Auth = ReturnType<typeof creaAuth>;
