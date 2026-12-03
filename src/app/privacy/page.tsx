export const metadata = { title: "Informativa privacy · Punti Carburante" };

// ⚠️ BOZZA: da completare con i dati reali del titolare e da far verificare a un consulente privacy.
export default function PaginaPrivacy() {
  return (
    <article className="flex flex-col gap-4 text-stone-800">
      <h1 className="text-2xl font-semibold">Informativa privacy</h1>
      <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        Bozza in preparazione: il testo definitivo sarà pubblicato prima dell&apos;apertura del servizio.
      </p>
      <h2 className="text-lg font-semibold">Titolare del trattamento</h2>
      <p>[Ragione sociale, indirizzo, partita IVA, email di contatto del distributore]</p>
      <h2 className="text-lg font-semibold">Quali dati trattiamo</h2>
      <p>
        Indirizzo email (o numero di cellulare, se l&apos;accesso avviene via SMS), foto degli scontrini caricati e dati letti dagli stessi (litri, importo, data e ora,
        numero operazione), saldo punti e buoni lavaggio, dati tecnici di accesso (indirizzo IP, tipo di dispositivo).
      </p>
      <h2 className="text-lg font-semibold">Perché</h2>
      <p>Esclusivamente per gestire la partecipazione al programma punti e prevenire usi fraudolenti.</p>
      <h2 className="text-lg font-semibold">Per quanto tempo</h2>
      <p>[Es.: foto degli scontrini cancellate dopo 90 giorni; dati dell&apos;account fino alla cancellazione.]</p>
      <h2 className="text-lg font-semibold">Fornitori coinvolti</h2>
      <p>[Hosting, database, invio delle email (o degli SMS), archivio foto, lettura automatica degli scontrini: elenco e paese.]</p>
      <h2 className="text-lg font-semibold">I tuoi diritti</h2>
      <p>Accesso, rettifica, cancellazione, limitazione, opposizione e reclamo al Garante privacy.</p>
    </article>
  );
}
