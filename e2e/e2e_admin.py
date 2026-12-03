"""Test end-to-end del pannello di amministrazione.
Prerequisiti: come e2e.py (servizi finti + npm run dev con e2e/e2e.env).
Uso: python3 e2e/e2e_admin.py
"""
import io, os, re, subprocess, time
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
LOG = "/tmp/dev.log"
DB_URL = "postgresql://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable"
risultati = []

def ok(nome, cond, extra=""):
    risultati.append((nome, bool(cond)))
    print(("PASS " if cond else "FAIL ") + nome + (f" — {extra}" if extra and not cond else ""))

def accedi(page, email):
    page.goto(BASE + "/accesso"); page.wait_for_load_state("networkidle")
    page.fill("input[name=contatto]", email); page.click("button[type=submit]")
    page.wait_for_selector("input[name=codice]", timeout=15000)
    codice = None
    for _ in range(40):
        m = re.findall(rf"Codice di accesso per {re.escape(email)}: (\d{{6}})", open(LOG).read())
        if m: codice = m[-1]; break
        time.sleep(0.25)
    page.fill("input[name=codice]", codice); page.check("input[name=consenso]"); page.click("button[type=submit]")
    page.wait_for_url(BASE + "/", timeout=15000)

def ruolo(numero, r):
    out = subprocess.run(["npm", "run", "--silent", "ruolo", "--", numero, r], env={**os.environ, "DATABASE_URL": DB_URL}, capture_output=True, text=True)
    assert "Fatto" in out.stdout, out.stdout + out.stderr

open("/tmp/ocr-modo-dubbio", "w").close()  # l'OCR finto restituirà scontrini con importo sbagliato

def carica_png(page):
    img = Image.new("RGB", (600, 900), "white"); ImageDraw.Draw(img).text((40, 40), "SCONTRINO DUBBIO", fill="black")
    b = io.BytesIO(); img.save(b, "PNG"); open("/tmp/dubbio.png", "wb").write(b.getvalue())
    page.goto(BASE + "/carica"); page.wait_for_load_state("networkidle")
    page.set_input_files("input[type=file]", "/tmp/dubbio.png")
    page.click("button:has-text('Invia scontrino')")

