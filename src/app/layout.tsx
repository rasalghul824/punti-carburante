import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Punti Carburante",
  description: "Accumula punti con i tuoi rifornimenti e lava l'auto gratis",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="it" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-stone-50 text-stone-900">
        <main className="mx-auto w-full max-w-md flex-1 px-5 py-8">{children}</main>
      </body>
    </html>
  );
}
