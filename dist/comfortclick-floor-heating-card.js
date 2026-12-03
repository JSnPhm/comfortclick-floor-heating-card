/*
 * ComfortClick floor-heating card
 * Version: 1.1.0
 * No external frontend dependencies.
 */
class ComfortClickFloorHeatingCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config.entity !== "string" || !/^climate\.[a-z0-9_]+$/.test(config.entity)) {
      throw new Error("Set entity to a Home Assistant climate entity.");
    }
    if (typeof config.demand_entity !== "string" || !/^sensor\.[a-z0-9_]+$/.test(config.demand_entity)) {
      throw new Error("Set demand_entity to the passive heating control-value sensor.");
    }
    this._config = config;
    this._root ??= this.attachShadow({ mode: "open" });
    this._graphsOpen ??= false;
    this._history = null;
    this._historyError = false;
    this._historyFetchedAt = 0;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() {
    return this._graphsOpen ? 7 : 3;
  }

  _format(value, digits = 1) {
    const number = Number(value);
    return Number.isFinite(number)
      ? new Intl.NumberFormat("sv-SE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
      : "—";
  }

  _historyPoints(entityId, attribute) {
    const states = this._history?.[entityId] ?? [];
    const points = [];
    for (const item of states) {
      const rawValue = attribute ? (item.a?.[attribute] ?? item.attributes?.[attribute]) : (item.s ?? item.state);
      const value = Number(rawValue);
      const timestamp = Number(item.lu ?? item.last_updated_ts) * 1000 || Date.parse(item.last_updated ?? "");
      if (Number.isFinite(value) && Number.isFinite(timestamp)) points.push({ value, timestamp });
    }
    return points;
  }

  _chart(points, label, unit, color, start, end) {
    if (points.length < 2) {
      return `<div class="empty-chart">Ingen historik tillgänglig ännu</div>`;
    }
    const width = 300;
    const height = 66;
    const inset = 5;
    const values = points.map((point) => point.value);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (max - min < 0.01) { min -= 0.5; max += 0.5; }
    const spread = max - min;
    const step = Math.max(1, Math.ceil(points.length / 72));
    const sampled = points.filter((_, index) => index % step === 0 || index === points.length - 1);
    const path = sampled.map((point, index) => {
      const x = inset + ((point.timestamp - start) / Math.max(1, end - start)) * (width - inset * 2);
      const y = height - inset - ((point.value - min) / spread) * (height - inset * 2);
      return `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(" ");
    const latest = points[points.length - 1].value;
    return `<div class="chart" role="img" aria-label="${label}, senaste 24 timmarna. Nu ${this._format(latest)} ${unit}">
      <div class="chart-heading"><span>${label}</span><strong>${this._format(latest)} ${unit}</strong></div>
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
        <path class="gridline" d="M0 16 H${width} M0 33 H${width} M0 50 H${width}"></path>
        <path d="${path}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path>
      </svg>
      <div class="chart-times"><span>24 h sedan</span><span>Nu</span></div>
    </div>`;
  }

  _graphs() {
    if (!this._graphsOpen) return "";
    if (this._historyError) return `<div class="history-message">Historiken kunde inte hämtas.</div>`;
    if (!this._history) return `<div class="history-message">Hämtar historik …</div>`;
    const end = Date.now();
    const start = end - 24 * 60 * 60 * 1000;
    const temperature = this._historyPoints(this._config.entity, "current_temperature");
    const demand = this._historyPoints(this._config.demand_entity, null);
    return `<div class="graphs">
      ${this._chart(temperature, "Temperatur", "°C", "var(--warning-color, #e6b900)", start, end)}
      ${this._chart(demand, "Styrstorhet", "%", "var(--info-color, #5277a5)", start, end)}
    </div>`;
  }

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const state = this._hass.states[this._config.entity];
    const attributes = state?.attributes ?? {};
    const current = attributes.current_temperature;
    const target = Number(attributes.temperature);
    const demandState = this._hass.states[this._config.demand_entity];
    const demand = demandState?.state ?? attributes.command_value;
    const step = Number(attributes.target_temp_step) || 0.5;
    const min = attributes.min_temp === undefined ? Number.NEGATIVE_INFINITY : Number(attributes.min_temp);
    const max = attributes.max_temp === undefined ? Number.POSITIVE_INFINITY : Number(attributes.max_temp);
    const title = this._config.name || "Golvvärme";

    this._root.innerHTML = `
      <style>
        :host { display:block; min-width:0; }
        ha-card {
          box-sizing:border-box; width:100%; min-width:0; padding:13px 14px 12px;
          color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:18px;
          box-shadow:var(--ha-card-box-shadow,none); font-family:var(--paper-font-body1_-_font-family,inherit);
        }
        .eyebrow { color:var(--secondary-text-color); font-size:11px; font-weight:700; letter-spacing:.07em; text-transform:uppercase; }
        h2 { font-size:clamp(20px,5.5vw,23px); line-height:1.15; margin:5px 0 8px; font-weight:650; }
        .rule { height:1px; background:var(--divider-color,#dedede); }
        .metrics { display:grid; grid-template-columns:minmax(0,.82fr) minmax(0,1.18fr); gap:8px; padding:10px 0 12px; }
        .metric { min-width:0; box-sizing:border-box; border-radius:14px; padding:9px 10px; background:var(--secondary-background-color,#f2f2f2); }
        .metric.target { background:var(--warning-color-light,#fffbe4); }
        .label { color:var(--secondary-text-color); font-size:14px; font-weight:650; margin-bottom:5px; }
        .value { min-width:0; font-size:clamp(20px,5.6vw,25px); line-height:1.1; font-weight:700; white-space:nowrap; }
        .target-controls { display:grid; grid-template-columns:28px minmax(0,1fr) 28px; align-items:center; gap:4px; }
        .target-controls .value { text-align:center; font-size:clamp(15px,4.2vw,18px); }
        button { box-sizing:border-box; border:1px solid var(--divider-color,#dedede); background:var(--ha-card-background,#fff); color:var(--primary-text-color); border-radius:9px; width:28px; height:30px; padding:0; font:700 20px/1 var(--paper-font-body1_-_font-family,sans-serif); cursor:pointer; }
        button:disabled { opacity:.45; cursor:default; }
        .demand { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:10px 3px 8px; }
        .demand .label { margin:0; font-size:14px; }
        .demand .value { font-size:20px; }
        .history-toggle { display:flex; width:100%; height:auto; min-height:36px; align-items:center; justify-content:space-between; margin-top:2px; padding:0 3px; border:0; border-top:1px solid var(--divider-color,#dedede); border-radius:0; background:transparent; color:var(--primary-text-color); text-align:left; font:600 13px/1.2 var(--paper-font-body1_-_font-family,inherit); }
        .chevron { color:var(--secondary-text-color); font-size:18px; }
        .graphs { display:grid; gap:8px; padding:5px 0 2px; }
        .chart { min-width:0; padding:8px 9px 6px; border-radius:12px; background:var(--secondary-background-color,#f5f5f5); }
        .chart-heading,.chart-times { display:flex; justify-content:space-between; align-items:baseline; gap:6px; }
        .chart-heading { font-size:12px; color:var(--secondary-text-color); font-weight:600; }
        .chart-heading strong { color:var(--primary-text-color); font-size:14px; }
        .chart svg { display:block; width:100%; height:54px; margin-top:2px; overflow:visible; }
        .gridline { fill:none; stroke:var(--divider-color,#dedede); stroke-width:1; stroke-dasharray:3 4; }
        .chart-times { color:var(--secondary-text-color); font-size:10px; }
        .history-message,.empty-chart { padding:9px 3px; color:var(--secondary-text-color); font-size:12px; }
        @media (max-width: 360px) {
          ha-card { padding:11px 10px 10px; }
          .metrics { grid-template-columns:minmax(0,.78fr) minmax(0,1.22fr); gap:6px; }
          .metric { padding:8px 8px; }
          .target-controls { grid-template-columns:25px minmax(0,1fr) 25px; gap:3px; }
          button { width:25px; height:28px; }
        }
      </style>
      <ha-card>
        <div class="eyebrow">Är/Bör i fokus</div>
        <h2>${this._escape(title)}</h2>
        <div class="rule"></div>
        <div class="metrics">
          <div class="metric">
            <div class="label">Är</div>
            <div class="value">${this._format(current)}°</div>
          </div>
          <div class="metric target">
            <div class="label">Bör</div>
            <div class="target-controls">
              <button type="button" data-delta="-${step}" aria-label="Sänk börvärdet" ${Number.isFinite(target) && target > min ? "" : "disabled"}>−</button>
              <div class="value">${this._format(target)}°</div>
              <button type="button" data-delta="${step}" aria-label="Höj börvärdet" ${Number.isFinite(target) && target < max ? "" : "disabled"}>+</button>
            </div>
          </div>
        </div>
        <div class="rule"></div>
        <div class="demand">
          <div class="label">Styrstorhet</div>
          <div class="value">${this._format(demand, 0)} %</div>
        </div>
        <button class="history-toggle" type="button" aria-expanded="${this._graphsOpen}">
          <span>${this._graphsOpen ? "Dölj grafer · 24 h" : "Visa grafer · 24 h"}</span>
          <span class="chevron" aria-hidden="true">${this._graphsOpen ? "⌃" : "⌄"}</span>
        </button>
        ${this._graphs()}
      </ha-card>`;

    this._root.querySelectorAll("button[data-delta]").forEach((button) => {
      button.addEventListener("click", () => this._changeTarget(Number(button.dataset.delta)));
    });
    this._root.querySelector(".history-toggle")?.addEventListener("click", () => {
      this._graphsOpen = !this._graphsOpen;
      this._render();
      if (this._graphsOpen) this._loadHistory();
    });
  }

  async _loadHistory() {
    if (this._historyLoading || Date.now() - this._historyFetchedAt < 5 * 60 * 1000 && this._history) return;
    this._historyLoading = true;
    this._historyError = false;
    this._history = null;
    this._render();
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
    try {
      this._history = await this._hass.callWS({
        type: "history/history_during_period",
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        entity_ids: [this._config.entity, this._config.demand_entity],
        include_start_time_state: true,
        significant_changes_only: false,
        minimal_response: true,
        no_attributes: false
      });
      this._historyFetchedAt = Date.now();
    } catch (error) {
      this._historyError = true;
      this._history = {};
    } finally {
      this._historyLoading = false;
      if (this._graphsOpen) this._render();
    }
  }

  _escape(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }

  _changeTarget(delta) {
    const state = this._hass?.states[this._config.entity];
    const target = Number(state?.attributes?.temperature);
    if (!Number.isFinite(target)) return;
    const next = Math.round((target + delta) * 10) / 10;
    this._hass.callService("climate", "set_temperature", { entity_id: this._config.entity, temperature: next });
  }
}

if (!customElements.get("comfortclick-floor-heating-card")) {
  customElements.define("comfortclick-floor-heating-card", ComfortClickFloorHeatingCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "comfortclick-floor-heating-card",
    name: "ComfortClick floor heating",
    description: "Compact Är/Bör/Styrstorhet card with 24-hour temperature and demand graphs.",
  });
}

