// POST /api/scontrini — il cliente carica la foto dello scontrino.
import { db } from "@/db";
import { REGOLE, partitaIvaImpianto } from "@/lib/config";
import { leggiScontrino } from "@/lib/ocr";
import { valutaScontrino } from "@/lib/regole";
import { registraScontrino } from "@/lib/servizio-scontrini";
import { clienteCorrente } from "@/lib/sessione";
import { salvaFoto } from "@/lib/storage";

const TIPI_AMMESSI: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  const cliente = await clienteCorrente();
  if (!cliente) {
    return Response.json({ errore: "Devi accedere per caricare uno scontrino" }, { status: 401 });
  }

  const dati = await request.formData().catch(() => null);
  const foto = dati?.get("foto");
  if (!(foto instanceof File)) {
    return Response.json({ errore: "Nessuna foto ricevuta" }, { status: 400 });
  }
  const estensione = TIPI_AMMESSI[foto.type];
  if (!estensione) {
    return Response.json({ errore: "Formato non supportato: usa JPG, PNG o WEBP" }, { status: 400 });
  }
  if (foto.size > REGOLE.maxDimensioneFotoMB * 1024 * 1024) {
    return Response.json({ errore: `La foto supera ${REGOLE.maxDimensioneFotoMB} MB` }, { status: 413 });
  }

  const buffer = Buffer.from(await foto.arrayBuffer());

  let letto;
  try {
    letto = await leggiScontrino(buffer, foto.type);
  } catch (err) {
    console.error("Errore OCR", err);
    return Response.json(
      { errore: "Non riusciamo a leggere lo scontrino in questo momento. Riprova tra poco." },
      { status: 502 },
    );
  }

  const valutazione = valutaScontrino(letto, partitaIvaImpianto());
  const fotoChiave = await salvaFoto(buffer, estensione);
  const risultato = await registraScontrino(db, { clienteId: cliente.id, letto, valutazione, fotoChiave });

  return Response.json({
    ...risultato,
    letto: {
      litri: letto.litri,
      importo: letto.importo,
      carburante: letto.carburante,
      dataOra: letto.dataOra?.toISOString() ?? null,
    },
  });
}
