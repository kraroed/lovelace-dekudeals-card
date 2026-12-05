/* DekuDeals Card — Home Assistant Lovelace custom card */
const CARD_VERSION = "0.7.0";
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
// Accept trusted external HTTPS artwork and the integration's exact same-origin proxy path.
// Reject protocol-relative URLs, arbitrary relative paths, and non-HTTPS external URLs.
const isArtworkUrl = (value) => typeof value === "string" && (
  /^https:\/\//i.test(value)
  || /^\/api\/dekudeals\/artwork\/[A-Za-z0-9_-]+\?url=https%3A%2F%2Fcdn\.thegamesdb\.net%2Fimages%2Foriginal%2Fboxart%2Ffront%2F[A-Za-z0-9._-]+&sig=[a-f0-9]{64}$/i.test(value)
);
const platformKey = (value) => String(value || "Unknown").trim().toLocaleLowerCase();

const getRecentHistoryEvents = (attributes) => {
  const events = attributes?.recent_events;
  return Array.isArray(events) ? events.filter((event) => event && typeof event === "object" && typeof event.event_id === "string" && typeof event.game === "string" && typeof event.borrower === "string" && ["lent", "returned"].includes(event.event)).slice(0, 20) : [];
};
const canStartServiceAction = (hass, busy) => Boolean(hass) && !busy;
const getRequiredSensorViewState = (sensorState, attributeName) => {
  if (!sensorState) return { status: "waiting", items: [] };
  if (["unavailable", "unknown"].includes(String(sensorState.state || "").toLowerCase())) return { status: "unavailable", items: [] };
  const items = sensorState.attributes?.[attributeName];
  if (!Array.isArray(items)) return { status: "invalid", items: [] };
  return { status: "ready", items };
};
const getHistoryViewState = (historyState, configured = true) => {
  if (!configured) return { status: "not_configured", events: [], total: 0 };
  if (!historyState) return { status: "waiting", events: [], total: 0 };
  if (["unavailable", "unknown"].includes(String(historyState.state || "").toLowerCase())) {
    return { status: "unavailable", events: [], total: 0 };
  }
  const attributes = historyState.attributes;
  if (!Array.isArray(attributes?.recent_events) || !Number.isInteger(attributes?.total_events) || attributes.total_events < 0) {
    return { status: "invalid", events: [], total: 0 };
  }
  const events = getRecentHistoryEvents(attributes);
  const total = attributes.total_events;
  if (events.length) return { status: "events", events, total };
  return { status: total === 0 ? "empty" : "no_recent_events", events: [], total };
};
const formatHistoryDate = (value) => {
  if (typeof value !== "string" || !value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
};
const renderHistoryRows = (events) => events.map((event) => {
  const returned = event.event === "returned";
  const date = returned ? event.returned_at : event.lent_at;
  const due = event.due_date ? " · Due " + esc(event.due_date) : "";
  return '<div class="history-row"><div><strong>' + esc(event.game) + '</strong><small><span class="pill ' + (returned ? "" : "loan") + '">' + (returned ? "Returned" : "Lent out") + '</span> · ' + (returned ? "Returned" : "Lent to") + " " + esc(event.borrower) + '</small><small>' + esc(formatHistoryDate(date)) + due + '</small></div></div>';
}).join("");
if (typeof module !== "undefined" && module.exports) module.exports = { getRecentHistoryEvents, getHistoryViewState, getRequiredSensorAction: canStartServiceAction, getRequiredSensorViewState, formatHistoryDate, renderHistoryRows };

// Original, text-based artwork placeholders. Match platform names flexibly because
// DekuDeals may use different display labels for the same console family.
const platformArtwork = (value) => {
  const name = String(value || "Unknown").trim();
  const key = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const rules = [
    { test: /switch 2|nintendo switch 2/, family: "switch2", label: "Nintendo Switch 2", mark: "S2" },
    { test: /nintendo switch|switch/, family: "switch", label: "Nintendo Switch", mark: "NS" },
    { test: /wii u/, family: "wiiu", label: "Wii U", mark: "Wii U" },
    { test: /nintendo wii/, family: "wii", label: "Nintendo Wii", mark: "Wii" },
    { test: /3ds|nintendo 3ds/, family: "3ds", label: "Nintendo 3DS", mark: "3DS" },
    { test: /nintendo ds|\bnds\b/, family: "ds", label: "Nintendo DS", mark: "DS" },
    { test: /playstation 5|\bps5\b/, family: "ps5", label: "PlayStation 5", mark: "PS5" },
    { test: /playstation 4|\bps4\b/, family: "ps4", label: "PlayStation 4", mark: "PS4" },
    { test: /playstation 3|\bps3\b/, family: "ps3", label: "PlayStation 3", mark: "PS3" },
    { test: /playstation 2|\bps2\b/, family: "ps2", label: "PlayStation 2", mark: "PS2" },
    { test: /playstation vita|\bvita\b|\bps vita\b/, family: "vita", label: "PlayStation Vita", mark: "VITA" },
    { test: /playstation portable|\bpsp\b/, family: "psp", label: "PlayStation Portable", mark: "PSP" },
    { test: /xbox series x|series x/, family: "xbox", label: "Xbox Series X", mark: "X" },
    { test: /xbox series s|series s/, family: "xbox", label: "Xbox Series S", mark: "S" },
    { test: /xbox one/, family: "xbox", label: "Xbox One", mark: "ONE" },
    { test: /xbox 360/, family: "xbox360", label: "Xbox 360", mark: "360" },
    { test: /xbox/, family: "xbox", label: "Xbox", mark: "XBOX" },
    { test: /pc|windows|steam/, family: "pc", label: "PC Gaming", mark: "PC" },
    { test: /mac|macos/, family: "pc", label: "Mac", mark: "MAC" },
    { test: /playstation/, family: "playstation", label: "PlayStation", mark: "PS" },
  ];
  const match = rules.find((rule) => rule.test.test(key));
  return match || { family: "generic", label: name || "Unknown platform", mark: "GAME" };
};

class DekuDealsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass = undefined;
    this._query = "";
    this._platform = "all";
    this._format = "all";
    this._collectionType = "game";
    this._view = "collection";
    this._layout = "grid";
    this._collapsedGrouping = "platform";
    this._refreshing = false;
    this._selectedCopy = null;
    this._borrower = "";
    this._dueDate = "";
    this._newGame = "";
    this._newPlatform = "Switch";
    this._error = "";
    this._busy = false;
    this._boundClick = (event) => this._handleClick(event);
    this._boundInput = (event) => this._handleInput(event);
  }

  setConfig(config) {
    if (!config || !config.collection_entity || !config.inventory_entity) {
      throw new Error("DekuDeals Card requires collection_entity and inventory_entity.");
    }
    this._config = {
      title: "DekuDeals Collection",
      collection_entity: config.collection_entity,
      inventory_entity: config.inventory_entity,
      lent_out_entity: config.lent_out_entity || "",
      overdue_entity: config.overdue_entity || "",
      needs_review_entity: config.needs_review_entity || "",
      unmatched_entity: config.unmatched_entity || "",
      history_entity: config.history_entity || "sensor.dekudeals_game_lending_history",
      config_entry_id: config.config_entry_id || "",
      show_descriptions: config.show_descriptions !== false,
      show_inventory: config.show_inventory !== false,
      columns: Math.max(2, Math.min(8, Number(config.columns) || 4)),
      ...config,
    };
    this._layout = ["grid", "carousel", "collapsed"].includes(this._config.view_mode) ? this._config.view_mode : "grid";
    this._collapsedGrouping = this._config.collapsed_grouping === "alphabetical" ? "alphabetical" : "platform";
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    const entityIds = [
      this._config.collection_entity, this._config.inventory_entity,
      this._config.lent_out_entity, this._config.overdue_entity,
      this._config.needs_review_entity, this._config.unmatched_entity,
      this._config.history_entity,
    ].filter(Boolean);
    const signature = entityIds.map((id) => {
      const state = hass?.states?.[id];
      return `${id}:${state?.state ?? ""}:${state?.last_updated ?? ""}`;
    }).join("|");
    if (signature !== this._lastHassSignature) {
      this._lastHassSignature = signature;
      this._render();
    }
  }

  get hass() { return this._hass; }
  getCardSize() { return 6; }

  _state(entityId) {
    return entityId && this._hass?.states?.[entityId] ? this._hass.states[entityId] : null;
  }
  _items() {
    const value = this._state(this._config.collection_entity)?.attributes?.items;
    return Array.isArray(value) ? value : [];
  }
  _copies() {
    const value = this._state(this._config.inventory_entity)?.attributes?.copies;
    return Array.isArray(value) ? value : [];
  }
  _count(entityId, fallback = 0) {
    const raw = this._state(entityId)?.state;
    const number = Number(raw);
    return Number.isFinite(number) ? number : fallback;
  }
  _itemPlatform(item) { return platformKey(item.platform); }
  _itemFormat(item) { return String(item.format || "unknown").toLowerCase(); }
  _filteredItems() {
    return this._items().filter((item) => {
      const title = String(item.name || "").toLowerCase();
      const matchesQuery = !this._query || title.includes(this._query.toLowerCase());
      const platform = this._itemPlatform(item);
      const matchesPlatform = this._platform === "all" || platform === this._platform;
      const matchesFormat = this._format === "all" || this._itemFormat(item) === this._format;
      const isDlc = item.item_type === "dlc";
      const matchesType = this._collectionType === "dlc" ? isDlc : !isDlc;
      return matchesQuery && matchesPlatform && matchesFormat && matchesType;
    });
  }

  _render() {
    if (!this.shadowRoot || !this._config.collection_entity) return;
    const renderState = this._captureRenderState();
    const collection = this._state(this._config.collection_entity);
    const inventory = this._state(this._config.inventory_entity);
    const collectionView = getRequiredSensorViewState(collection, "items");
    const inventoryView = getRequiredSensorViewState(inventory, "copies");
    const items = collectionView.items;
    const platforms = [...new Set(items.map((item) => String(item.platform || "Unknown").trim() || "Unknown"))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
    if (platforms.length && !platforms.some((platform) => platformKey(platform) === platformKey(this._newPlatform))) {
      this._newPlatform = platforms[0];
    }
    const platformOptions = platforms.map((platform) =>
      `<option value="${esc(platformKey(platform))}">${esc(platform)}</option>`
    ).join("");
    const copies = inventoryView.items;
    const filtered = this._filteredItems();
    const displayItems = items.filter((item) => this._collectionType === "dlc" ? item.item_type === "dlc" : item.item_type !== "dlc");
    const gameCount = items.filter((item) => item.item_type !== "dlc").length;
    const dlcCount = items.length - gameCount;
    const collectionCountLabel = collectionView.status === "ready" ? `${gameCount} games · ${dlcCount} DLC` : "— games · — DLC";
    const gameTabLabel = collectionView.status === "ready" ? `Games (${gameCount})` : "Games (—)";
    const dlcTabLabel = collectionView.status === "ready" ? `DLC (${dlcCount})` : "DLC (—)";
    const lent = copies.filter((copy) => copy.active_loan);
    const possession = copies.length - lent.length;
    const overdueCount = this._count(this._config.overdue_entity, lent.filter((copy) =>
      copy.active_loan?.due_date && copy.active_loan.due_date < new Date().toISOString().slice(0, 10)
    ).length);
    const reviewCount = this._count(this._config.needs_review_entity,
      copies.filter((copy) => copy.needs_review).length);
    const unmatchedCount = this._count(this._config.unmatched_entity,
      copies.filter((copy) => copy.source === "dekudeals" && copy.collection_present === false).length);
    const attentionCount = copies.filter((copy) => copy.needs_review ||
      (copy.source === "dekudeals" && copy.collection_present === false)).length || Math.max(reviewCount, unmatchedCount);
    const activeCount = this._count(this._config.lent_out_entity, lent.length);
    const unavailable = collectionView.status !== "ready" || inventoryView.status !== "ready";
    const sensorError = [collectionView, inventoryView].some((view) => view.status === "unavailable")
      ? "A configured DekuDeals sensor is unavailable or unknown. Inventory counts and actions are temporarily hidden until it recovers."
      : [collectionView, inventoryView].some((view) => view.status === "invalid")
        ? "A configured DekuDeals sensor is missing its required items or copies array. Check the integration sensor data before using inventory actions."
        : "Waiting for the configured DekuDeals sensors. Check both entity IDs in the card configuration.";
    const renderGameCard = (item) => {
      const title = esc(item.name || "Untitled game");
      const artwork = platformArtwork(item.platform);
      const image = isArtworkUrl(item.image)
        ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(item.image)}" alt="${title} cover art" />`
        : `<div class="no-art no-art--${artwork.family}" role="img" aria-label="No cover art available for ${esc(title)} on ${esc(artwork.label)}"><span class="no-art-mark">${esc(artwork.mark)}</span><span class="no-art-title">${esc(artwork.label)}</span><span class="no-art-caption">Cover art unavailable</span></div>`;
      const descriptionKey = String(item.id || item.url || `${item.name || ""}::${item.platform || ""}`);
      const description = this._config.show_descriptions && item.description
        ? `<details class="description" data-description-key="${esc(descriptionKey)}"><summary><span class="description-preview">${esc(item.description)}</span><span class="description-more">Read more</span><span class="description-less">Show less</span></summary><p>${esc(item.description)}</p></details>` : "";
      return `<article class="game" data-name="${esc(String(item.name || "").toLocaleLowerCase())}" data-platform="${esc(platformKey(item.platform))}" data-format="${esc(String(item.format || "unknown").toLocaleLowerCase())}" data-type="${item.item_type === "dlc" ? "dlc" : "game"}">${image}<div class="game-info"><strong title="${title}">${title}</strong><div class="meta">${esc(item.platform || "Unknown")} · ${esc(item.format || "Format unknown")}</div>${description}</div></article>`;
    };
    const cards = displayItems.map(renderGameCard).join("");
    const groupedItems = new Map();
    displayItems.forEach((item) => {
      const raw = this._collapsedGrouping === "alphabetical" ? (String(item.name || "").trim().charAt(0).toUpperCase().match(/[A-Z]/) || ["#"])[0] : (String(item.platform || "Unknown").trim() || "Unknown");
      if (!groupedItems.has(raw)) groupedItems.set(raw, []);
      groupedItems.get(raw).push(item);
    });
    const collapsedGroups = [...groupedItems.entries()].sort(([a],[b]) => a.localeCompare(b, undefined, {sensitivity:"base",numeric:true})).map(([name, groupItems]) => `<details class="collapsed-group"><summary><strong>${esc(name)}</strong><span>${groupItems.length} ${this._collectionType === "dlc" ? "DLC items" : "games"}</span></summary><div class="grid">${groupItems.map(renderGameCard).join("")}</div></details>`).join("");
    const copyRows = copies.map((copy) => {
      const loan = copy.active_loan;
      const badge = loan ? `<span class="pill loan">With ${esc(loan.borrower)}</span>` :
        copy.needs_review ? '<span class="pill warn">Needs review</span>' : '<span class="pill">In possession</span>';
      const art = isArtworkUrl(copy.image) ? `<img class="thumb" src="${esc(copy.image)}" alt="${esc(copy.game)} cover art" loading="lazy" referrerpolicy="no-referrer">` : '<span class="thumb blank">No art</span>';
      return `<div class="copy-row">${art}<div class="copy-main"><strong>${esc(copy.game)}</strong><small>${esc(copy.platform)} · ${badge}</small>${loan?.due_date ? `<small>Due ${esc(loan.due_date)}</small>` : ""}</div>${loan ? `<button data-action="return" data-copy="${esc(copy.copy_id)}" ${this._busy ? "disabled" : ""}>Return</button>` : `<button data-copy="${esc(copy.copy_id)}" ${this._busy ? "disabled" : ""}>${this._selectedCopy === copy.copy_id ? "Selected" : "Select"}</button>`}</div>`;
    }).join("");
    const loanRows = lent.map((copy) => `<div class="loan-row"><div><strong>${esc(copy.game)}</strong><small>Borrowed by ${esc(copy.active_loan.borrower)} · ${copy.active_loan.due_date ? `Due ${esc(copy.active_loan.due_date)}` : "No due date"}</small></div><button data-action="return" data-copy="${esc(copy.copy_id)}" ${this._busy ? "disabled" : ""}>Return</button></div>`).join("");
    const availableCopies = copies.filter((copy) => !copy.active_loan);
    const loanCopyOptions = availableCopies.map((copy) =>
      `<option value="${esc(copy.copy_id)}" ${this._selectedCopy === copy.copy_id ? "selected" : ""}>${esc(copy.game)} · ${esc(copy.platform)}</option>`
    ).join("");
    const historyState = this._state(this._config.history_entity);
    const historyView = getHistoryViewState(historyState, Boolean(this._config.history_entity));
    const historyEvents = historyView.events;
    const historyTotal = historyView.total;
    const historyRows = renderHistoryRows(historyEvents);
    const reviewRows = copies.filter((copy) => copy.needs_review || (copy.source === "dekudeals" && copy.collection_present === false))
      .map((copy) => `<div class="review-row"><div><strong>${esc(copy.game)}</strong><small>${esc(copy.review_reason || "Collection match needs confirmation")}</small></div><div class="review-actions"><button data-action="resolve" data-resolution="present" data-copy="${esc(copy.copy_id)}" ${this._busy ? "disabled" : ""}>Present</button><button data-action="resolve" data-resolution="not_present" data-copy="${esc(copy.copy_id)}" ${this._busy ? "disabled" : ""}>Not present</button><button data-action="resolve" data-resolution="manual" data-copy="${esc(copy.copy_id)}" ${this._busy ? "disabled" : ""}>Manual</button></div></div>`).join("");
    this.shadowRoot.innerHTML = `
      <style>
        :host{display:block;color:var(--primary-text-color);font-family:var(--paper-font-body1_-_font-family,inherit)}
        ha-card{overflow:hidden;background:var(--ha-card-background,var(--card-background-color));color:var(--primary-text-color)}
        .head{padding:16px 16px 10px}.heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.heading-actions{display:flex;align-items:center;gap:8px}
        h2{font-size:1.2rem;font-weight:600;margin:0}.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:14px}
        .stat{background:var(--secondary-background-color);border-radius:10px;padding:9px;min-width:0}
        .stat b{display:block;font-size:1.25rem}.stat span{font-size:.75rem;color:var(--secondary-text-color)}
        nav{display:flex;gap:5px;padding:0 12px 10px;overflow:auto}button,select,input{font:inherit}
        button{border:1px solid var(--divider-color);background:var(--secondary-background-color);color:var(--primary-text-color);border-radius:8px;padding:7px 10px;cursor:pointer}
        button.active{background:var(--primary-color);color:var(--text-primary-color,#fff);border-color:var(--primary-color)}
        button:disabled{opacity:.5;cursor:wait}
        .toolbar{display:flex;gap:8px;padding:0 16px 12px;flex-wrap:wrap}.toolbar input{flex:1;min-width:130px}
        input,select{border:1px solid var(--divider-color);border-radius:8px;padding:8px;background:var(--card-background-color);color:var(--primary-text-color);min-width:0}
        .grid{display:grid;grid-template-columns:repeat(${this._config.columns},minmax(0,1fr));gap:10px;padding:0 16px 16px}
        .carousel{display:flex;gap:12px;overflow-x:auto;overscroll-behavior-inline:contain;scroll-snap-type:x mandatory;padding:0 16px 16px}
        .carousel .game{flex:0 0 clamp(138px,24vw,190px);scroll-snap-align:start}
        .collapsed-group{margin:0 16px 9px;border:1px solid var(--divider-color);border-radius:10px;overflow:hidden}
        .collapsed-group summary{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;list-style:none;padding:12px;background:var(--secondary-background-color)}
        .collapsed-group summary::-webkit-details-marker{display:none}
        .collapsed-group summary span{font-size:.78rem;color:var(--secondary-text-color)}
        .collapsed-group .grid{padding:10px}
        .game{min-width:0;border:1px solid var(--divider-color);border-radius:10px;overflow:hidden;background:var(--card-background-color)}
        .game img{display:block;box-sizing:border-box;width:100%;aspect-ratio:2/3;padding:8px;object-fit:contain;object-position:center;background:var(--secondary-background-color)}
        .no-art{box-sizing:border-box;aspect-ratio:2/3;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;padding:12px;text-align:center;overflow:hidden;background:linear-gradient(155deg,var(--placeholder-top,#343a50),var(--placeholder-bottom,#171c2b));color:#fff}.no-art-mark{display:grid;place-items:center;width:66px;height:66px;border:2px solid currentColor;border-radius:18px;font-size:1.2rem;font-weight:800;letter-spacing:-.04em;box-shadow:0 5px 18px #0004}.no-art-title{font-size:.82rem;font-weight:700;line-height:1.2}.no-art-caption{font-size:.62rem;opacity:.78;line-height:1.2}.no-art--switch,.no-art--switch2{--placeholder-top:#e65b61;--placeholder-bottom:#263e75}.no-art--wii,.no-art--wiiu,.no-art--3ds,.no-art--ds{--placeholder-top:#647eae;--placeholder-bottom:#293c64}.no-art--ps5,.no-art--ps4,.no-art--ps3,.no-art--ps2,.no-art--vita,.no-art--psp,.no-art--playstation{--placeholder-top:#2869b8;--placeholder-bottom:#101e42}.no-art--xbox,.no-art--xbox360{--placeholder-top:#3b9b55;--placeholder-bottom:#123b27}.no-art--pc{--placeholder-top:#59677b;--placeholder-bottom:#202b3c}
        .game-info{padding:8px}.game-info strong{display:block;font-size:.88rem;line-height:1.25;overflow-wrap:anywhere}
        .meta,.description,small{color:var(--secondary-text-color);font-size:.75rem}.meta{margin-top:4px}.description{margin:6px 0 0;line-height:1.35}.description summary{display:flex;align-items:flex-start;gap:5px;cursor:pointer;list-style:none}.description summary::-webkit-details-marker{display:none}.description-preview{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;flex:1;min-width:0}.description-more,.description-less{color:var(--primary-color);white-space:nowrap;font-weight:500}.description-less{display:none}.description[open] .description-preview,.description[open] .description-more{display:none}.description[open] .description-less{display:inline}.description>p{margin:6px 0 0;line-height:1.4}
        .panel{padding:0 16px 16px}.section-title{font-size:.95rem;margin:12px 0 4px}.copy-row,.loan-row,.review-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--divider-color)}
        .thumb{width:42px;height:63px;object-fit:contain;object-position:center;border-radius:5px;background:var(--secondary-background-color)}.thumb.blank{display:grid;place-items:center;background:var(--secondary-background-color)}
        .copy-main,.loan-row>div,.review-row>div:first-child,.history-row>div{flex:1;min-width:0}.copy-main strong,.loan-row strong,.review-row strong,.history-row strong{display:block}
        .history-row{display:flex;align-items:center;gap:10px;padding:12px 0;border-top:1px solid var(--divider-color)}
        small{display:block;margin-top:3px}.pill{display:inline-block;border-radius:20px;padding:2px 7px;background:var(--secondary-background-color)}
        .pill.loan{background:var(--info-color,#2477a8);color:white}.pill.warn{background:var(--warning-color,#a66a00);color:white}
        .loan-form{display:flex;gap:8px;flex-wrap:wrap;padding:12px 0}.loan-form input{flex:1;min-width:120px}
        .review-actions{display:flex;gap:4px;flex-wrap:wrap}.empty,.error{padding:20px 16px;color:var(--secondary-text-color)}
        .foot{padding:0 16px 12px;color:var(--secondary-text-color);font-size:.75rem}
        @media(max-width:520px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.review-row{align-items:flex-start;flex-direction:column}}
      </style>
      <ha-card>
        <div class="head"><div class="heading"><h2>${esc(this._config.title)}</h2><div class="heading-actions"><span class="meta">${collectionCountLabel}</span><button data-action="refresh" ${this._refreshing ? "disabled" : ""}>${this._refreshing ? "Refreshing…" : "Refresh collection"}</button></div></div>
          <div class="stats">
            <div class="stat"><b>${unavailable ? "—" : possession}</b><span>In possession</span></div>
            <div class="stat"><b>${unavailable ? "—" : activeCount}</b><span>Lent out</span></div>
            <div class="stat"><b>${unavailable ? "—" : overdueCount}</b><span>Overdue</span></div>
            <div class="stat"><b>${unavailable ? "—" : attentionCount}</b><span>Needs attention</span></div>
          </div>
        </div>
        <nav>
          <button data-view="collection" data-collection-type="game" class="${this._view === "collection" && this._collectionType === "game" ? "active" : ""}">${gameTabLabel}</button><button data-view="collection" data-collection-type="dlc" class="${this._view === "collection" && this._collectionType === "dlc" ? "active" : ""}">${dlcTabLabel}</button>
          ${this._config.show_inventory ? '<button data-view="inventory" class="' + (this._view === "inventory" ? "active" : "") + '">My copies</button><button data-view="loans" class="' + (this._view === "loans" ? "active" : "") + '">Loans</button><button data-view="review" class="' + (this._view === "review" ? "active" : "") + '">Review</button><button data-view="history" class="' + (this._view === "history" ? "active" : "") + '">History</button>' : ""}
        </nav>
        ${this._error ? `<div class="error">${esc(this._error)}</div>` : ""}
        ${unavailable ? `<div class="error">${esc(sensorError)}</div>` :
        this._view === "collection" ? `
          <div class="toolbar"><input id="search" type="search" placeholder="Search ${this._collectionType === "dlc" ? "DLC" : "games"}…" value="${esc(this._query)}">
            <div class="view-switch" role="group" aria-label="Collection view"><button data-layout="grid" class="${this._layout === "grid" ? "active" : ""}">Grid</button><button data-layout="carousel" class="${this._layout === "carousel" ? "active" : ""}">Carousel</button><button data-layout="collapsed" class="${this._layout === "collapsed" ? "active" : ""}">Collapsed</button></div>
            ${this._layout === "collapsed" ? `<select id="collapsed-grouping" aria-label="Group collapsed items"><option value="platform" ${this._collapsedGrouping === "platform" ? "selected" : ""}>Group by platform</option><option value="alphabetical" ${this._collapsedGrouping === "alphabetical" ? "selected" : ""}>Group A–Z</option></select>` : ""}
            <select id="platform"><option value="all">All platforms</option>${platformOptions.replace(/value="([^"]+)"/g, (match, value) => `value="${value}" ${this._platform === value ? "selected" : ""}`)}</select>
            <select id="format"><option value="all">All formats</option><option value="physical" ${this._format === "physical" ? "selected" : ""}>Physical</option><option value="digital" ${this._format === "digital" ? "selected" : ""}>Digital</option></select>
          </div>
          ${displayItems.length ? (this._layout === "carousel" ? '<div class="carousel">' + cards + '</div>' : this._layout === "collapsed" ? collapsedGroups : '<div class="grid">' + cards + '</div>') + '<div class="empty" data-filter-empty hidden>No items match these filters.</div>' : '<div class="empty">No items in this collection view.</div>'}
          <div class="foot">${collection.attributes?.items_truncated ? "The integration has truncated this collection sensor's item list. " : ""}<span data-filter-count>${filtered.length} ${this._collectionType === "dlc" ? "DLC items" : "games"} shown</span> · Cover art and descriptions are supplied by the integration.</div>
        ` : this._view === "inventory" ? `
          <div class="panel">
            <div class="loan-form"><input id="new-game" placeholder="Register a physical game…" value="${esc(this._newGame)}"><select id="new-platform">${platforms.map((platform) => `<option value="${esc(platform)}" ${platformKey(this._newPlatform) === platformKey(platform) ? "selected" : ""}>${esc(platform)}</option>`).join("") || '<option value="Unknown">Unknown</option>'}</select><button data-action="register" ${!this._newGame.trim() || this._busy ? "disabled" : ""}>Add copy</button></div>
            <div class="loan-form"><input id="borrower" placeholder="Borrower name" value="${esc(this._borrower)}"><input id="due-date" type="date" value="${esc(this._dueDate)}"><button data-action="lend-selected" ${!this._selectedCopy || !this._borrower.trim() || this._busy ? "disabled" : ""}>Lend selected copy</button></div>
            ${copyRows.length ? copyRows : '<div class="empty">No physical copies are registered yet. Register one above to get started.</div>'}
          </div>
        ` : this._view === "loans" ? `
          <div class="panel">
            <h3 class="section-title">Create a loan</h3>
            <div class="loan-form">
              <select id="loan-copy" aria-label="Physical copy to lend">
                <option value="">Choose a copy…</option>${loanCopyOptions}
              </select>
              <input id="borrower" placeholder="Borrower name" value="${esc(this._borrower)}" aria-label="Borrower name">
              <input id="due-date" type="date" value="${esc(this._dueDate)}" aria-label="Optional due date">
              <button data-action="lend-selected" ${!this._selectedCopy || !this._borrower.trim() || this._busy ? "disabled" : ""}>Create loan</button>
            </div>
            ${availableCopies.length ? "" : '<div class="foot">All registered copies are currently lent out.</div>'}
            <h3 class="section-title">Active loans</h3>
            ${loanRows.length ? loanRows : '<div class="empty">No games are currently lent out.</div>'}
          </div>`
        : this._view === "review" ? '<div class="panel">' + (reviewRows.length ? reviewRows : '<div class="empty">Nothing needs review.</div>') + '</div>'
        : '<div class="panel"><h3 class="section-title">Lending history</h3>' + (historyView.status === "not_configured" ? '<div class="empty">Configure the Game Lending History sensor to show recent events.</div>' : historyView.status === "waiting" ? '<div class="empty">Waiting for the configured Game Lending History sensor.</div>' : historyView.status === "unavailable" ? '<div class="empty">The Game Lending History sensor is currently unavailable. Recent events cannot be read yet.</div>' : historyView.status === "invalid" ? '<div class="empty">The Game Lending History sensor data is incomplete or malformed. Check the integration sensor before relying on this history.</div>' : historyView.status === "empty" ? '<div class="empty">No lending history has been recorded yet.</div>' : historyView.status === "no_recent_events" ? '<div class="empty">The history sensor reports ' + historyTotal + ' total events but has no recent events available.</div>' : historyRows + '<div class="foot">Showing ' + historyEvents.length + ' of ' + historyTotal + ' total events · Newest first</div>') + '</div>'}
      </ha-card>`;
    this._restoreRenderState(renderState);
    this.shadowRoot.removeEventListener("click", this._boundClick);
    this.shadowRoot.removeEventListener("input", this._boundInput);
    this.shadowRoot.removeEventListener("change", this._boundInput);
    this.shadowRoot.addEventListener("click", this._boundClick);
    this.shadowRoot.addEventListener("input", this._boundInput);
    this.shadowRoot.addEventListener("change", this._boundInput);
    // Attach error handlers in code rather than inline HTML attributes (CSP-safe).
    this.shadowRoot.querySelectorAll(".game img").forEach((image) => {
      image.addEventListener("error", () => {
        const placeholder = document.createElement("div");
        placeholder.className = "no-art";
        placeholder.setAttribute("role", "img");
        placeholder.textContent = "Cover art unavailable";
        image.replaceWith(placeholder);
      }, { once: true });
    });
    this._ensureCopySelection(copies);
    if (this._view === "collection") this._applyCollectionFilters();
  }

  _captureRenderState() {
    const active = this.shadowRoot.activeElement;
    const focus = active && active !== this.shadowRoot ? {
      id: active.id || "",
      action: active.dataset?.action || "",
      copy: active.dataset?.copy || "",
      view: active.dataset?.view || "",
      collectionType: active.dataset?.collectionType || "",
      layout: active.dataset?.layout || "",
      resolution: active.dataset?.resolution || "",
      selectionStart: typeof active.selectionStart === "number" ? active.selectionStart : null,
      selectionEnd: typeof active.selectionEnd === "number" ? active.selectionEnd : null,
    } : null;
    const scroll = [...this.shadowRoot.querySelectorAll("nav,.carousel")].map((element) => ({
      key: element.matches("nav") ? "nav" : "carousel",
      left: element.scrollLeft,
      top: element.scrollTop,
    }));
    const expanded = [...this.shadowRoot.querySelectorAll(".collapsed-group")].map((group) => ({
      name: group.querySelector("summary strong")?.textContent || "",
      open: group.open,
    }));
    const expandedDescriptions = [...this.shadowRoot.querySelectorAll(".description[data-description-key]")].map((description) => ({
      key: description.dataset.descriptionKey,
      open: description.open,
    }));
    return { focus, scroll, expanded, expandedDescriptions };
  }

  _restoreRenderState(state) {
    if (!state) return;
    for (const position of state.scroll || []) {
      const element = position.key === "nav"
        ? this.shadowRoot.querySelector("nav")
        : this.shadowRoot.querySelector(".carousel");
      if (element) {
        element.scrollLeft = position.left;
        element.scrollTop = position.top;
      }
    }
    if (state.expanded?.length) {
      const openGroups = new Set(state.expanded.filter((group) => group.open).map((group) => group.name));
      for (const group of this.shadowRoot.querySelectorAll(".collapsed-group")) {
        const name = group.querySelector("summary strong")?.textContent || "";
        group.open = openGroups.has(name);
      }
    }
    if (state.expandedDescriptions?.length) {
      const openDescriptions = new Set(state.expandedDescriptions.filter((item) => item.open).map((item) => item.key));
      for (const description of this.shadowRoot.querySelectorAll(".description[data-description-key]")) {
        description.open = openDescriptions.has(description.dataset.descriptionKey);
      }
    }
    const focus = state.focus;
    if (!focus) return;
    let target = focus.id ? this.shadowRoot.getElementById(focus.id) : null;
    if (!target && focus.copy) {
      target = [...this.shadowRoot.querySelectorAll("[data-copy]")].find(
        (element) => element.dataset.copy === focus.copy &&
          (!focus.action || element.dataset.action === focus.action)
      );
    }
    if (!target && focus.action) {
      target = [...this.shadowRoot.querySelectorAll("[data-action]")].find(
        (element) => element.dataset.action === focus.action &&
          (!focus.view || element.dataset.view === focus.view) &&
          (!focus.collectionType || element.dataset.collectionType === focus.collectionType) &&
          (!focus.layout || element.dataset.layout === focus.layout) &&
          (!focus.resolution || element.dataset.resolution === focus.resolution)
      );
    }
    if (!target && focus.view) {
      target = [...this.shadowRoot.querySelectorAll("[data-view]")].find(
        (element) => element.dataset.view === focus.view &&
          (!focus.collectionType || element.dataset.collectionType === focus.collectionType)
      );
    }
    if (!target && focus.layout) {
      target = [...this.shadowRoot.querySelectorAll("[data-layout]")].find(
        (element) => element.dataset.layout === focus.layout
      );
    }
    if (target) {
      target.focus({ preventScroll: true });
      if (focus.selectionStart !== null && typeof target.setSelectionRange === "function") {
        try { target.setSelectionRange(focus.selectionStart, focus.selectionEnd); } catch (_) { /* Unsupported input type. */ }
      }
    }
  }

  _ensureCopySelection(copies) {
    if (this._selectedCopy && !copies.some((copy) => copy.copy_id === this._selectedCopy)) this._selectedCopy = null;
  }
  _applyCollectionFilters() {
    const cards = [...this.shadowRoot.querySelectorAll(".game")];
    let visible = 0;
    for (const card of cards) {
      const matchesQuery = !this._query || card.dataset.name.includes(this._query.toLocaleLowerCase());
      const matchesPlatform = this._platform === "all" || card.dataset.platform === this._platform;
      const matchesFormat = this._format === "all" || card.dataset.format === this._format;
      const matchesType = card.dataset.type === this._collectionType;
      card.hidden = !(matchesQuery && matchesPlatform && matchesFormat && matchesType);
      if (!card.hidden) visible += 1;
    }
    for (const group of this.shadowRoot.querySelectorAll(".collapsed-group")) {
      const groupCount = group.querySelectorAll(".game:not([hidden])").length;
      group.hidden = groupCount === 0;
      const count = group.querySelector("summary span");
      if (count) count.textContent = `${groupCount} ${this._collectionType === "dlc" ? "DLC items" : "games"}`;
    }
    const foot = this.shadowRoot.querySelector("[data-filter-count]");
    if (foot) foot.textContent = `${visible} ${this._collectionType === "dlc" ? "DLC items" : "games"} shown`;
    const empty = this.shadowRoot.querySelector("[data-filter-empty]");
    if (empty) empty.hidden = visible > 0;
  }

  _handleInput(event) {
    const target = event.target;
    if (target.id === "search") { this._query = target.value; this._applyCollectionFilters(); }
    if (target.id === "platform") { this._platform = target.value; this._applyCollectionFilters(); }
    if (target.id === "format") { this._format = target.value; this._applyCollectionFilters(); }
    if (target.id === "collapsed-grouping") { this._collapsedGrouping = target.value; this._render(); }
    if (target.id === "borrower") this._borrower = target.value;
    if (target.id === "loan-copy") this._selectedCopy = target.value || null;
    if (target.id === "due-date") this._dueDate = target.value;
    if (target.id === "new-game") this._newGame = target.value;
    if (target.id === "new-platform") this._newPlatform = target.value;
    const registerButton = this.shadowRoot.querySelector('[data-action="register"]');
    if (registerButton) registerButton.disabled = !this._newGame.trim() || this._busy;
    const lendButton = this.shadowRoot.querySelector('[data-action="lend-selected"]');
    if (lendButton) lendButton.disabled = !this._selectedCopy || !this._borrower.trim() || this._busy;
  }
  async _call(service, data) {
    if (!canStartServiceAction(this._hass, this._busy)) return false;
    this._busy = true; this._render();
    let succeeded = false;
    try {
      await this._hass.callService("dekudeals", service, { ...data, ...(this._config.config_entry_id ? { config_entry_id: this._config.config_entry_id } : {}) });
      this._error = "";
      succeeded = true;
    } catch (error) {
      console.error("DekuDeals card service call failed", error);
      this._error = error?.message || "The service call failed. Check Home Assistant logs and service configuration.";
    } finally { this._busy = false; this._render(); }
    return succeeded;
  }
  async _handleClick(event) {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    if (button.dataset.collectionType) this._collectionType = button.dataset.collectionType;
    if (button.dataset.view) { this._view = button.dataset.view; this._render(); return; }
    if (button.dataset.layout) { this._layout = button.dataset.layout; this._render(); return; }
    if (button.dataset.action === "refresh") {
      if (this._refreshing || !this._hass) return;
      this._refreshing = true; this._error = ""; this._render();
      try { await this._hass.callService("dekudeals", "refresh_collection", this._config.config_entry_id ? {config_entry_id:this._config.config_entry_id} : {}); }
      catch (error) { console.error("DekuDeals collection refresh failed", error); this._error = error?.message || "Collection refresh failed. Check Home Assistant logs."; }
      finally { this._refreshing = false; this._render(); }
      return;
    }
    const copyId = button.dataset.copy;
    if (button.dataset.action === "return") { await this._call("return_game", { copy_id: copyId }); return; }
    if (button.dataset.action === "register") {
      if (!this._newGame.trim()) return;
      await this._call("register_copy", { game: this._newGame.trim(), platform: this._newPlatform });
      if (!this._error) this._newGame = "";
      this._render();
      return;
    }
    if (button.dataset.action === "resolve") { await this._call("resolve_inventory_match", { copy_id: copyId, resolution: button.dataset.resolution }); return; }
    if (button.dataset.action === "lend-selected") {
      if (!this._selectedCopy || !this._borrower.trim()) return;
      const succeeded = await this._call("lend_game", { copy_id: this._selectedCopy, borrower: this._borrower.trim(), ...(this._dueDate ? { due_date: this._dueDate } : {}) });
      if (succeeded) {
        this._borrower = ""; this._dueDate = ""; this._selectedCopy = null;
      }
      this._render(); return;
    }
    if (copyId) { this._selectedCopy = copyId; this._render(); }
  }

  static getConfigElement() { return document.createElement("dekudeals-card-editor"); }
  static getStubConfig() { return { collection_entity: "sensor.dekudeals_games", inventory_entity: "sensor.dekudeals_total_physical_copies" }; }
}

