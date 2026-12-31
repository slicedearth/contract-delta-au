import { latestFirst } from "./order.ts";
import type { ChangeEvent } from "../types";
import { formatDate, formatMoney, formatValue } from "./format.ts";

export type View = "contracts" | "changes";
export interface RegisterRow {
  event: ChangeEvent;
  count: number;
}

const amendment = (event: ChangeEvent) => Number(/-A(\d+)$/.exec(event.notice_id)?.[1] ?? 0);

export const groupContracts = (events: ChangeEvent[]): RegisterRow[] => {
  const contracts = new Map<string, RegisterRow>();
  for (const event of events) {
    const row = contracts.get(event.contract_id);
    if (!row) {
      contracts.set(event.contract_id, { event, count: 1 });
      continue;
    }
    row.count++;
    const number = amendment(event) - amendment(row.event);
    const time = Date.parse(event.detected_at) - Date.parse(row.event.detected_at);
    if (
      number > 0 ||
      (number === 0 && (time > 0 || (time === 0 && event.field_name === "reported_value")))
    ) {
      row.event = event;
    }
  }
  return [...contracts.values()].sort((a, b) => latestFirst(a.event, b.event));
};

export const viewPath = (base: string, view: View, page = 1) => {
  if (view === "changes") return base + "changes/" + (page === 1 ? "" : page + "/");
  return page === 1 ? base : base + "register/" + page + "/";
};

export const countText = (n: number) => n.toLocaleString("en-AU");
export const resultText = (first: number, last: number, total: number, view: View) => {
  const noun = total === 1 ? view.slice(0, -1) : view;
  return total
    ? countText(first) + " to " + countText(last) + " of " + countText(total) + " " + noun
    : "0 " + noun;
};

export const rowText = ({ event, count }: RegisterRow, view: View) => {
  const money = event.field_name === "reported_value";
  const field = event.field_label.charAt(0) + event.field_label.slice(1).toLocaleLowerCase("en-AU");
  let change = field;
  let detail = "";
  if (money && event.absolute_change != null) {
    change = (Number(event.absolute_change) > 0 ? "+" : "") + formatMoney(event.absolute_change);
    if (event.percentage_change != null) {
      detail =
        Number(event.percentage_change).toLocaleString("en-AU", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
          signDisplay: "exceptZero"
        }) + "%";
    }
  } else if (event.duration_change_days != null) {
    const days = event.duration_change_days;
    change = (days > 0 ? "+" : "") + countText(days) + (Math.abs(days) === 1 ? " day" : " days");
    detail = field;
  }
  return {
    field,
    title: event.description || "Contract record",
    notice: event.notice_id,
    date: formatDate(event.detected_at),
    count: view === "contracts" ? countText(count) + (count === 1 ? " change" : " changes") : field,
    agency: event.agency_name || "Agency not reported",
    supplier: event.supplier_name || "Supplier not reported",
    before: formatValue(event.old_value, event.field_name),
    after: formatValue(event.new_value, event.field_name),
    change,
    detail,
    summary: event.summary
  };
};
