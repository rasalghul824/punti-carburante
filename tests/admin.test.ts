import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Cliente } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { nuovaChiaveFoto } from "@/lib/archivio-foto";
import {
  MESSAGGI_ADMIN,
  approvaScontrino,
  buoniConvalidati,
  dettaglioCliente,
  elencoClienti,
  fotoScontrino,
  leggiLitri,
  leggiPuntiRettifica,
  rettificaPunti,
  rifiutaScontrino,
  scontriniInRevisione,
  statistiche,
} from "@/lib/servizio-admin";
import { nuovoCodiceBuono } from "@/lib/servizio-scontrini";
import { archivioInMemoria } from "./aiuti-archivio";
import { creaCliente, creaDbDiTest } from "./aiuti-db";

let db: Db;
let admin: Cliente;
let operatore: Cliente;
let mario: Cliente;

async function conRuolo(c: Cliente, ruolo: "operatore" | "admin") {
  const [r] = await db.update(schema.clienti).set({ ruolo }).where(eq(schema.clienti.id, c.id)).returning();
  return r;
}
async function saldo(id: string) {
  const [c] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, id));
  return c.saldoPunti;
}
async function inRevisione(clienteId: string, giorno = "2026-12-03", extra: Partial<typeof schema.scontrini.$inferInsert> = {}) {
  const [s] = await db
    .insert(schema.scontrini)
    .values({ clienteId, stato: "in_revisione", giornoCaricamento: giorno, litri: "42.35", motivi: ["Litri, prezzo e importo non tornano"], ...extra })
    .returning();
  return s;
}

beforeEach(async () => {
  db = await creaDbDiTest();
  admin = await conRuolo(await creaCliente(db), "admin");
  operatore = await conRuolo(await creaCliente(db), "operatore");
  mario = await creaCliente(db, "+393337778888");
});

describe("validazione input", () => {
  it.each([["42,35", 42.35], ["42.35", 42.35], ["100", 100], [" 7,5 ", 7.5], [500, 500]])("litri %j → %j", (v, atteso) =>
    expect(leggiLitri(v)).toBe(atteso));
  it.each([["0"], ["-5"], ["501"], ["abc"], ["1e3"], ["42,355"], ["Infinity"], [null], [""]])("litri non validi: %j", (v) =>
    expect(leggiLitri(v)).toBeNull());
  it.each([["50", 50], ["-20", -20], ["+5", 5]])("punti %j → %j", (v, atteso) => expect(leggiPuntiRettifica(v)).toBe(atteso));
  it.each([["0"], ["1.5"], ["10001"], ["abc"], ["1e3"], [""], [null]])("punti non validi: %j", (v) =>
    expect(leggiPuntiRettifica(v)).toBeNull());
});

describe("approvaScontrino", () => {
  it("approva con i litri corretti, accredita i punti e registra chi l'ha fatto", async () => {
    const s = await inRevisione(mario.id);
    const r = await approvaScontrino(db, admin, { scontrinoId: s.id, litri: "40,10" });
    expect(r).toEqual({ ok: true, punti: 40, buoniEmessi: 0 });
    expect(await saldo(mario.id)).toBe(40);
    const [agg] = await db.select().from(schema.scontrini).where(eq(schema.scontrini.id, s.id));
    expect(agg).toMatchObject({ stato: "approvato", litri: "40.10", puntiAccreditati: 40, revisionatoDa: admin.id });
    const [m] = await db.select().from(schema.movimentiPunti).where(eq(schema.movimentiPunti.clienteId, mario.id));
    expect(m).toMatchObject({ punti: 40, autoreId: admin.id, scontrinoId: s.id });
  });

  it("emette il buono se si superano i 500 punti", async () => {
    await db.update(schema.clienti).set({ saldoPunti: 480 }).where(eq(schema.clienti.id, mario.id));
    const s = await inRevisione(mario.id);
    expect(await approvaScontrino(db, admin, { scontrinoId: s.id, litri: "42" })).toMatchObject({ ok: true, buoniEmessi: 1 });
    expect(await saldo(mario.id)).toBe(22);
  });

  it("non si può approvare due volte (nemmeno con due admin insieme)", async () => {
    const s = await inRevisione(mario.id);
    const altroAdmin = await conRuolo(await creaCliente(db), "admin");
    const esiti = await Promise.all([
      approvaScontrino(db, admin, { scontrinoId: s.id, litri: "40" }),
      approvaScontrino(db, altroAdmin, { scontrinoId: s.id, litri: "40" }),
    ]);
    expect(esiti.filter((e) => e.ok)).toHaveLength(1);
    expect(await saldo(mario.id)).toBe(40);
  });

  it("solo gli admin (non operatori, non clienti)", async () => {
    const s = await inRevisione(mario.id);
    for (const persona of [operatore, mario]) {
      expect(await approvaScontrino(db, persona, { scontrinoId: s.id, litri: "40" })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.nonAutorizzato });
    }
    expect(await saldo(mario.id)).toBe(0);
  });

  it("scontrini già approvati o rifiutati non si toccano", async () => {
    const [s] = await db.insert(schema.scontrini).values({ clienteId: mario.id, stato: "rifiutato", giornoCaricamento: "2026-12-01" }).returning();
    expect(await approvaScontrino(db, admin, { scontrinoId: s.id, litri: "40" })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.giaRevisionato });
  });

  it("id malformato o litri assurdi", async () => {
    const s = await inRevisione(mario.id);
    expect((await approvaScontrino(db, admin, { scontrinoId: "1 OR 1=1", litri: "40" })).ok).toBe(false);
    expect(await approvaScontrino(db, admin, { scontrinoId: s.id, litri: "99999" })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.litri });
  });
});

