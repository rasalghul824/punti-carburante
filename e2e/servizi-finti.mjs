// Servizi finti per il test end-to-end: PostgreSQL in memoria (porta 5433) e OCR finto (porta 4010).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = await PGlite.create();
for (const f of readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(`drizzle/${f}`, "utf8").replaceAll("--> statement-breakpoint", ""));
}
await new PGLiteSocketServer({ db, port: 5433, host: "127.0.0.1", maxConnections: 20 }).start();

let operazione = 1000;
createServer((req, res) => {
  let corpo = "";
  req.on("data", (c) => (corpo += c));
  req.on("end", () => {
    const auth = req.headers.authorization;
    if (auth !== "Bearer chiave-finta") { res.writeHead(401).end(); return; }
    const ora = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(Date.now() - 10 * 60_000));
    // Se esiste questo file, simula uno scontrino "dubbio" (importo che non torna) → va in revisione
    const totale = existsSync("/tmp/ocr-modo-dubbio") ? "99,99" : "72,38";
    const testo = `P.IVA 01234567890\nGASOLIO\nLITRI 42,35\nEUR/L 1,709\nTOTALE EUR ${totale}\n${ora.replace(",", "")}\nN. OPERAZIONE ${++operazione}`;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: testo } }] }));
  });
}).listen(4010, "127.0.0.1");
console.log("servizi finti pronti");
