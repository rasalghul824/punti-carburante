// Lettura dello scontrino: foto → testo (PaddleOCR-VL via API) → campi strutturati.
//
// ⚠️ Le espressioni regolari qui sotto sono un PUNTO DI PARTENZA generico per
// scontrini italiani. Vanno tarate sulle foto vere dei tuoi scontrini.

export type ScontrinoLetto = {
  numeroOperazione: string | null;
  dataOra: Date | null;
  litri: number | null;
  prezzoLitro: number | null;
  importo: number | null;
  carburante: string | null;
  partitaIva: string | null;
  testo: string;
};

/** "1.234,56" → 1234.56 ; "42,35" → 42.35 ; "42.35" → 42.35 */
export function numeroItaliano(s: string): number {
  const pulito = s.trim();
  if (pulito.includes(",")) {
    return Number(pulito.replace(/\./g, "").replace(",", "."));
  }
  return Number(pulito);
}

/** Scarto (in ms) tra l'ora di Roma e UTC in un certo istante. */
function scartoRoma(istante: number): number {
  const parti = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(istante));
  const v = (tipo: string) => Number(parti.find((p) => p.type === tipo)?.value);
  const comeUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return comeUtc - istante;
}

/** Data e ora stampate sullo scontrino (ora italiana) → istante esatto. */
export function dataDaOraItaliana(anno: number, mese: number, giorno: number, ore: number, minuti: number): Date {
  const comeSeFosseUtc = Date.UTC(anno, mese - 1, giorno, ore, minuti);
  let istante = comeSeFosseUtc - scartoRoma(comeSeFosseUtc);
  // Secondo passaggio: corregge i casi a cavallo del cambio ora legale.
  istante = comeSeFosseUtc - scartoRoma(istante);
  return new Date(istante);
}

/** Scarta date impossibili lette male dall'OCR (es. 31/02 o 25:70). */
function dataValida(anno: number, mese: number, giorno: number, ore: number, minuti: number): boolean {
  if (ore > 23 || minuti > 59 || mese < 1 || mese > 12 || giorno < 1) return false;
  return giorno <= new Date(Date.UTC(anno, mese, 0)).getUTCDate(); // ultimo giorno del mese
}

const NUM = String.raw`(\d{1,4}(?:\.\d{3})*[.,]\d{1,3})`;

function trova(testo: string, schemi: RegExp[]): RegExpMatchArray | null {
  for (const schema of schemi) {
    const m = testo.match(schema);
    if (m) return m;
  }
  return null;
}

// Uno scontrino reale è lungo al massimo qualche migliaio di caratteri
export const MAX_CARATTERI_OCR = 10_000;

/** Estrae i campi dal testo grezzo restituito dall'OCR. */
export function estraiCampi(testoOcr: string): ScontrinoLetto {
  const testoGrezzo = testoOcr.slice(0, MAX_CARATTERI_OCR);
  const testo = testoGrezzo.toUpperCase().replace(/[ \t]+/g, " ");

  const piva = trova(testo, [/P\.?\s?IVA\s*[:.]?\s*(?:IT)?\s*(\d{11})/]);

  const litri = trova(testo, [
    new RegExp(String.raw`\b(?:LITRI|LT\.?)\s*[:=]?\s*${NUM}`),
    new RegExp(String.raw`${NUM}\s*(?:LITRI|LT\.?|L)\b`),
  ]);

  const prezzo = trova(testo, [
    /(?:EUR|€)\s*\/\s*L(?:T|ITRO)?\.?\s*[:=]?\s*(\d[.,]\d{3})/,
    /PREZZO[^\d\n]{0,20}(\d[.,]\d{3})/,
    /(\d[.,]\d{3})\s*(?:EUR|€)\s*\/\s*L/,
  ]);

  const importo = trova(testo, [
    new RegExp(String.raw`(?:TOTALE|IMPORTO)[^\d\n]{0,20}${NUM}`),
  ]);

  const data = testo.match(/(\d{2})[/\-.](\d{2})[/\-.](\d{2,4})\D{1,6}(\d{2})[:.](\d{2})/);

  const numero = trova(testo, [
    /N\.?\s?(?:OPERAZIONE|OPER\.?|TRANSAZIONE|TRANS\.?|SCONTRINO)\s*[:.]?\s*(\d{1,10})/,
    /(?:OPERAZIONE|TRANSAZIONE|SCONTRINO)\s*N\.?\s*[:.]?\s*(\d{1,10})/,
  ]);

  const carburante = testo.match(/\b(GASOLIO|DIESEL|BENZINA|SENZA PIOMBO|GPL|METANO|HVO)\b/);

  let dataOra: Date | null = null;
  if (data) {
    const anno = data[3].length === 2 ? 2000 + Number(data[3]) : Number(data[3]);
    const [giorno, mese, ore, minuti] = [data[1], data[2], data[4], data[5]].map(Number);
    if (dataValida(anno, mese, giorno, ore, minuti)) {
      dataOra = dataDaOraItaliana(anno, mese, giorno, ore, minuti);
    }
  }

  return {
    numeroOperazione: numero?.[1] ?? null,
    dataOra,
    litri: litri ? numeroItaliano(litri[1]) : null,
    prezzoLitro: prezzo ? numeroItaliano(prezzo[1]) : null,
    importo: importo ? numeroItaliano(importo[1]) : null,
    carburante: carburante?.[1] ?? null,
    partitaIva: piva?.[1] ?? null,
    testo: testoGrezzo,
  };
}

/**
 * Invia la foto a PaddleOCR-VL tramite un'API compatibile OpenAI
 * (es. DeepInfra, Novita) e restituisce il testo letto.
 */
export async function leggiTestoDaFoto(foto: Buffer, tipoMime: string): Promise<string> {
  const url = process.env.OCR_API_URL;
  const chiave = process.env.OCR_API_KEY;
  const modello = process.env.OCR_MODEL;
  if (!url || !chiave || !modello) {
    throw new Error("Configurazione OCR mancante (OCR_API_URL, OCR_API_KEY, OCR_MODEL)");
  }

  const risposta = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${chiave}` },
    body: JSON.stringify({
      model: modello,
      max_tokens: 2048,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:${tipoMime};base64,${foto.toString("base64")}` } },
            { type: "text", text: "OCR:" },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!risposta.ok) {
    throw new Error(`OCR: il servizio ha risposto ${risposta.status}`);
  }
  const json = (await risposta.json()) as { choices?: { message?: { content?: string } }[] };
  return json.choices?.[0]?.message?.content ?? "";
}

export async function leggiScontrino(foto: Buffer, tipoMime: string): Promise<ScontrinoLetto> {
  return estraiCampi(await leggiTestoDaFoto(foto, tipoMime));
}
