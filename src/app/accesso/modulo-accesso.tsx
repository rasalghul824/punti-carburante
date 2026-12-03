"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { Canale } from "@/lib/servizio-accesso";
import { azioneInviaCodice, azioneVerificaCodice, type StatoAccesso } from "./azioni";

const iniziale: StatoAccesso = { passo: "contatto" };

const campo = "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg";
const bottone = "rounded-xl bg-teal-700 px-5 py-4 text-lg font-medium text-white disabled:bg-stone-300";

// Cosa cambia nell'interfaccia tra accesso via email e via SMS
const TESTI = {
  email: {
    etichetta: "Il tuo indirizzo email",
    input: { type: "email", inputMode: "email", autoComplete: "email", maxLength: 254, placeholder: "nome@esempio.it" },
    dove: "via email",
    cambia: "Non hai ricevuto il codice? Controlla anche nella posta indesiderata, oppure cambia email",
  },
  sms: {
    etichetta: "Numero di cellulare",
    input: { type: "tel", inputMode: "tel", autoComplete: "tel", maxLength: 20, placeholder: "333 123 4567" },
    dove: "via SMS",
    cambia: "Non hai ricevuto il codice? Cambia numero o richiedilo di nuovo",
  },
} as const;

function Errore({ testo }: { testo?: string }) {
  if (!testo) return null;
  return <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{testo}</p>;
}

export function ModuloAccesso({ canale }: { canale: Canale }) {
  const testi = TESTI[canale];
  const [statoInvio, inviaCodice, inviando] = useActionState(azioneInviaCodice, iniziale);
  // Permette di tornare al primo passo (per correggere il contatto o richiedere un nuovo codice)
  const [tornaIndietro, setTornaIndietro] = useState(false);

  if (statoInvio.passo === "codice" && !tornaIndietro) {
    return <PassoCodice stato={statoInvio} testoCambia={testi.cambia} onCambia={() => setTornaIndietro(true)} />;
  }

  function invia(form: FormData) {
    setTornaIndietro(false);
    inviaCodice(form);
  }

  return (
    <form action={invia} className="flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="font-medium">{testi.etichetta}</span>
        <input
          name="contatto"
          required
          {...testi.input}
          defaultValue={statoInvio.passo === "contatto" ? statoInvio.contattoInserito : undefined}
          className={campo}
        />
      </label>
      <Errore testo={statoInvio.errore} />
      <button type="submit" disabled={inviando} className={bottone}>
        {inviando ? "Invio in corso…" : `Inviami il codice ${testi.dove}`}
      </button>
    </form>
  );
}

function PassoCodice({
  stato,
  testoCambia,
  onCambia,
}: {
  stato: Extract<StatoAccesso, { passo: "codice" }>;
  testoCambia: string;
  onCambia: () => void;
}) {
  const [statoVerifica, verifica, verificando] = useActionState(azioneVerificaCodice, stato);

  return (
    <form action={verifica} className="flex flex-col gap-4">
      <p className="text-stone-700">
        Abbiamo inviato un codice a <strong>{stato.contattoMascherato}</strong>. Scade tra 5 minuti.
      </p>
      <input type="hidden" name="contatto" value={stato.contatto} />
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
        <input
          type="checkbox"
          name="consenso"
          value="si"
          required
          defaultChecked={statoVerifica.passo === "codice" && statoVerifica.consenso}
          className="mt-1 h-5 w-5"
        />
        <span>
          Ho letto l&apos;
          <Link href="/privacy" className="text-teal-700 underline" target="_blank">
            informativa privacy
          </Link>{" "}
          e accetto il trattamento dei miei dati per partecipare al programma punti.
        </span>
      </label>
      <Errore testo={statoVerifica.errore} />
      <button type="submit" disabled={verificando} className={bottone}>
        {verificando ? "Verifica…" : "Accedi"}
      </button>
      <button type="button" onClick={onCambia} className="text-sm text-teal-700 underline">
        {testoCambia}
      </button>
    </form>
  );
}
