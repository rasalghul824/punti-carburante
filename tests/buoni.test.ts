import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Cliente } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { impostaRuolo } from "@/lib/ruoli";
import {
  MESSAGGI_BUONI,
  buoniDelCliente,
  cercaBuono,
  codiceBuonoValido,
  contaBuoniDisponibili,
  convalidaBuono,
} from "@/lib/servizio-buoni";
import { nuovoCodiceBuono } from "@/lib/servizio-scontrini";
import { creaCliente, creaDbDiTest } from "./aiuti-db";

let db: Db;
let mario: Cliente;
let operatore: Cliente;
let altroOperatore: Cliente;
let codice: string;

async function conRuolo(c: Cliente, ruolo: "operatore" | "admin"): Promise<Cliente> {
  const [agg] = await db.update(schema.clienti).set({ ruolo }).where(eq(schema.clienti.id, c.id)).returning();
  return agg;
}

beforeEach(async () => {
  db = await creaDbDiTest();
  mario = await creaCliente(db, "+393331112222");
  operatore = await conRuolo(await creaCliente(db), "operatore");
  altroOperatore = await conRuolo(await creaCliente(db), "admin");
  codice = nuovoCodiceBuono();
  await db.insert(schema.buoni).values({ clienteId: mario.id, codice });
});

describe("codici dei buoni", () => {
  it("i codici generati hanno il formato atteso", () => {
    for (let i = 0; i < 100; i++) expect(codiceBuonoValido(nuovoCodiceBuono())).toBe(true);
  });
  it.each([["corto"], ["a".repeat(23)], ["a".repeat(21) + "!"], ["' OR 1=1 --aaaaaaaaaa"], [null], [{ codice: "x" }]])(
    "rifiuta %j",
    (c) => expect(codiceBuonoValido(c)).toBe(false),
  );
});

describe("cercaBuono", () => {
  it("buono valido: mostra il cliente con numero mascherato", async () => {
    const r = await cercaBuono(db, operatore, codice);
    expect(r).toMatchObject({ ok: true, info: { stato: "valido", cliente: "+39 333 ••• 2222" } });
  });
  it("cercare NON convalida il buono", async () => {
    await cercaBuono(db, operatore, codice);
    expect(await contaBuoniDisponibili(db, mario.id)).toBe(1);
  });
  it("buono inesistente", async () => {
    expect(await cercaBuono(db, operatore, nuovoCodiceBuono())).toEqual({ ok: true, info: { stato: "inesistente" } });
  });
  it("un cliente normale non può cercare buoni", async () => {
    expect(await cercaBuono(db, mario, codice)).toEqual({ ok: false, errore: MESSAGGI_BUONI.nonAutorizzato });
  });
  it("codice malformato rifiutato prima di interrogare il database", async () => {
    expect(await cercaBuono(db, operatore, "x' OR '1'='1")).toEqual({ ok: false, errore: MESSAGGI_BUONI.formato });
  });
});

describe("convalidaBuono", () => {
  const adesso = new Date("2026-12-03T10:00:00Z");

  it("convalida e registra chi l'ha fatto e quando", async () => {
    const r = await convalidaBuono(db, operatore, codice, adesso);
    expect(r).toMatchObject({ ok: true, cliente: "+39 333 ••• 2222" });
    const [b] = await db.select().from(schema.buoni).where(eq(schema.buoni.codice, codice));
    expect(b.usatoIl).toEqual(adesso);
    expect(b.validatoDa).toBe(operatore.id);
    expect(await contaBuoniDisponibili(db, mario.id)).toBe(0);
  });

  it("un buono si usa una volta sola", async () => {
    await convalidaBuono(db, operatore, codice);
    expect(await convalidaBuono(db, altroOperatore, codice)).toEqual({ ok: false, errore: MESSAGGI_BUONI.giaUsato });
    const r = await cercaBuono(db, operatore, codice);
    expect(r.ok && r.info.stato).toBe("usato");
  });

  it("due convalide simultanee: ne passa una sola", async () => {
    const esiti = await Promise.all([convalidaBuono(db, operatore, codice), convalidaBuono(db, altroOperatore, codice)]);
    expect(esiti.filter((e) => e.ok)).toHaveLength(1);
  });

  it("un cliente normale non può convalidare (nemmeno il proprio buono)", async () => {
    expect(await convalidaBuono(db, mario, codice)).toEqual({ ok: false, errore: MESSAGGI_BUONI.nonAutorizzato });
    expect(await contaBuoniDisponibili(db, mario.id)).toBe(1);
  });

  it("un operatore non può convalidare un proprio buono", async () => {
    const suo = nuovoCodiceBuono();
    await db.insert(schema.buoni).values({ clienteId: operatore.id, codice: suo });
    expect(await convalidaBuono(db, operatore, suo)).toEqual({ ok: false, errore: MESSAGGI_BUONI.proprio });
    expect((await convalidaBuono(db, altroOperatore, suo)).ok).toBe(true);
  });

  it("buono inesistente", async () => {
    expect(await convalidaBuono(db, operatore, nuovoCodiceBuono())).toEqual({ ok: false, errore: MESSAGGI_BUONI.inesistente });
  });
});

describe("elenco buoni del cliente", () => {
  it("ogni cliente vede solo i propri buoni, dal più recente", async () => {
    await db.insert(schema.buoni).values({ clienteId: mario.id, codice: nuovoCodiceBuono(), emessoIl: new Date("2027-01-01") });
    await db.insert(schema.buoni).values({ clienteId: operatore.id, codice: nuovoCodiceBuono() });
    const elenco = await buoniDelCliente(db, mario.id);
    expect(elenco).toHaveLength(2);
    expect(elenco.every((b) => b.clienteId === mario.id)).toBe(true);
    expect(elenco[0].emessoIl.getTime()).toBeGreaterThan(elenco[1].emessoIl.getTime());
  });
});

describe("impostaRuolo (script)", () => {
  it("promuove a operatore partendo dal numero in qualsiasi formato", async () => {
    expect(await impostaRuolo(db, "333 111 2222", "operatore")).toBe("+393331112222");
    const [c] = await db.select().from(schema.clienti).where(eq(schema.clienti.id, mario.id));
    expect(c.ruolo).toBe("operatore");
  });
  it("ruolo inventato rifiutato", async () => {
    await expect(impostaRuolo(db, "3331112222", "superuser")).rejects.toThrow(/Ruolo non valido/);
  });
  it("numero mai registrato: errore chiaro", async () => {
    await expect(impostaRuolo(db, "3339998888", "admin")).rejects.toThrow(/prima accedere/);
  });
});
