# Punti Carburante

Programma fedeltà per il distributore: il cliente accede con un codice via email (in futuro via SMS), carica la foto dello scontrino
del self service, 1 litro = 1 punto, e a 500 punti riceve un buono per il lavaggio esterno gratuito.

**Stack:** Next.js 16 + TypeScript · PostgreSQL (Neon) con Drizzle ORM · Better Auth (accesso con codice usa-e-getta via email; SMS con Twilio pronto per il futuro)
· Cloudflare R2 · PaddleOCR-VL via API · Tailwind CSS.

## Stato dei lavori

- [x] **Step 1:** database, regole antifrode, lettura scontrino, pagina di caricamento
- [x] **Step 2:** accesso con codice usa-e-getta, protezioni di sicurezza (oggi via email, SMS pronto per il futuro)
- [x] **Step 3:** foto su Cloudflare R2 (bucket privato) e manutenzione notturna automatica
- [x] **Step 4:** pagina "I miei buoni" con QR + area operatore con scanner (fotocamera o codice a mano)
- [x] **Step 5:** pannello di amministrazione (revisione scontrini con foto, rettifiche punti, clienti, buoni usati)

Il diario completo del progetto (decisioni e motivazioni) è in [`docs/DIARIO.md`](docs/DIARIO.md).

### Ticket aperti

- **#1 Taratura OCR sugli scontrini veri.** In attesa di 2–3 foto di scontrini reali della colonnina
  (dati sensibili coperti). Poi: adattare le espressioni in `src/lib/ocr.ts` e aggiungere test col testo reale.
- **#2 Informativa privacy definitiva.** `src/app/privacy/page.tsx` è una bozza: va completata con i dati
  del titolare e verificata da un consulente.

## Struttura

| Percorso | Cosa fa |
|---|---|
| `src/db/schema.ts`, `src/db/schema-auth.ts` | Tabelle: clienti, scontrini, movimenti punti, buoni, limiti + tabelle dell'accesso |
| `drizzle/` | Migrazioni SQL generate dallo schema |
| `src/lib/config.ts` | Regole del programma (punti per litro, soglia 500, finestra 2 ore, max litri…) |
| `src/lib/env.ts` | Validazione delle variabili d'ambiente |
| `src/lib/auth.ts`, `auth-server.ts` | Configurazione di Better Auth (solo codice usa-e-getta, niente password) |
| `src/lib/email.ts`, `posta.ts` | Email: validazione, anti multi-account, invio del codice via SMTP |
| `src/lib/contatto.ts` | Contatto del cliente (email o cellulare) e mascheramento |
| `src/lib/servizio-accesso.ts` | Invio/verifica del codice e limiti anti-abuso |
| `src/lib/sms.ts` | Twilio Verify (produzione) o stampa del codice nel terminale (solo sviluppo) |
| `src/lib/sessione.ts` | Chi è il cliente collegato; protezione delle pagine riservate |
| `src/lib/ocr.ts`, `regole.ts`, `servizio-scontrini.ts` | Lettura scontrino, controlli, punti e buoni |
| `src/lib/archivio-foto.ts`, `archivio-server.ts` | Foto su Cloudflare R2 (produzione) o cartella locale (sviluppo) |
| `src/lib/servizio-caricamento.ts` | Percorso completo: salva foto → OCR → controlli → punti, senza lasciare file orfani |
| `src/lib/manutenzione.ts`, `src/app/api/manutenzione/` | Pulizia notturna: foto vecchie, codici, sessioni e contatori scaduti |
| `src/lib/servizio-buoni.ts`, `src/app/buoni/`, `src/app/operatore/` | Buoni: QR per il cliente, verifica e convalida per l'operatore |
| `src/lib/ruoli.ts`, `scripts/imposta-ruolo.ts` | Nomina di operatori e amministratori |
| `src/lib/servizio-admin.ts`, `src/app/admin/`, `src/app/api/admin/foto/` | Pannello di amministrazione e foto protette |
| `src/lib/sicurezza-http.ts`, `limiti.ts`, `telefono.ts`, `ip.ts` | Controlli di sicurezza riutilizzabili |
| `src/app/accesso/` | Pagina di accesso (Server Actions) |
| `src/app/carica/`, `src/app/api/scontrini/` | Caricamento scontrino |
| `tests/` | Test automatici (Vitest + PostgreSQL in memoria) |
| `e2e/` | Test end-to-end nel browser |

## Sicurezza: cosa è stato fatto

