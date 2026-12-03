// Indirizzi email: validazione, forma "canonica" e blocco degli indirizzi usa-e-getta.
// La forma canonica impedisce di aprire più account con lo stesso indirizzo scritto in modi diversi
// (es. mario.rossi+1@gmail.com e mariorossi@gmail.com sono la stessa casella).
import { isDisposableEmailDomain } from "disposable-email-domains-js";

const FORMA = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})*\.[a-z]{2,24}$/;

// Fornitori che consegnano "nome+qualcosa@" alla casella "nome@"
const CON_ALIAS_PIU = [/^gmail\.com$/, /^googlemail\.com$/, /^(outlook|hotmail|live)\.[a-z.]+$/, /^(icloud|me)\.com$/, /^proton(mail)?\.(me|com)$/];

export type EsitoEmail = { ok: true; email: string } | { ok: false; motivo: "non_valida" | "usa_e_getta" };

export function normalizzaEmail(input: unknown): EsitoEmail {
  if (typeof input !== "string" || input.length > 254) return { ok: false, motivo: "non_valida" };
  const email = input.trim().toLowerCase();
  if (!FORMA.test(email) || email.includes("..") || email.startsWith(".") || email.includes(".@")) {
    return { ok: false, motivo: "non_valida" };
  }

  let [locale, dominio] = email.split("@");
  if (dominio === "googlemail.com") dominio = "gmail.com";
  if (CON_ALIAS_PIU.some((r) => r.test(dominio))) locale = locale.split("+")[0];
  if (dominio === "gmail.com") locale = locale.replaceAll(".", ""); // Gmail ignora i punti
  if (!locale) return { ok: false, motivo: "non_valida" };

  if (isDisposableEmailDomain(dominio)) return { ok: false, motivo: "usa_e_getta" };
  return { ok: true, email: `${locale}@${dominio}` };
}

/** "mariorossi@gmail.com" → "ma•••@gmail.com" */
export function mascheraEmail(email: string): string {
  const [locale, dominio] = email.split("@");
  return `${locale.slice(0, 2)}•••@${dominio}`;
}