describe("rifiutaScontrino", () => {
  it("rifiuta con motivo, nessun punto, registra l'admin", async () => {
    const s = await inRevisione(mario.id);
    expect(await rifiutaScontrino(db, admin, { scontrinoId: s.id, motivo: "  Scontrino   di un altro impianto " })).toEqual({ ok: true });
    const [agg] = await db.select().from(schema.scontrini).where(eq(schema.scontrini.id, s.id));
    expect(agg).toMatchObject({ stato: "rifiutato", motivi: ["Scontrino di un altro impianto"], revisionatoDa: admin.id });
    expect(await saldo(mario.id)).toBe(0);
  });
  it("motivo obbligatorio", async () => {
    const s = await inRevisione(mario.id);
    expect(await rifiutaScontrino(db, admin, { scontrinoId: s.id, motivo: "  " })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.motivo });
  });
  it("solo admin", async () => {
    const s = await inRevisione(mario.id);
    expect((await rifiutaScontrino(db, operatore, { scontrinoId: s.id, motivo: "boh boh" })).ok).toBe(false);
  });
});

describe("rettificaPunti", () => {
  it("aggiunge punti con nota e autore", async () => {
    expect(await rettificaPunti(db, admin, { clienteId: mario.id, punti: "50", nota: "Scontrino perso, verificato in cassa" })).toEqual({ ok: true, saldo: 50, buoniEmessi: 0 });
    const [m] = await db.select().from(schema.movimentiPunti).where(eq(schema.movimentiPunti.clienteId, mario.id));
    expect(m).toMatchObject({ tipo: "rettifica", punti: 50, autoreId: admin.id, nota: "Scontrino perso, verificato in cassa" });
  });
  it("toglie punti ma mai sotto zero", async () => {
    await rettificaPunti(db, admin, { clienteId: mario.id, punti: "30", nota: "accredito" });
    expect(await rettificaPunti(db, admin, { clienteId: mario.id, punti: "-31", nota: "errore" })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.saldoInsufficiente });
    expect(await rettificaPunti(db, admin, { clienteId: mario.id, punti: "-30", nota: "errore" })).toMatchObject({ ok: true, saldo: 0 });
  });
  it("arrivando a 500 emette il buono", async () => {
    expect(await rettificaPunti(db, admin, { clienteId: mario.id, punti: "510", nota: "Promo inaugurazione" })).toEqual({ ok: true, saldo: 10, buoniEmessi: 1 });
  });
  it("lo storico movimenti torna sempre col saldo", async () => {
    await rettificaPunti(db, admin, { clienteId: mario.id, punti: "700", nota: "test" });
    await rettificaPunti(db, admin, { clienteId: mario.id, punti: "-100", nota: "test" });
    const movimenti = await db.select().from(schema.movimentiPunti).where(eq(schema.movimentiPunti.clienteId, mario.id));
    expect(movimenti.reduce((t, m) => t + m.punti, 0)).toBe(await saldo(mario.id));
  });
  it("solo admin; nota obbligatoria; cliente inesistente", async () => {
    expect((await rettificaPunti(db, operatore, { clienteId: mario.id, punti: "50", nota: "furbata" })).ok).toBe(false);
    expect(await rettificaPunti(db, admin, { clienteId: mario.id, punti: "50", nota: "" })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.nota });
    expect(await rettificaPunti(db, admin, { clienteId: "00000000-0000-0000-0000-000000000000", punti: "5", nota: "boh" })).toEqual({ ok: false, errore: MESSAGGI_ADMIN.nonTrovato });
    expect(await saldo(mario.id)).toBe(0);
  });
});

