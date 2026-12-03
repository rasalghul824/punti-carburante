// Invio dei codici di accesso via email.
//  - "smtp": qualsiasi fornitore SMTP (Brevo, Gmail, il provider del tuo dominio…).
//  - "console": SOLO sviluppo, stampa il codice nel terminale. Vietato in produzione.
import nodemailer, { type Transporter } from "nodemailer";

export type ServizioEmail = {
  inviaCodice(email: string, codice: string): Promise<void>;
};

export function postaConsole(): ServizioEmail {
  if (process.env.NODE_ENV === "production") {
    throw new Error("EMAIL_PROVIDER=console non è ammesso in produzione");
  }
  return {
    async inviaCodice(email, codice) {
      console.info(`[SVILUPPO] Codice di accesso per ${email}: ${codice}`);
    },
  };
}

export type ConfigSmtp = { host: string; porta: number; utente: string; password: string; mittente: string };

export function messaggioCodice(codice: string) {
  if (!/^\d{4,8}$/.test(codice)) throw new Error("Codice non valido"); // non finisce mai HTML nella mail
  return {
    subject: `${codice} è il tuo codice di accesso`,
    text: [
      `Il tuo codice di accesso a Punti Carburante è: ${codice}`,
      "",
      "Scade tra 5 minuti. Non condividerlo con nessuno: il personale del distributore non te lo chiederà mai.",
      "Se non hai chiesto tu il codice, ignora questa email.",
    ].join("\n"),
    html:
      `<p>Il tuo codice di accesso a <strong>Punti Carburante</strong> è:</p>` +
      `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${codice}</p>` +
      `<p>Scade tra 5 minuti. Non condividerlo con nessuno: il personale del distributore non te lo chiederà mai.</p>` +
      `<p style="color:#777">Se non hai chiesto tu il codice, ignora questa email.</p>`,
  };
}

export function postaSmtp(cfg: ConfigSmtp, trasporto?: Transporter): ServizioEmail {
  const t =
    trasporto ??
    nodemailer.createTransport({
      host: cfg.host,
      port: cfg.porta,
      secure: cfg.porta === 465, // 465 = TLS diretto; 587 = STARTTLS obbligatorio (sotto)
      requireTLS: cfg.porta !== 465,
      auth: { user: cfg.utente, pass: cfg.password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  return {
    async inviaCodice(email, codice) {
      await t.sendMail({ from: cfg.mittente, to: email, ...messaggioCodice(codice) });
    },
  };
}
