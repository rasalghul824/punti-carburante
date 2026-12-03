"use client";

import { useActionState } from "react";
import { azioneApprova, azioneRettifica, azioneRifiuta, type StatoModulo } from "./azioni";

const campo = "rounded-lg border border-stone-300 bg-white px-3 py-2";
const iniziale: StatoModulo = {};

function Messaggio({ stato }: { stato: StatoModulo }) {
  if (!stato.messaggio) return null;
  return (
    <p role={stato.ok ? "status" : "alert"} className={`rounded-lg p-2 text-sm ${stato.ok ? "bg-teal-50 text-teal-900" : "bg-red-50 text-red-800"}`}>
      {stato.messaggio}
    </p>
  );
}

const MOTIVI_FREQUENTI = [
  "Scontrino non leggibile: ricaricare una foto più nitida",
  "Scontrino di un altro impianto",
  "Scontrino già utilizzato",
  "Dati dello scontrino non coerenti",
];

export function ModuloRevisione({ scontrinoId, litriLetti }: { scontrinoId: string; litriLetti: string | null }) {
  const [statoA, approva, approvando] = useActionState(azioneApprova, iniziale);
  const [statoR, rifiuta, rifiutando] = useActionState(azioneRifiuta, iniziale);
  const occupato = approvando || rifiutando;

  // Decisione presa: al posto dei moduli resta solo l'esito
  const esito = statoA.ok ? statoA : statoR.ok ? statoR : null;
  if (esito) return <Messaggio stato={esito} />;

  return (
    <div className="flex flex-col gap-3">
      <form action={approva} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="scontrinoId" value={scontrinoId} />
        <label className="flex flex-col text-sm">
          Litri (correggi se letti male)
          <input name="litri" required inputMode="decimal" defaultValue={litriLetti?.replace(".", ",") ?? ""} className={`${campo} w-28`} />
        </label>
        <button type="submit" disabled={occupato} className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white disabled:bg-stone-300">
          Approva
        </button>
      </form>
      <Messaggio stato={statoA} />
      <form action={rifiuta} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="scontrinoId" value={scontrinoId} />
        <label className="flex min-w-0 flex-1 flex-col text-sm">
          Motivo del rifiuto (lo vede il cliente)
          <input name="motivo" required minLength={3} maxLength={200} list="motivi-frequenti" className={campo} />
        </label>
        <datalist id="motivi-frequenti">
          {MOTIVI_FREQUENTI.map((m) => <option key={m} value={m} />)}
        </datalist>
        <button type="submit" disabled={occupato} className="rounded-lg bg-red-700 px-4 py-2 font-medium text-white disabled:bg-stone-300">
          Rifiuta
        </button>
      </form>
      <Messaggio stato={statoR} />
    </div>
  );
}

export function ModuloRettifica({ clienteId }: { clienteId: string }) {
  const [stato, rettifica, invio] = useActionState(azioneRettifica, iniziale);
  return (
    <form action={rettifica} className="flex flex-col gap-2">
      <input type="hidden" name="clienteId" value={clienteId} />
      <div className="flex flex-wrap gap-2">
        <label className="flex flex-col text-sm">
          Punti (+ o −)
          <input name="punti" required inputMode="numeric" placeholder="es. 50 o -20" className={`${campo} w-32`} />
        </label>
        <label className="flex min-w-0 flex-1 flex-col text-sm">
          Motivo (obbligatorio)
          <input name="nota" required minLength={3} maxLength={200} className={campo} />
        </label>
      </div>
      <button type="submit" disabled={invio} className="self-start rounded-lg bg-stone-800 px-4 py-2 font-medium text-white disabled:bg-stone-300">
        Registra rettifica
      </button>
      <Messaggio stato={stato} />
    </form>
  );
}
