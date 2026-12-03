// Pannello di amministrazione: revisione scontrini, rettifiche punti, elenchi.
// Ogni funzione che modifica dati ricontrolla il ruolo admin e registra CHI ha fatto l'operazione.

import { and, asc, count, desc, eq, gte, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { buoni, clienti, movimentiPunti, scontrini, user, type Cliente } from "@/db/schema";
import type { Db } from "@/db/tipi";
import { tipoDaChiave, type ArchivioFoto } from "./archivio-foto";
import { calcolaPunti } from "./regole";
import { emettiBuoniMaturati } from "./servizio-scontrini";

export function eAdmin(persona: Pick<Cliente, "ruolo">): boolean {
  return persona.ruolo === "admin";
}

export const MESSAGGI_ADMIN = {
  nonAutorizzato: "Operazione riservata agli amministratori",
  nonTrovato: "Elemento non trovato",
  giaRevisionato: "Questo scontrino è già stato revisionato",
  litri: "Inserisci i litri (es. 42,35): numero maggiore di 0 e al massimo 500",
  motivo: "Scrivi un motivo (da 3 a 200 caratteri)",
  punti: "Inserisci un numero intero di punti diverso da 0 (massimo ±10.000)",
  nota: "Scrivi il motivo della rettifica (da 3 a 200 caratteri)",
  saldoInsufficiente: "Il saldo del cliente non può diventare negativo",
} as const;

export type EsitoAdmin<T = object> = ({ ok: true } & T) | { ok: false; errore: string };

// ── Validazione degli input (arrivano dai moduli: non ci fidiamo) ─────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const idValido = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

export function leggiLitri(valore: unknown): number | null {
  if (typeof valore !== "string" && typeof valore !== "number") return null;
  const testo = String(valore).trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(testo)) return null;
  const litri = Number(testo);
  return litri > 0 && litri <= 500 ? litri : null;
}

export function leggiPuntiRettifica(valore: unknown): number | null {
  if (typeof valore !== "string" && typeof valore !== "number") return null;
  const testo = String(valore).trim();
  if (!/^[+-]?\d{1,5}$/.test(testo)) return null;
  const punti = Number(testo);
  return punti !== 0 && Math.abs(punti) <= 10_000 ? punti : null;
}

export function leggiTestoBreve(valore: unknown): string | null {
  if (typeof valore !== "string") return null;
  const testo = valore.trim().replace(/\s+/g, " ");
  return testo.length >= 3 && testo.length <= 200 ? testo : null;
}

// ── Revisione scontrini ───────────────────────────────────────────────────

/** Approva uno scontrino in revisione (con i litri eventualmente corretti) e accredita i punti. */
export async function approvaScontrino(
  db: Db,
  admin: Cliente,
  input: { scontrinoId: unknown; litri: unknown },
  adesso: Date = new Date(),
): Promise<EsitoAdmin<{ punti: number; buoniEmessi: number }>> {
  if (!eAdmin(admin)) return { ok: false, errore: MESSAGGI_ADMIN.nonAutorizzato };
  if (!idValido(input.scontrinoId)) return { ok: false, errore: MESSAGGI_ADMIN.nonTrovato };
  const litri = leggiLitri(input.litri);
  if (litri === null) return { ok: false, errore: MESSAGGI_ADMIN.litri };
  const scontrinoId = input.scontrinoId;
  const punti = calcolaPunti(litri);

  return db.transaction(async (tx) => {
    // Passa da "in revisione" ad "approvato" una volta sola, anche con due admin insieme
    const [aggiornato] = await tx
      .update(scontrini)
      .set({ stato: "approvato", litri: litri.toFixed(2), puntiAccreditati: punti, revisionatoIl: adesso, revisionatoDa: admin.id })
      .where(and(eq(scontrini.id, scontrinoId), eq(scontrini.stato, "in_revisione")))
      .returning({ clienteId: scontrini.clienteId });
    if (!aggiornato) return { ok: false as const, errore: MESSAGGI_ADMIN.giaRevisionato };

    if (punti > 0) {
      await tx.insert(movimentiPunti).values({
        clienteId: aggiornato.clienteId,
        tipo: "accredito_scontrino",
        punti,
        scontrinoId,
        autoreId: admin.id,
        nota: "Approvato dopo revisione",
      });
      await tx
        .update(clienti)
        .set({ saldoPunti: sql`${clienti.saldoPunti} + ${punti}` })
        .where(eq(clienti.id, aggiornato.clienteId));
    }
    const nuoviBuoni = await emettiBuoniMaturati(tx, aggiornato.clienteId);
    return { ok: true as const, punti, buoniEmessi: nuoviBuoni.length };
  });
}

