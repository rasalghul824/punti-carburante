// Prova lo schema e il servizio su un PostgreSQL vero (PGlite, in memoria).
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Db } from "@/db/tipi";
import { estraiCampi } from "@/lib/ocr";
import { valutaScontrino } from "@/lib/regole";
import { registraScontrino } from "@/lib/servizio-scontrini";

const PIVA = "01234567890";
const migrazione = readFileSync("drizzle/0000_iniziale.sql", "utf8");

function scontrino(numero: string, litri: string, ora = "18:42", giorno = "27/11/2026") {
  const prezzo = 1.709;
  const importo = (Number(litri.replace(",", ".")) * prezzo).toFixed(2).replace(".", ",");
  return estraiCampi(`P.IVA ${PIVA}\nGASOLIO\nLITRI ${litri}\nEUR/L 1,709\nTOTALE ${importo}\n${giorno} ${ora}\nN. OPERAZIONE ${numero}`);
}

let db: Db;
let mario: string;
let luigi: string;

beforeEach(async () => {
  const client = new PGlite();
  await client.exec(migrazione.replaceAll("--> statement-breakpoint", ""));
  db = drizzle(client, { schema }) as unknown as Db;
  [{ id: mario }, { id: luigi }] = await db
    .insert(schema.clienti)
    .values([{ telefono: "+391" }, { telefono: "+392" }])
    .returning({ id: schema.clienti.id });
});

async function carica(clienteId: string, letto: ReturnType<typeof estraiCampi>, adesso: Date) {
  return registraScontrino(db, {
    clienteId,
    letto,
    valutazione: valutaScontrino(letto, PIVA, adesso),
    fotoChiave: null,
    adesso,
  });
}

const sera27 = new Date("2026-11-27T18:00:00Z");

describe("registraScontrino", () => {
  it("accredita i punti e aggiorna saldo e storico", async () => {
    const r = await carica(mario, scontrino("1", "42,35"), sera27);
    expect(r).toMatchObject({ esito: "approvato", puntiAccreditati: 42, saldo: 42, buoniEmessi: [] });
    const movimenti = await db.select().from(schema.movimentiPunti).where(eq(schema.movimentiPunti.clienteId, mario));
    expect(movimenti).toHaveLength(1);
  });

  it("blocca il secondo scontrino nello stesso giorno", async () => {
    await carica(mario, scontrino("1", "40,00"), sera27);
    const r = await carica(mario, scontrino("2", "40,00", "18:50"), new Date("2026-11-27T18:10:00Z"));
    expect(r.esito).toBe("rifiutato");
    expect(r.motivi[0]).toMatch(/uno al giorno/);
    expect(r.saldo).toBe(40);
  });

  it("blocca lo stesso scontrino caricato da un altro cliente", async () => {
    await carica(mario, scontrino("7", "40,00"), sera27);
    const r = await carica(luigi, scontrino("7", "40,00"), sera27);
    expect(r).toMatchObject({ esito: "rifiutato", motivi: ["Questo scontrino è già stato utilizzato"] });
  });

  it("uno scontrino rifiutato non consuma il limite giornaliero", async () => {
    const vecchio = scontrino("1", "40,00", "08:00", "26/11/2026");
    expect((await carica(mario, vecchio, sera27)).esito).toBe("rifiutato");
    expect((await carica(mario, scontrino("2", "40,00"), sera27)).esito).toBe("approvato");
  });

  it("due caricamenti lanciati insieme: ne passa uno solo", async () => {
    const risultati = await Promise.all([
      carica(mario, scontrino("1", "40,00"), sera27),
      carica(mario, scontrino("2", "40,00"), sera27),
    ]);
    expect(risultati.filter((r) => r.esito === "approvato")).toHaveLength(1);
  });

  it("a 500 punti emette il buono e scala 500 punti", async () => {
    await db.update(schema.clienti).set({ saldoPunti: 480 }).where(eq(schema.clienti.id, mario));
    const r = await carica(mario, scontrino("1", "45,00"), sera27);
    expect(r.saldo).toBe(25); // 480 + 45 − 500
    expect(r.buoniEmessi).toHaveLength(1);
    expect(r.buoniEmessi[0]).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const buoni = await db.select().from(schema.buoni).where(eq(schema.buoni.clienteId, mario));
    expect(buoni).toHaveLength(1);
  });
});
