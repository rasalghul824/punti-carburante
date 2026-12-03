import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";
import { creaAuth, type Auth } from "@/lib/auth";
import type { ServizioEmail } from "@/lib/posta";
import {
  LIMITI_ACCESSO,
  MESSAGGI,
  richiediCodice,
  verificaCodice,
  type Canale,
  type Dipendenze,
} from "@/lib/servizio-accesso";
import type { ServizioOtp } from "@/lib/sms";
import { creaDbDiTest } from "./aiuti-db";

const SEGRETO = "segreto-di-test-lungo-almeno-trentadue-caratteri";

let db: Db;
let auth: Auth;
let dip: Dipendenze;
let inviati: { contatto: string; codice: string }[];

function creaTutto(canale: Canale, servizi: { email?: ServizioEmail; sms?: ServizioOtp } = {}, limite = 300) {
  const email: ServizioEmail = servizi.email ?? { async inviaCodice(contatto, codice) { inviati.push({ contatto, codice }); } };
  const sms: ServizioOtp = servizi.sms ?? { async invia(contatto, codice) { inviati.push({ contatto, codice }); } };
  auth = creaAuth({ db, servizioOtp: sms, segreto: SEGRETO, urlBase: "http://localhost:3000", produzione: false, headerIp: "x-forwarded-for" });
  dip = { db, auth, canale, servizioEmail: email, limiteCodiciGiornaliero: limite };
}

const ultimoCodice = () => inviati.at(-1)!.codice;
const sbagliato = (giusto: string) => (giusto === "000000" ? "111111" : "000000");

// Gli stessi controlli valgono per entrambi i canali
const CASI = {
  email: { contatto: "Mario.Rossi@Example.it", normalizzato: "mario.rossi@example.it", altro: "luigi@example.it", nuovo: (i: number) => `cliente${i}@example.it` },
  sms: { contatto: "333 123 4567", normalizzato: "+393331234567", altro: "+393339999999", nuovo: (i: number) => `+39333111000${i}` },
} as const;

