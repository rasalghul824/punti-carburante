"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { approvaScontrino, eAdmin, MESSAGGI_ADMIN, rettificaPunti, rifiutaScontrino } from "@/lib/servizio-admin";
import { clienteCorrente } from "@/lib/sessione";

export type StatoModulo = { ok?: boolean; messaggio?: string };

// Ogni azione ricontrolla il ruolo: una Server Action è raggiungibile da chiunque conosca il suo indirizzo
async function adminCorrente() {
  const persona = await clienteCorrente();
  return persona && eAdmin(persona) ? persona : null;
}

const negato: StatoModulo = { ok: false, messaggio: MESSAGGI_ADMIN.nonAutorizzato };

export async function azioneApprova(_prec: StatoModulo, form: FormData): Promise<StatoModulo> {
  const admin = await adminCorrente();
  if (!admin) return negato;
  const r = await approvaScontrino(db, admin, { scontrinoId: form.get("scontrinoId"), litri: form.get("litri") });
  if (!r.ok) return { ok: false, messaggio: r.errore };
  // Niente refresh: la scheda resta visibile con l'esito finché l'admin non ricarica la pagina
  return { ok: true, messaggio: `Approvato: +${r.punti} punti${r.buoniEmessi ? ` e ${r.buoniEmessi} buono emesso` : ""}` };
}

export async function azioneRifiuta(_prec: StatoModulo, form: FormData): Promise<StatoModulo> {
  const admin = await adminCorrente();
  if (!admin) return negato;
  const r = await rifiutaScontrino(db, admin, { scontrinoId: form.get("scontrinoId"), motivo: form.get("motivo") });
  if (!r.ok) return { ok: false, messaggio: r.errore };
  return { ok: true, messaggio: "Scontrino rifiutato" };
}

export async function azioneRettifica(_prec: StatoModulo, form: FormData): Promise<StatoModulo> {
  const admin = await adminCorrente();
  if (!admin) return negato;
  const r = await rettificaPunti(db, admin, { clienteId: form.get("clienteId"), punti: form.get("punti"), nota: form.get("nota") });
  if (!r.ok) return { ok: false, messaggio: r.errore };
  refresh();
  return { ok: true, messaggio: `Rettifica registrata. Nuovo saldo: ${r.saldo} punti${r.buoniEmessi ? ` (${r.buoniEmessi} buono emesso)` : ""}` };
}