class DekuDealsCardEditor extends HTMLElement {
  constructor() {
    super(); this.attachShadow({ mode: "open" }); this._config = {};
  }
  setConfig(config) { this._config = { ...config }; this._render(); }
  set hass(hass) { this._hass = hass; }
  _render() {
    this.shadowRoot.innerHTML = `
      <style>
        .field{display:block;margin:10px 0}.field span{display:block;margin-bottom:4px;color:var(--secondary-text-color);font-size:.9rem}
        input:not([type="checkbox"]){box-sizing:border-box;width:100%;padding:9px;border:1px solid var(--divider-color);border-radius:6px;background:var(--card-background-color);color:var(--primary-text-color)}
        .toggle{display:flex;align-items:center;gap:8px;margin:12px 0}.toggle input{width:auto}
      </style>
      <label class="field"><span>Collection sensor entity (must expose items)</span><input name="collection_entity" value="${esc(this._config.collection_entity)}" placeholder="sensor.dekudeals_games"></label>
      <label class="field"><span>Physical inventory sensor (must expose copies)</span><input name="inventory_entity" value="${esc(this._config.inventory_entity)}" placeholder="sensor.dekudeals_total_physical_copies"></label>
      <label class="field"><span>Optional lent-out count sensor</span><input name="lent_out_entity" value="${esc(this._config.lent_out_entity)}" placeholder="sensor.dekudeals_games_lent_out"></label>
      <label class="field"><span>Optional overdue count sensor</span><input name="overdue_entity" value="${esc(this._config.overdue_entity)}" placeholder="sensor.dekudeals_games_overdue"></label>
      <label class="field"><span>Optional needs-review count sensor</span><input name="needs_review_entity" value="${esc(this._config.needs_review_entity)}" placeholder="sensor.dekudeals_inventory_needs_review"></label>
      <label class="field"><span>Optional unmatched count sensor</span><input name="unmatched_entity" value="${esc(this._config.unmatched_entity)}" placeholder="sensor.dekudeals_unmatched_physical_games"></label>
      <label class="field"><span>Game Lending History sensor (latest 20 events)</span><input name="history_entity" value="${esc(this._config.history_entity || "sensor.dekudeals_game_lending_history")}" placeholder="sensor.dekudeals_game_lending_history"></label>
      <label class="field"><span>Optional integration config entry ID (for multiple collections)</span><input name="config_entry_id" value="${esc(this._config.config_entry_id)}"></label>
      <label class="field"><span>Card title</span><input name="title" value="${esc(this._config.title || "DekuDeals Collection")}"></label>
      <label class="field"><span>Default collection view</span><select name="view_mode"><option value="grid" ${this._config.view_mode === "carousel" || this._config.view_mode === "collapsed" ? "" : "selected"}>Grid</option><option value="carousel" ${this._config.view_mode === "carousel" ? "selected" : ""}>Carousel</option><option value="collapsed" ${this._config.view_mode === "collapsed" ? "selected" : ""}>Collapsed</option></select></label>
      <label class="field"><span>Collapsed view grouping</span><select name="collapsed_grouping"><option value="platform" ${this._config.collapsed_grouping === "alphabetical" ? "" : "selected"}>By platform</option><option value="alphabetical" ${this._config.collapsed_grouping === "alphabetical" ? "selected" : ""}>Alphabetical (A–Z)</option></select></label>
      <label class="toggle"><input type="checkbox" name="show_inventory" ${this._config.show_inventory !== false ? "checked" : ""}> Show My Copies, Loans, and Review tabs</label>
      <label class="toggle"><input type="checkbox" name="show_descriptions" ${this._config.show_descriptions !== false ? "checked" : ""}> Show game descriptions when available</label>`;
    this.shadowRoot.querySelectorAll("input,select").forEach((input) => input.addEventListener("change", () => {
      const value = input.type === "checkbox" ? input.checked : input.value;
      const config = { ...this._config, [input.name]: value };
      this._config = config;
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
    }));
  }
}
if (!customElements.get("dekudeals-card")) customElements.define("dekudeals-card", DekuDealsCard);
if (!customElements.get("dekudeals-card-editor")) customElements.define("dekudeals-card-editor", DekuDealsCardEditor);
window.customCards = window.customCards || [];
window.customCards.push({ type: "dekudeals-card", name: "DekuDeals Card", description: "Browse your DekuDeals collection and manage physical copies and loans.", preview: true, documentationURL: "https://github.com/kraroed/lovelace-dekudeals-card", issueURL: "https://github.com/kraroed/lovelace-dekudeals-card/issues", icon: "mdi:gamepad-variant" });
console.info(`%c DEKUDEALS-CARD %c ${CARD_VERSION} `, "color:white;background:#2b6f73;font-weight:bold", "color:#2b6f73;font-weight:bold");
