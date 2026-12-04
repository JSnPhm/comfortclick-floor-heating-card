/*
 * ComfortClick floor-heating card
 * Version: 1.6.0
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
    if (typeof config.temperature_entity !== "string" || !/^sensor\.[a-z0-9_]+$/.test(config.temperature_entity)) {
      throw new Error("Set temperature_entity to the passive room-temperature sensor.");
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
    if (value === null || value === undefined || value === "") return "—";
    const number = Number(value);
    return Number.isFinite(number)
      ? new Intl.NumberFormat("sv-SE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
      : "—";
  }

  _historyUrl() {
    const params = new URLSearchParams({
      entity_id: [this._config.temperature_entity, this._config.demand_entity].join(","),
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
          box-shadow:var(--ha-card-box-shadow,none); font-family:inherit;
          color:var(--ha-tile-info-secondary-color,var(--primary-text-color));
          font-size:var(--ha-tile-info-secondary-font-size,var(--ha-font-size-s,12px));
          font-weight:var(--ha-tile-info-secondary-font-weight,var(--ha-font-weight-normal,400));
          line-height:var(--ha-tile-info-secondary-line-height,var(--ha-line-height-condensed,1.2));
          letter-spacing:var(--ha-tile-info-secondary-letter-spacing,.4px);
        }
        h2 {
          margin:0; padding:0 0 8px; color:var(--ha-tile-info-primary-color,var(--primary-text-color));
          font-size:var(--ha-tile-info-primary-font-size,var(--ha-font-size-m,14px));
          font-weight:var(--ha-tile-info-primary-font-weight,var(--ha-font-weight-medium,500));
          line-height:var(--ha-tile-info-primary-line-height,var(--ha-line-height-normal,1.5));
          letter-spacing:var(--ha-tile-info-primary-letter-spacing,.1px);
        }
        .rows { display:grid; }
        .row { display:flex; min-width:0; min-height:36px; box-sizing:border-box; align-items:center; justify-content:space-between; gap:10px; padding:6px 2px; border-top:1px solid var(--divider-color,#dedede); }
        .row.target { min-height:44px; margin:2px 0; padding:0 8px; border-top:0; border-radius:10px; background:rgba(255,193,7,.14); }
        .label { color:var(--secondary-text-color); }
        .value { min-width:0; text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
        button.row { width:100%; border-right:0; border-bottom:0; border-left:0; appearance:none; background:transparent; color:inherit; font:inherit; letter-spacing:inherit; text-align:left; cursor:pointer; -webkit-tap-highlight-color:transparent; }
        button.row .value { flex:1; }
        .touch-chevron { color:var(--secondary-text-color); font-size:18px; }
        button.row:active,.history-link:active { background:var(--secondary-background-color,#f2f2f2); }
        button.row:focus-visible,.history-link:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
        .history-link { display:flex; width:100%; min-height:44px; box-sizing:border-box; align-items:center; justify-content:space-between; gap:10px; margin-top:4px; padding:0 8px; border-radius:10px; background:var(--secondary-background-color,#f2f2f2); color:inherit; text-decoration:none; -webkit-tap-highlight-color:transparent; }
        .history-link span:first-child { flex:1; }
      </style>
      <ha-card>
        <h2>${this._escape(title)}</h2>
        <div class="rows">
          <div class="row">
            <div class="label">Är</div>
            <div class="value">${this._format(attributes.current_temperature)} °C</div>
          </div>
          <button class="row target" type="button" aria-label="Bör ${this._format(attributes.temperature)} grader Celsius. Öppna värmeinställningar">
            <div class="label">Bör</div>
            <div class="value">${this._format(attributes.temperature)} °C</div>
            <span class="touch-chevron" aria-hidden="true">›</span>
          </button>
          <div class="row">
          <div class="label">Styrstorhet</div>
          <div class="value">${this._format(demandState?.state ?? attributes.command_value, 0)} %</div>
          </div>
        </div>
        <a class="history-link" href="${this._historyUrl()}" aria-label="Visa temperatur- och styrstorhetshistorik. Välj period i historikvyn">
          <span>Visa historik</span>
          <span class="arrow" aria-hidden="true">›</span>
        </a>
      </ha-card>`;

    this._root.querySelector("button.target")?.addEventListener("click", () => this._openClimateDetails());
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

