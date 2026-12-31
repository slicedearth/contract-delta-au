import test from "node:test";
import assert from "node:assert/strict";
import { directoryRows, activity, PAGE_SIZE } from "../src/lib/directory.ts";
const entries = Array.from({ length: 45 }, (_, i) => ({
  name: "Department " + (i + 1),
  contracts: 45 - i,
  events: i,
  reported_value: String(100 - i)
}));

test("searches beyond the first page and sorts values as numbers", () => {
  const rows = directoryRows(entries, " DEPARTMENT 4", "reported_value", true);
  assert.equal(rows[0].name, "Department 4");
  assert.equal(rows.at(-1).name, "Department 45");
  assert.equal(directoryRows(entries, "", "reported_value", true)[0].reported_value, "100");
  assert.equal(directoryRows(entries, "", "name", false)[PAGE_SIZE].name, "Department 21");
  assert.equal(entries[0].name, "Department 1");
});
test("orders activity by changed fields with proportional bars and a finite empty case", () => {
  const result = activity(entries);
  assert.equal(result.length, 5);
  assert.equal(result[0].name, "Department 45");
  assert.equal(result[0].percent, 100);
  assert.equal(activity([entries[0]])[0].percent, 0);
  assert.deepEqual(activity([]), []);
});
