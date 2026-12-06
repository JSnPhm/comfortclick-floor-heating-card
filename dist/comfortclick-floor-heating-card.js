/*
 * ComfortClick dashboard cards
 * Version: 1.16.0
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
    if (typeof config.target_entity !== "string" || !/^sensor\.[a-z0-9_]+$/.test(config.target_entity)) {
      throw new Error("Set target_entity to the passive setpoint-feedback sensor.");
    }
    if (config.favorite_entity !== undefined && (typeof config.favorite_entity !== "string" || !/^input_boolean\.[a-z0-9_]+$/.test(config.favorite_entity))) {
      throw new Error("Set favorite_entity to this card's input_boolean favorite helper.");
    }
    if (config.card_background !== undefined && (typeof config.card_background !== "string" || !/^rgba?\([\d\s.,%]+\)$/.test(config.card_background))) {
      throw new Error("Set card_background to a plain rgb() or rgba() color.");
    }
    this._config = config;
    this._favoriteDialogOpen = false;
    this._heatingDialogOpen = false;
    this._pendingTarget = null;
    this._root ??= this.attachShadow({ mode: "open" });
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._favoriteDialogOpen || this._heatingDialogOpen) return;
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
      entity_id: [...new Set([this._config.temperature_entity, this._config.target_entity, this._config.demand_entity])].join(","),
      back: "1",
      start_date: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    });
    return `/history?${params.toString()}`;
  }

  _openHeatingDialog(climate) {
    const dialog = this._root.querySelector("dialog.heating-dialog");
    if (!dialog || typeof dialog.showModal !== "function") return;
    this._pendingTarget = Number(climate?.attributes?.temperature);
    this._heatingDialogOpen = true;
    dialog.showModal();
    this._root.querySelector("button.target-minus")?.focus();
  }

  _adjustTarget(climate, delta) {
    const attributes = climate?.attributes ?? {};
    const step = Number(attributes.target_temp_step) > 0 ? Number(attributes.target_temp_step) : 0.5;
    const current = Number.isFinite(this._pendingTarget) ? this._pendingTarget : Number(attributes.temperature);
    if (!Number.isFinite(current)) return;
    const minimum = Number.isFinite(Number(attributes.min_temp)) ? Number(attributes.min_temp) : -Infinity;
    const maximum = Number.isFinite(Number(attributes.max_temp)) ? Number(attributes.max_temp) : Infinity;
    const raw = current + delta * step;
    const precision = Math.min(3, Math.max((String(step).split(".")[1] || "").length, (String(current).split(".")[1] || "").length));
    const factor = 10 ** precision;
    const next = Math.min(maximum, Math.max(minimum, Math.round(raw * factor) / factor));
    if (next === current) return;
    this._pendingTarget = next;
    for (const value of this._root.querySelectorAll(".target-value, .target-adjust-value")) {
      value.textContent = `${this._format(next)} °C`;
    }
    this._hass.callService("climate", "set_temperature", { entity_id: this._config.entity, temperature: next });
  }

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const climate = this._hass.states[this._config.entity];
    const attributes = climate?.attributes ?? {};
    const demandState = this._hass.states[this._config.demand_entity];
    const title = this._config.name || "Golvvärme";
    const favorite = this._config.favorite_entity && this._hass.states[this._config.favorite_entity]?.state === "on";
    const cardBackground = this._config.card_background || "var(--ha-card-background,var(--card-background-color,#fff))";

    this._root.innerHTML = `
      <style>
        :host { display:block; min-width:0; }
        ha-card {
          box-sizing:border-box; width:100%; min-width:0; height:56px; padding:0 8px;
          color:var(--primary-text-color); background:${cardBackground};
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:18px;
          box-shadow:var(--ha-card-box-shadow,none); font-family:inherit;
          color:var(--ha-tile-info-secondary-color,var(--primary-text-color));
          font-size:var(--ha-tile-info-secondary-font-size,var(--ha-font-size-s,12px));
          font-weight:var(--ha-tile-info-secondary-font-weight,var(--ha-font-weight-normal,400));
          line-height:var(--ha-tile-info-secondary-line-height,var(--ha-line-height-condensed,1.2));
          letter-spacing:var(--ha-tile-info-secondary-letter-spacing,.4px);
        }
        .tile { display:grid; width:100%; height:54px; min-width:0; grid-template-columns:minmax(0,1fr) 44px ${this._config.favorite_entity ? "36px" : ""}; align-items:center; }
        .tile-main { display:flex; width:100%; height:54px; min-width:0; align-items:center; gap:7px; padding:0; border:0; background:transparent; color:inherit; font:inherit; letter-spacing:inherit; text-align:left; cursor:pointer; -webkit-tap-highlight-color:transparent; }
        .info { display:grid; min-width:0; grid-template-rows:20px 16px; align-content:center; row-gap:1px; }
        .heading { display:flex; min-width:0; height:20px; align-items:center; gap:7px; }
        .room-icon { width:20px; height:20px; flex:0 0 20px; color:var(--secondary-text-color); }
        h2 {
          min-width:0; overflow:hidden; margin:0; padding:0; color:var(--ha-tile-info-primary-color,var(--primary-text-color)); text-overflow:ellipsis; white-space:nowrap;
          font-size:var(--ha-tile-info-primary-font-size,var(--ha-font-size-m,14px));
          font-weight:var(--ha-tile-info-primary-font-weight,var(--ha-font-weight-medium,500));
          line-height:var(--ha-tile-info-primary-line-height,var(--ha-line-height-normal,1.5));
          letter-spacing:var(--ha-tile-info-primary-letter-spacing,.1px);
        }
        .history-link { display:flex; width:44px; height:44px; box-sizing:border-box; align-items:center; justify-content:center; border-radius:12px; color:var(--secondary-text-color); text-decoration:none; -webkit-tap-highlight-color:transparent; }
        .favorite { display:flex; width:36px; height:36px; box-sizing:border-box; align-items:center; justify-content:center; border:0; border-radius:12px; color:${favorite ? "#d99a00" : "var(--secondary-text-color,#777)"}; background:transparent; cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent; }
        .favorite ha-icon { --mdc-icon-size:20px; }
        .history-link svg { width:20px; height:20px; }
        .metrics { min-width:0; height:16px; overflow:hidden; color:var(--ha-tile-info-secondary-color,var(--secondary-text-color)); font-variant-numeric:tabular-nums; white-space:nowrap; }
        .tile-main:active { background:var(--secondary-background-color,#f2f2f2); }
        .tile-main:focus-visible,.history-link:focus-visible,.favorite:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
        .history-link:active { background:var(--secondary-background-color,#f2f2f2); }
        .favorite:active { background:var(--secondary-background-color,#f2f2f2); }
        .favorite-dialog { box-sizing:border-box; width:min(400px,calc(100vw - 40px)); max-width:none; padding:0; overflow:hidden; color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff)); border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:24px; box-shadow:0 12px 40px rgba(0,0,0,.24); font-family:inherit; }
        .heating-dialog { box-sizing:border-box; width:min(360px,calc(100vw - 40px)); max-width:none; padding:0; overflow:hidden; color:var(--primary-text-color); background:${cardBackground}; border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:24px; box-shadow:0 12px 40px rgba(0,0,0,.24); font-family:inherit; }
        .heating-dialog::backdrop { background:rgba(0,0,0,.36); backdrop-filter:blur(2px); }
        .heating-content { padding:24px; }
        .heating-title { margin:0 0 18px; color:var(--ha-tile-info-primary-color,var(--primary-text-color)); font-size:var(--ha-tile-info-primary-font-size,var(--ha-font-size-m,14px)); font-weight:var(--ha-tile-info-primary-font-weight,var(--ha-font-weight-medium,500)); line-height:1.4; }
        .heating-reading { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-bottom:18px; }
        .reading { min-width:0; padding:10px 8px; border-radius:14px; background:rgba(255,255,255,.55); }
        .reading-label { display:block; margin-bottom:4px; color:var(--secondary-text-color); font-size:12px; }
        .reading-value { display:block; overflow:hidden; color:var(--primary-text-color); font-size:15px; font-weight:500; text-overflow:ellipsis; white-space:nowrap; }
        .target-adjust { display:grid; grid-template-columns:48px minmax(0,1fr) 48px; align-items:center; gap:10px; }
        .target-adjust button { width:48px; height:48px; border:0; border-radius:14px; color:var(--primary-text-color); background:rgba(255,255,255,.72); font-size:25px; cursor:pointer; touch-action:manipulation; }
        .target-adjust-value { color:var(--primary-text-color); font-size:20px; font-weight:500; text-align:center; font-variant-numeric:tabular-nums; }
        .heating-actions { display:flex; justify-content:flex-end; margin-top:18px; }
        .heating-close { min-width:84px; min-height:44px; padding:0 16px; border:0; border-radius:22px; color:var(--primary-color); background:rgba(255,255,255,.72); font:inherit; cursor:pointer; touch-action:manipulation; }
        .target-adjust button:focus-visible,.heating-close:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        .favorite-dialog::backdrop { background:rgba(0,0,0,.36); backdrop-filter:blur(2px); }
        .dialog-content { padding:24px; }
        .dialog-title { margin:0 0 12px; font-size:22px; font-weight:500; line-height:1.3; }
        .dialog-message { margin:0; color:var(--secondary-text-color); font-size:15px; line-height:1.5; }
        .dialog-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:24px; }
        .dialog-actions button { min-width:76px; min-height:44px; padding:0 16px; border:0; border-radius:22px; font:inherit; font-weight:500; cursor:pointer; touch-action:manipulation; }
        .dialog-cancel { color:var(--primary-color); background:transparent; }
        .dialog-confirm { color:var(--text-primary-color-on-color,#fff); background:var(--primary-color); }
      </style>
      <ha-card>
        <div class="tile">
          <button class="tile-main" type="button" aria-label="${this._escape(title)}. Är ${this._format(attributes.current_temperature)} grader Celsius. Bör ${this._format(attributes.temperature, Number(attributes.temperature) % 1 ? 1 : 0)} grader Celsius. Styrstorhet ${this._format(demandState?.state ?? attributes.command_value, 0)} procent. Öppna värmeinställningar">
            <svg class="room-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="1"/><path d="M8 9v8m4-8v8m4-8v8M7 4v3m5-3v3m5-3v3"/></svg>
            <span class="info">
              <span class="heading"><h2>${this._escape(title)}</h2></span>
              <span class="metrics" aria-hidden="true">${this._format(attributes.current_temperature)}°·${this._format(attributes.temperature, Number(attributes.temperature) % 1 ? 1 : 0)}°·${this._format(demandState?.state ?? attributes.command_value, 0)}%</span>
            </span>
          </button>
          <a class="history-link" href="${this._historyUrl()}" aria-label="Visa historik för Är, Bör och styrstorhet. Välj period i historikvyn" title="Visa historik">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3v18h17"/><path d="m7 15 4-4 4 3 5-7"/></svg>
          </a>
          <dialog class="heating-dialog" aria-labelledby="heating-dialog-title">
            <div class="heating-content">
              <h2 class="heating-title" id="heating-dialog-title">${this._escape(title)}</h2>
              <div class="heating-reading">
                <div class="reading"><span class="reading-label">Är</span><span class="reading-value">${this._format(attributes.current_temperature)} °C</span></div>
                <div class="reading"><span class="reading-label">Bör</span><span class="reading-value target-value">${this._format(attributes.temperature)} °C</span></div>
                <div class="reading"><span class="reading-label">Styrstorhet</span><span class="reading-value">${this._format(demandState?.state ?? attributes.command_value, 0)} %</span></div>
              </div>
              <div class="target-adjust"><button class="target-minus" type="button" aria-label="Sänk börvärdet">−</button><span class="target-adjust-value" aria-live="polite">${this._format(attributes.temperature)} °C</span><button class="target-plus" type="button" aria-label="Höj börvärdet">+</button></div>
              <div class="heating-actions"><button class="heating-close" type="button">Stäng</button></div>
            </div>
          </dialog>
          ${this._config.favorite_entity ? `<button class="favorite" type="button" aria-label="${favorite ? "Ta bort" : "Lägg till"} ${this._escape(title)} ${favorite ? "från" : "som"} favorit" aria-pressed="${favorite}" title="${favorite ? "Ta bort favorit" : "Lägg till favorit"}"><ha-icon icon="${favorite ? "mdi:star" : "mdi:star-outline"}" aria-hidden="true"></ha-icon></button>
          <dialog class="favorite-dialog" aria-labelledby="favorite-dialog-title" aria-describedby="favorite-dialog-message"><div class="dialog-content"><h2 class="dialog-title" id="favorite-dialog-title">${favorite ? "Ta bort favorit?" : "Lägg till favorit?"}</h2><p class="dialog-message" id="favorite-dialog-message">${favorite ? `Vill du ta bort ${this._escape(title)} från Favoriter?` : `Vill du lägga till ${this._escape(title)} i Favoriter?`}</p><div class="dialog-actions"><button class="dialog-cancel" type="button">Avbryt</button><button class="dialog-confirm" type="button">${favorite ? "Ta bort" : "Lägg till"}</button></div></div></dialog>` : ""}
        </div>
      </ha-card>`;

    const heatingDialog = this._root.querySelector("dialog.heating-dialog");
    const finishHeatingDialog = () => {
      this._heatingDialogOpen = false;
      this._pendingTarget = null;
      this._render();
    };
    this._root.querySelector("button.tile-main")?.addEventListener("click", () => this._openHeatingDialog(climate));
    this._root.querySelector("button.target-minus")?.addEventListener("click", () => this._adjustTarget(climate, -1));
    this._root.querySelector("button.target-plus")?.addEventListener("click", () => this._adjustTarget(climate, 1));
    this._root.querySelector("button.heating-close")?.addEventListener("click", () => heatingDialog.close());
    heatingDialog?.addEventListener("close", finishHeatingDialog);
    const favoriteButton = this._root.querySelector("button.favorite");
    const favoriteDialog = this._root.querySelector("dialog.favorite-dialog");
    const finishFavoriteDialog = () => { this._favoriteDialogOpen = false; this._render(); };
    favoriteButton?.addEventListener("click", () => {
      if (typeof favoriteDialog?.showModal === "function") {
        this._favoriteDialogOpen = true;
        favoriteDialog.showModal();
        this._root.querySelector("button.dialog-confirm")?.focus();
      }
    });
    this._root.querySelector("button.dialog-cancel")?.addEventListener("click", () => {
      favoriteDialog.close();
      finishFavoriteDialog();
    });
    favoriteDialog?.addEventListener("cancel", () => { this._favoriteDialogOpen = false; });
    this._root.querySelector("button.dialog-confirm")?.addEventListener("click", () => {
      const currentFavorite = this._hass.states[this._config.favorite_entity]?.state === "on";
      this._hass.callService("input_boolean", currentFavorite ? "turn_off" : "turn_on", { entity_id: this._config.favorite_entity });
      favoriteDialog.close();
      finishFavoriteDialog();
    });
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

/* A compact light tile with an integrated favorite hit target. */
class ComfortClickFavoriteLightCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config.entity !== "string" || !/^light\.[a-z0-9_]+$/.test(config.entity)) {
      throw new Error("Set entity to a Home Assistant light entity.");
    }
    if (typeof config.favorite_entity !== "string" || !/^input_boolean\.[a-z0-9_]+$/.test(config.favorite_entity)) {
      throw new Error("Set favorite_entity to the light's favorite helper.");
    }
    if (typeof config.name !== "string" || !config.name.trim()) {
      throw new Error("Set name to the light's display name.");
    }
    this._config = config;
    this._lastRenderSignature = null;
    this._root ??= this.attachShadow({ mode: "open" });
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    const light = hass.states[this._config?.entity];
    const favorite = hass.states[this._config?.favorite_entity];
    const signature = [light?.state, light?.attributes?.brightness, favorite?.state].join("|");
    if (signature === this._lastRenderSignature) return;
    this._lastRenderSignature = signature;
    this._render();
  }

  getCardSize() {
    return 1;
  }

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const light = this._hass.states[this._config.entity];
    const favorite = this._hass.states[this._config.favorite_entity]?.state === "on";
    const on = light?.state === "on";
    const name = this._escape(this._config.name);
    const state = light?.state === "unavailable" ? "Ej tillgänglig" : on ? "På" : "Av";
    this._root.innerHTML = `
      <style>
        :host { display:block; min-width:0; }
        ha-card {
          box-sizing:border-box; width:100%; min-width:0; min-height:82px; padding:7px 4px 7px 8px;
          display:grid; grid-template-columns:32px minmax(0,1fr) 40px; align-items:center; column-gap:6px;
          color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:18px;
          box-shadow:var(--ha-card-box-shadow,none); font-family:inherit;
        }
        .light-action {
          display:flex; min-width:0; width:100%; min-height:66px; align-items:center; gap:7px; padding:0;
          grid-column:1 / 3; grid-row:1;
          border:0; border-radius:12px; background:transparent; color:inherit; font:inherit; text-align:left;
          cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent;
        }
        .icon-wrap {
          display:flex; width:32px; height:32px; flex:0 0 32px; align-items:center; justify-content:center;
          border-radius:50%; color:${on ? "var(--state-light-active-color,#e4a900)" : "var(--secondary-text-color,#777)"};
          background:${on ? "rgba(234,179,8,.16)" : "var(--secondary-background-color,rgba(0,0,0,.06))"};
        }
        ha-icon { --mdc-icon-size:22px; }
        .text { display:grid; min-width:0; gap:2px; }
        .name {
          display:-webkit-box; overflow:hidden; color:var(--ha-tile-info-primary-color,var(--primary-text-color));
          -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow-wrap:anywhere; hyphens:auto;
          font-size:var(--ha-tile-info-primary-font-size,var(--ha-font-size-m,14px));
          font-weight:var(--ha-tile-info-primary-font-weight,var(--ha-font-weight-medium,500));
          line-height:var(--ha-tile-info-primary-line-height,var(--ha-line-height-normal,1.5));
          letter-spacing:var(--ha-tile-info-primary-letter-spacing,.1px);
        }
        .state {
          overflow:hidden; color:var(--ha-tile-info-secondary-color,var(--secondary-text-color)); text-overflow:ellipsis; white-space:nowrap;
          font-size:var(--ha-tile-info-secondary-font-size,var(--ha-font-size-s,12px));
          font-weight:var(--ha-tile-info-secondary-font-weight,var(--ha-font-weight-normal,400));
          line-height:var(--ha-tile-info-secondary-line-height,var(--ha-line-height-condensed,1.2));
          letter-spacing:var(--ha-tile-info-secondary-letter-spacing,.4px);
        }
        .favorite {
          display:flex; box-sizing:border-box; width:40px; height:44px; align-items:center; justify-content:center;
          grid-column:3; grid-row:1;
          border:0; border-radius:12px; color:${favorite ? "#d99a00" : "var(--secondary-text-color,#777)"};
          background:transparent; cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent;
        }
        .favorite:hover,.favorite:active { background:var(--secondary-background-color,rgba(0,0,0,.06)); }
        .favorite ha-icon { --mdc-icon-size:20px; }
        .light-action:active { background:var(--secondary-background-color,rgba(0,0,0,.06)); }
        .light-action:focus-visible,.favorite:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
        .favorite[aria-pressed="true"] { color:#d99a00; }
        .favorite-dialog {
          box-sizing:border-box; width:min(400px,calc(100vw - 40px)); max-width:none; padding:0;
          overflow:hidden; color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:24px;
          box-shadow:0 12px 40px rgba(0,0,0,.24); font-family:inherit;
        }
        .favorite-dialog::backdrop { background:rgba(0,0,0,.36); backdrop-filter:blur(2px); }
        .dialog-content { padding:24px; }
        .dialog-title { margin:0 0 12px; color:var(--primary-text-color); font-size:22px; font-weight:500; line-height:1.3; }
        .dialog-message { margin:0; color:var(--secondary-text-color); font-size:15px; line-height:1.5; }
        .dialog-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:24px; }
        .dialog-actions button {
          min-width:76px; min-height:44px; padding:0 16px; border:0; border-radius:22px;
          font:inherit; font-weight:500; cursor:pointer; touch-action:manipulation;
        }
        .dialog-cancel { color:var(--primary-color); background:transparent; }
        .dialog-confirm { color:var(--text-primary-color-on-color,#fff); background:var(--primary-color); }
        .dialog-actions button:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        @media (max-width:380px) {
          ha-card { grid-template-columns:30px minmax(0,1fr) 38px; column-gap:5px; padding-left:7px; }
          .icon-wrap { width:30px; height:30px; flex-basis:30px; }
          .favorite { width:38px; }
        }
      </style>
      <ha-card>
        <button class="light-action" type="button" aria-label="${name}, ${state}. Tryck för att växla. Håll in för fler inställningar">
          <span class="icon-wrap"><ha-icon icon="${on ? "mdi:lightbulb" : "mdi:lightbulb-outline"}" aria-hidden="true"></ha-icon></span>
          <span class="text"><span class="name" lang="sv">${name}</span><span class="state">${state}${light?.attributes?.brightness != null ? ` · ${Math.round(Number(light.attributes.brightness) / 255 * 100)} %` : ""}</span></span>
        </button>
        <button class="favorite" type="button" aria-label="${favorite ? "Ta bort" : "Lägg till"} ${name} ${favorite ? "från" : "som"} favorit" aria-pressed="${favorite}" title="${favorite ? "Ta bort favorit" : "Lägg till favorit"}">
          <ha-icon icon="${favorite ? "mdi:star" : "mdi:star-outline"}" aria-hidden="true"></ha-icon>
        </button>
        <dialog class="favorite-dialog" aria-labelledby="favorite-dialog-title" aria-describedby="favorite-dialog-message">
          <div class="dialog-content">
            <h2 class="dialog-title" id="favorite-dialog-title">${favorite ? "Ta bort favorit?" : "Lägg till favorit?"}</h2>
            <p class="dialog-message" id="favorite-dialog-message">${favorite ? `Vill du ta bort ${name} från Favoriter?` : `Vill du lägga till ${name} i Favoriter?`}</p>
            <div class="dialog-actions">
              <button class="dialog-cancel" type="button">Avbryt</button>
              <button class="dialog-confirm" type="button">${favorite ? "Ta bort" : "Lägg till"}</button>
            </div>
          </div>
        </dialog>
      </ha-card>`;

    const lightButton = this._root.querySelector(".light-action");
    const favoriteButton = this._root.querySelector(".favorite");
    const favoriteDialog = this._root.querySelector(".favorite-dialog");
    const cancelFavoriteButton = this._root.querySelector(".dialog-cancel");
    const confirmFavoriteButton = this._root.querySelector(".dialog-confirm");
    let holdTimer;
    let held = false;
    lightButton.addEventListener("pointerdown", () => {
      held = false;
      holdTimer = window.setTimeout(() => {
        held = true;
        this._openMoreInfo();
      }, 500);
    });
    const stopHold = () => window.clearTimeout(holdTimer);
    lightButton.addEventListener("pointerup", stopHold);
    lightButton.addEventListener("pointerleave", stopHold);
    lightButton.addEventListener("pointercancel", stopHold);
    lightButton.addEventListener("contextmenu", (event) => event.preventDefault());
    lightButton.addEventListener("click", (event) => {
      if (held) {
        held = false;
        event.preventDefault();
        return;
      }
      this._hass.callService("light", "toggle", { entity_id: this._config.entity });
    });
    favoriteButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (typeof favoriteDialog.showModal === "function") {
        favoriteDialog.showModal();
        confirmFavoriteButton.focus();
      }
    });
    cancelFavoriteButton.addEventListener("click", () => favoriteDialog.close());
    confirmFavoriteButton.addEventListener("click", () => {
      this._hass.callService("input_boolean", favorite ? "turn_off" : "turn_on", { entity_id: this._config.favorite_entity });
      favoriteDialog.close();
    });
  }

  _openMoreInfo() {
    this.dispatchEvent(new CustomEvent("hass-more-info", {
      detail: { entityId: this._config.entity },
      bubbles: true,
      composed: true
    }));
  }

  _escape(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }
}

