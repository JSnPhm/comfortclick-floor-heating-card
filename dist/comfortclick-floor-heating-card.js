/*
 * ComfortClick floor-heating card
 * Version: 1.9.0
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
    return 1;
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
      entity_id: [...new Set([this._config.temperature_entity, this._config.entity, this._config.demand_entity])].join(","),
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
          box-sizing:border-box; width:100%; min-width:0; height:76px; padding:5px 8px;
          color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:18px;
          box-shadow:var(--ha-card-box-shadow,none); font-family:inherit;
          color:var(--ha-tile-info-secondary-color,var(--primary-text-color));
          font-size:var(--ha-tile-info-secondary-font-size,var(--ha-font-size-s,12px));
          font-weight:var(--ha-tile-info-secondary-font-weight,var(--ha-font-weight-normal,400));
          line-height:var(--ha-tile-info-secondary-line-height,var(--ha-line-height-condensed,1.2));
          letter-spacing:var(--ha-tile-info-secondary-letter-spacing,.4px);
        }
        .tile { position:relative; width:100%; height:64px; min-width:0; }
        .tile-main { display:flex; width:100%; height:100%; min-width:0; flex-direction:column; justify-content:center; gap:0; padding:0; border:0; background:transparent; color:inherit; font:inherit; letter-spacing:inherit; text-align:left; cursor:pointer; -webkit-tap-highlight-color:transparent; }
        .heading { display:flex; min-width:0; height:44px; align-items:center; gap:7px; padding-right:44px; }
        .room-icon { width:20px; height:20px; flex:0 0 20px; color:var(--secondary-text-color); }
        h2 {
          min-width:0; overflow:hidden; margin:0; padding:0; color:var(--ha-tile-info-primary-color,var(--primary-text-color)); text-overflow:ellipsis; white-space:nowrap;
          font-size:var(--ha-tile-info-primary-font-size,var(--ha-font-size-m,14px));
          font-weight:var(--ha-tile-info-primary-font-weight,var(--ha-font-weight-medium,500));
          line-height:var(--ha-tile-info-primary-line-height,var(--ha-line-height-normal,1.5));
          letter-spacing:var(--ha-tile-info-primary-letter-spacing,.1px);
        }
        .history-link { position:absolute; top:0; right:0; z-index:1; display:flex; width:44px; height:44px; box-sizing:border-box; align-items:center; justify-content:center; border-radius:12px; color:var(--secondary-text-color); text-decoration:none; -webkit-tap-highlight-color:transparent; }
        .history-link svg { width:20px; height:20px; }
        .metrics { display:grid; min-width:0; height:18px; grid-template-columns:max-content 1px max-content 1px minmax(0,1fr); align-items:center; column-gap:4px; padding:0 2px; color:var(--ha-tile-info-secondary-color,var(--secondary-text-color)); white-space:nowrap; }
        .metric { min-width:0; overflow:hidden; font-variant-numeric:tabular-nums; text-overflow:clip; }
        .separator { width:1px; height:12px; background:var(--divider-color,#dedede); }
        .tile-main:active { background:var(--secondary-background-color,#f2f2f2); }
        .tile-main:focus-visible,.history-link:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
        .history-link:active { background:var(--secondary-background-color,#f2f2f2); }
      </style>
      <ha-card>
        <div class="tile">
          <button class="tile-main" type="button" aria-label="${this._escape(title)}. Är ${this._format(attributes.current_temperature)} grader. Bör ${this._format(attributes.temperature)} grader. Styrstorhet ${this._format(demandState?.state ?? attributes.command_value, 0)} procent. Öppna värmeinställningar">
            <div class="heading">
              <svg class="room-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="1"/><path d="M8 9v8m4-8v8m4-8v8M7 4v3m5-3v3m5-3v3"/></svg>
              <h2>${this._escape(title)}</h2>
            </div>
            <div class="metrics" aria-hidden="true">
              <span class="metric">${this._format(attributes.current_temperature)}°</span>
              <span class="separator"></span>
              <span class="metric">${this._format(attributes.temperature)}°</span>
              <span class="separator"></span>
              <span class="metric">Styrstorhet ${this._format(demandState?.state ?? attributes.command_value, 0)}%</span>
            </div>
          </button>
          <a class="history-link" href="${this._historyUrl()}" aria-label="Visa historik för Är, Bör och styrstorhet. Välj period i historikvyn" title="Visa historik">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3v18h17"/><path d="m7 15 4-4 4 3 5-7"/></svg>
          </a>
        </div>
      </ha-card>`;

    this._root.querySelector("button.tile-main")?.addEventListener("click", () => this._openClimateDetails());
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
