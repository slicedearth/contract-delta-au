import type { Summary } from "../types";

export type Column = keyof Summary;
export const PAGE_SIZE = 20;
const collator = new Intl.Collator("en-AU", { numeric: true, sensitivity: "base" });

export function directoryRows<T extends Summary>(
  entries: T[],
  query: string,
  column: Column,
  descending: boolean
) {
  const needle = query.trim().toLocaleLowerCase("en-AU");
  const matches = entries.filter((row) => row.name.toLocaleLowerCase("en-AU").includes(needle));
  return matches.sort((a, b) => {
    const order =
      column === "name" ? collator.compare(a.name, b.name) : Number(a[column]) - Number(b[column]);
    return (descending ? -order : order) || collator.compare(a.name, b.name);
  });
}

export function activity(entries: Summary[], total = 5) {
  const rows = directoryRows(entries, "", "events", true).slice(0, total);
  const max = rows[0]?.events || 1;
  return rows.map((row) => ({ ...row, percent: (100 * row.events) / max }));
}
