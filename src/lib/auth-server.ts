// Istanza unica di Better Auth per l'app (solo lato server).
import "server-only";
import { db } from "@/db";
import { creaAuth, type Auth } from "./auth";
import { env } from "./env";
import { servizioConsole, servizioTwilioVerify } from "./sms";
import type { Dipendenze } from "./servizio-accesso";

let istanza: Auth | undefined;

export function auth(): Auth {
  if (!istanza) {
    const e = env();
    const servizioOtp =
      e.SMS_PROVIDER === "twilio"
        ? servizioTwilioVerify({
            accountSid: e.TWILIO_ACCOUNT_SID!,
            authToken: e.TWILIO_AUTH_TOKEN!,
            verifyServiceSid: e.TWILIO_VERIFY_SERVICE_SID!,
          })
        : servizioConsole();
    istanza = creaAuth({
      db,
      servizioOtp,
      segreto: e.BETTER_AUTH_SECRET,
      urlBase: e.BETTER_AUTH_URL,
      produzione: process.env.NODE_ENV === "production",
      headerIp: e.IP_HEADER,
    });
  }
  return istanza;
}

export function dipendenzeAccesso(): Dipendenze {
  return { db, auth: auth(), limiteSmsGiornaliero: env().LIMITE_SMS_GIORNALIERO };
}
