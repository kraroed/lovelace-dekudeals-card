const test = require("node:test");
const assert = require("node:assert/strict");
global.HTMLElement = class {};
global.customElements = { get: () => undefined, define: () => undefined };
global.window = { customCards: [] };
const { getRecentHistoryEvents, formatHistoryDate, renderHistoryRows } = require("../dekudeals-card.js");

const event = (id, overrides = {}) => ({ event_id: id, copy_id: "copy-1", game: "Test Game", event: "lent", borrower: "Alex", lent_at: "2026-12-04T12:00:00+00:00", due_date: null, ...overrides });

test("reads recent events in sensor order and caps output at 20", () => {
  const events = Array.from({ length: 25 }, (_, index) => event(String(index)));
  const result = getRecentHistoryEvents({ recent_events: events, total_events: 25 });
  assert.equal(result.length, 20);
  assert.equal(result[0].event_id, "0");
  assert.equal(result[19].event_id, "19");
});

test("handles missing or malformed event attributes", () => {
  assert.deepEqual(getRecentHistoryEvents(undefined), []);
  assert.deepEqual(getRecentHistoryEvents({ recent_events: "not-an-array" }), []);
  assert.deepEqual(getRecentHistoryEvents({ recent_events: [null, {}, event("ok")] }).map((item) => item.event_id), ["ok"]);
});

test("formats invalid timestamps without throwing", () => {
  assert.equal(formatHistoryDate("not-a-date"), "Date unavailable");
  assert.equal(formatHistoryDate(undefined), "Date unavailable");
  assert.notEqual(formatHistoryDate("2026-12-04T12:00:00Z"), "Date unavailable");
});

test("renders lent and returned events with escaped user content", () => {
  const html = renderHistoryRows([event("lent", { game: "<Game>", borrower: "A&B" }), event("returned", { event: "returned", returned_at: "2026-12-04T13:00:00Z" })]);
  assert.match(html, /&lt;Game&gt;/);
  assert.match(html, /A&amp;B/);
  assert.match(html, /Lent out/);
  assert.match(html, /Returned/);
  assert.equal((html.match(/class="history-row"/g) || []).length, 2);
});