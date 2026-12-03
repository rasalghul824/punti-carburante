// Il "contatto" di un cliente: l'email oppure il numero di cellulare (dopo la migrazione agli SMS).
import { mascheraEmail } from "./email";
import { mascheraCellulare } from "./telefono";

/** Mostra il contatto in forma parziale, per non esporlo per intero sullo schermo. */
export function mascheraContatto(contatto: string): string {
  return contatto.includes("@") ? mascheraEmail(contatto) : mascheraCellulare(contatto);
}

/** Contatto principale di un account: il telefono se verificato, altrimenti l'email. */
export function contattoUtente(u: { phoneNumber: string | null; email: string }): string {
  return u.phoneNumber ?? u.email;
}
