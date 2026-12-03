import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DeleteObjectsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";
import { archivioLocale, archivioR2, chiaveValida, endpointR2, nuovaChiaveFoto } from "@/lib/archivio-foto";
import { validaEnv } from "@/lib/env";
import { eseguiManutenzione } from "@/lib/manutenzione";
import { estraiCampi } from "@/lib/ocr";
import { ErroreArchivio, ErroreLettura, elaboraScontrino } from "@/lib/servizio-caricamento";
import { bearerValido } from "@/lib/sicurezza-http";
import { archivioInMemoria } from "./aiuti-archivio";
import { creaCliente, creaDbDiTest } from "./aiuti-db";

const JPEG = { tipo: "image/jpeg", estensione: "jpg" as const };
const PIVA = "01234567890";

describe("chiavi delle foto", () => {
  it("formato scontrini/AAAA-MM-GG/uuid.estensione, giorno italiano", () => {
    const k = nuovaChiaveFoto("jpg", new Date("2026-12-02T23:30:00Z")); // 00:30 del 3 in Italia
    expect(k).toMatch(/^scontrini\/2026-12-03\/[0-9a-f-]{36}\.jpg$/);
    expect(chiaveValida(k)).toBe(true);
  });
  it("chiavi sempre diverse", () => expect(nuovaChiaveFoto("jpg")).not.toBe(nuovaChiaveFoto("jpg")));
  it.each(["../../etc/passwd", "scontrini/2026-12-03/../../x.jpg", "scontrini/2026-12-03/abc.jpg", "scontrini/2026-12-03/" + "a".repeat(36) + ".exe", ""])(
    "rifiuta chiave pericolosa o malformata: %s",
    (k) => expect(chiaveValida(k)).toBe(false),
  );
  it("estensione non ammessa", () => expect(() => nuovaChiaveFoto("svg" as never)).toThrow());
});

describe("indirizzo R2", () => {
  it("standard e con giurisdizione UE", () => {
    const id = "0123456789abcdef0123456789abcdef";
    expect(endpointR2({ accountId: id })).toBe(`https://${id}.r2.cloudflarestorage.com`);
    expect(endpointR2({ accountId: id, giurisdizione: "eu" })).toBe(`https://${id}.eu.r2.cloudflarestorage.com`);
  });
  it.each(["evil.com/", "abc", "0123456789ABCDEF0123456789ABCDEF", ""])("account id non valido rifiutato: %j", (id) => {
    expect(() => endpointR2({ accountId: id })).toThrow(/non valido/);
  });
});

describe("archivio R2", () => {
  const s3 = mockClient(S3Client);
  beforeEach(() => s3.reset());
  const cfg = { accountId: "0123456789abcdef0123456789abcdef", accessKeyId: "k", secretAccessKey: "s", bucket: "scontrini-bucket" };

  it("salva nel bucket privato con tipo e cache privata", async () => {
    s3.on(PutObjectCommand).resolves({});
    const chiave = nuovaChiaveFoto("jpg");
    await archivioR2(cfg, new S3Client({})).salva(chiave, Buffer.from("x"), "image/jpeg");
    const input = s3.commandCalls(PutObjectCommand)[0].args[0].input;
    expect(input).toMatchObject({ Bucket: "scontrini-bucket", Key: chiave, ContentType: "image/jpeg", CacheControl: "private, no-store" });
    expect(input).not.toHaveProperty("ACL"); // niente accesso pubblico
  });

  it("elimina a blocchi da 1000", async () => {
    s3.on(DeleteObjectsCommand).resolves({});
    const chiavi = Array.from({ length: 2500 }, () => nuovaChiaveFoto("png"));
    await archivioR2(cfg, new S3Client({})).elimina(chiavi);
    const blocchi = s3.commandCalls(DeleteObjectsCommand).map((c) => c.args[0].input.Delete!.Objects!.length);
    expect(blocchi).toEqual([1000, 1000, 500]);
  });

  it("segnala le cancellazioni fallite", async () => {
    s3.on(DeleteObjectsCommand).resolves({ Errors: [{ Key: "x", Code: "AccessDenied" }] });
    await expect(archivioR2(cfg, new S3Client({})).elimina([nuovaChiaveFoto("jpg")])).rejects.toThrow(/non eliminate/);
  });

  it("non accetta chiavi fuori formato", async () => {
    await expect(archivioR2(cfg, new S3Client({})).salva("../segreto", Buffer.from("x"), "image/jpeg")).rejects.toThrow(/non valida/);
    expect(s3.calls()).toHaveLength(0);
  });
});

