import { isIP } from "node:net";

/**
 * IP del cliente, letto dall'header impostato dal proxy/hosting (es. Vercel).
 * ⚠️ Usare solo un header che il proxy SOVRASCRIVE: altrimenti il client potrebbe falsificarlo.
 */
export function ipDaHeaders(headers: Headers, nomeHeader: string): string | null {
  const valore = headers.get(nomeHeader)?.split(",")[0]?.trim();
  return valore && isIP(valore) ? valore : null;
}
