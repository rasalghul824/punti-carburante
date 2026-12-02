import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";
import { creaAuth, type Auth } from "@/lib/auth";
import { LIMITI_ACCESSO, MESSAGGI, richiediCodice, verificaCodice, type Dipendenze } from "@/lib/servizio-accesso";
import type { ServizioOtp } from "@/lib/sms";
import { creaDbDiTest } from "./aiuti-db";

const TEL = "+393331234567";
const SEGRETO = "segreto-di-test-lungo-almeno-trentadue-caratteri";

let db: Db;
let auth: Auth;
let dip: Dipendenze;
let inviati: { telefono: string; codice: string }[];

function creaTutto(servizio?: ServizioOtp, limiteSms = 300) {
  const otp: ServizioOtp = servizio ?? { async invia(telefono, codice) { inviati.push({ telefono, codice }); } };
  auth = creaAuth({ db, servizioOtp: otp, segreto: SEGRETO, urlBase: "http://localhost:3000", produzione: false, headerIp: "x-forwarded-for" });
  dip = { db, auth, limiteSmsGiornaliero: limiteSms };
}

const ultimoCodice = () => inviati.at(-1)!.codice;
const verifica = (codice: string, extra: Partial<Parameters<typeof verificaCodice>[1]> = {}) =>
  verificaCodice(dip, { telefono: TEL, codice, consensoPrivacy: true, ip: "1.2.3.4", headers: new Headers(), ...extra });

beforeEach(async () => {
  db = await creaDbDiTest();
  inviati = [];
  creaTutto();
});

describe("accesso con codice SMS", () => {
  it("flusso completo: invio, verifica, sessione valida, scheda cliente creata", async () => {
    const r1 = await richiediCodice(dip, { telefono: "333 123 4567", ip: "1.2.3.4" });
    expect(r1).toEqual({ ok: true, telefono: TEL });
    expect(inviati).toHaveLength(1);
    expect(ultimoCodice()).toMatch(/^\d{6}$/);

    const r2 = await verifica(ultimoCodice());
    if (!r2.ok) throw new Error(r2.errore);
    const cookie = r2.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/pc\.session_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    // La sessione funziona davvero
    const sessione = await auth.api.getSession({ headers: new Headers({ cookie: cookie.split(";")[0] }) });
    expect(sessione?.user.phoneNumber).toBe(TEL);
    expect(r2.cliente.utenteId).toBe(sessione?.user.id);
    expect(r2.cliente.saldoPunti).toBe(0);
    expect(r2.cliente.ruolo).toBe("cliente");
  });

  it("secondo accesso: stesso utente e stessa scheda cliente", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    const a = await verifica(ultimoCodice());
    await richiediCodice(dip, { telefono: TEL, ip: null });
    const b = await verifica(ultimoCodice());
    if (!a.ok || !b.ok) throw new Error("accesso fallito");
    expect(b.cliente.id).toBe(a.cliente.id);
    expect(await db.select().from(schema.clienti)).toHaveLength(1);
  });

  it("codice sbagliato: niente sessione", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    const sbagliato = ultimoCodice() === "000000" ? "111111" : "000000";
    expect(await verifica(sbagliato)).toEqual({ ok: false, errore: MESSAGGI.codiceNonValido });
    expect(await db.select().from(schema.session)).toHaveLength(0);
  });

  it("dopo 3 errori anche il codice giusto viene rifiutato", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    const giusto = ultimoCodice();
    const sbagliato = giusto === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) await verifica(sbagliato);
    expect((await verifica(giusto)).ok).toBe(false);
  });

  it("il codice si usa una volta sola", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    const codice = ultimoCodice();
    expect((await verifica(codice)).ok).toBe(true);
    expect((await verifica(codice)).ok).toBe(false);
  });

  it("il codice di un numero non vale per un altro numero", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    expect((await verifica(ultimoCodice(), { telefono: "+393339999999" })).ok).toBe(false);
  });

  it("codice scaduto dopo 5 minuti", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    await db.update(schema.verification).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await verifica(ultimoCodice())).ok).toBe(false);
  });

  it("senza consenso privacy non si entra (e non si consuma il codice)", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    expect(await verifica(ultimoCodice(), { consensoPrivacy: false })).toEqual({ ok: false, errore: MESSAGGI.consensoMancante });
    expect((await verifica(ultimoCodice())).ok).toBe(true);
  });

  it.each([
    ["numero non italiano", "+14155550123"],
    ["fisso italiano", "+390612345678"],
    ["testo", "ciao"],
    ["oggetto", { $ne: null }],
    ["troppo lungo", "3".repeat(500)],
  ])("rifiuta telefono non valido: %s", async (_n, telefono) => {
    expect(await richiediCodice(dip, { telefono, ip: null })).toEqual({ ok: false, errore: MESSAGGI.telefonoNonValido });
    expect(inviati).toHaveLength(0);
  });

  it.each([["12345"], ["1234567"], ["abcdef"], ["12 345"], [123456], [null]])("rifiuta codice malformato: %s", async (codice) => {
    expect((await verificaCodice(dip, { telefono: TEL, codice, consensoPrivacy: true, ip: null, headers: new Headers() })).ok).toBe(false);
  });
});