describe("archivio locale (solo sviluppo)", () => {
  let cartella: string;
  beforeEach(async () => (cartella = await mkdtemp(path.join(tmpdir(), "foto-"))));
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(cartella, { recursive: true, force: true });
  });

  it("salva ed elimina", async () => {
    const a = archivioLocale(cartella);
    const k = nuovaChiaveFoto("jpg");
    await a.salva(k, Buffer.from("ciao"), "image/jpeg");
    expect(await readFile(path.join(cartella, k), "utf8")).toBe("ciao");
    await a.elimina([k]);
    await expect(stat(path.join(cartella, k))).rejects.toThrow();
  });
  it("non sovrascrive mai un file esistente", async () => {
    const a = archivioLocale(cartella);
    const k = nuovaChiaveFoto("jpg");
    await a.salva(k, Buffer.from("1"), "image/jpeg");
    await expect(a.salva(k, Buffer.from("2"), "image/jpeg")).rejects.toThrow();
  });
  it("vietato in produzione", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => archivioLocale(cartella)).toThrow(/produzione/);
  });
});

describe("elaboraScontrino (foto → OCR → punti)", () => {
  let db: Db;
  let clienteId: string;
  beforeEach(async () => {
    db = await creaDbDiTest();
    clienteId = (await creaCliente(db)).id;
  });
  const adesso = new Date("2026-11-27T18:00:00Z");
  const testo = "P.IVA 01234567890\nLITRI 42,35\nEUR/L 1,709\nTOTALE 72,38\n27/11/2026 18:42\nN. OPERAZIONE 77";
  const contenuto = Buffer.from("foto");

  it("caso normale: foto salvata e collegata allo scontrino", async () => {
    const { archivio, file } = archivioInMemoria();
    const r = await elaboraScontrino({ db, archivio, leggi: async () => estraiCampi(testo), partitaIvaImpianto: PIVA, adesso: () => adesso }, { clienteId, contenuto, immagine: JPEG });
    expect(r.esito).toBe("approvato");
    const [s] = await db.select().from(schema.scontrini).where(eq(schema.scontrini.id, r.scontrinoId!));
    expect(file.has(s.fotoChiave!)).toBe(true);
  });

  it("se l'archivio non funziona, l'OCR non viene chiamato (non si paga)", async () => {
    const leggi = vi.fn();
    const { archivio } = archivioInMemoria({ falliscaSalva: true });
    await expect(elaboraScontrino({ db, archivio, leggi, partitaIvaImpianto: PIVA }, { clienteId, contenuto, immagine: JPEG })).rejects.toBeInstanceOf(ErroreArchivio);
    expect(leggi).not.toHaveBeenCalled();
  });

  it("se l'OCR fallisce, la foto viene eliminata", async () => {
    const { archivio, file } = archivioInMemoria();
    await expect(
      elaboraScontrino({ db, archivio, leggi: async () => { throw new Error("timeout"); }, partitaIvaImpianto: PIVA }, { clienteId, contenuto, immagine: JPEG }),
    ).rejects.toBeInstanceOf(ErroreLettura);
    expect(file.size).toBe(0);
  });

  it("se lo scontrino non viene registrato (doppio invio simultaneo), la foto viene eliminata", async () => {
    const { archivio, file } = archivioInMemoria();
    const dip = { db, archivio, leggi: async () => estraiCampi(testo), partitaIvaImpianto: PIVA, adesso: () => adesso };
    const esiti = await Promise.all([
      elaboraScontrino(dip, { clienteId, contenuto, immagine: JPEG }),
      elaboraScontrino(dip, { clienteId, contenuto, immagine: JPEG }),
    ]);
    const registrati = await db.select().from(schema.scontrini);
    // Ogni foto rimasta deve appartenere a uno scontrino registrato
    expect([...file.keys()].sort()).toEqual(registrati.map((s) => s.fotoChiave).sort());
    expect(esiti.filter((e) => e.esito === "approvato")).toHaveLength(1);
  });
});

