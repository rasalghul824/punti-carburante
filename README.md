# Punti Carburante — Step 1: scheletro del progetto

Programma fedeltà per il distributore: il cliente carica la foto dello scontrino del self service,
1 litro = 1 punto, a 500 punti riceve un buono per il lavaggio esterno gratuito.

**Stack:** Next.js 16 + TypeScript · PostgreSQL (Neon) con Drizzle ORM · PaddleOCR-VL via API · Tailwind CSS.

## Cosa c'è in questo step

| File | Cosa fa |
|---|---|
| `src/db/schema.ts` | Le 4 tabelle: `clienti`, `scontrini`, `movimenti_punti`, `buoni` |
| `drizzle/0000_iniziale.sql` | La migrazione SQL generata dallo schema |
| `src/lib/config.ts` | Tutte le regole del programma (punti per litro, soglia 500, finestra 2 ore, max litri…) |
| `src/lib/ocr.ts` | Invio della foto a PaddleOCR-VL e lettura di litri, data, numero operazione, P.IVA |
| `src/lib/regole.ts` | Controlli sullo scontrino: P.IVA, litri, finestra di tempo, coerenza dei conti |
| `src/lib/servizio-scontrini.ts` | Registra lo scontrino, accredita i punti, emette i buoni (in un'unica transazione) |
| `src/app/api/scontrini/route.ts` | L'API che riceve la foto |
| `src/app/page.tsx` | Home: saldo punti e barra di avanzamento |
| `src/app/carica/` | Pagina per fotografare e inviare lo scontrino |
| `tests/` | 18 test automatici su lettura, regole e database |

## Le regole antifrode e dove sono garantite

- **1 scontrino al giorno per cliente:** indice unico nel database (`scontrini_uno_al_giorno`).
  Gli scontrini rifiutati non consumano il limite.
- **Ogni scontrino vale una volta sola, anche da account diversi:** indice unico su numero operazione + data/ora.
- **Solo scontrini del tuo impianto:** confronto con `PARTITA_IVA_IMPIANTO`.
- **Caricamento entro 2 ore dal rifornimento:** rende inutili gli scontrini raccolti da terra il giorno dopo.
- **Litri × prezzo ≈ importo** e **massimo 100 litri**: se qualcosa non torna, lo scontrino va "in revisione"
  (nessun punto finché non lo approvi tu).
- **Saldo mai negativo** e **buono con codice casuale di 22 caratteri**, unico.

## Avvio in locale

Serve Node.js 20 o superiore.

```bash
npm install
cp .env.example .env        # poi compila i valori veri
npm run db:migra            # crea le tabelle nel database indicato in DATABASE_URL
npm run dev                 # apri http://localhost:3000
```

Altri comandi: `npm test` (test automatici), `npm run typecheck`, `npm run lint`, `npm run build`.

Se cambi `src/db/schema.ts`, genera una nuova migrazione con `npm run db:genera`.

## Cosa manca (prossimi step)

1. **Login con OTP via SMS** (Better Auth + Twilio). Per ora c'è un *cliente di prova* attivo
   **solo in sviluppo** (`DEV_CLIENTE_TELEFONO`); in produzione l'API risponde "Devi accedere".
2. **Storage foto su Cloudflare R2.** In sviluppo le foto finiscono nella cartella `caricamenti/`.
3. **Pagina "I miei buoni"** con QR e **pagina operatore** per validarli.
4. **Pannello admin** per approvare/rifiutare gli scontrini in revisione.
5. **Taratura dell'OCR sui tuoi scontrini veri**: le regole di lettura in `src/lib/ocr.ts`
   sono generiche e vanno adattate al formato della tua colonnina.
6. Informativa privacy, consenso e cancellazione automatica delle foto.