describe("anti-abuso", () => {
  it(`massimo ${LIMITI_ACCESSO.invioPerTelefono.max} SMS ogni 15 minuti per numero`, async () => {
    const esiti = [];
    for (let i = 0; i < 5; i++) esiti.push((await richiediCodice(dip, { telefono: TEL, ip: null })).ok);
    expect(esiti).toEqual([true, true, true, false, false]);
    expect(inviati).toHaveLength(3);
  });

  it(`massimo ${LIMITI_ACCESSO.invioPerIp.max} SMS ogni 15 minuti per IP, anche su numeri diversi`, async () => {
    const esiti = [];
    for (let i = 0; i < 7; i++) esiti.push((await richiediCodice(dip, { telefono: `+39333111000${i}`, ip: "5.6.7.8" })).ok);
    expect(esiti.filter(Boolean)).toHaveLength(5);
  });

  it("i limiti si azzerano dopo la finestra", async () => {
    const t0 = new Date("2026-12-02T10:00:00Z");
    dip.adesso = () => t0;
    for (let i = 0; i < 3; i++) await richiediCodice(dip, { telefono: TEL, ip: null });
    expect((await richiediCodice(dip, { telefono: TEL, ip: null })).ok).toBe(false);
    dip.adesso = () => new Date(t0.getTime() + 16 * 60_000);
    expect((await richiediCodice(dip, { telefono: TEL, ip: null })).ok).toBe(true);
  });

  it("tetto giornaliero globale di SMS", async () => {
    creaTutto(undefined, 2);
    const esiti = [];
    for (let i = 0; i < 4; i++) esiti.push((await richiediCodice(dip, { telefono: `+39333222000${i}`, ip: null })).ok);
    expect(esiti).toEqual([true, true, false, false]);
  });

  it("limite sui tentativi di verifica per numero", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    for (let i = 0; i < LIMITI_ACCESSO.verificaPerTelefono.max; i++) await verifica("000000", { ip: null });
    expect(await verifica(ultimoCodice(), { ip: null })).toEqual({ ok: false, errore: MESSAGGI.troppiTentativi });
  });

  it("se l'SMS non parte, errore generico e nessun dettaglio tecnico", async () => {
    creaTutto({ async invia() { throw new Error("credenziali Twilio sbagliate"); } });
    expect(await richiediCodice(dip, { telefono: TEL, ip: null })).toEqual({ ok: false, errore: MESSAGGI.servizioNonDisponibile });
  });
});

describe("verifica delegata (stile Twilio Verify)", () => {
  it("usa la verifica del fornitore", async () => {
    const validi = new Map<string, string>();
    creaTutto({
      async invia(telefono) { validi.set(telefono, "424242"); },
      async verifica(telefono, codice) { return validi.get(telefono) === codice; },
    });
    await richiediCodice(dip, { telefono: TEL, ip: null });
    expect((await verifica("111111")).ok).toBe(false);
    expect((await verifica("424242")).ok).toBe(true);
  });
});

describe("sicurezza dei dati utente", () => {
  it("non si possono passare campi extra in fase di registrazione", async () => {
    await richiediCodice(dip, { telefono: TEL, ip: null });
    // anche chiamando Better Auth direttamente con campi in più, ruolo e saldo non esistono sull'utente
    const r = await auth.api.verifyPhoneNumber({ body: { phoneNumber: TEL, code: ultimoCodice(), ruolo: "admin", saldoPunti: 9999 } as never });
    const [u] = await db.select().from(schema.user).where(eq(schema.user.id, r.user!.id));
    expect(u).not.toHaveProperty("ruolo");
    expect(u.email).toBe("393331234567@telefono.invalid");
  });
});
