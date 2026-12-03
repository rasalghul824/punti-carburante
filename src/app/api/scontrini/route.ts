// POST /api/scontrini — il cliente carica la foto dello scontrino.
import { db } from "@/db";
import { REGOLE, partitaIvaImpianto } from "@/lib/config";
import { env } from "@/lib/env";
import { consumaLimite } from "@/lib/limiti";
import { archivioFoto } from "@/lib/archivio-server";
import { leggiScontrino } from "@/lib/ocr";
import { richiestaStessaOrigine, tipoImmagine } from "@/lib/sicurezza-http";
import { ErroreArchivio, ErroreLettura, elaboraScontrino } from "@/lib/servizio-caricamento";
import { MESSAGGIO_LIMITE_GIORNALIERO, haGiaCaricatoOggi } from "@/lib/servizio-scontrini";
import { clienteCorrente } from "@/lib/sessione";

const MAX_BYTE = REGOLE.maxDimensioneFotoMB * 1024 * 1024;
// Margine per i campi del modulo multipart oltre alla foto
const MAX_BYTE_RICHIESTA = MAX_BYTE + 64 * 1024;
// Ogni lettura OCR costa: limitiamo i tentativi anche se poi vengono rifiutati
const LIMITE_TENTATIVI = { max: 5, finestraSecondi: 60 * 60 };

function errore(messaggio: string, status: number) {
  return Response.json({ errore: messaggio }, { status });
}

export async function POST(request: Request) {
  if (!richiestaStessaOrigine(request.headers, env().BETTER_AUTH_URL)) {
    return errore("Richiesta non consentita", 403);
  }

  const cliente = await clienteCorrente();
  if (!cliente) return errore("Devi accedere per caricare uno scontrino", 401);

  // Rifiutiamo i file troppo grandi PRIMA di leggerli in memoria
  const lunghezza = Number(request.headers.get("content-length"));
  if (!Number.isFinite(lunghezza) || lunghezza <= 0) return errore("Richiesta non valida", 411);
  if (lunghezza > MAX_BYTE_RICHIESTA) return errore(`La foto supera ${REGOLE.maxDimensioneFotoMB} MB`, 413);

  if (await haGiaCaricatoOggi(db, cliente.id)) return errore(MESSAGGIO_LIMITE_GIORNALIERO, 429);
  if (!(await consumaLimite(db, `scontrino:cliente:${cliente.id}`, LIMITE_TENTATIVI))) {
    return errore("Troppi tentativi di caricamento. Riprova più tardi.", 429);
  }

  const dati = await request.formData().catch(() => null);
  const foto = dati?.get("foto");
  if (!(foto instanceof File)) return errore("Nessuna foto ricevuta", 400);
  if (foto.size > MAX_BYTE) return errore(`La foto supera ${REGOLE.maxDimensioneFotoMB} MB`, 413);

  const contenuto = Buffer.from(await foto.arrayBuffer());
  const immagine = tipoImmagine(contenuto);
  if (!immagine) return errore("Formato non supportato: usa una foto JPG, PNG o WEBP", 415);

  let risultato;
  try {
    risultato = await elaboraScontrino(
      { db, archivio: archivioFoto(), leggi: leggiScontrino, partitaIvaImpianto: partitaIvaImpianto() },
      { clienteId: cliente.id, contenuto, immagine },
    );
  } catch (err) {
    if (err instanceof ErroreArchivio || err instanceof ErroreLettura) {
      console.error(err.message, err.cause instanceof Error ? err.cause.message : err.cause);
      return errore("Non riusciamo a elaborare lo scontrino in questo momento. Riprova tra poco.", 503);
    }
    throw err;
  }

  // Restituiamo solo ciò che serve all'interfaccia, mai il testo OCR completo
  return Response.json({
    esito: risultato.esito,
    motivi: risultato.motivi,
    puntiAccreditati: risultato.puntiAccreditati,
    saldo: risultato.saldo,
    buoniEmessi: risultato.buoniEmessi.length,
    letto: { litri: risultato.letto.litri },
  });
}