/** Rifiuta uno scontrino in revisione, con un motivo che vedrà anche il cliente. */
export async function rifiutaScontrino(
  db: Db,
  admin: Cliente,
  input: { scontrinoId: unknown; motivo: unknown },
  adesso: Date = new Date(),
): Promise<EsitoAdmin> {
  if (!eAdmin(admin)) return { ok: false, errore: MESSAGGI_ADMIN.nonAutorizzato };
  if (!idValido(input.scontrinoId)) return { ok: false, errore: MESSAGGI_ADMIN.nonTrovato };
  const motivo = leggiTestoBreve(input.motivo);
  if (!motivo) return { ok: false, errore: MESSAGGI_ADMIN.motivo };

  const aggiornati = await db
    .update(scontrini)
    .set({ stato: "rifiutato", motivi: [motivo], revisionatoIl: adesso, revisionatoDa: admin.id })
    .where(and(eq(scontrini.id, input.scontrinoId), eq(scontrini.stato, "in_revisione")))
    .returning({ id: scontrini.id });
  return aggiornati.length ? { ok: true } : { ok: false, errore: MESSAGGI_ADMIN.giaRevisionato };
}

// ── Rettifiche punti ──────────────────────────────────────────────────────

/** Aggiunge (o toglie) punti a mano, con nota obbligatoria. Il saldo non può andare sotto zero. */
export async function rettificaPunti(
  db: Db,
  admin: Cliente,
  input: { clienteId: unknown; punti: unknown; nota: unknown },
): Promise<EsitoAdmin<{ saldo: number; buoniEmessi: number }>> {
  if (!eAdmin(admin)) return { ok: false, errore: MESSAGGI_ADMIN.nonAutorizzato };
  if (!idValido(input.clienteId)) return { ok: false, errore: MESSAGGI_ADMIN.nonTrovato };
  const punti = leggiPuntiRettifica(input.punti);
  if (punti === null) return { ok: false, errore: MESSAGGI_ADMIN.punti };
  const nota = leggiTestoBreve(input.nota);
  if (!nota) return { ok: false, errore: MESSAGGI_ADMIN.nota };
  const clienteId = input.clienteId;

  return db.transaction(async (tx) => {
    const [aggiornato] = await tx
      .update(clienti)
      .set({ saldoPunti: sql`${clienti.saldoPunti} + ${punti}` })
      .where(and(eq(clienti.id, clienteId), gte(sql`${clienti.saldoPunti} + ${punti}`, 0)))
      .returning({ id: clienti.id });
    if (!aggiornato) {
      const [esiste] = await tx.select({ id: clienti.id }).from(clienti).where(eq(clienti.id, clienteId));
      return { ok: false as const, errore: esiste ? MESSAGGI_ADMIN.saldoInsufficiente : MESSAGGI_ADMIN.nonTrovato };
    }
    await tx.insert(movimentiPunti).values({ clienteId, tipo: "rettifica", punti, nota, autoreId: admin.id });
    const nuoviBuoni = punti > 0 ? await emettiBuoniMaturati(tx, clienteId) : [];
    const [{ saldo }] = await tx.select({ saldo: clienti.saldoPunti }).from(clienti).where(eq(clienti.id, clienteId));
    return { ok: true as const, saldo, buoniEmessi: nuoviBuoni.length };
  });
}

// ── Letture per le pagine ─────────────────────────────────────────────────

export async function statistiche(db: Db, adesso: Date = new Date()) {
  const trentaGiorniFa = new Date(adesso.getTime() - 30 * 86_400_000);
  const [[inRevisione], [totClienti], [disponibili], [usati]] = await Promise.all([
    db.select({ n: count() }).from(scontrini).where(eq(scontrini.stato, "in_revisione")),
    db.select({ n: count() }).from(clienti),
    db.select({ n: count() }).from(buoni).where(isNull(buoni.usatoIl)),
    db.select({ n: count() }).from(buoni).where(gte(buoni.usatoIl, trentaGiorniFa)),
  ]);
  return { inRevisione: inRevisione.n, clienti: totClienti.n, buoniDisponibili: disponibili.n, buoniUsati30Giorni: usati.n };
}

// Contatto dell'account: il cellulare se presente, altrimenti l'email
const contattoDi = (u: typeof user) => sql<string>`coalesce(${u.phoneNumber}, ${u.email})`;

