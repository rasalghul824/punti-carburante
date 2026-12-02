// Accettiamo solo cellulari italiani: riduce il rischio di frodi SMS verso numeri esteri a pagamento.

const CELLULARE_ITALIANO = /^\+393\d{8,9}$/;

/**
 * Normalizza un numero inserito dall'utente nel formato +393XXXXXXXXX.
 * Restituisce null se non è un cellulare italiano valido.
 * Esempi accettati: "333 123 4567", "+39 333-1234567", "0039 3331234567".
 */
export function normalizzaCellulare(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 25) return null;
  let cifre = input.trim().replace(/[\s.\-()/]/g, "");
  if (cifre.startsWith("0039")) cifre = "+39" + cifre.slice(4);
  else if (/^3\d{8,9}$/.test(cifre)) cifre = "+39" + cifre;
  return CELLULARE_ITALIANO.test(cifre) ? cifre : null;
}

/** "+393331234567" → "+39 333 ••• 4567" (per non mostrare il numero intero) */
export function mascheraCellulare(telefono: string): string {
  return `${telefono.slice(0, 3)} ${telefono.slice(3, 6)} ••• ${telefono.slice(-4)}`;
}