if (!customElements.get("comfortclick-favorite-light-card")) {
  customElements.define("comfortclick-favorite-light-card", ComfortClickFavoriteLightCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "comfortclick-favorite-light-card",
    name: "ComfortClick favorite light",
    description: "Compact light tile with an in-card Favorite star.",
  });
}

/* Adds the same confirmed in-card Favorite action to any existing Lovelace card. */
class ComfortClickFavoriteCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config.entity !== "string" || !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(config.entity)) {
      throw new Error("Set entity to the Home Assistant entity shown by this card.");
    }
    if (typeof config.favorite_entity !== "string" || !/^input_boolean\.[a-z0-9_]+$/.test(config.favorite_entity)) {
      throw new Error("Set favorite_entity to this card's input_boolean favorite helper.");
    }
    if (typeof config.name !== "string" || !config.name.trim()) {
      throw new Error("Set name to the card's visible name.");
    }
    if (!config.card || typeof config.card !== "object" || config.card.type === "custom:comfortclick-favorite-card" ||
        (config.card.entity && config.card.entity !== config.entity)) {
      throw new Error("Set card to the existing, non-favorite card configuration for this entity.");
    }
    this._config = config;
    this._cardElement = null;
    this._cardReady = null;
    this._favoriteDialogOpen = false;
    this._root ??= this.attachShadow({ mode: "open" });
    this._renderShell();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._cardElement) this._cardElement.hass = hass;
    this._updateFavoriteButton();
    if (!this._cardReady && this._config) this._createInnerCard();
  }

  getCardSize() { return this._cardElement?.getCardSize?.() ?? 1; }

  async _createInnerCard() {
    this._cardReady = Promise.resolve().then(async () => {
      if (typeof window.loadCardHelpers !== "function") throw new Error("Home Assistant card helpers are not available.");
      const helpers = await window.loadCardHelpers();
      const card = helpers.createCardElement(this._config.card);
      if (!card) throw new Error("Home Assistant could not create the wrapped card.");
      card.hass = this._hass;
      this._cardElement = card;
      this._root.querySelector(".card-content")?.replaceChildren(card);
    }).catch((error) => {
      const message = error?.message || "Okänt fel";
      const fallback = document.createElement("ha-card");
      fallback.textContent = `Kortet kunde inte visas: ${message}`;
      this._root.querySelector(".card-content")?.replaceChildren(fallback);
    });
  }

  _renderShell() {
    if (!this._root || !this._config) return;
    this._root.innerHTML = `
      <style>
        :host { position:relative; display:block; min-width:0; }
        .card-content { min-width:0; }
        .favorite {
          position:absolute; z-index:2; top:4px; right:4px; display:flex; width:40px; height:40px;
          align-items:center; justify-content:center; border:0; border-radius:14px;
          color:var(--secondary-text-color,#777); background:var(--ha-card-background,var(--card-background-color,#fff));
          box-shadow:0 1px 5px rgba(0,0,0,.12); cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent;
        }
        .favorite[aria-pressed="true"] { color:#d99a00; }
        .favorite ha-icon { --mdc-icon-size:20px; }
        .favorite:active { background:var(--secondary-background-color,rgba(0,0,0,.08)); }
        .favorite:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        .favorite-dialog {
          box-sizing:border-box; width:min(400px,calc(100vw - 40px)); max-width:none; padding:0; overflow:hidden;
          color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff));
          border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:24px;
          box-shadow:0 12px 40px rgba(0,0,0,.24); font-family:inherit;
        }
        .favorite-dialog::backdrop { background:rgba(0,0,0,.36); backdrop-filter:blur(2px); }
        .dialog-content { padding:24px; }
        .dialog-title { margin:0 0 12px; font-size:22px; font-weight:500; line-height:1.3; }
        .dialog-message { margin:0; color:var(--secondary-text-color); font-size:15px; line-height:1.5; }
        .dialog-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:24px; }
        .dialog-actions button { min-width:76px; min-height:44px; padding:0 16px; border:0; border-radius:22px; font:inherit; font-weight:500; cursor:pointer; touch-action:manipulation; }
        .dialog-cancel { color:var(--primary-color); background:transparent; }
        .dialog-confirm { color:var(--text-primary-color-on-color,#fff); background:var(--primary-color); }
      </style>
      <div class="card-content"></div>
      <button class="favorite" type="button" aria-label="" aria-pressed="false" title="Lägg till favorit"><ha-icon icon="mdi:star-outline" aria-hidden="true"></ha-icon></button>
      <dialog class="favorite-dialog" aria-labelledby="favorite-dialog-title" aria-describedby="favorite-dialog-message">
        <div class="dialog-content">
          <h2 class="dialog-title" id="favorite-dialog-title"></h2>
          <p class="dialog-message" id="favorite-dialog-message"></p>
          <div class="dialog-actions">
            <button class="dialog-cancel" type="button">Avbryt</button>
            <button class="dialog-confirm" type="button"></button>
          </div>
        </div>
      </dialog>`;
    this._root.querySelector("button.favorite")?.addEventListener("click", () => this._openFavoriteDialog());
    this._root.querySelector("button.dialog-cancel")?.addEventListener("click", () => this._closeFavoriteDialog());
    this._root.querySelector("button.dialog-confirm")?.addEventListener("click", () => this._confirmFavoriteChange());
    this._root.querySelector("dialog.favorite-dialog")?.addEventListener("cancel", () => { this._favoriteDialogOpen = false; });
    this._updateFavoriteButton();
  }

  _updateFavoriteButton() {
    const button = this._root?.querySelector("button.favorite");
    if (!button || !this._config) return;
    const selected = this._hass?.states[this._config.favorite_entity]?.state === "on";
    button.setAttribute("aria-pressed", String(selected));
    button.setAttribute("aria-label", `${selected ? "Ta bort" : "Lägg till"} ${this._config.name} ${selected ? "från" : "som"} favorit`);
    button.title = selected ? "Ta bort favorit" : "Lägg till favorit";
    button.querySelector("ha-icon")?.setAttribute("icon", selected ? "mdi:star" : "mdi:star-outline");
  }

  _openFavoriteDialog() {
    const selected = this._hass?.states[this._config.favorite_entity]?.state === "on";
    this._pendingFavoriteState = !selected;
    const dialog = this._root.querySelector("dialog.favorite-dialog");
    this._root.querySelector(".dialog-title").textContent = selected ? "Ta bort favorit?" : "Lägg till favorit?";
    this._root.querySelector(".dialog-message").textContent = selected
      ? `Vill du ta bort ${this._config.name} från Favoriter?`
      : `Vill du lägga till ${this._config.name} i Favoriter?`;
    this._root.querySelector(".dialog-confirm").textContent = selected ? "Ta bort" : "Lägg till";
    if (typeof dialog?.showModal === "function") {
      this._favoriteDialogOpen = true;
      dialog.showModal();
      this._root.querySelector(".dialog-confirm")?.focus();
    }
  }

  _closeFavoriteDialog() {
    this._root.querySelector("dialog.favorite-dialog")?.close();
    this._favoriteDialogOpen = false;
  }

  _confirmFavoriteChange() {
    const service = this._pendingFavoriteState ? "turn_on" : "turn_off";
    this._hass.callService("input_boolean", service, { entity_id: this._config.favorite_entity });
    this._closeFavoriteDialog();
  }
}

if (!customElements.get("comfortclick-favorite-card")) {
  customElements.define("comfortclick-favorite-card", ComfortClickFavoriteCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "comfortclick-favorite-card",
    name: "ComfortClick favorite card",
    description: "Adds a confirmed in-card Favorite star to any existing Lovelace card.",
  });
}