describe.each(["email", "sms"] as const)("accesso via %s", (canale) => {
  const c = CASI[canale];
  const verifica = (codice: unknown, extra: Partial<Parameters<typeof verificaCodice>[1]> = {}) =>
    verificaCodice(dip, { contatto: c.normalizzato, codice, consensoPrivacy: true, ip: "1.2.3.4", headers: new Headers(), ...extra });

  beforeEach(async () => {
    db = await creaDbDiTest();
    inviati = [];
    creaTutto(canale);
  });

  it("flusso completo: invio, verifica, sessione valida, scheda cliente creata", async () => {
    expect(await richiediCodice(dip, { contatto: c.contatto, ip: "1.2.3.4" })).toEqual({ ok: true, contatto: c.normalizzato });
    expect(inviati).toEqual([{ contatto: c.normalizzato, codice: expect.stringMatching(/^\d{6}$/) }]);

    const r = await verifica(ultimoCodice());
    if (!r.ok) throw new Error(r.errore);
    const cookie = r.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/pc\.session_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const sessione = await auth.api.getSession({ headers: new Headers({ cookie: cookie.split(";")[0] }) });
    expect(sessione?.user.id).toBe(r.cliente.utenteId);
    expect(r.cliente).toMatchObject({ saldoPunti: 0, ruolo: "cliente" });
  });

  it("secondo accesso: stesso utente e stessa scheda cliente", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    const a = await verifica(ultimoCodice());
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    const b = await verifica(ultimoCodice());
    if (!a.ok || !b.ok) throw new Error("accesso fallito");
    expect(b.cliente.id).toBe(a.cliente.id);
    expect(await db.select().from(schema.clienti)).toHaveLength(1);
  });

  it("codice sbagliato: niente sessione", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    expect(await verifica(sbagliato(ultimoCodice()))).toEqual({ ok: false, errore: MESSAGGI.codiceNonValido });
    expect(await db.select().from(schema.session)).toHaveLength(0);
  });

  it("dopo 3 errori anche il codice giusto viene rifiutato", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    const giusto = ultimoCodice();
    for (let i = 0; i < 3; i++) await verifica(sbagliato(giusto));
    expect((await verifica(giusto)).ok).toBe(false);
  });

  it("il codice si usa una volta sola", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    const codice = ultimoCodice();
    expect((await verifica(codice)).ok).toBe(true);
    expect((await verifica(codice)).ok).toBe(false);
  });

  it("il codice di un contatto non vale per un altro", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    expect((await verifica(ultimoCodice(), { contatto: c.altro })).ok).toBe(false);
  });

  it("codice scaduto dopo 5 minuti", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    await db.update(schema.verification).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await verifica(ultimoCodice())).ok).toBe(false);
  });

  it("senza consenso privacy non si entra (e il codice resta valido)", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    expect(await verifica(ultimoCodice(), { consensoPrivacy: false })).toEqual({ ok: false, errore: MESSAGGI.consensoMancante });
    expect((await verifica(ultimoCodice())).ok).toBe(true);
  });

  it.each([["12345"], ["1234567"], ["abcdef"], ["12 345"], [123456], [null]])("codice malformato rifiutato: %j", async (codice) => {
    expect((await verifica(codice)).ok).toBe(false);
  });

  it(`massimo ${LIMITI_ACCESSO.invioPerContatto.max} codici ogni 15 minuti per contatto`, async () => {
    const esiti = [];
    for (let i = 0; i < 5; i++) esiti.push((await richiediCodice(dip, { contatto: c.contatto, ip: null })).ok);
    expect(esiti).toEqual([true, true, true, false, false]);
    expect(inviati).toHaveLength(3);
  });

  it(`massimo ${LIMITI_ACCESSO.invioPerIp.max} codici ogni 15 minuti per IP, anche su contatti diversi`, async () => {
    const esiti = [];
    for (let i = 0; i < 7; i++) esiti.push((await richiediCodice(dip, { contatto: c.nuovo(i), ip: "5.6.7.8" })).ok);
    expect(esiti.filter(Boolean)).toHaveLength(5);
  });

  it("i limiti si azzerano dopo la finestra", async () => {
    const t0 = new Date("2026-12-02T10:00:00Z");
    dip.adesso = () => t0;
    for (let i = 0; i < 3; i++) await richiediCodice(dip, { contatto: c.contatto, ip: null });
    expect((await richiediCodice(dip, { contatto: c.contatto, ip: null })).ok).toBe(false);
    dip.adesso = () => new Date(t0.getTime() + 16 * 60_000);
    expect((await richiediCodice(dip, { contatto: c.contatto, ip: null })).ok).toBe(true);
  });

  it("tetto giornaliero globale di codici", async () => {
    creaTutto(canale, {}, 2);
    const esiti = [];
    for (let i = 0; i < 4; i++) esiti.push((await richiediCodice(dip, { contatto: c.nuovo(i), ip: null })).ok);
    expect(esiti).toEqual([true, true, false, false]);
  });

  it("limite sui tentativi di verifica per contatto", async () => {
    await richiediCodice(dip, { contatto: c.contatto, ip: null });
    for (let i = 0; i < LIMITI_ACCESSO.verificaPerContatto.max; i++) await verifica("000000", { ip: null });
    expect(await verifica(ultimoCodice(), { ip: null })).toEqual({ ok: false, errore: MESSAGGI.troppiTentativi });
  });

  it("se l'invio fallisce: errore generico, nessun dettaglio tecnico", async () => {
    const guasto = { async inviaCodice() { throw new Error("password SMTP sbagliata"); }, async invia() { throw new Error("credenziali Twilio"); } };
    creaTutto(canale, { email: guasto, sms: guasto });
    expect(await richiediCodice(dip, { contatto: c.contatto, ip: null })).toEqual({ ok: false, errore: MESSAGGI.servizioNonDisponibile });
  });
});

