import test from "node:test";
import assert from "node:assert/strict";
import { getChangePage, getChangePageCount } from "../src/lib/pagination.ts";
import { groupContracts, resultText, rowText, viewPath } from "../src/lib/register.ts";
import { latestFirst, readOrder, sortRows } from "../src/lib/order.ts";

const change = (id, amendment, extra = {}) => ({
  contract_id: id,
  notice_id: id + "-A" + amendment,
  detected_at: "2026-10-06T04:18:00Z",
  field_name: "reported_value",
  field_label: "Reported Value",
  ...extra
});

test("selects the highest amendment number without losing matching fields", () => {
  const latest = change("CN1", 10);
  const entries = [change("CN1", 9), latest, change("CN1", 10, { field_name: "supplier_name" })];
  for (const order of [entries, entries.toReversed()]) {
    assert.deepEqual(groupContracts(order), [{ event: latest, count: 3 }]);
  }
});

test("uses the newer correction for the same amendment and sorts by source time", () => {
  const newer = change("CN2", 2, { detected_at: "2026-12-01T00:00:00Z" });
  const rows = groupContracts([change("CN1", 1), newer, change("CN2", 2)]);
  assert.deepEqual(rows[0], { event: newer, count: 2 });
});

test("breaks source timestamp ties by numeric amendment, including double digits", () => {
  const entries = [change("CN1", 9), change("CN1", 28), change("CN1", 6)];
  const rows = entries.map((event) => ({ event, count: 1 }));
  assert.deepEqual(
    entries
      .slice()
      .sort(latestFirst)
      .map((e) => e.notice_id),
    ["CN1-A28", "CN1-A9", "CN1-A6"]
  );
  assert.equal(sortRows(rows, readOrder("date"))[0].event.notice_id, "CN1-A6");
  assert.deepEqual(readOrder("invalid"), { key: "date", descending: true });
});

test("orders numeric values across the whole result set and separates unlike units", () => {
  const money = Array.from({ length: 60 }, (_, i) =>
    change("CN" + i, 1, { absolute_change: String(i) })
  );
  const days = change("CN61", 1, { field_name: "contract_end_date", duration_change_days: 120 });
  const rows = groupContracts([days, ...money]);
  const sorted = sortRows(rows, readOrder("-change"));
  assert.equal(getChangePage(sorted, 1)[0].event.absolute_change, "59");
  assert.equal(sorted.at(-1).event, days);
  assert.equal(sortRows(rows, readOrder("change"))[0].event.absolute_change, "0");
});

test("pages over distinct contracts after grouping and retains all events", () => {
  const entries = Array.from({ length: 205 }, (_, i) => change("CN" + i, 1));
  const all = entries.concat(change("CN204", 2));
  const contracts = groupContracts(all);
  assert.equal(getChangePageCount(contracts.length), 5);
  assert.equal(getChangePage(contracts, 5).length, 5);
  assert.equal(getChangePage(all, 5).length, 6);
  assert.equal(contracts.at(-1).count, 2);
  assert.equal(resultText(201, 205, 205, "contracts"), "201 to 205 of 205 contracts");
});

test("preserves existing change page URLs and separates grouped pages", () => {
  const base = "/contract-delta-au/";
  assert.equal(viewPath(base, "changes"), base + "changes/");
  assert.equal(viewPath(base, "changes", 4), base + "changes/4/");
  assert.equal(viewPath(base, "contracts"), base);
  assert.equal(viewPath(base, "contracts", 3), base + "register/3/");
});

test("shows a signed difference without inventing a percentage for a zero baseline", () => {
  const event = change("CN1", 1, {
    old_value: "0",
    new_value: "321.54",
    absolute_change: "321.54",
    percentage_change: null
  });
  const row = rowText({ event, count: 1 }, "contracts");
  assert.equal(row.change, "+$321.54");
  assert.equal(row.detail, "");
  assert.equal(row.count, "1 change");
});

test("shows text and date changes without a currency prefix", () => {
  const event = change("CN2", 1, {
    field_name: "contract_end_date",
    field_label: "Contract End Date",
    old_value: null,
    new_value: "2026-10-05",
    duration_change_days: -1
  });
  const date = rowText({ event, count: 1 }, "changes");
  assert.equal(date.change, "-1 day");
  assert.equal(date.before, "Not reported");
  assert.equal(date.detail, "Contract end date");
  const supplier = {
    ...event,
    field_name: "supplier_name",
    field_label: "Supplier Name",
    new_value: "Example Co",
    duration_change_days: null
  };
  assert.equal(rowText({ event: supplier, count: 1 }, "changes").after, "Example Co");
});
