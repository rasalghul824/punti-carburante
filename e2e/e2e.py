"""Test end-to-end nel browser vero (Playwright).
Prerequisiti: `node e2e/servizi-finti.mjs` e `npm run dev` con le variabili di e2e/e2e.env.
Uso: python3 e2e/e2e.py
"""
import re, time, io
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
LOG = "/tmp/dev.log"
EMAIL = "mario.rossi@esempio.it"
risultati = []

def ok(nome, cond, extra=""):
    risultati.append((nome, bool(cond)))
    print(("PASS " if cond else "FAIL ") + nome + (f" — {extra}" if extra and not cond else ""))

def ultimo_codice():
    for _ in range(40):
        m = re.findall(r"Codice di accesso per mario\.rossi@esempio\.it: (\d{6})", open(LOG).read())
        if m: return m[-1]
        time.sleep(0.25)
    raise RuntimeError("codice non trovato nel log")

img = Image.new("RGB", (800, 1400), "white"); ImageDraw.Draw(img).text((50, 50), "SCONTRINO", fill="black")
open("/tmp/scontrino.jpg", "wb").write((lambda b: (img.save(b, "JPEG"), b.getvalue())[1])(io.BytesIO()))
open("/tmp/finto.jpg", "w").write("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'></svg>")

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context()
    page = ctx.new_page()
    errori_console = []
    page.on("console", lambda m: errori_console.append(m.text) if m.type == "error" else None)

    # 1. pagina riservata senza accesso
    page.goto(BASE + "/carica")
    page.wait_for_url("**/accesso", timeout=15000)
    ok("senza accesso /carica rimanda a /accesso", page.url.endswith("/accesso"))

    # header di sicurezza
    r = page.request.get(BASE + "/")
    h = r.headers
    ok("CSP presente", "frame-ancestors 'none'" in h.get("content-security-policy", ""))
    ok("X-Frame-Options DENY", h.get("x-frame-options") == "DENY")
    ok("nosniff", h.get("x-content-type-options") == "nosniff")
    ok("niente X-Powered-By", "x-powered-by" not in h)

    # 2. email usa-e-getta (il campo è di tipo email: il formato lo controlla anche il browser)
    page.fill("input[name=contatto]", "furbetto@mailinator.com")
    page.click("button[type=submit]")
    expect(page.locator("p[role=alert]")).to_contain_text("temporanei", timeout=10000)
    ok("email usa-e-getta rifiutata", True)
    ok("email inserita conservata dopo l'errore", page.input_value("input[name=contatto]") == "furbetto@mailinator.com")

    # 3. invio codice
    page.fill("input[name=contatto]", "Mario.Rossi@Esempio.it")
    page.click("button[type=submit]")
    expect(page.get_by_text("ma•••@esempio.it")).to_be_visible(timeout=10000)
    ok("passo codice con email mascherata", True)
    codice = ultimo_codice()

    # 4. codice sbagliato
    sbagliato = "000000" if codice != "000000" else "111111"
    page.fill("input[name=codice]", sbagliato)
    page.check("input[name=consenso]")
    page.click("button[type=submit]")
    expect(page.locator("p[role=alert]")).to_contain_text("non valido", timeout=10000)
    ok("codice sbagliato rifiutato", True)

    # 5. codice giusto
    ok("consenso rimasto spuntato dopo l'errore", page.is_checked("input[name=consenso]"))
    page.fill("input[name=codice]", codice)
    page.click("button[type=submit]")
    page.wait_for_url(BASE + "/", timeout=15000)
    expect(page.get_by_text("I tuoi punti")).to_be_visible(timeout=10000)
    ok("accesso riuscito, saldo visibile", True)
    cookie = [c for c in ctx.cookies() if c["name"].endswith("session_token")][0]
    ok("cookie di sessione HttpOnly", cookie["httpOnly"])
    ok("cookie SameSite=Lax", cookie["sameSite"] == "Lax")
    sessione_header = f"{cookie['name']}={cookie['value']}"

    # 6. attacchi all'API di caricamento
    api = ctx.request
    foto = open("/tmp/scontrino.jpg", "rb").read()
    multipart = {"foto": {"name": "s.jpg", "mimeType": "image/jpeg", "buffer": foto}}
    r = api.post(BASE + "/api/scontrini", multipart=multipart, headers={"origin": "https://sito-cattivo.it"})
    ok("CSRF: Origin estranea → 403", r.status == 403, r.status)
    r = api.post(BASE + "/api/scontrini", multipart=multipart, headers={"origin": BASE, "sec-fetch-site": "cross-site"})
    ok("CSRF: cross-site → 403", r.status == 403, r.status)
    r = api.post(BASE + "/api/scontrini", multipart={"foto": {"name": "x.jpg", "mimeType": "image/jpeg", "buffer": open("/tmp/finto.jpg", "rb").read()}}, headers={"origin": BASE})
    ok("SVG travestito da JPG → 415", r.status == 415, r.status)
    grande = b"\xff\xd8\xff" + b"0" * (5 * 1024 * 1024)
    r = api.post(BASE + "/api/scontrini", multipart={"foto": {"name": "g.jpg", "mimeType": "image/jpeg", "buffer": grande}}, headers={"origin": BASE})
    ok("file > 4 MB → 413", r.status == 413, r.status)

    # 7. caricamento vero dalla pagina
    page.goto(BASE + "/carica")
    page.wait_for_load_state("networkidle")  # attende che la pagina sia interattiva
    page.set_input_files("input[type=file]", "/tmp/scontrino.jpg")
    page.click("button:has-text('Invia scontrino')")
    expect(page.get_by_text("+42 punti!")).to_be_visible(timeout=20000)
    ok("scontrino approvato: +42 punti", True)

    # 8. secondo scontrino nello stesso giorno
    page.set_input_files("input[type=file]", "/tmp/scontrino.jpg")
    page.click("button:has-text('Invia scontrino')")
    expect(page.locator("p[role=alert]")).to_contain_text("uno al giorno", timeout=20000)
    ok("secondo scontrino del giorno bloccato", True)

    page.goto(BASE + "/")
    expect(page.get_by_text("Mancano 458 punti")).to_be_visible(timeout=10000)
    ok("saldo aggiornato in home (42)", True)

    # 9. uscita e cookie vecchio non più valido
    page.click("button:has-text('Esci')")
    page.wait_for_url("**/accesso", timeout=15000)
    ok("uscita riuscita", True)
    ctx2 = browser.new_context()
    r = ctx2.request.post(BASE + "/api/scontrini", multipart=multipart, headers={"origin": BASE, "cookie": sessione_header})
    ok("cookie di una sessione chiusa → 401", r.status == 401, r.status)

    # 10. manutenzione: protetta dal segreto
    r = ctx2.request.get(BASE + "/api/manutenzione")
    ok("manutenzione senza segreto → 401", r.status == 401, r.status)
    r = ctx2.request.get(BASE + "/api/manutenzione", headers={"authorization": "Bearer sbagliato"})
    ok("manutenzione con segreto sbagliato → 401", r.status == 401, r.status)
    r = ctx2.request.get(BASE + "/api/manutenzione", headers={"authorization": "Bearer segreto-cron-e2e-lungo-almeno-trentadue-caratteri"})
    ok("manutenzione con segreto giusto → 200", r.status == 200 and "fotoEliminate" in r.json(), r.status)

    # 11. la foto dello scontrino approvato è stata salvata
    import glob
    ok("foto salvata nell'archivio", len(glob.glob("caricamenti/scontrini/*/*.jpg")) >= 1)

    # 12. errori nel browser (es. violazioni CSP)
    rilevanti = [e for e in errori_console if "Failed to load resource" not in e]
    ok("nessun errore JavaScript/CSP nella console", not rilevanti, rilevanti[:3])
    browser.close()

falliti = [n for n, esito in risultati if not esito]
print(f"\n{len(risultati) - len(falliti)}/{len(risultati)} controlli superati")
if falliti: raise SystemExit(1)
