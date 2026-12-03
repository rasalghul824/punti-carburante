// Registra uno scontrino, accredita i punti ed emette i buoni lavaggio.
// Tutto avviene in UNA transazione: o va tutto a buon fine, o non cambia nulla.

import { randomBytes } from "node:crypto";
import { and, desc, eq, gte, ne, sql } from "drizzle-orm";
import { buoni, clienti, movimentiPunti, scontrini } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { REGOLE, giornoItaliano } from "./config";
import type { ScontrinoLetto } from "./ocr";
import { calcolaPunti, type Esito, type Valutazione } from "./regole";

export type RisultatoCaricamento = {
  /** null se lo scontrino non è stato salvato (es. doppio caricamento simultaneo) */
  scontrinoId: string | null;
  esito: Esito;
  motivi: string[];
  puntiAccreditati: number;
  saldo: number;
  buoniEmessi: string[]; // codici dei nuovi buoni lavaggio
};

const MSG_LIMITE = "Hai già caricato uno scontrino oggi: puoi caricarne uno al giorno";
const MSG_DUPLICATO = "Questo scontrino è già stato utilizzato";

function violazioneUnica(err: unknown): string | null {
  // L'errore di Postgres può essere "avvolto" da Drizzle in err.cause
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const x = e as { code?: string; constraint?: string; message?: string };
    if (x.code === "23505") {
      return x.constraint ?? (x.message?.match(/"([^"]+)"/)?.[1] ?? "sconosciuto");
    }
  }
  return null;
}

/** Il cliente ha già uno scontrino valido (o in revisione) oggi? Si controlla PRIMA di pagare l'OCR. */
export async function haGiaCaricatoOggi(db: Db, clienteId: string, adesso: Date = new Date()): Promise<boolean> {
  const [riga] = await db
    .select({ id: scontrini.id })
    .from(scontrini)
    .where(
      and(
        eq(scontrini.clienteId, clienteId),
        eq(scontrini.giornoCaricamento, giornoItaliano(adesso)),
        ne(scontrini.stato, "rifiutato"),
      ),
    )
    .limit(1);
  return riga !== undefined;
}

export const MESSAGGIO_LIMITE_GIORNALIERO = MSG_LIMITE;

export function nuovoCodiceBuono(): string {
  return randomBytes(16).toString("base64url"); // 22 caratteri casuali
}

async function saldoAttuale(db: Db, clienteId: string): Promise<number> {
  const [c] = await db.select({ saldo: clienti.saldoPunti }).from(clienti).where(eq(clienti.id, clienteId));
  return c?.saldo ?? 0;
}

