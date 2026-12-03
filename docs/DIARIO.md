# Diario del progetto

Registro dei passaggi fatti e delle decisioni prese, in ordine cronologico.

## 27 novembre 2026 — Idea e progettazione

**Obiettivo:** un sito per i clienti del distributore. Chi fa rifornimento al self service carica la foto
dello scontrino e accumula punti: **1 litro = 1 punto**, a **500 punti** lavaggio esterno gratuito.
Ogni cliente ha un accesso personale.

**Flusso definito:**
rifornimento → accesso al sito (registrazione o login) → foto dello scontrino → lettura automatica (OCR)
→ controllo validità → accredito punti → a 500 punti buono lavaggio con QR → l'operatore scansiona il QR.

**Decisioni:**
- **OCR: PaddleOCR-VL via API** (es. DeepInfra o Novita), pagato a consumo. Per i volumi di un distributore
  il costo stimato è di pochi centesimi al mese. Un server con GPU proprio sarebbe costato centinaia di euro
  al mese. Alternativa di riserva: Qwen3-VL.
- **Anti-furbetti:** **massimo 1 scontrino al giorno** per cliente (richiesto dal gestore: evita che chi
  raccoglie scontrini buttati accumuli punti), più:
  - un account per numero di cellulare verificato via SMS;
  - ogni scontrino vale una sola volta;
  - caricamento entro 2 ore dal rifornimento;
  - massimo 100 litri per scontrino.
- **Stack:** Next.js + TypeScript, PostgreSQL. **Supabase scartato** (problemi avuti in passato dal gestore)
  in favore di **Neon** (database) + **Better Auth** (accesso) + **Twilio** (SMS) + **Cloudflare R2** (foto).
- **Hosting:** Vercel va bene tecnicamente, ma il piano gratuito non ammette uso commerciale: serve il Pro.
  Alternativa: Netlify.

## 1 dicembre 2026 — Step 1: scheletro del progetto

- Progetto Next.js 16 con TypeScript e Tailwind.
- **Prisma sostituito da Drizzle ORM**: Prisma deve scaricare componenti esterni che nell'ambiente di
  sviluppo non erano raggiungibili; Drizzle è JavaScript puro e ha permesso di testare lo schema su un
  PostgreSQL vero.
- Database: `clienti`, `scontrini`, `movimenti_punti` (storico di ogni + e −), `buoni`. Le regole critiche
  (1 al giorno, scontrino unico, saldo mai negativo, buono unico) sono imposte dal database stesso.
- Valutazione dello scontrino: *approvato*, *in revisione* (dati illeggibili o conti che non tornano: punti
  solo dopo approvazione manuale) o *rifiutato*.
- Pagine: saldo con barra fino a 500 punti, caricamento con fotocamera e compressione della foto.
- 18 test automatici.

## 2 dicembre 2026 — Step 2: accesso e sicurezza

- Accesso con **cellulare + codice SMS** (niente password), Twilio Verify in produzione, codice nel terminale
  in sviluppo (vietato in produzione).
- Solo cellulari italiani, limiti anti-abuso per numero e per IP, tetto giornaliero di SMS.
- Gli endpoint generici di Better Auth non sono esposti: solo invio codice, verifica e uscita.
- Consenso privacy registrato al primo accesso; bozza dell'informativa.
- Rinforzi sul caricamento: anti-CSRF, controllo dimensione e tipo reale del file, limite giornaliero
  verificato prima di pagare l'OCR.
- Header di sicurezza su tutte le pagine.
- **Bug trovati dai test e corretti:**
  - dopo un codice errato si perdeva la spunta del consenso;
  - la build di produzione si bloccava sulla pagina di accesso;
  - date impossibili lette dall'OCR (es. 31/02) diventavano date sbagliate.
- 87 test automatici + 22 controlli end-to-end nel browser.

## 3 dicembre 2026 — Repository e Step 3: foto e manutenzione

