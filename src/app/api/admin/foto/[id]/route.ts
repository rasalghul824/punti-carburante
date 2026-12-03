// GET /api/admin/foto/:id — foto di uno scontrino, SOLO per gli amministratori.
// Le foto restano nel bucket privato: passano da qui, dopo il controllo del ruolo.
import { db } from "@/db";
import { archivioFoto } from "@/lib/archivio-server";
import { fotoScontrino } from "@/lib/servizio-admin";
import { clienteCorrente } from "@/lib/sessione";

export async function GET(_request: Request, ctx: RouteContext<"/api/admin/foto/[id]">) {
  const { id } = await ctx.params;
  const admin = await clienteCorrente();
  // Stessa risposta per "non autorizzato" e "non esiste": non riveliamo nulla
  const foto = admin ? await fotoScontrino(db, archivioFoto(), admin, id) : null;
  if (!foto) return new Response("Non trovato", { status: 404 });

  return new Response(Buffer.from(foto.contenuto), {
    headers: {
      "Content-Type": foto.tipo,
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
