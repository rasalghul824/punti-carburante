import Link from "next/link";

// Solo navigazione: i permessi vengono controllati in OGNI pagina e azione, non qui.
export default function LayoutAdmin({ children }: LayoutProps<"/admin">) {
  const voci = [
    ["/admin", "Riepilogo"],
    ["/admin/revisione", "Da revisionare"],
    ["/admin/clienti", "Clienti"],
    ["/admin/buoni", "Buoni usati"],
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap gap-2 text-sm">
        <Link href="/" className="rounded-full bg-stone-200 px-3 py-1">← Sito</Link>
        {voci.map(([href, testo]) => (
          <Link key={href} href={href} className="rounded-full bg-stone-800 px-3 py-1 text-white">{testo}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
