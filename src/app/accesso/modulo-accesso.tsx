"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { azioneInviaCodice, azioneVerificaCodice, type StatoAccesso } from "./azioni";

const iniziale: StatoAccesso = { passo: "telefono" };

const campo = "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg";
const bottone = "rounded-xl bg-teal-700 px-5 py-4 text-lg font-medium text-white disabled:bg-stone-300";

function Errore({ testo }: { testo?: string }) {
  if (!testo) return null;
  return <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{testo}</p>;
}

export function ModuloAccesso() {
  const [statoInvio, inviaCodice, inviando] = useActionState(azioneInviaCodice, iniziale);
  // Permette di tornare al passo del numero (per cambiarlo o richiedere un nuovo codice)
  const [tornaAlNumero, setTornaAlNumero] = useState(false);

  if (statoInvio.passo === "codice" && !tornaAlNumero) {
    return <PassoCodice stato={statoInvio} onCambiaNumero={() => setTornaAlNumero(true)} />;
  }

  function invia(form: FormData) {
    setTornaAlNumero(false);
    inviaCodice(form);
  }

  return (
    <form action={invia} className="flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="font-medium">Numero di cellulare</span>
        <input name="telefono" type="tel" inputMode="tel" autoComplete="tel" required maxLength={20} placeholder="333 123 4567" defaultValue={statoInvio.passo === "telefono" ? statoInvio.telefonoInserito : undefined} className={campo} />
      </label>
      <Errore testo={statoInvio.errore} />
      <button type="submit" disabled={inviando} className={bottone}>
        {inviando ? "Invio in corso…" : "Inviami il codice"}
      </button>
    </form>
  );
}

function PassoCodice({ stato, onCambiaNumero }: { stato: Extract<StatoAccesso, { passo: "codice" }>; onCambiaNumero: () => void }) {
  const [statoVerifica, verifica, verificando] = useActionState(azioneVerificaCodice, stato);

  return (
    <form action={verifica} className="flex flex-col gap-4">
      <p className="text-stone-700">
        Abbiamo inviato un codice a <strong>{stato.telefonoMascherato}</strong>. Scade tra 5 minuti.
      </p>
      <input type="hidden" name="telefono" value={stato.telefono} />
      <label className="flex flex-col gap-2">
        <span className="font-medium">Codice di 6 cifre</span>
        <input
          name="codice"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          className={`${campo} tracking-[0.5em]`}
        />
      </label>
      <label className="flex items-start gap-3 text-sm text-stone-700">
        <input type="checkbox" name="consenso" value="si" required defaultChecked={statoVerifica.passo === "codice" && statoVerifica.consenso} className="mt-1 h-5 w-5" />
        <span>
          Ho letto l&apos;<Link href="/privacy" className="text-teal-700 underline" target="_blank">informativa privacy</Link> e
          accetto il trattamento dei miei dati per partecipare al programma punti.
        </span>
      </label>
      <Errore testo={statoVerifica.errore} />
      <button type="submit" disabled={verificando} className={bottone}>
        {verificando ? "Verifica…" : "Accedi"}
      </button>
      <button type="button" onClick={onCambiaNumero} className="text-sm text-teal-700 underline">
        Non hai ricevuto il codice? Cambia numero o richiedilo di nuovo
      </button>
    </form>
  );
}