**Accesso**
- Codice di 6 cifre, scade in 5 minuti, si usa una volta sola, massimo 3 tentativi per codice.
  Nel database ne resta solo l'impronta (hash): illeggibile anche in caso di furto dei dati.
- **Email:** lo stesso indirizzo scritto in modi diversi è lo stesso account (`mario.rossi+1@gmail.com` =
  `mariorossi@gmail.com`), e gli indirizzi usa-e-getta (Mailinator, YOPmail…) sono rifiutati: così è più
  difficile aprire tanti account per aggirare il limite di 1 scontrino al giorno.
- L'email viene inviata aspettando l'esito: se non parte, il cliente lo sa subito.
- **SMS (futuro):** solo cellulari italiani (`+393…`), per ridurre le frodi verso numeri esteri a pagamento.
- Limiti anti-abuso salvati nel database (valgono anche con più server):
  3 codici ogni 15 min e 8 al giorno per contatto, 5 ogni 15 min per IP, 10 verifiche ogni 15 min per contatto,
  20 per IP, più un **tetto globale giornaliero** (`LIMITE_CODICI_GIORNALIERO`).
- Stessa risposta per numeri nuovi e già registrati (non si può scoprire chi è cliente).
- Gli endpoint di Better Auth **non sono esposti**: l'app chiama solo le funzioni che servono
  (invio codice, verifica, uscita). Niente cambio numero, password o altro da fuori.
- Ruolo e saldo stanno nella tabella `clienti`, separata dall'account: non modificabili dall'utente.
- Cookie di sessione `HttpOnly`, `SameSite=Lax`, `Secure` in produzione; sessione di 30 giorni.
- Modalità "console" (codice stampato nel terminale) bloccata in produzione.

**Caricamento scontrino**
- Controllo di provenienza (anti-CSRF) su `Origin` e `Sec-Fetch-Site`.
- Dimensione controllata **prima** di leggere il file; tipo di immagine riconosciuto dai primi byte
  (un file HTML/SVG rinominato in `.jpg` viene rifiutato).
- Limite giornaliero verificato **prima** di chiamare l'OCR (che costa), più 5 tentativi/ora per cliente.
- La risposta non contiene il testo OCR né i codici dei buoni.

**Foto degli scontrini**
- Bucket R2 **privato**: le foto non hanno un indirizzo pubblico. Nomi dei file generati dal server
  (data + codice casuale) e verificati a ogni operazione: impossibile leggere o scrivere altri percorsi.
- La foto si salva **prima** della lettura OCR (se l'archivio non funziona non si paga l'OCR); se poi
  qualcosa fallisce, la foto viene eliminata.
- **Cancellazione automatica** dopo `FOTO_CONSERVAZIONE_GIORNI` (default 90), tranne gli scontrini ancora
  in revisione. Endpoint di manutenzione protetto da `CRON_SECRET` con confronto a tempo costante.

**Buoni lavaggio**
- Codice casuale di 128 bit (impossibile da indovinare), QR generato sul server senza servizi esterni.
- Convalida in due passi (verifica → "Conferma lavaggio") e **atomica**: un buono si usa una volta sola,
  anche se due operatori confermano nello stesso istante. Si registra chi ha convalidato e quando.
- Area operatore invisibile ai clienti (pagina "non trovata"); permessi ricontrollati a ogni azione;
  60 richieste/minuto per operatore; un operatore non può convalidare un proprio buono.
- All'operatore il numero del cliente appare mascherato (`+39 333 ••• 4567`).

**Pannello di amministrazione**
- Solo il ruolo `admin`: il ruolo viene ricontrollato in ogni pagina, in ogni azione e nella logica
  sottostante (tre livelli). Per gli altri il pannello risulta "non trovato" e nessun dato arriva al browser.
- Le foto degli scontrini restano nel bucket privato e si vedono solo dal pannello, dopo il controllo del ruolo.
- Approvazione e rifiuto avvengono una volta sola, anche con due admin nello stesso istante.
- Ogni approvazione, rifiuto e rettifica registra **chi** l'ha fatta (`revisionato_da`, `autore_id`).
- Rettifiche con motivo obbligatorio; il saldo non può mai diventare negativo; lo storico movimenti
  torna sempre con il saldo.

**Generale**
- Header di sicurezza su tutte le pagine: Content-Security-Policy, HSTS, X-Frame-Options, nosniff, ecc.
- Variabili d'ambiente validate all'avvio; errori tecnici mai mostrati all'utente.
- Lettura OCR protetta da testi enormi o costruiti ad arte; date impossibili scartate.