describe("specifico email", () => {
  beforeEach(async () => {
    db = await creaDbDiTest();
    inviati = [];
    creaTutto("email");
  });

  it("lo stesso indirizzo scritto in modi diversi è lo stesso account (anti multi-account)", async () => {
    for (const variante of ["mario.rossi@gmail.com", "MarioRossi+punti@gmail.com", "m.a.r.i.o.rossi@googlemail.com"]) {
      const r = await richiediCodice(dip, { contatto: variante, ip: null });
      expect(r).toEqual({ ok: true, contatto: "mariorossi@gmail.com" });
      const v = await verificaCodice(dip, { contatto: variante, codice: ultimoCodice(), consensoPrivacy: true, ip: null, headers: new Headers() });
      expect(v.ok).toBe(true);
    }
    expect(await db.select().from(schema.user)).toHaveLength(1);
    expect(await db.select().from(schema.clienti)).toHaveLength(1);
  });

  it("email usa-e-getta rifiutate, senza inviare nulla", async () => {
    expect(await richiediCodice(dip, { contatto: "test@mailinator.com", ip: null })).toEqual({ ok: false, errore: MESSAGGI.emailUsaEGetta });
    expect(inviati).toHaveLength(0);
  });

  it.each([["non-una-email"], ["a@b"], ["<script>@x.it"], ["mario rossi@x.it"], [{ $ne: null }], ["x".repeat(300) + "@x.it"]])(
    "email non valida: %j",
    async (contatto) => {
      expect(await richiediCodice(dip, { contatto, ip: null })).toEqual({ ok: false, errore: MESSAGGI.emailNonValida });
    },
  );

  it("il codice non è salvato in chiaro nel database", async () => {
    await richiediCodice(dip, { contatto: "anna@example.it", ip: null });
    const righe = await db.select().from(schema.verification);
    expect(righe).toHaveLength(1);
    expect(righe[0].value).not.toContain(ultimoCodice());
  });

  it("non si possono passare campi extra in fase di registrazione", async () => {
    await richiediCodice(dip, { contatto: "anna@example.it", ip: null });
    const r = await auth.api.signInEmailOTP({ body: { email: "anna@example.it", otp: ultimoCodice(), ruolo: "admin", saldoPunti: 9999 } as never });
    const [u] = await db.select().from(schema.user).where(eq(schema.user.id, r.user.id));
    expect(u).not.toHaveProperty("ruolo");
  });
});

describe("specifico SMS", () => {
  beforeEach(async () => {
    db = await creaDbDiTest();
    inviati = [];
    creaTutto("sms");
  });

  it.each([["numero non italiano", "+14155550123"], ["fisso italiano", "+390612345678"], ["testo", "ciao"], ["oggetto", { $ne: null }]])(
    "rifiuta telefono non valido: %s",
    async (_n, contatto) => {
      expect(await richiediCodice(dip, { contatto, ip: null })).toEqual({ ok: false, errore: MESSAGGI.telefonoNonValido });
      expect(inviati).toHaveLength(0);
    },
  );

  it("verifica delegata al fornitore (stile Twilio Verify)", async () => {
    const validi = new Map<string, string>();
    creaTutto("sms", {
      sms: {
        async invia(telefono) { validi.set(telefono, "424242"); },
        async verifica(telefono, codice) { return validi.get(telefono) === codice; },
      },
    });
    await richiediCodice(dip, { contatto: "3331234567", ip: null });
    const v = (codice: string) => verificaCodice(dip, { contatto: "3331234567", codice, consensoPrivacy: true, ip: null, headers: new Headers() });
    expect((await v("111111")).ok).toBe(false);
    expect((await v("424242")).ok).toBe(true);
  });
});
