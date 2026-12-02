// Configurazione di Better Auth: accesso SOLO con cellulare + codice SMS, niente password.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { phoneNumber } from "better-auth/plugins";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";
import type { ServizioOtp } from "./sms";
import { normalizzaCellulare } from "./telefono";

export type OpzioniAuth = {
  db: Db;
  servizioOtp: ServizioOtp;
  segreto: string;
  urlBase: string;
  produzione: boolean;
  headerIp: string;
};

const GIORNO = 60 * 60 * 24;

export function creaAuth(o: OpzioniAuth) {
  const verifica = o.servizioOtp.verifica?.bind(o.servizioOtp);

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
      phoneNumber({
        otpLength: 6,
        expiresIn: 5 * 60,
        allowedAttempts: 3,
        phoneNumberValidator: (n) => normalizzaCellulare(n) === n,
        sendOTP: ({ phoneNumber: telefono, code }) => o.servizioOtp.invia(telefono, code),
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
