// Archivio delle foto degli scontrini.
//  - Cloudflare R2 in produzione (bucket PRIVATO: le foto non hanno un indirizzo pubblico).
//  - Cartella locale SOLO in sviluppo.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { giornoItaliano } from "./config";

export type ArchivioFoto = {
  salva(chiave: string, contenuto: Buffer, tipo: string): Promise<void>;
  elimina(chiavi: string[]): Promise<void>;
  /** Contenuto della foto (per il pannello admin), oppure null se non esiste più. */
  leggi(chiave: string): Promise<Uint8Array | null>;
};

const ESTENSIONI = ["jpg", "png", "webp"] as const;
export type Estensione = (typeof ESTENSIONI)[number];

// Le chiavi le generiamo noi: qualunque altra forma è un errore (o un tentativo di attacco)
const FORMA_CHIAVE = /^scontrini\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export function nuovaChiaveFoto(estensione: Estensione, adesso: Date = new Date()): string {
  if (!ESTENSIONI.includes(estensione)) throw new Error("Estensione non ammessa");
  return `scontrini/${giornoItaliano(adesso)}/${randomUUID()}.${estensione}`;
}

export function chiaveValida(chiave: string): boolean {
  return FORMA_CHIAVE.test(chiave);
}

function controllaChiavi(chiavi: string[]): void {
  const errata = chiavi.find((c) => !chiaveValida(c));
  if (errata !== undefined) throw new Error("Chiave foto non valida");
}

/** Tipo del file dedotto dall'estensione della chiave (che generiamo noi). */
export function tipoDaChiave(chiave: string): string {
  if (chiave.endsWith(".png")) return "image/png";
  if (chiave.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export type ConfigR2 = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** "eu" se il bucket è stato creato con giurisdizione Unione Europea (dati garantiti in UE) */
  giurisdizione?: "eu";
};

export function endpointR2(cfg: Pick<ConfigR2, "accountId" | "giurisdizione">): string {
  // L'Account ID di Cloudflare è di 32 caratteri esadecimali: qualsiasi altra cosa è un errore
  if (!/^[0-9a-f]{32}$/.test(cfg.accountId)) throw new Error("R2_ACCOUNT_ID non valido (32 caratteri 0-9 a-f)");
  const regione = cfg.giurisdizione ? `.${cfg.giurisdizione}` : "";
  return `https://${cfg.accountId}${regione}.r2.cloudflarestorage.com`;
}

export function archivioR2(cfg: ConfigR2, client?: S3Client): ArchivioFoto {
  const s3 =
    client ??
    new S3Client({
      region: "auto",
      endpoint: endpointR2(cfg),
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });

  return {
    async salva(chiave, contenuto, tipo) {
      controllaChiavi([chiave]);
      await s3.send(
        new PutObjectCommand({
          Bucket: cfg.bucket,
          Key: chiave,
          Body: contenuto,
          ContentType: tipo,
          CacheControl: "private, no-store",
        }),
      );
    },
    async elimina(chiavi) {
      controllaChiavi(chiavi);
      // R2/S3 accettano al massimo 1000 chiavi per richiesta
      for (let i = 0; i < chiavi.length; i += 1000) {
        const blocco = chiavi.slice(i, i + 1000);
        const r = await s3.send(
          new DeleteObjectsCommand({
            Bucket: cfg.bucket,
            Delete: { Objects: blocco.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        if (r.Errors?.length) throw new Error(`R2: ${r.Errors.length} foto non eliminate`);
      }
    },
    async leggi(chiave) {
      controllaChiavi([chiave]);
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: chiave }));
        return r.Body ? await r.Body.transformToByteArray() : null;
      } catch (err) {
        if (err instanceof Error && err.name === "NoSuchKey") return null;
        throw err;
      }
    },
  };
}

export function archivioLocale(cartella: string): ArchivioFoto {
  if (process.env.NODE_ENV === "production") {
    throw new Error("STORAGE_PROVIDER=locale non è ammesso in produzione");
  }
  const percorso = (chiave: string) => path.join(cartella, chiave);
  return {
    async salva(chiave, contenuto) {
      controllaChiavi([chiave]);
      await mkdir(path.dirname(percorso(chiave)), { recursive: true });
      await writeFile(percorso(chiave), contenuto, { flag: "wx" }); // mai sovrascrivere
    },
    async elimina(chiavi) {
      controllaChiavi(chiavi);
      await Promise.all(chiavi.map((c) => rm(percorso(c), { force: true })));
    },
    async leggi(chiave) {
      controllaChiavi([chiave]);
      try {
        return await readFile(percorso(chiave));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
  };
}