/** Trasforma il testo cercato in un filtro sicuro (i caratteri jolly di SQL vengono neutralizzati). */
function filtroRicerca(ricerca: unknown) {
  if (typeof ricerca !== "string") return undefined;
  const testo = ricerca.trim().toLowerCase().slice(0, 60);
  if (!testo) return undefined;
  const cifre = testo.replace(/\D/g, "");
  const letterale = testo.replace(/[\\%_]/g, (c) => `\\${c}`);
  const perEmail = ilike(user.email, `%${letterale}%`);
  // Solo cifre (anche con spazi): può essere un pezzo di numero di telefono
  return /^[\d\s+]+$/.test(testo) && cifre ? or(ilike(user.phoneNumber, `%${cifre}%`), perEmail) : perEmail;
}

export async function scontriniInRevisione(db: Db, limite = 50) {
  return db
    .select({ scontrino: scontrini, contatto: contattoDi(user) })
    .from(scontrini)
    .innerJoin(clienti, eq(clienti.id, scontrini.clienteId))
    .innerJoin(user, eq(user.id, clienti.utenteId))
    .where(eq(scontrini.stato, "in_revisione"))
    .orderBy(asc(scontrini.caricatoIl))
    .limit(limite);
}

/** Ricerca per pezzo di email o di numero di telefono. */
export async function elencoClienti(db: Db, ricerca: unknown, limite = 50) {
  return db
    .select({
      id: clienti.id,
      contatto: contattoDi(user),
      saldo: clienti.saldoPunti,
      ruolo: clienti.ruolo,
      creatoIl: clienti.creatoIl,
    })
    .from(clienti)
    .innerJoin(user, eq(user.id, clienti.utenteId))
    .where(filtroRicerca(ricerca))
    .orderBy(desc(clienti.creatoIl))
    .limit(limite);
}

export async function dettaglioCliente(db: Db, clienteId: unknown) {
  if (!idValido(clienteId)) return null;
  const [riga] = await db
    .select({ cliente: clienti, contatto: contattoDi(user) })
    .from(clienti)
    .innerJoin(user, eq(user.id, clienti.utenteId))
    .where(eq(clienti.id, clienteId));
  if (!riga) return null;

  const [movimenti, ultimiScontrini, suoiBuoni] = await Promise.all([
    db.select().from(movimentiPunti).where(eq(movimentiPunti.clienteId, clienteId)).orderBy(desc(movimentiPunti.creatoIl)).limit(100),
    db.select().from(scontrini).where(eq(scontrini.clienteId, clienteId)).orderBy(desc(scontrini.caricatoIl)).limit(30),
    db.select().from(buoni).where(eq(buoni.clienteId, clienteId)).orderBy(desc(buoni.emessoIl)),
  ]);
  return { ...riga, movimenti, scontrini: ultimiScontrini, buoni: suoiBuoni };
}

export async function buoniConvalidati(db: Db, limite = 100) {
  const operatore = alias(clienti, "operatore");
  const utenteOperatore = alias(user, "utente_operatore");
  return db
    .select({
      id: buoni.id,
      emessoIl: buoni.emessoIl,
      usatoIl: buoni.usatoIl,
      cliente: contattoDi(user),
      operatore: sql<string | null>`coalesce(${utenteOperatore.phoneNumber}, ${utenteOperatore.email})`,
    })
    .from(buoni)
    .innerJoin(clienti, eq(clienti.id, buoni.clienteId))
    .innerJoin(user, eq(user.id, clienti.utenteId))
    .leftJoin(operatore, eq(operatore.id, buoni.validatoDa))
    .leftJoin(utenteOperatore, eq(utenteOperatore.id, operatore.utenteId))
    .where(isNotNull(buoni.usatoIl))
    .orderBy(desc(buoni.usatoIl))
    .limit(limite);
}

/** Foto di uno scontrino, solo per gli amministratori. */
export async function fotoScontrino(
  db: Db,
  archivio: ArchivioFoto,
  admin: Cliente,
  scontrinoId: unknown,
): Promise<{ contenuto: Uint8Array; tipo: string } | null> {
  if (!eAdmin(admin) || !idValido(scontrinoId)) return null;
  const [s] = await db.select({ chiave: scontrini.fotoChiave }).from(scontrini).where(eq(scontrini.id, scontrinoId));
  if (!s?.chiave) return null;
  const contenuto = await archivio.leggi(s.chiave);
  return contenuto ? { contenuto, tipo: tipoDaChiave(s.chiave) } : null;
}