describe("manutenzione notturna", () => {
  it("elimina le foto vecchie tranne quelle in revisione, e pulisce codici/sessioni scaduti", async () => {
    const db = await creaDbDiTest();
    const c = await creaCliente(db);
    const { archivio, file } = archivioInMemoria();
    const adesso = new Date("2026-12-03T03:00:00Z");
    const giorniFa = (n: number) => new Date(adesso.getTime() - n * 86_400_000);

    const crea = async (stato: "approvato" | "in_revisione" | "rifiutato", caricatoIl: Date, giorno: string) => {
      const chiave = nuovaChiaveFoto("jpg");
      file.set(chiave, Buffer.from("x"));
      await db.insert(schema.scontrini).values({ clienteId: c.id, stato, giornoCaricamento: giorno, caricatoIl, fotoChiave: chiave });
      return chiave;
    };
    const vecchiaApprovata = await crea("approvato", giorniFa(100), "2026-08-25");
    const vecchiaRifiutata = await crea("rifiutato", giorniFa(95), "2026-08-30");
    const vecchiaInRevisione = await crea("in_revisione", giorniFa(120), "2026-08-05");
    const recente = await crea("approvato", giorniFa(10), "2026-11-23");

    await db.insert(schema.verification).values([
      { id: "v1", identifier: "a", value: "1", expiresAt: giorniFa(1) },
      { id: "v2", identifier: "b", value: "2", expiresAt: new Date(adesso.getTime() + 60_000) },
    ]);

    const r = await eseguiManutenzione(db, archivio, { giorniConservazione: 90, adesso });
    expect(r.fotoEliminate).toBe(2);
    expect(file.has(vecchiaApprovata)).toBe(false);
    expect(file.has(vecchiaRifiutata)).toBe(false);
    expect(file.has(vecchiaInRevisione)).toBe(true);
    expect(file.has(recente)).toBe(true);
    const chiaviNelDb = (await db.select().from(schema.scontrini)).map((s) => s.fotoChiave).filter(Boolean);
    expect(chiaviNelDb.sort()).toEqual([vecchiaInRevisione, recente].sort());
    expect((await db.select().from(schema.verification)).map((v) => v.id)).toEqual(["v2"]);
  });

  it("se la cancellazione su R2 fallisce, i riferimenti restano (si riprova la notte dopo)", async () => {
    const db = await creaDbDiTest();
    const c = await creaCliente(db);
    const { archivio } = archivioInMemoria({ falliscaElimina: true });
    const chiave = nuovaChiaveFoto("jpg");
    await db.insert(schema.scontrini).values({ clienteId: c.id, stato: "approvato", giornoCaricamento: "2026-01-01", caricatoIl: new Date("2026-01-01"), fotoChiave: chiave });
    await expect(eseguiManutenzione(db, archivio, { giorniConservazione: 90 })).rejects.toThrow();
    const [s] = await db.select().from(schema.scontrini);
    expect(s.fotoChiave).toBe(chiave);
  });
});

describe("protezione dell'endpoint di manutenzione", () => {
  const segreto = "s".repeat(40);
  it("accetta solo il segreto giusto", () => {
    expect(bearerValido(`Bearer ${segreto}`, segreto)).toBe(true);
    expect(bearerValido(`Bearer ${segreto}x`, segreto)).toBe(false);
    expect(bearerValido(segreto, segreto)).toBe(false);
    expect(bearerValido(null, segreto)).toBe(false);
  });
  it("senza segreto configurato rifiuta tutto (anche 'Bearer undefined')", () => {
    expect(bearerValido("Bearer undefined", undefined)).toBe(false);
    expect(bearerValido("Bearer ", "")).toBe(false);
  });
});

describe("validazione configurazione", () => {
  const base = { BETTER_AUTH_SECRET: "x".repeat(32), BETTER_AUTH_URL: "https://punti.it", EMAIL_PROVIDER: "console", STORAGE_PROVIDER: "locale" };
  it("configurazione minima valida, conservazione foto 90 giorni di default", () => {
    const r = validaEnv(base);
    expect(r.success && r.data.FOTO_CONSERVAZIONE_GIORNI).toBe(90);
  });
  it("R2 senza credenziali: errore chiaro", () => {
    const r = validaEnv({ ...base, STORAGE_PROVIDER: "r2" });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toMatch(/R2_BUCKET/);
  });
  it("CRON_SECRET troppo corto rifiutato", () => expect(validaEnv({ ...base, CRON_SECRET: "corto" }).success).toBe(false));
  it("segreto di accesso corto rifiutato", () => expect(validaEnv({ ...base, BETTER_AUTH_SECRET: "corto" }).success).toBe(false));
  it("Twilio senza credenziali rifiutato", () => expect(validaEnv({ ...base, SMS_PROVIDER: "twilio" }).success).toBe(false));
  it("accesso via email di default; SMTP senza credenziali rifiutato", () => {
    const r = validaEnv(base);
    expect(r.success && r.data.METODO_ACCESSO).toBe("email");
    expect(validaEnv({ ...base, EMAIL_PROVIDER: "smtp" }).success).toBe(false);
    expect(validaEnv({ ...base, EMAIL_PROVIDER: undefined }).success).toBe(false);
  });
  it("passaggio agli SMS: serve SMS_PROVIDER", () => {
    expect(validaEnv({ ...base, METODO_ACCESSO: "sms" }).success).toBe(false);
    expect(validaEnv({ ...base, METODO_ACCESSO: "sms", SMS_PROVIDER: "console" }).success).toBe(true);
  });
});
