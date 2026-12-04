/*
 * ComfortClick floor-heating card
 * Version: 1.4.0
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
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() {
    return 3;
  }

  _format(value, digits = 1) {
    const number = Number(value);
    return Number.isFinite(number)
      ? new Intl.NumberFormat("sv-SE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
      : "—";
  }

  _historyUrl() {
    const params = new URLSearchParams({
      entity_id: [this._config.entity, this._config.demand_entity].join(","),
      back: "1",
      start_date: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    });
    return `/history?${params.toString()}`;
  }

  _openClimateDetails() {
    this.dispatchEvent(new CustomEvent("hass-more-info", {
      detail: { entityId: this._config.entity },
      bubbles: true,
      composed: true
    }));
  }

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const climate = this._hass.states[this._config.entity];
    const attributes = climate?.attributes ?? {};
    const demandState = this._hass.states[this._config.demand_entity];
    const title = this._config.name || "Golvvärme";

    this._root.innerHTML = `
      <style>
        :host { display:block; min-width:0; }
        ha-card {
          box-sizing:border-box; width:100%; min-width:0; padding:12px 12px 8px;
          color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:18px;
          box-shadow:var(--ha-card-box-shadow,none); font-family:var(--paper-font-body1_-_font-family,inherit);
        }
        h2 {
          margin:0 0 8px; color:var(--primary-text-color);
          font-size:var(--ha-tile-info-primary-font-size,var(--ha-font-size-m,14px));
          font-weight:var(--ha-tile-info-primary-font-weight,var(--ha-font-weight-medium,500));
          line-height:var(--ha-tile-info-primary-line-height,var(--ha-line-height-normal,1.5));
          letter-spacing:var(--ha-tile-info-primary-letter-spacing,.1px);
        }
        .rule { height:1px; background:var(--divider-color,#dedede); }
        .metrics { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:7px; padding:9px 0; }
        .metric { box-sizing:border-box; min-width:0; border:0; border-radius:13px; padding:8px 9px; background:var(--secondary-background-color,#f2f2f2); color:inherit; text-align:left; }
        button.metric { display:block; width:100%; cursor:pointer; font:inherit; }
        .metric.target { background:var(--warning-color-light,#fffbe4); }
        .label { color:var(--secondary-text-color); font-size:12px; font-weight:650; margin-bottom:4px; }
        .value { min-width:0; font-size:clamp(18px,5vw,22px); line-height:1.1; font-weight:700; white-space:nowrap; }
        button.metric:focus-visible,.history-link:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        .demand { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 2px 7px; }
        .demand .label { margin:0; font-size:13px; }
        .demand .value { font-size:19px; }
        .history-link { display:flex; width:100%; min-height:36px; box-sizing:border-box; align-items:center; justify-content:space-between; gap:6px; padding:0 2px; border-top:1px solid var(--divider-color,#dedede); color:var(--primary-text-color); text-decoration:none; font-size:13px; font-weight:600; }
        .history-link small { color:var(--secondary-text-color); font-size:11px; font-weight:400; }
        .arrow { color:var(--secondary-text-color); font-size:20px; line-height:1; }
        @media (max-width: 360px) {
          ha-card { padding:10px 10px 7px; }
          .metrics { gap:6px; }
          .metric { padding:7px 8px; }
        }
      </style>
      <ha-card>
        <h2>${this._escape(title)}</h2>
        <div class="rule"></div>
        <div class="metrics">
          <div class="metric">
            <div class="label">Är</div>
            <div class="value">${this._format(attributes.current_temperature)}°</div>
          </div>
          <button class="metric target" type="button" aria-label="Bör ${this._format(attributes.temperature)} grader. Öppna värmeinställningar">
            <div class="label">Bör</div>
            <div class="value">${this._format(attributes.temperature)}°</div>
          </button>
        </div>
        <div class="rule"></div>
        <div class="demand">
          <div class="label">Styrstorhet</div>
          <div class="value">${this._format(demandState?.state ?? attributes.command_value, 0)} %</div>
        </div>
        <a class="history-link" href="${this._historyUrl()}" aria-label="Visa temperatur- och styrstorhetshistorik. Ändra datumintervall i historikvyn">
          <span>Visa historik <small>Temperatur · Styrstorhet</small></span>
          <span class="arrow" aria-hidden="true">›</span>
        </a>
      </ha-card>`;

    this._root.querySelector("button.metric.target")?.addEventListener("click", () => this._openClimateDetails());
  }

  _escape(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }
}

if (!customElements.get("comfortclick-floor-heating-card")) {
  customElements.define("comfortclick-floor-heating-card", ComfortClickFloorHeatingCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "comfortclick-floor-heating-card",
    name: "ComfortClick floor heating",
    description: "Compact Är/Bör/Styrstorhet card with a link to adjustable history.",
  });
}