with sync_playwright() as p:
    browser = p.chromium.launch()

    # ── Due clienti caricano scontrini dubbi ──
    anna = browser.new_context().new_page(); accedi(anna, "anna@esempio.it")
    carica_png(anna)
    expect(anna.get_by_text("Scontrino in verifica")).to_be_visible(timeout=20000)
    ok("scontrino dubbio → in verifica", True)
    anna.goto(BASE + "/")
    expect(anna.get_by_text("In verifica")).to_be_visible(timeout=10000)
    ok("il cliente vede lo stato 'In verifica' in home", True)

    bruno = browser.new_context().new_page(); accedi(bruno, "bruno@esempio.it")
    carica_png(bruno)
    expect(bruno.get_by_text("Scontrino in verifica")).to_be_visible(timeout=20000)

    # ── Accessi non autorizzati ──
    anna.goto(BASE + "/admin"); anna.wait_for_load_state("networkidle")
    testo = anna.locator("body").inner_text()
    ok("cliente: /admin mostra 'non trovato' e nessun dato", "404" in testo and "Scontrini da revisionare" not in testo, testo[:200])
    foto_id = None

    # ── Admin ──
    admin = browser.new_context().new_page(); accedi(admin, "titolare@esempio.it")
    ruolo("titolare@esempio.it", "admin")
    admin.goto(BASE + "/")
    expect(admin.get_by_text("Pannello amministrazione")).to_be_visible(timeout=10000)
    ok("admin vede il link al pannello", True)
    admin.goto(BASE + "/admin")
    expect(admin.get_by_text("Scontrini da revisionare")).to_be_visible(timeout=10000)
    ok("riepilogo: 2 da revisionare", admin.locator("a:has-text('Scontrini da revisionare') p").first.inner_text() == "2")

    admin.goto(BASE + "/admin/revisione"); admin.wait_for_load_state("networkidle")
    voci = admin.locator("li:has(form)")
    ok("elenco revisione con 2 scontrini", voci.count() == 2, voci.count())
    img = admin.locator("img[alt='Foto dello scontrino']").first
    expect(img).to_be_visible(timeout=10000)
    caricata = admin.evaluate("i => i.complete && i.naturalWidth > 0", img.element_handle())
    ok("la foto dello scontrino si vede (solo admin)", caricata)
    foto_id = img.get_attribute("src").rsplit("/", 1)[1]
    r = anna.request.get(BASE + f"/api/admin/foto/{foto_id}")
    ok("cliente non può scaricare la foto → 404", r.status == 404, r.status)
    r = browser.new_context().request.get(BASE + f"/api/admin/foto/{foto_id}")
    ok("senza accesso non si scarica la foto → 404", r.status == 404, r.status)

    # il primo (più vecchio) è di Anna: approva correggendo i litri
    prima = voci.nth(0)
    ok("prima voce è di Anna", "anna@esempio.it" in prima.inner_text())
    prima.locator("input[name=litri]").fill("40,50")
    prima.locator("button:has-text('Approva')").click()
    expect(admin.get_by_text("Approvato: +40 punti")).to_be_visible(timeout=10000)
    ok("approvazione con litri corretti: +40 punti", True)
    admin.wait_for_timeout(500)
    voci = admin.locator("li:has(form)")
    ok("dopo l'approvazione resta 1 scontrino da decidere", voci.count() == 1, voci.count())
    voci.nth(0).locator("input[name=motivo]").fill("Scontrino di un altro impianto")
    voci.nth(0).locator("button:has-text('Rifiuta')").click()
    expect(admin.get_by_text("Scontrino rifiutato")).to_be_visible(timeout=10000)
    admin.reload()
    expect(admin.get_by_text("Nessuno scontrino da revisionare")).to_be_visible(timeout=10000)
    ok("rifiuto registrato, coda vuota dopo il ricaricamento", True)

    anna.goto(BASE + "/")
    expect(anna.get_by_text("+40", exact=True)).to_be_visible(timeout=10000)
    ok("Anna vede lo scontrino approvato e il saldo 40", anna.get_by_text("Mancano 460 punti").is_visible())
    bruno.goto(BASE + "/")
    expect(bruno.get_by_text("Scontrino di un altro impianto")).to_be_visible(timeout=10000)
    ok("Bruno vede il motivo del rifiuto", True)

    # ── Rettifica ──
    admin.goto(BASE + "/admin/clienti?q=anna"); admin.wait_for_load_state("networkidle")
    righe = admin.locator("ul li a")
    ok("ricerca per parte dell'email trova Anna", righe.count() == 1 and "anna@esempio.it" in righe.first.inner_text(), righe.count())
    righe.first.click(); admin.wait_for_load_state("networkidle")
    admin.fill("input[name=punti]", "-41"); admin.fill("input[name=nota]", "Prova saldo negativo")
    admin.click("button:has-text('Registra rettifica')")
    expect(admin.locator("p[role=alert]")).to_contain_text("negativo", timeout=10000)
    ok("rettifica che manderebbe il saldo sotto zero: rifiutata", True)
    admin.fill("input[name=punti]", "470"); admin.fill("input[name=nota]", "Promo inaugurazione")
    admin.click("button:has-text('Registra rettifica')")
    expect(admin.get_by_text("Nuovo saldo: 10 punti (1 buono emesso)")).to_be_visible(timeout=10000)
    ok("rettifica +470: saldo 10 e buono emesso", True)
    admin.reload(); admin.wait_for_load_state("networkidle")
    ok("movimento con nota visibile nello storico", admin.get_by_text("Promo inaugurazione").count() >= 1)

    admin.goto(BASE + "/admin/buoni"); admin.wait_for_load_state("networkidle")
    ok("pagina buoni usati si apre", admin.get_by_text("Lavaggi gratuiti effettuati").is_visible())

    # un operatore non entra nel pannello
    ruolo("bruno@esempio.it", "operatore")
    bruno.goto(BASE + "/admin/clienti"); bruno.wait_for_load_state("networkidle")
    testo = bruno.locator("body").inner_text()
    ok("operatore: /admin/clienti non trovato, nessuna email visibile", "404" in testo and "anna@" not in testo, testo[:200])
    html = bruno.request.get(BASE + "/admin/clienti").text()
    ok("nemmeno nell'HTML grezzo ci sono email di altri clienti", "anna@esempio.it" not in html and "titolare@esempio.it" not in html)

    browser.close()

os.remove("/tmp/ocr-modo-dubbio")
falliti = [n for n, e in risultati if not e]
print(f"\n{len(risultati) - len(falliti)}/{len(risultati)} controlli superati")
if falliti: raise SystemExit(1)
