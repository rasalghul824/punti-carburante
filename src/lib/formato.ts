// Formattazione di date e numeri all'italiana (sempre in ora italiana).
const dataOra = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formattaDataOra(data: Date | string): string {
  return dataOra.format(typeof data === "string" ? new Date(data) : data);
}
