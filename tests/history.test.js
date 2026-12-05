const test = require("node:test");
const assert = require("node:assert/strict");
global.HTMLElement = class {};
global.customElements = { get: () => undefined, define: () => undefined };
global.window = { customCards: [] };
const { getRecentHistoryEvents, getHistoryViewState, formatHistoryDate, renderHistoryRows, DekuDealsCard } = require("../dekudeals-card.js");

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
test("distinguishes unavailable and unknown sensor states from an empty history", () => {
  for (const state of ["unavailable", "unknown"]) {
    assert.equal(getHistoryViewState({ state, attributes: {} }).status, "unavailable");
  }
  assert.equal(getHistoryViewState(null).status, "waiting");
  assert.equal(getHistoryViewState(undefined, false).status, "not_configured");
  assert.equal(getHistoryViewState({ state: "0", attributes: { recent_events: [], total_events: 0 } }).status, "empty");
});

test("distinguishes malformed or missing history data from a genuine empty history", () => {
  assert.equal(getHistoryViewState({ state: "0", attributes: {} }).status, "invalid");
  assert.equal(getHistoryViewState({ state: "0", attributes: { recent_events: "bad", total_events: 0 } }).status, "invalid");
  assert.equal(getHistoryViewState({ state: "0", attributes: { recent_events: [], total_events: null } }).status, "invalid");
  assert.equal(getHistoryViewState({ state: "0", attributes: { recent_events: [], total_events: "0" } }).status, "invalid");
  assert.equal(getHistoryViewState({ state: "0", attributes: { recent_events: [], total_events: -1 } }).status, "invalid");
  assert.equal(getHistoryViewState({ state: "2", attributes: { recent_events: [], total_events: 2 } }).status, "no_recent_events");
  const populated = getHistoryViewState({ state: "1", attributes: { recent_events: [event("one")], total_events: 1 } });
  assert.equal(populated.status, "events");
  assert.equal(populated.events.length, 1);
  assert.equal(populated.total, 1);
});


test("distinguishes unavailable required sensors from valid empty arrays", () => {
  const { getRequiredSensorViewState } = require("../dekudeals-card.js");
  for (const state of ["unavailable", "unknown"]) {
    assert.equal(getRequiredSensorViewState({ state, attributes: {} }, "copies").status, "unavailable");
  }
  assert.equal(getRequiredSensorViewState(null, "copies").status, "waiting");
  assert.equal(getRequiredSensorViewState({ state: "0", attributes: {} }, "copies").status, "invalid");
  assert.equal(getRequiredSensorViewState({ state: "0", attributes: { copies: "bad" } }, "copies").status, "invalid");
  assert.deepEqual(getRequiredSensorViewState({ state: "0", attributes: { copies: [] } }, "copies"), { status: "ready", items: [] });
  assert.deepEqual(getRequiredSensorViewState({ state: "85", attributes: { items: [{ name: "Game" }] } }, "items"), { status: "ready", items: [{ name: "Game" }] });
});


test("blocks service actions while busy or without a Home Assistant connection", () => {
  const { getRequiredSensorAction } = require("../dekudeals-card.js");
  assert.equal(getRequiredSensorAction({}, false), true);
  assert.equal(getRequiredSensorAction({}, true), false);
  assert.equal(getRequiredSensorAction(null, false), false);
  assert.equal(getRequiredSensorAction(undefined, true), false);
});


const makeCardHarness = (callService) => {
  const card = Object.create(DekuDealsCard.prototype);
  card._hass = { callService };
  card._config = { config_entry_id: "isolated-test-entry" };
  card._busy = false;
  card._refreshing = false;
  card._error = "";
  card._render = () => {};
  return card;
};

test("serializes real card service calls and blocks duplicate actions", async () => {
  let release;
  const calls = [];
  const card = makeCardHarness((...args) => {
    calls.push(args);
    return new Promise((resolve) => { release = resolve; });
  });
  const first = card._call("lend_game", { copy_id: "copy-1", borrower: "Alex" });
  assert.equal(card._busy, true);
  assert.equal(await card._call("lend_game", { copy_id: "copy-1", borrower: "Alex" }), false);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ["dekudeals", "lend_game", {
    copy_id: "copy-1", borrower: "Alex", config_entry_id: "isolated-test-entry"
  }]);
  release();
  assert.equal(await first, true);
  assert.equal(card._busy, false);
});

test("routes refresh through the shared guard and prevents overlap with inventory actions", async () => {
  let releaseRefresh;
  const calls = [];
  const card = makeCardHarness((...args) => {
    calls.push(args);
    return new Promise((resolve) => { releaseRefresh = resolve; });
  });
  const refreshButton = { disabled: false, dataset: { action: "refresh" } };
  const refresh = card._handleClick({ target: { closest: () => refreshButton } });
  assert.equal(card._busy, true);
  assert.equal(card._refreshing, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ["dekudeals", "refresh_collection", {
    config_entry_id: "isolated-test-entry"
  }]);
  assert.equal(await card._call("return_game", { copy_id: "copy-1" }), false);
  assert.equal(calls.length, 1);
  releaseRefresh();
  await refresh;
  assert.equal(card._busy, false);
  assert.equal(card._refreshing, false);
});

test("refresh is rejected while another card service action is pending", async () => {
  let releaseAction;
  const calls = [];
  const card = makeCardHarness((...args) => {
    calls.push(args);
    return new Promise((resolve) => { releaseAction = resolve; });
  });
  const action = card._call("register_copy", { game: "Test", platform: "Switch" });
  const refreshButton = { disabled: false, dataset: { action: "refresh" } };
  await card._handleClick({ target: { closest: () => refreshButton } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], "register_copy");
  releaseAction();
  assert.equal(await action, true);
});

test("clears busy state and exposes a useful error after a rejected service call", async () => {
  const card = makeCardHarness(async () => { throw new Error("simulated service failure"); });
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(await card._call("return_game", { copy_id: "copy-1" }), false);
  } finally {
    console.error = originalError;
  }
  assert.equal(card._busy, false);
  assert.equal(card._refreshing, false);
  assert.equal(card._error, "simulated service failure");
});
