import test from "node:test";
import assert from "node:assert/strict";
import {
  compareReleases,
  comparableFields,
  valueSeries,
  versionLabel
} from "../src/lib/versions.ts";
import dashboard from "../src/data/dashboard.json" with { type: "json" };

const first = dashboard.contracts[0].versions[0];
const record = (reported_value) => ({ ...first, reported_value });

test("compares non-adjacent versions without conflating their source metadata", () => {
  const start = { ...record("10.00"), contract_end_date: null };
  const end = {
    ...record("25.00"),
    contract_end_date: "2026-06-30",
    supplier_name: "Example Ltd",
    notice_id: "CN1-A19"
  };
  assert.deepEqual(
    compareReleases(comparableFields(start), comparableFields(end)).map((c) => c.label),
    ["Reported value", "End date", "Supplier"]
  );
  assert.equal(compareReleases(end, start)[1].after, "Not reported");
  assert.deepEqual(compareReleases(first, { ...first, notice_id: "CN1-A8" }), []);
  assert.equal(versionLabel(end), "Amendment 19");
});
test("draws steps in release order and leaves gaps for missing values", () => {
  const data = valueSeries(["30", "10", null, "20"].map(record));
  assert.equal(data.path, "M0.000 6.000 H33.333V94.000 M100.000 50.000");
  assert.equal(data.low, 10);
  assert.equal(data.high, 30);
});
test("handles flat, unavailable and mixed-currency series", () => {
  assert.equal(valueSeries([record("0"), record("0")]).points[1].y, 50);
  assert.equal(valueSeries([record(null)]), null);
  assert.equal(valueSeries([first, { ...first, currency: "USD" }]), null);
});
