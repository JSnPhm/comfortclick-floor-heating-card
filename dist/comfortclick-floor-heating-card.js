/*
 * ComfortClick floor-heating card
 * Version: 1.0.0
 * No external frontend dependencies.
 */
class ComfortClickFloorHeatingCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config.entity !== "string" || !/^climate\.[a-z0-9_]+$/.test(config.entity)) {
      throw new Error("Set entity to a Home Assistant climate entity.");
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

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const state = this._hass.states[this._config.entity];
    const attributes = state?.attributes ?? {};
    const current = attributes.current_temperature;
    const target = Number(attributes.temperature);
    const demand = attributes.command_value;
    const step = Number(attributes.target_temp_step) || 0.5;
    const min = attributes.min_temp === undefined ? Number.NEGATIVE_INFINITY : Number(attributes.min_temp);
    const max = attributes.max_temp === undefined ? Number.POSITIVE_INFINITY : Number(attributes.max_temp);
    const title = this._config.name || "Golvvärme";
    const targetText = this._format(target);
    const demandText = this._format(demand, 0);

    this._root.innerHTML = `
      <style>
        :host { display:block; height:100%; }
        ha-card {
          box-sizing:border-box; height:100%; padding:16px 18px 14px;
          color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:18px;
          box-shadow:var(--ha-card-box-shadow,none); font-family:var(--paper-font-body1_-_font-family,inherit);
        }
        .eyebrow { color:var(--secondary-text-color); font-size:12px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
        h2 { font-size:23px; line-height:1.2; margin:7px 0 10px; font-weight:650; }
        .rule { height:1px; background:var(--divider-color,#dedede); }
        .metrics { display:grid; grid-template-columns:1fr 1.2fr; gap:10px; padding:12px 0 16px; }
        .metric { min-width:0; border-radius:15px; padding:11px 13px; background:var(--secondary-background-color,#f7f7f7); }
        .metric.target { background:var(--warning-color-light,#fffbe4); }
        .label { color:var(--secondary-text-color); font-size:15px; font-weight:650; margin-bottom:7px; }
        .value { font-size:27px; line-height:1.15; font-weight:700; white-space:nowrap; }
        .target-controls { display:flex; align-items:center; justify-content:space-between; gap:5px; }
        .target-controls .value { font-size:19px; }
        button { border:1px solid var(--divider-color,#dedede); background:var(--ha-card-background,#fff); color:var(--primary-text-color); border-radius:10px; width:36px; height:36px; font:700 23px/1 var(--paper-font-body1_-_font-family, sans-serif); cursor:pointer; }
        button:disabled { opacity:.45; cursor:default; }
        .demand { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:14px 4px 2px; }
        .demand .label { margin:0; font-size:16px; }
        .demand .value { font-size:24px; }
        @media (max-width: 380px) {
          ha-card { padding:13px 12px 12px; }
          .metrics { gap:7px; }
          .metric { padding:10px 9px; }
          .value { font-size:23px; }
          .target-controls .value { font-size:17px; }
          button { width:32px; height:32px; }
          .demand .value { font-size:21px; }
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
              <div class="value">${targetText}°</div>
              <button type="button" data-delta="${step}" aria-label="Höj börvärdet" ${Number.isFinite(target) && target < max ? "" : "disabled"}>+</button>
            </div>
          </div>
        </div>
        <div class="rule"></div>
        <div class="demand">
          <div class="label">Styrstorhet</div>
          <div class="value">${demandText} %</div>
        </div>
      </ha-card>`;

    this._root.querySelectorAll("button[data-delta]").forEach((button) => {
      button.addEventListener("click", () => this._changeTarget(Number(button.dataset.delta)));
    });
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
    description: "Är/Bör/Styrstorhet with direct target-temperature controls.",
  });
}

