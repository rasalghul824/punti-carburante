import { describe, expect, it, vi } from "vitest";
import nodemailer from "nodemailer";
import { mascheraContatto } from "@/lib/contatto";
import { mascheraEmail, normalizzaEmail } from "@/lib/email";
import { messaggioCodice, postaConsole, postaSmtp } from "@/lib/posta";

describe("normalizzaEmail", () => {
  it.each([
    ["Mario.Rossi@Example.IT", "mario.rossi@example.it"],
    ["  anna@libero.it ", "anna@libero.it"],
    ["mario.rossi@gmail.com", "mariorossi@gmail.com"],
    ["mario.rossi+punti@gmail.com", "mariorossi@gmail.com"],
    ["mario@googlemail.com", "mario@gmail.com"],
    ["anna+promo@outlook.it", "anna@outlook.it"],
    ["anna+promo@hotmail.com", "anna@hotmail.com"],
    ["luca+x@icloud.com", "luca@icloud.com"],
    // Altri fornitori: il "+" potrebbe far parte del nome vero, lo lasciamo
    ["anna+promo@azienda.it", "anna+promo@azienda.it"],
    ["nome.cognome@azienda.it", "nome.cognome@azienda.it"],
  ])("%s → %s", (input, atteso) => expect(normalizzaEmail(input)).toEqual({ ok: true, email: atteso }));

  it.each([
    ["mario"],
    ["mario@"],
    ["@gmail.com"],
    ["mario@gmail"],
    ["mario rossi@gmail.com"],
    ["mario..rossi@azienda.it"],
    [".mario@azienda.it"],
    ["mario.@azienda.it"],
    ["<script>@x.it"],
    ['"mario"@x.it'],
    ["mario@x.it\nBcc: vittima@x.it"],
    ["+tag@gmail.com"],
    ["x".repeat(65) + "@x.it"],
    [null],
    [42],
  ])("non valida: %j", (input) => expect(normalizzaEmail(input)).toEqual({ ok: false, motivo: "non_valida" }));

  it.each([["test@mailinator.com"], ["a@yopmail.com"], ["x@guerrillamail.com"], ["x@10minutemail.com"]])(
    "usa-e-getta: %s",
    (input) => expect(normalizzaEmail(input)).toEqual({ ok: false, motivo: "usa_e_getta" }),
  );

  it("i fornitori comuni italiani non sono considerati usa-e-getta", () => {
    for (const d of ["gmail.com", "libero.it", "virgilio.it", "tiscali.it", "outlook.it", "hotmail.it", "yahoo.it", "alice.it", "tim.it", "pec.it"]) {
      expect(normalizzaEmail(`mario@${d}`).ok, d).toBe(true);
    }
  });
});

describe("mascheramento", () => {
  it("email", () => expect(mascheraEmail("mariorossi@gmail.com")).toBe("ma•••@gmail.com"));
  it("contatto email o telefono", () => {
    expect(mascheraContatto("mariorossi@gmail.com")).toBe("ma•••@gmail.com");
    expect(mascheraContatto("+393331234567")).toBe("+39 333 ••• 4567");
  });
});

describe("invio email", () => {
  it("messaggio con il codice nell'oggetto, testo e HTML", () => {
    const m = messaggioCodice("123456");
    expect(m.subject).toBe("123456 è il tuo codice di accesso");
    expect(m.text).toContain("123456");
    expect(m.html).toContain("123456");
    expect(m.text).toMatch(/Non condividerlo/);
  });

  it("rifiuta codici che non sono cifre (niente HTML nella mail)", () => {
    expect(() => messaggioCodice("<b>x</b>")).toThrow();
  });

  it("SMTP: mittente, destinatario e contenuto corretti", async () => {
    const trasporto = nodemailer.createTransport({ jsonTransport: true });
    const spia = vi.spyOn(trasporto, "sendMail");
    const posta = postaSmtp({ host: "x", porta: 587, utente: "u", password: "p", mittente: "Punti Carburante <noreply@esempio.it>" }, trasporto);
    await posta.inviaCodice("mario@esempio.it", "654321");
    expect(spia).toHaveBeenCalledWith(
      expect.objectContaining({ from: "Punti Carburante <noreply@esempio.it>", to: "mario@esempio.it", subject: "654321 è il tuo codice di accesso" }),
    );
  });

  it("modalità console vietata in produzione", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => postaConsole()).toThrow(/produzione/);
    vi.unstubAllEnvs();
  });
});
