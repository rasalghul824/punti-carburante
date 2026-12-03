// GET /api/manutenzione — chiamata ogni notte dal cron dell'hosting (vedi vercel.json).
// Protetta da CRON_SECRET: senza il segreto giusto risponde 401.
import { connection } from "next/server";
import { db } from "@/db";
import { archivioFoto } from "@/lib/archivio-server";
import { env } from "@/lib/env";
import { eseguiManutenzione } from "@/lib/manutenzione";
import { bearerValido } from "@/lib/sicurezza-http";

export async function GET(request: Request) {
  await connection(); // mai pre-generata durante la build: va eseguita a ogni chiamata
  const e = env();
  if (!bearerValido(request.headers.get("authorization"), e.CRON_SECRET)) {
    return Response.json({ errore: "Non autorizzato" }, { status: 401 });
  }
  const esito = await eseguiManutenzione(db, archivioFoto(), { giorniConservazione: e.FOTO_CONSERVAZIONE_GIORNI });
  console.info("Manutenzione completata", esito);
  return Response.json(esito);
}
