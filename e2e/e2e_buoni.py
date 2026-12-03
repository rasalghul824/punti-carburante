"""Test end-to-end dei buoni: dal 500° punto al lavaggio convalidato con scansione QR vera
(fotocamera simulata da un video che mostra il QR).
Prerequisiti: come e2e.py (servizi finti + npm run dev con e2e/e2e.env), più ffmpeg.
Uso: python3 e2e/e2e_buoni.py
"""
import base64, os, re, subprocess, time
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
LOG = "/tmp/dev.log"
DB_URL = "postgresql://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable"
risultati = []

def ok(nome, cond, extra=""):
    risultati.append((nome, bool(cond)))
    print(("PASS " if cond else "FAIL ") + nome + (f" — {extra}" if extra and not cond else ""))

def sql(query):
    subprocess.run(["node", "-e", f"""
const {{Client}}=require('pg');const c=new Client({{connectionString:'{DB_URL}'}});
c.connect().then(()=>c.query({query!r})).then(()=>c.end()).catch(e=>{{console.error(e.message);process.exit(1)}})"""], check=True)

def accedi(page, telefono_locale, telefono_e164):
    page.goto(BASE + "/accesso"); page.wait_for_load_state("networkidle")
    page.fill("input[name=telefono]", telefono_locale); page.click("button[type=submit]")
    page.wait_for_selector("input[name=codice]", timeout=15000)
    codice = None
    for _ in range(40):
        m = re.findall(rf"Codice di accesso per \{telefono_e164}: (\d{{6}})", open(LOG).read())
        if m: codice = m[-1]; break
        time.sleep(0.25)
    page.fill("input[name=codice]", codice); page.check("input[name=consenso]"); page.click("button[type=submit]")
    page.wait_for_url(BASE + "/", timeout=15000)

open("/tmp/scontrino.jpg", "wb").write(base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="))

with sync_playwright() as p:
    browser = p.chromium.launch()

    # ── Cliente: arriva a 500 punti ──
    cliente = browser.new_context().new_page()
    accedi(cliente, "333 555 0001", "+393335550001")
    sql("UPDATE clienti SET saldo_punti = 480 WHERE utente_id = (SELECT id FROM \"user\" WHERE phone_number = '+393335550001')")
    cliente.goto(BASE + "/carica"); cliente.wait_for_load_state("networkidle")
    cliente.set_input_files("input[type=file]", "/tmp/scontrino.jpg")
    cliente.click("button:has-text('Invia scontrino')")
    expect(cliente.get_by_text("Hai ottenuto un buono")).to_be_visible(timeout=20000)
    ok("a 500 punti viene emesso il buono", True)

    cliente.goto(BASE + "/")
    expect(cliente.get_by_text("Hai 1 lavaggio gratuito")).to_be_visible(timeout=10000)
    ok("home: avviso buono disponibile, saldo ripartito (22)", cliente.get_by_text("Mancano 478 punti").is_visible())

    cliente.goto(BASE + "/buoni")
    qr = cliente.locator("img[alt='Codice QR del buono']")
    expect(qr).to_be_visible(timeout=10000)
    ok("pagina I miei buoni mostra il QR", True)
    png = base64.b64decode(qr.get_attribute("src").split(",", 1)[1])
    open("/tmp/qr.png", "wb").write(png)
    codice_testo = cliente.locator("p.font-mono").inner_text().replace(" ", "")

    # il cliente non vede l'area operatore
    r = cliente.goto(BASE + "/operatore"); cliente.wait_for_load_state("networkidle")
    ok("cliente normale: area operatore non trovata (404)", r.status == 404 or cliente.get_by_text("404").count() > 0, r.status)

    # ── Video finto per la fotocamera: mostra il QR ──
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-i", "/tmp/qr.png", "-t", "4",
                    "-vf", "pad=640:480:(ow-iw)/2:(oh-ih)/2:white,format=yuv420p", "-r", "10", "/tmp/qr.y4m"], check=True)

    # ── Operatore ──
    accedi_ctx = browser.new_context().new_page()
    accedi(accedi_ctx, "333 555 0002", "+393335550002")
    env = {**os.environ, "DATABASE_URL": DB_URL}
    out = subprocess.run(["npm", "run", "--silent", "ruolo", "--", "333 555 0002", "operatore"], env=env, capture_output=True, text=True)
    ok("script imposta-ruolo funziona", "Fatto" in out.stdout, out.stdout + out.stderr)
    stato = accedi_ctx.context.storage_state()
    accedi_ctx.context.close()

    cam = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                                   "--use-file-for-fake-video-capture=/tmp/qr.y4m"])
    op_ctx = cam.new_context(storage_state=stato, permissions=["camera"])
    op = op_ctx.new_page()
    op.goto(BASE + "/"); 
    expect(op.get_by_text("Area operatore")).to_be_visible(timeout=10000)
    ok("operatore vede il link all'area operatore", True)
    op.goto(BASE + "/operatore"); op.wait_for_load_state("networkidle")
    op.click("button:has-text('Scansiona QR')")
    expect(op.get_by_text("Buono valido")).to_be_visible(timeout=20000)
    ok("scansione QR con la fotocamera: buono valido", True)
    ok("cliente mostrato con numero mascherato", op.get_by_text("+39 333 ••• 0001").count() > 0)
    op.click("button:has-text('Conferma lavaggio effettuato')")
    expect(op.get_by_text("Lavaggio registrato")).to_be_visible(timeout=10000)
    ok("convalida registrata", True)

    op.click("button:has-text('Nuova scansione')")
    op.fill("input[name=codice]", " ".join(codice_testo[i:i+4] for i in range(0, len(codice_testo), 4)))
    op.click("button:has-text('Verifica')")
    expect(op.get_by_text("Buono già utilizzato")).to_be_visible(timeout=10000)
    ok("inserimento manuale (con spazi): buono già usato riconosciuto", True)

    op.click("button:has-text('Nuova scansione')")
    op.fill("input[name=codice]", "' OR '1'='1")
    op.click("button:has-text('Verifica')")
    expect(op.locator("p[role=alert]")).to_contain_text("Codice non valido", timeout=10000)
    ok("codice malevolo rifiutato", True)

    cliente.goto(BASE + "/buoni")
    expect(cliente.get_by_text("Usato il")).to_be_visible(timeout=10000)
    ok("il cliente vede il buono come usato", cliente.locator("img[alt='Codice QR del buono']").count() == 0)

    cam.close(); browser.close()

falliti = [n for n, e in risultati if not e]
print(f"\n{len(risultati) - len(falliti)}/{len(risultati)} controlli superati")
if falliti: raise SystemExit(1)
