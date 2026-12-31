import type { Version } from "../types";
import { formatValue } from "./format.ts";

const fields = [
  ["reported_value", "Reported value"],
  ["contract_start_date", "Start date"],
  ["contract_end_date", "End date"],
  ["agency_name", "Agency"],
  ["supplier_name", "Supplier"],
  ["title", "Reference"],
  ["description", "Description"],
  ["category_code", "Category code"],
  ["procurement_method", "Procurement method"]
] as const;

export type Comparison = Pick<Version, (typeof fields)[number][0] | "currency">;

export const comparableFields = (version: Version): Comparison =>
  ({
    currency: version.currency,
    ...Object.fromEntries(fields.map(([key]) => [key, version[key]]))
  }) as Comparison;

export function compareReleases(before: Comparison, after: Comparison) {
  return fields.flatMap(([key, label]) => {
    if (
      before[key] === after[key] &&
      (key !== "reported_value" ||
        before.reported_value === null ||
        before.currency === after.currency)
    )
      return [];
    return [
      {
        label,
        before: formatValue(before[key], key, before.currency),
        after: formatValue(after[key], key, after.currency)
      }
    ];
  });
}

export function versionLabel(version: Version) {
  const suffix = /-A(\d+)$/.exec(version.notice_id);
  return suffix ? "Amendment " + suffix[1] : "Original notice";
}

// The horizontal axis is release order. Several amendments can share a timestamp.
export function valueSeries(versions: Version[]) {
  const amounts = versions.flatMap((v) =>
    v.reported_value === null ? [] : [Number(v.reported_value)]
  );
  if (!amounts.length || new Set(versions.map((v) => v.currency)).size > 1) return null;
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  let start = true;
  const points = versions.flatMap((version, i) => {
    if (version.reported_value === null) {
      start = true;
      return [];
    }
    const x = versions.length > 1 ? (100 * i) / (versions.length - 1) : 50;
    const y = high === low ? 50 : 94 - (88 * (Number(version.reported_value) - low)) / (high - low);
    const command = (start ? "M" : "H") + x.toFixed(3) + (start ? " " : "V") + y.toFixed(3);
    start = false;
    return [{ x, y, command, index: i }];
  });
  return { low, high, points, path: points.map((point) => point.command).join(" ") };
}
