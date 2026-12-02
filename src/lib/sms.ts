// Invio e verifica dei codici via SMS.
//  - "twilio": produzione, usa Twilio Verify (genera, invia e controlla il codice, con protezione antifrode).
//  - "console": SOLO sviluppo, stampa il codice nel terminale. Vietato in produzione.

export type ServizioOtp = {
  /** Invia il codice. `codice` è quello generato da Better Auth (ignorato da Twilio Verify). */
  invia(telefono: string, codice: string): Promise<void>;
  /** Se presente, la verifica del codice è delegata al fornitore. */
  verifica?(telefono: string, codice: string): Promise<boolean>;
};

export class ErroreSms extends Error {}

export function servizioConsole(): ServizioOtp {
  if (process.env.NODE_ENV === "production") {
    throw new Error("SMS_PROVIDER=console non è ammesso in produzione");
  }
  return {
    async invia(telefono, codice) {
      console.info(`[SVILUPPO] Codice di accesso per ${telefono}: ${codice}`);
    },
  };
}

type ConfigTwilio = { accountSid: string; authToken: string; verifyServiceSid: string };

export function servizioTwilioVerify(cfg: ConfigTwilio, fetchFn: typeof fetch = fetch): ServizioOtp {
  const base = `https://verify.twilio.com/v2/Services/${encodeURIComponent(cfg.verifyServiceSid)}`;
  const autorizzazione = "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64");

  async function chiama(percorso: string, campi: Record<string, string>): Promise<Response> {
    return fetchFn(`${base}${percorso}`, {
      method: "POST",
      headers: { Authorization: autorizzazione, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(campi),
      signal: AbortSignal.timeout(10_000),
    });
  }

  return {
    async invia(telefono) {
      const r = await chiama("/Verifications", { To: telefono, Channel: "sms", Locale: "it" });
      if (!r.ok) throw new ErroreSms(`Twilio: invio non riuscito (${r.status})`);
    },
    async verifica(telefono, codice) {
      const r = await chiama("/VerificationCheck", { To: telefono, Code: codice });
      // 404 = verifica scaduta, già usata o troppi tentativi → codice non valido
      if (r.status === 404) return false;
      if (!r.ok) throw new ErroreSms(`Twilio: verifica non riuscita (${r.status})`);
      const dati = (await r.json()) as { status?: string };
      return dati.status === "approved";
    },
  };
}
