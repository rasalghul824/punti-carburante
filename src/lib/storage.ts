// Salvataggio delle foto degli scontrini.
// In sviluppo: cartella locale "caricamenti/". In produzione: Cloudflare R2 (prossimo step).
import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export async function salvaFoto(foto: Buffer, estensione: string): Promise<string | null> {
  const chiave = `scontrini/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${estensione}`;

  if (process.env.NODE_ENV !== "production") {
    const destinazione = path.join(process.cwd(), "caricamenti", chiave);
    await mkdir(path.dirname(destinazione), { recursive: true });
    await writeFile(destinazione, foto);
    return chiave;
  }

  // TODO step successivo: caricamento su Cloudflare R2
  console.warn("Storage di produzione non ancora configurato: foto non salvata");
  return null;
}