export async function registraScontrino(
  db: Db,
  input: {
    clienteId: string;
    letto: ScontrinoLetto;
    valutazione: Valutazione;
    fotoChiave: string | null;
    adesso?: Date;
  },
): Promise<RisultatoCaricamento> {
  const adesso = input.adesso ?? new Date();
  const giorno = giornoItaliano(adesso);
  const { letto } = input;
  let { esito, motivi } = input.valutazione;

  try {
    return await db.transaction(async (tx) => {
      // Controllo "gentile" del limite giornaliero (l'indice unico fa da rete di sicurezza)
      const [giaOggi] = await tx
        .select({ id: scontrini.id })
        .from(scontrini)
        .where(
          and(
            eq(scontrini.clienteId, input.clienteId),
            eq(scontrini.giornoCaricamento, giorno),
            ne(scontrini.stato, "rifiutato"),
          ),
        );
      if (giaOggi && esito !== "rifiutato") {
        esito = "rifiutato";
        motivi = [MSG_LIMITE];
      }

      // Scontrino già usato (da chiunque)?
      if (esito !== "rifiutato" && letto.numeroOperazione && letto.dataOra) {
        const [doppio] = await tx
          .select({ id: scontrini.id })
          .from(scontrini)
          .where(
            and(
              eq(scontrini.numeroOperazione, letto.numeroOperazione),
              eq(scontrini.dataOraRifornimento, letto.dataOra),
              ne(scontrini.stato, "rifiutato"),
            ),
          );
        if (doppio) {
          esito = "rifiutato";
          motivi = [MSG_DUPLICATO];
        }
      }

      const punti = esito === "approvato" && letto.litri !== null ? calcolaPunti(letto.litri) : 0;

      const [scontrino] = await tx
        .insert(scontrini)
        .values({
          clienteId: input.clienteId,
          stato: esito,
          motivi,
          numeroOperazione: letto.numeroOperazione,
          dataOraRifornimento: letto.dataOra,
          litri: letto.litri?.toFixed(2) ?? null,
          prezzoLitro: letto.prezzoLitro?.toFixed(3) ?? null,
          importo: letto.importo?.toFixed(2) ?? null,
          carburante: letto.carburante,
          partitaIva: letto.partitaIva,
          testoOcr: letto.testo,
          giornoCaricamento: giorno,
          puntiAccreditati: punti,
          fotoChiave: input.fotoChiave,
          caricatoIl: adesso,
        })
        .returning({ id: scontrini.id });

      if (punti === 0) {
        return { scontrinoId: scontrino.id, esito, motivi, puntiAccreditati: 0, saldo: await saldoAttuale(tx, input.clienteId), buoniEmessi: [] };
      }

      await tx.insert(movimentiPunti).values({
        clienteId: input.clienteId,
        tipo: "accredito_scontrino",
        punti,
        scontrinoId: scontrino.id,
      });
      await tx
        .update(clienti)
        .set({ saldoPunti: sql`${clienti.saldoPunti} + ${punti}` })
        .where(eq(clienti.id, input.clienteId));

      const buoniEmessi = await emettiBuoniMaturati(tx, input.clienteId);
      return { scontrinoId: scontrino.id, esito, motivi, puntiAccreditati: punti, saldo: await saldoAttuale(tx, input.clienteId), buoniEmessi };
    });
  } catch (err) {
    const vincolo = violazioneUnica(err);
    if (vincolo === "scontrini_uno_al_giorno") {
      return { scontrinoId: null, esito: "rifiutato", motivi: [MSG_LIMITE], puntiAccreditati: 0, saldo: await saldoAttuale(db, input.clienteId), buoniEmessi: [] };
    }
    if (vincolo === "scontrini_operazione_unica") {
      return { scontrinoId: null, esito: "rifiutato", motivi: [MSG_DUPLICATO], puntiAccreditati: 0, saldo: await saldoAttuale(db, input.clienteId), buoniEmessi: [] };
    }
    throw err;
  }
}

/** Finché il saldo è ≥ 500, emette un buono e scala 500 punti. Va chiamata dentro una transazione. */
export async function emettiBuoniMaturati(tx: Db, clienteId: string): Promise<string[]> {
  const soglia = REGOLE.sogliaBuonoLavaggio;
  const codici: string[] = [];

  for (;;) {
    // Scala i punti SOLO se il saldo è sufficiente (operazione atomica)
    const aggiornati = await tx
      .update(clienti)
      .set({ saldoPunti: sql`${clienti.saldoPunti} - ${soglia}` })
      .where(and(eq(clienti.id, clienteId), gte(clienti.saldoPunti, soglia)))
      .returning({ id: clienti.id });
    if (aggiornati.length === 0) break;

    const codice = nuovoCodiceBuono();
    const [buono] = await tx.insert(buoni).values({ clienteId, codice }).returning({ id: buoni.id });
    await tx.insert(movimentiPunti).values({
      clienteId,
      tipo: "emissione_buono",
      punti: -soglia,
      buonoId: buono.id,
    });
    codici.push(codice);
  }
  return codici;
}

/** Ultimi scontrini del cliente, con stato e motivi (per la sua home). */
export async function ultimiScontrini(db: Db, clienteId: string, limite = 5) {
  return db
    .select({
      id: scontrini.id,
      stato: scontrini.stato,
      motivi: scontrini.motivi,
      litri: scontrini.litri,
      puntiAccreditati: scontrini.puntiAccreditati,
      caricatoIl: scontrini.caricatoIl,
    })
    .from(scontrini)
    .where(eq(scontrini.clienteId, clienteId))
    .orderBy(desc(scontrini.caricatoIl))
    .limit(limite);
}