**Da sapere**
- `npm audit` segnala una vulnerabilità moderata in `drizzle-kit` (tramite `esbuild`). È uno strumento
  da riga di comando usato solo in sviluppo per generare le migrazioni, non è incluso nel sito pubblicato
  e non usa la modalità server di esbuild a cui si riferisce l'avviso.
- `IP_HEADER` deve essere un header che l'hosting **sovrascrive** (su Vercel e Netlify `x-forwarded-for` lo è).
  Se l'hosting si limita ad aggiungerlo, un malintenzionato potrebbe aggirare i limiti per IP
  (restano comunque attivi quelli per numero e il tetto globale).
- Con l'accesso via email è più facile del caso SMS aprire più account (basta avere più caselle).
  I limiti sugli scontrini (unicità, finestra di 2 ore, P.IVA) restano comunque attivi; il passaggio
  agli SMS chiuderà anche questo spiraglio.
- Quando passerai agli SMS: in Twilio attiva **Fraud Guard** e nelle *Geo Permissions* consenti solo l'Italia.
- In R2 **non** attivare l'accesso pubblico al bucket né il dominio `r2.dev`.
- I metadati delle foto (EXIF) vengono rimossi dalla compressione nel browser; chi caricasse un file
  direttamente all'API li manterrebbe. Le foto restano comunque private e vengono cancellate dopo 90 giorni.

## Avvio in locale

Serve Node.js 20 o superiore.

```bash
npm install
cp .env.example .env        # compila i valori (per il segreto: openssl rand -base64 32)
npm run db:migra            # crea le tabelle nel database di DATABASE_URL
npm run dev                 # http://localhost:3000
```

Con `EMAIL_PROVIDER="console"` il codice di accesso compare nel terminale dove gira `npm run dev`.

## Nominare un operatore o un amministratore

La persona deve prima accedere al sito una volta. Poi, con `DATABASE_URL` impostata:

```bash
npm run ruolo -- mario@esempio.it operatore    # oppure: admin, cliente (va bene anche il cellulare)
```

## Passare dall'email agli SMS

1. Crea l'account Twilio Verify (Fraud Guard attivo, Geo Permissions solo Italia).
2. Nelle variabili d'ambiente: `METODO_ACCESSO="sms"`, `SMS_PROVIDER="twilio"` e le tre `TWILIO_*`.
3. Ripubblica il sito. I clienti già iscritti con l'email andranno accompagnati ad aggiungere il numero:
   questa parte (collegare il cellulare a un account esistente) va sviluppata al momento della migrazione.

## Test

```bash
npm test             # 248 test: regole, OCR, database, accesso, anti-abuso, foto, manutenzione, buoni, sicurezza
npm run typecheck
npm run lint
```

Test end-to-end nel browser (serve Python con Playwright):

```bash
node e2e/servizi-finti.mjs &                          # database in memoria + OCR finto
env $(grep -v '^#' e2e/e2e.env | xargs) npm run dev &  # app con configurazione di test
python3 e2e/e2e.py                                    # 27 controlli: accesso, caricamento, sicurezza
python3 e2e/e2e_buoni.py                              # 12 controlli: buono, scansione QR, convalida (serve ffmpeg)
python3 e2e/e2e_admin.py                              # 22 controlli: revisione, foto, rettifiche, permessi
```

Ogni test end-to-end va lanciato con servizi finti appena avviati (oppure a 15 minuti di distanza):
eseguiti uno dopo l'altro, dallo stesso IP superano il limite di 5 codici ogni 15 minuti, ed è giusto così.

## Messa online (checklist)

0. Crea le tabelle (editor SQL di Neon con `drizzle/installazione-completa.sql`), accedi al sito con la tua
   email e nominati admin: `npm run ruolo -- <tua email> admin`.
1. Database su Neon (regione UE) → `DATABASE_URL`, poi `npm run db:migra`.
2. Email: un account SMTP (es. Brevo) con mittente verificato.
3. Cloudflare R2: crea un bucket privato e un token "Object Read & Write" limitato a quel bucket.
4. Hosting (Netlify, oppure Vercel Pro): imposta tutte le variabili di `.env.example` con `EMAIL_PROVIDER="smtp"`,
   `STORAGE_PROVIDER="r2"`, `CRON_SECRET` e `BETTER_AUTH_URL` uguale al dominio pubblico (https).
   Su Vercel la manutenzione notturna parte da sola (`vercel.json`); su Netlify va creata una
   *scheduled function* che chiami `/api/manutenzione` con l'header `Authorization: Bearer <CRON_SECRET>`.
5. Completa l'informativa privacy (ticket #2).
