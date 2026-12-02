import { describe, expect, it, vi } from "vitest";
import { consumaLimite } from "@/lib/limiti";
import { haGiaCaricatoOggi } from "@/lib/servizio-scontrini";
import { richiestaStessaOrigine, tipoImmagine } from "@/lib/sicurezza-http";
import { servizioConsole, servizioTwilioVerify } from "@/lib/sms";
import { mascheraCellulare, normalizzaCellulare } from "@/lib/telefono";
import { ipDaHeaders } from "@/lib/ip";
import { creaCliente, creaDbDiTest } from "./aiuti-db";
import * as schema from "@/db/schema";

describe("normalizzaCellulare", () => {
  it.each([
    ["3331234567", "+393331234567"],
    ["333 123 4567", "+393331234567"],
    ["+39 333-123.4567", "+393331234567"],
    ["0039 333 1234567", "+393331234567"],
    ["(333) 1234567", "+393331234567"],
    ["333123456", "+39333123456"],
    ["+39 333 123 4567\n", "+393331234567"],
  ])("%s → %s", (input, atteso) => expect(normalizzaCellulare(input)).toBe(atteso));

  it.each([["06 1234567"], ["+44 7700 900123"], ["33312345678901"], [""], ["+39333abc4567"], [null], [42]])(
    "rifiuta %j",
    (input) => expect(normalizzaCellulare(input)).toBeNull(),
  );

  it("maschera il numero", () => expect(mascheraCellulare("+393331234567")).toBe("+39 333 ••• 4567"));
});

describe("richiestaStessaOrigine (anti-CSRF)", () => {
  const sito = "https://punti.esempio.it";
  const h = (x: Record<string, string>) => new Headers(x);
  it("accetta richieste dal nostro sito", () =>
    expect(richiestaStessaOrigine(h({ origin: sito, "sec-fetch-site": "same-origin" }), sito)).toBe(true));
  it("rifiuta altri siti", () => expect(richiestaStessaOrigine(h({ origin: "https://cattivo.it" }), sito)).toBe(false));
  it("rifiuta sottodomini simili", () =>
    expect(richiestaStessaOrigine(h({ origin: "https://punti.esempio.it.cattivo.it" }), sito)).toBe(false));
  it("rifiuta senza Origin", () => expect(richiestaStessaOrigine(h({}), sito)).toBe(false));
  it("rifiuta cross-site anche se Origin sembra giusto", () =>
    expect(richiestaStessaOrigine(h({ origin: sito, "sec-fetch-site": "cross-site" }), sito)).toBe(false));
  it("rifiuta http al posto di https", () =>
    expect(richiestaStessaOrigine(h({ origin: "http://punti.esempio.it" }), sito)).toBe(false));
});

describe("tipoImmagine (controllo dei primi byte)", () => {
  const conPadding = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
  it("JPEG", () => expect(tipoImmagine(conPadding(0xff, 0xd8, 0xff, 0xe0))?.tipo).toBe("image/jpeg"));
  it("PNG", () => expect(tipoImmagine(conPadding(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.tipo).toBe("image/png"));
  it("WEBP", () => {
    const b = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(tipoImmagine(b)?.tipo).toBe("image/webp");
  });
  it("rifiuta SVG/HTML travestiti da immagine", () => {
    expect(tipoImmagine(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(tipoImmagine(new TextEncoder().encode("<html><script>x</script>"))).toBeNull();
  });
  it("rifiuta PDF ed eseguibili", () => {
    expect(tipoImmagine(new TextEncoder().encode("%PDF-1.7 aaaaaaaaaa"))).toBeNull();
    expect(tipoImmagine(conPadding(0x4d, 0x5a))).toBeNull();
  });
  it("rifiuta file troppo corti", () => expect(tipoImmagine(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull());
});

describe("ipDaHeaders", () => {
  it("prende il primo IP valido", () =>
    expect(ipDaHeaders(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }), "x-forwarded-for")).toBe("203.0.113.5"));
  it("ignora valori non IP", () =>
    expect(ipDaHeaders(new Headers({ "x-forwarded-for": "ciao'; DROP TABLE" }), "x-forwarded-for")).toBeNull());
  it("IPv6", () => expect(ipDaHeaders(new Headers({ "x-real-ip": "2001:db8::1" }), "x-real-ip")).toBe("2001:db8::1"));
});

describe("servizi SMS", () => {
  it("la modalità console è vietata in produzione", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => servizioConsole()).toThrow(/produzione/);
    vi.unstubAllEnvs();
  });

  it("Twilio Verify: chiamate corrette e gestione risposte", async () => {
    const chiamate: { url: string; init: RequestInit }[] = [];
    const risposte = [
      new Response("{}", { status: 201 }),
      new Response(JSON.stringify({ status: "approved" }), { status: 200 }),
      new Response(JSON.stringify({ status: "pending" }), { status: 200 }),
      new Response("", { status: 404 }),
      new Response("", { status: 500 }),
    ];
    const finto = (async (url: string, init: RequestInit) => {
      chiamate.push({ url, init });
      return risposte.shift()!;
    }) as unknown as typeof fetch;
    const s = servizioTwilioVerify({ accountSid: "AC1", authToken: "tok", verifyServiceSid: "VA/../x" }, finto);

    await s.invia("+393331234567", "ignorato");
    expect(chiamate[0].url).toBe("https://verify.twilio.com/v2/Services/VA%2F..%2Fx/Verifications");
    expect(String(chiamate[0].init.body)).toBe("To=%2B393331234567&Channel=sms&Locale=it");
    expect(new Headers(chiamate[0].init.headers).get("authorization")).toBe("Basic " + Buffer.from("AC1:tok").toString("base64"));

    expect(await s.verifica!("+393331234567", "123456")).toBe(true);
    expect(await s.verifica!("+393331234567", "123456")).toBe(false); // pending = sbagliato
    expect(await s.verifica!("+393331234567", "123456")).toBe(false); // 404 = scaduto/esaurito
    await expect(s.verifica!("+393331234567", "123456")).rejects.toThrow(/500/);
  });
});

describe("limiti nel database", () => {
  it("conteggio atomico anche con richieste simultanee", async () => {
    const db = await creaDbDiTest();
    const esiti = await Promise.all(Array.from({ length: 10 }, () => consumaLimite(db, "k", { max: 3, finestraSecondi: 60 })));
    expect(esiti.filter(Boolean)).toHaveLength(3);
  });
});

describe("haGiaCaricatoOggi", () => {
  it("conta solo gli scontrini non rifiutati di oggi (ora italiana)", async () => {
    const db = await creaDbDiTest();
    const c = await creaCliente(db);
    const sera = new Date("2026-12-02T22:30:00Z"); // 23:30 in Italia
    expect(await haGiaCaricatoOggi(db, c.id, sera)).toBe(false);
    await db.insert(schema.scontrini).values({ clienteId: c.id, stato: "rifiutato", giornoCaricamento: "2026-12-02" });
    expect(await haGiaCaricatoOggi(db, c.id, sera)).toBe(false);
    await db.insert(schema.scontrini).values({ clienteId: c.id, stato: "in_revisione", giornoCaricamento: "2026-12-02" });
    expect(await haGiaCaricatoOggi(db, c.id, sera)).toBe(true);
    // Dopo mezzanotte italiana (23:10 UTC) è un nuovo giorno
    expect(await haGiaCaricatoOggi(db, c.id, new Date("2026-12-02T23:10:00Z"))).toBe(false);
  });
});
