import type { ArchivioFoto } from "@/lib/archivio-foto";

/** Archivio finto in memoria, per vedere cosa viene salvato, letto e cancellato */
export function archivioInMemoria(opzioni: { falliscaSalva?: boolean; falliscaElimina?: boolean } = {}) {
  const file = new Map<string, Buffer>();
  const archivio: ArchivioFoto = {
    async salva(chiave, contenuto) {
      if (opzioni.falliscaSalva) throw new Error("R2 non raggiungibile");
      file.set(chiave, contenuto);
    },
    async elimina(chiavi) {
      if (opzioni.falliscaElimina) throw new Error("R2 non raggiungibile");
      chiavi.forEach((c) => file.delete(c));
    },
    async leggi(chiave) {
      return file.get(chiave) ?? null;
    },
  };
  return { archivio, file };
}