- Cronologia del progetto preparata per GitHub (un commit per step + questo diario). Il repository va creato
  dal gestore: la sessione di sviluppo può caricare codice solo su repository già esistenti.
- **Foto su Cloudflare R2**, bucket privato. In sviluppo cartella locale (vietata in produzione).
- Nuovo ordine di elaborazione: foto salvata **prima** dell'OCR; se qualcosa fallisce dopo, la foto viene
  eliminata. Nessun file orfano nemmeno con due invii simultanei.
- **Manutenzione notturna** (cron Vercel alle 02:17 UTC): cancella le foto oltre 90 giorni (tranne quelle
  in revisione), codici SMS, sessioni e contatori scaduti. Endpoint protetto da segreto.
- **Bug trovato e corretto:** l'endpoint di manutenzione veniva eseguito durante la build.
- 115 test automatici + 26 controlli end-to-end.

## 3 dicembre 2026 — Step 4: buoni e area operatore

- Pagina **"I miei buoni"**: QR del buono (generato sul server), codice leggibile, storico dei buoni usati.
  In home un avviso quando c'è un lavaggio gratuito disponibile.
- **Area operatore** (`/operatore`): scansione del QR con la fotocamera del telefono (libreria jsQR, funziona
  anche su iPhone) oppure codice inserito a mano. Convalida in due passi, atomica, con registro di chi
  convalida. Un operatore non può convalidare un proprio buono.
- Script `npm run ruolo` per nominare operatori e amministratori.
- Test end-to-end con **scansione QR vera** (fotocamera simulata da un video che mostra il QR).
- 137 test automatici + 38 controlli end-to-end.
- **Da decidere:** i buoni devono scadere (es. dopo 12 mesi)? Per ora non scadono.

## 3 dicembre 2026 — Repository GitHub e Step 5: pannello di amministrazione

- Repository pubblicato su GitHub (pubblico durante lo sviluppo, scelta del gestore) con 4 issue aperte.
- **Pannello admin** (`/admin`): riepilogo, scontrini da revisionare con foto (approva correggendo i litri,
  o rifiuta con motivo), ricerca clienti per cifre del numero, scheda cliente con storico movimenti e
  rettifiche, elenco lavaggi gratuiti effettuati con l'operatore che li ha convalidati.
- Registro di chi fa cosa: nuove colonne `revisionato_da` e `autore_id` (migrazione `0001_audit_admin`).
- In home il cliente vede i suoi ultimi scontrini con lo stato e, se rifiutati, il motivo.
- **Trovato e corretto dai test:** dopo "Approva" lo scontrino spariva subito con il messaggio di conferma;
  ora l'esito resta visibile nella scheda.
- 177 test automatici + 60 controlli end-to-end.

## 3 dicembre 2026 — Account e accesso via email

- **Account creati:** Neon (database, Francoforte; tabelle create con `drizzle/installazione-completa.sql`),
  Cloudflare R2 (bucket con giurisdizione **UE**), DeepInfra (chiave creata; fondi da ricaricare).
- **Hosting:** scelto **Netlify Free** al posto di Vercel (il piano gratuito di Vercel non ammette uso commerciale).
- **Accesso via email al posto degli SMS** (decisione del gestore, per partire senza costi). Il passaggio agli
  SMS resta pronto: si cambia `METODO_ACCESSO`.
- Protezioni specifiche per l'email: indirizzi equivalenti riconosciuti (alias Gmail/Outlook), domini
  usa-e-getta rifiutati, codice salvato solo come impronta.
- **Trovato e corretto dai test:** Better Auth inviava le email "in sottofondo" ignorando gli errori; ora l'invio
  è gestito dal nostro codice e un errore viene mostrato subito al cliente.
- 248 test automatici + 61 controlli end-to-end.

## Prossimi passi

- [ ] Ticket #1: taratura OCR sugli scontrini veri (in attesa delle foto)
- [ ] Ticket #2: informativa privacy definitiva
