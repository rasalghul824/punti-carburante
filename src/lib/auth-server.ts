// Istanza unica di Better Auth per l'app (solo lato server).
import "server-only";
import { db } from "@/db";
import { creaAuth, type Auth } from "./auth";
import { env, type Env } from "./env";
import { postaConsole, postaSmtp, type ServizioEmail } from "./posta";
import { servizioConsole, servizioTwilioVerify, type ServizioOtp } from "./sms";
import type { Dipendenze } from "./servizio-accesso";

let istanza: Auth | undefined;

let posta: ServizioEmail | undefined;

function postaServer(e: Env): ServizioEmail | undefined {
  posta ??= creaPosta(e);
  return posta;
}

function creaPosta(e: Env): ServizioEmail | undefined {
  if (e.EMAIL_PROVIDER === "smtp") {
    return postaSmtp({
      host: e.SMTP_HOST!,
      porta: e.SMTP_PORTA,
      utente: e.SMTP_UTENTE!,
      password: e.SMTP_PASSWORD!,
      mittente: e.EMAIL_MITTENTE!,
    });
  }
  return e.EMAIL_PROVIDER === "console" ? postaConsole() : undefined;
}

function servizioSms(e: Env): ServizioOtp | undefined {
  if (e.SMS_PROVIDER === "twilio") {
    return servizioTwilioVerify({
      accountSid: e.TWILIO_ACCOUNT_SID!,
      authToken: e.TWILIO_AUTH_TOKEN!,
      verifyServiceSid: e.TWILIO_VERIFY_SERVICE_SID!,
    });
  }
  return e.SMS_PROVIDER === "console" ? servizioConsole() : undefined;
}

export function auth(): Auth {
  if (!istanza) {
    const e = env();
    istanza = creaAuth({
      db,
      servizioOtp: servizioSms(e),
      segreto: e.BETTER_AUTH_SECRET,
      urlBase: e.BETTER_AUTH_URL,
      produzione: process.env.NODE_ENV === "production",
      headerIp: e.IP_HEADER,
    });
  }
  return istanza;
}

export function dipendenzeAccesso(): Dipendenze {
  const e = env();
  return {
    db,
    auth: auth(),
    canale: e.METODO_ACCESSO,
    servizioEmail: postaServer(e),
    limiteCodiciGiornaliero: e.LIMITE_CODICI_GIORNALIERO,
  };
}
