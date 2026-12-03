// Istanza unica dell'archivio foto per l'app (solo lato server).
import "server-only";
import path from "node:path";
import { archivioLocale, archivioR2, type ArchivioFoto } from "./archivio-foto";
import { env } from "./env";

let istanza: ArchivioFoto | undefined;

export function archivioFoto(): ArchivioFoto {
  if (!istanza) {
    const e = env();
    istanza =
      e.STORAGE_PROVIDER === "r2"
        ? archivioR2({
            accountId: e.R2_ACCOUNT_ID!,
            accessKeyId: e.R2_ACCESS_KEY_ID!,
            secretAccessKey: e.R2_SECRET_ACCESS_KEY!,
            bucket: e.R2_BUCKET!,
            giurisdizione: e.R2_GIURISDIZIONE === "eu" ? "eu" : undefined,
          })
        : archivioLocale(path.join(process.cwd(), "caricamenti"));
  }
  return istanza;
}
