import type { ChangeEvent } from "../types";
import type { RegisterRow } from "./register";

export const sortLabels = {
  date: "Date",
  contract: "Contract",
  agency: "Agency",
  before: "Before",
  after: "After",
  change: "Change"
} as const;
export type SortKey = keyof typeof sortLabels;
export type Order = { key: SortKey; descending: boolean };
export const defaultOrder: Order = { key: "date", descending: true };

export const readOrder = (value: string | null): Order => {
  const key = value?.replace(/^-/, "");
  if (!key || !Object.hasOwn(sortLabels, key)) return defaultOrder;
  return { key: key as SortKey, descending: value?.startsWith("-") ?? false };
};

const collate = new Intl.Collator("en-AU", { numeric: true, sensitivity: "base" });
const numberOf = (event: ChangeEvent) => Number(/-A(\d+)$/.exec(event.notice_id)?.[1] ?? 0);

export function latestFirst(a: ChangeEvent, b: ChangeEvent) {
  return (
    Date.parse(b.detected_at) - Date.parse(a.detected_at) ||
    collate.compare(a.contract_id, b.contract_id) ||
    numberOf(b) - numberOf(a) ||
    (a.field_name === "reported_value" ? 0 : 1) - (b.field_name === "reported_value" ? 0 : 1) ||
    collate.compare(a.event_id, b.event_id)
  );
}

function sortValue(event: ChangeEvent, key: SortKey): [number, string | number] {
  switch (key) {
    case "date":
      return [0, Date.parse(event.detected_at)];
    case "contract":
      return [0, event.description || "Contract record"];
    case "agency":
      return [0, event.agency_name || "Agency not reported"];
    case "change":
      if (event.absolute_change != null) return [0, Number(event.absolute_change)];
      if (event.duration_change_days != null) return [1, event.duration_change_days];
      return [2, event.field_label];
    default: {
      const value = key === "before" ? event.old_value : event.new_value;
      if (value == null) return [3, ""];
      if (event.field_name === "reported_value") return [0, Number(value)];
      return [event.field_name.includes("date") ? 1 : 2, value];
    }
  }
}

// Keep dollars, dates or days, text and missing values in separate groups.
export function sortRows(rows: RegisterRow[], order: Order) {
  if (order.key === "date") {
    return rows
      .slice()
      .sort((a, b) =>
        order.descending ? latestFirst(a.event, b.event) : latestFirst(b.event, a.event)
      );
  }
  return rows
    .map((row) => ({ row, value: sortValue(row.event, order.key) }))
    .sort((a, b) => {
      const [leftGroup, left] = a.value;
      const [rightGroup, right] = b.value;
      if (leftGroup !== rightGroup) return leftGroup - rightGroup;
      const comparison =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : collate.compare(String(left), String(right));
      return (order.descending ? -comparison : comparison) || latestFirst(a.row.event, b.row.event);
    })
    .map((item) => item.row);
}
