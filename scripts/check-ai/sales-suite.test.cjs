const test = require("node:test"),
  assert = require("node:assert/strict"),
  load = require("./lib.cjs");
const { assess, offerPrice, watchDrop, reportSettings } =
  load("ai-rules/suite.js");
const { simulate } = load("ai-rules/suite-lab.js");
const { DEFAULT_POLICY } = load("business-policy.js");
test("contact restriction overrides buying signal", () => {
  const a = assess("STOP. I want to buy", "", true);
  assert.equal(a.score, 0);
  assert.ok(a.stop);
});
test("shipping, pricing and quote signals", () => {
  const a = assess("Quote with shipping and discount", "Why? How?", true);
  assert.equal(a.stage, "Quote requested");
  assert.deepEqual(a.topics, ["Price", "Shipping"]);
  assert.equal(a.quality, 75);
});
test("discount validation", () => {
  for (const n of [-1, 500, 1.777, Infinity, NaN])
    assert.throws(() => offerPrice(500, n));
  assert.equal(offerPrice(500, 1.05), 498.95);
});
test("watch only available priced vehicles", () => {
  assert.ok(watchDrop(500, 450, "available"));
  for (const n of [0, 500, 600]) assert.ok(!watchDrop(500, n, "available"));
  assert.ok(!watchDrop(500, 450, "sold"));
});
test("one owner and scheduled reporting off by default", () => {
  const d = new Date("2026-01-01T12:00:00Z"),
    e = {
      SC_OWNER_REPORT: "enabled",
      SC_OWNER_NUMBER: "12345678900",
      SC_OWNER_TEMPLATE: "summary",
    };
  assert.equal(reportSettings({}, d), null);
  assert.ok(reportSettings(e, d));
  assert.equal(reportSettings({ ...e, SC_OWNER_NUMBER: "123,456" }, d), null);
  assert.equal(reportSettings({ ...e, SC_OWNER_UTC_HOUR: "9" }, d), null);
});
test("540 stock-specific safety cases", () => {
  const r = simulate(
    Array.from({ length: 60 }, (_, i) => ({
      id: i + 1,
      stock_no: "A" + (1000 + i),
      brand: "Toyota",
      model: "Corolla",
      model_year: 2018,
      price_usd: 3000 + i,
      category: "car",
      exact_photo_count: 3,
    })),
    DEFAULT_POLICY,
  );
  assert.equal(r.total, 540);
  assert.deepEqual(r.failures.slice(0, 3), []);
});
