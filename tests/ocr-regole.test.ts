import { describe, expect, it } from "vitest";
import { dataDaOraItaliana, estraiCampi, numeroItaliano } from "@/lib/ocr";
import { calcolaPunti, valutaScontrino } from "@/lib/regole";

const PIVA = "01234567890";

// Scontrino di ESEMPIO (inventato): andrà sostituito con il testo dei tuoi scontrini veri
const TESTO = `
STAZIONE DI SERVIZIO ROSSI
Via Roma 1 - 00100 Roma
P.IVA 01234567890
SELF SERVICE - EROGATORE 3
GASOLIO
LITRI 42,35
EUR/L 1,709
TOTALE EUR 72,38
27/11/2026 18:42
N. OPERAZIONE 004817
`;

describe("estraiCampi", () => {
  it("legge i campi principali", () => {
    const s = estraiCampi(TESTO);
    expect(s.partitaIva).toBe(PIVA);
    expect(s.litri).toBe(42.35);
    expect(s.prezzoLitro).toBe(1.709);
    expect(s.importo).toBe(72.38);
    expect(s.carburante).toBe("GASOLIO");
    expect(s.numeroOperazione).toBe("004817");
    expect(s.dataOra?.toISOString()).toBe("2026-11-27T17:42:00.000Z"); // 18:42 ora italiana (inverno)
  });

  it("formati alternativi: '42,35 L' e 'IMPORTO'", () => {
    const s = estraiCampi("P. IVA IT01234567890\nBENZINA 30,00 L\nPREZZO 1,850\nIMPORTO 55,50\n01/07/26 09:05\nSCONTRINO N. 12");
    expect(s.litri).toBe(30);
    expect(s.prezzoLitro).toBe(1.85);
    expect(s.importo).toBe(55.5);
    expect(s.numeroOperazione).toBe("12");
    expect(s.dataOra?.toISOString()).toBe("2026-07-01T07:05:00.000Z"); // ora legale: UTC+2
  });

  it("non confonde parole che contengono 'LT'", () => {
    expect(estraiCampi("ALTRO 12,50").litri).toBeNull();
  });
});

describe("robustezza della lettura", () => {
  it("testi enormi o costruiti ad arte vengono elaborati in fretta (niente ReDoS)", () => {
    const casi = [
      "TOTALE " + "1.234".repeat(4000) + "x",
      "LITRI " + "1".repeat(20000),
      "12/12/2026 ".repeat(3000),
      ("TOTALE 1.234.567" + " ".repeat(15)).repeat(1500),
    ];
    for (const testo of casi) {
      const inizio = performance.now();
      estraiCampi(testo);
      expect(performance.now() - inizio).toBeLessThan(200);
    }
  });
  it("testo vuoto: tutti i campi null, nessun errore", () => {
    expect(estraiCampi("")).toMatchObject({ litri: null, dataOra: null, numeroOperazione: null, partitaIva: null });
  });
  it.each(["31/02/2026 10:00", "29/02/2026 10:00", "15/13/2026 10:00", "15/12/2026 25:00", "00/12/2026 10:00"])(
    "data impossibile scartata: %s",
    (t) => expect(estraiCampi(t).dataOra).toBeNull(),
  );
  it("29 febbraio in anno bisestile accettato", () => expect(estraiCampi("29/02/2028 10:00").dataOra).not.toBeNull());
});

describe("utilità", () => {
  it("numeri all'italiana", () => {
    expect(numeroItaliano("1.234,56")).toBe(1234.56);
    expect(numeroItaliano("42,35")).toBe(42.35);
  });
  it("ora italiana → UTC", () => {
    expect(dataDaOraItaliana(2026, 1, 15, 12, 0).toISOString()).toBe("2026-01-15T11:00:00.000Z");
  });
  it("punti arrotondati per difetto", () => {
    expect(calcolaPunti(42.99)).toBe(42);
  });
});

describe("valutaScontrino", () => {
  const letto = estraiCampi(TESTO);
  const subito = new Date("2026-11-27T18:00:00Z"); // 19:00 in Italia, 18 minuti dopo

  it("approva uno scontrino corretto", () => {
    expect(valutaScontrino(letto, PIVA, subito)).toEqual({ esito: "approvato", motivi: [] });
  });
  it("rifiuta uno scontrino di un altro impianto", () => {
    expect(valutaScontrino({ ...letto, partitaIva: "99999999999" }, PIVA, subito).esito).toBe("rifiutato");
  });
  it("rifiuta uno scontrino troppo vecchio (raccolto da terra)", () => {
    const giornoDopo = new Date("2026-11-28T09:00:00Z");
    expect(valutaScontrino(letto, PIVA, giornoDopo).esito).toBe("rifiutato");
  });
  it("mette in revisione se i conti non tornano", () => {
    expect(valutaScontrino({ ...letto, importo: 90 }, PIVA, subito).esito).toBe("in_revisione");
  });
  it("mette in revisione se mancano dati", () => {
    expect(valutaScontrino({ ...letto, numeroOperazione: null }, PIVA, subito).esito).toBe("in_revisione");
  });
  it("mette in revisione oltre i 100 litri", () => {
    expect(valutaScontrino({ ...letto, litri: 120, importo: 205.08 }, PIVA, subito).esito).toBe("in_revisione");
  });
});