describe("letture", () => {
  it("statistiche, revisione, ricerca clienti, dettaglio, buoni convalidati", async () => {
    await inRevisione(mario.id);
    const codice = nuovoCodiceBuono();
    await db.insert(schema.buoni).values({ clienteId: mario.id, codice, usatoIl: new Date(), validatoDa: operatore.id });
    await db.insert(schema.buoni).values({ clienteId: mario.id, codice: nuovoCodiceBuono() });

    expect(await statistiche(db)).toEqual({ inRevisione: 1, clienti: 3, buoniDisponibili: 1, buoniUsati30Giorni: 1 });
    const rev = await scontriniInRevisione(db);
    expect(rev).toHaveLength(1);
    expect(rev[0].contatto).toBe("+393337778888");

    expect((await elencoClienti(db, "7778")).map((c) => c.id)).toEqual([mario.id]);
    expect(await elencoClienti(db, "%' OR x=x --")).toHaveLength(0); // cercato alla lettera: nessuna iniezione
    expect(await elencoClienti(db, "%")).toHaveLength(0); // il jolly "%" non trova "tutti"
    expect(await elencoClienti(db, "333 777")).toHaveLength(1); // cifre con spazi: ricerca nel numero
    expect(await elencoClienti(db, "")).toHaveLength(3);

    const d = await dettaglioCliente(db, mario.id);
    expect(d?.buoni).toHaveLength(2);
    expect(await dettaglioCliente(db, "non-un-id")).toBeNull();

    // ricerca per email (con i caratteri jolly di SQL neutralizzati)
    const [{ utenteId }] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, mario.id));
    await db.update(schema.user).set({ phoneNumber: null, email: "mario_rossi@esempio.it" }).where(eq(schema.user.id, utenteId));
    expect((await elencoClienti(db, "MARIO_R")).map((c) => c.contatto)).toEqual(["mario_rossi@esempio.it"]);
    expect(await elencoClienti(db, "mario%rossi")).toHaveLength(0); // "%" cercato letteralmente
    expect(await elencoClienti(db, "_")).toHaveLength(1); // "_" letterale, non "qualsiasi carattere"
    await db.update(schema.user).set({ phoneNumber: "+393337778888" }).where(eq(schema.user.id, utenteId));

    const usati = await buoniConvalidati(db);
    expect(usati).toHaveLength(1);
    expect(usati[0].cliente).toBe("+393337778888");
    expect(usati[0].operatore).toMatch(/^\+39333/);
  });
});

describe("foto scontrino per l'admin", () => {
  it("solo l'admin la vede; foto mancante → null", async () => {
    const { archivio, file } = archivioInMemoria();
    const chiave = nuovaChiaveFoto("png");
    file.set(chiave, Buffer.from("PNGDATA"));
    const s = await inRevisione(mario.id, "2026-12-03", { fotoChiave: chiave });
    expect(await fotoScontrino(db, archivio, admin, s.id)).toEqual({ contenuto: Buffer.from("PNGDATA"), tipo: "image/png" });
    expect(await fotoScontrino(db, archivio, operatore, s.id)).toBeNull();
    expect(await fotoScontrino(db, archivio, mario, s.id)).toBeNull();
    file.clear();
    expect(await fotoScontrino(db, archivio, admin, s.id)).toBeNull();
    expect(await fotoScontrino(db, archivio, admin, "../../etc/passwd")).toBeNull();
  });
});
