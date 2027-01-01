/*
 * ComfortClick dashboard cards
 * Version: 1.21.1
 * No external frontend dependencies.
 */
function favoriteEntityForUser(config, hass) {
  if (config?.favorite_entities && typeof config.favorite_entities === "object" && !Array.isArray(config.favorite_entities)) {
    const userId = hass?.user?.id;
    return typeof userId === "string" ? config.favorite_entities[userId] : undefined;
  }
  return config?.favorite_entity;
}

function validateFavoriteEntities(config, required = false) {
  const validHelper = (entity) => typeof entity === "string" && /^input_boolean\.[a-z0-9_]+$/.test(entity);
  if (config.favorite_entity !== undefined && !validHelper(config.favorite_entity)) return false;
  if (config.favorite_entities !== undefined && (!config.favorite_entities || typeof config.favorite_entities !== "object" || Array.isArray(config.favorite_entities) ||
      !Object.values(config.favorite_entities).every(validHelper))) return false;
  return !required || validHelper(config.favorite_entity) || Object.keys(config.favorite_entities ?? {}).length > 0;
}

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
    if (!validateFavoriteEntities(config)) {
      throw new Error("Set favorite_entity or favorite_entities to valid input_boolean favorite helpers.");
    }
    if (config.card_background !== undefined && (typeof config.card_background !== "string" || !/^rgba?\([\d\s.,%]+\)$/.test(config.card_background))) {
      throw new Error("Set card_background to a plain rgb() or rgba() color.");
    }
    this._clearTargetCommand();
    this._targetCommandSequence = (this._targetCommandSequence ?? 0) + 1;
    this._config = config;
    this._favoriteDialogOpen = false;
    this._heatingDialogOpen = false;
    this._draftTarget = null;
    this._feedback = null;
    this._targetNotice = null;
    this._root ??= this.attachShadow({ mode: "open" });
    this._consumeTargetFeedback();
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._consumeTargetFeedback();
    if (this._heatingDialogOpen) {
      this._refreshTargetControls();
      return;
    }
    if (this._favoriteDialogOpen) return;
    this._render();
  }

  disconnectedCallback() {
    this._clearTargetCommand();
    this._targetCommandSequence = (this._targetCommandSequence ?? 0) + 1;
    this._draftTarget = null;
    this._heatingDialogOpen = false;
    this._favoriteDialogOpen = false;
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

  // The explicitly configured passive target is the source of reported truth.
  _effectiveTarget(reportedTarget) {
    if (reportedTarget === null || reportedTarget === undefined ||
        (typeof reportedTarget !== "number" && typeof reportedTarget !== "string") ||
        String(reportedTarget).trim() === "") return NaN;
    const value = Number(reportedTarget);
    return Number.isFinite(value) ? value : NaN;
  }

  _readTargetFeedback() {
    const source = this._hass?.states?.[this._config?.target_entity];
    const stamps = [source?.last_reported, source?.last_updated, source?.last_changed]
      .map(value => typeof value === "string" ? Date.parse(value) : NaN)
      .filter(Number.isFinite);
    const attributes = source?.attributes ?? {};
    const unverified = attributes.assumed_state === true || attributes.restored === true ||
      (attributes.unit_of_measurement != null && attributes.unit_of_measurement !== "°C");
    return { value: unverified ? NaN : this._effectiveTarget(source?.state), stamp: stamps.length ? Math.max(...stamps) : null };
  }

  _consumeTargetFeedback() {
    if (!this._config || !this._hass) return;
    // Enforce deadline even on an older snapshot, if a background timer was delayed.
    if (this._targetCommand && Date.now() >= this._targetCommand.deadline) {
      this._expireTargetCommand(this._targetCommand.sequence);
    }
    const next = this._readTargetFeedback();
    const previous = this._feedback;
    // Ignore a demonstrably older numeric snapshot, but never conceal an
    // unavailable/disappeared source. An unknown timestamp cannot acknowledge.
    if (Number.isFinite(next.value) && previous?.stamp != null && next.stamp != null &&
        (next.stamp < previous.stamp ||
         (next.stamp === previous.stamp && Number.isFinite(previous.value) && next.value !== previous.value))) return;
    this._feedback = next;
    const pending = this._targetCommand;
    if (pending && pending.baselineStamp != null && next.stamp != null &&
        next.stamp > pending.baselineStamp && next.value === pending.target) {
      this._clearTargetCommand();
      this._targetNotice = null;
    } else if (!pending && this._targetNotice?.kind === "timeout" &&
        this._targetNotice.baselineStamp != null && next.stamp != null &&
        next.stamp > this._targetNotice.baselineStamp && next.value === this._targetNotice.target) {
      this._targetNotice = { kind: "late", target: next.value };
    }
  }

  _clearTargetCommand() {
    if (this._targetTimer != null) clearTimeout(this._targetTimer);
    this._targetTimer = null;
    this._targetCommand = null;
  }

  _expireTargetCommand(sequence) {
    const command = this._targetCommand;
    if (command?.sequence !== sequence) return;
    this._clearTargetCommand();
    this._targetNotice = { kind: "timeout", target: command.target, baselineStamp: command.baselineStamp };
  }

  _targetLimits() {
    const climate = this._hass?.states?.[this._config?.entity];
    const a = climate?.attributes ?? {};
    const min = this._effectiveTarget(a.min_temp);
    const max = this._effectiveTarget(a.max_temp);
    const step = this._effectiveTarget(a.target_temp_step);
    return {
      min: Number.isFinite(min) ? min : 5,
      max: Number.isFinite(max) ? max : 35,
      step: step > 0 ? step : 0.5,
      available: !!climate && !["unknown", "unavailable"].includes(climate.state)
    };
  }

  _canSetTarget() {
    const { min, max, available } = this._targetLimits();
    const reported = this._feedback?.value;
    return available && max > min && Number.isFinite(reported) && reported >= min && reported <= max;
  }

  _targetStatusText() {
    const reported = this._feedback?.value;
    if (this._targetCommand) return `Begärt ${this._format(this._targetCommand.target)} °C – väntar på återkoppling${Number.isFinite(reported) ? "" : " (rapport saknas)"}.`;
    if (this._targetNotice?.kind === "failed") return "Begäran misslyckades. Ingen automatisk omsändning.";
    if (this._targetNotice?.kind === "timeout") return `Ingen bekräftande återkoppling på ${this._format(this._targetNotice.target)} °C. Ingen automatisk omsändning.`;
    if (this._targetNotice?.kind === "late") return "Matchande värde rapporterades senare.";
    if (!Number.isFinite(reported)) return "Börvärdesåterkoppling saknas.";
    if (!this._canSetTarget()) return "Börvärdet kan inte ändras just nu.";
    return "";
  }

  _refreshTargetControls() {
    if (!this._root || !this._config || !this._hass) return;
    const reported = this._feedback?.value;
    const desired = this._draftTarget ?? this._targetCommand?.target ?? reported;
    const output = this._root.querySelector("output.target-value");
    const confirmed = this._root.querySelector(".target-reported");
    const status = this._root.querySelector(".target-status");
    const range = this._root.querySelector("input.target-range");
    const { min, max, step } = this._targetLimits();
    if (confirmed) confirmed.textContent = `${this._format(reported)} °C`;
    if (output) output.textContent = `${this._format(desired)} °C`;
    const statusText = this._targetStatusText();
    if (status && status.textContent !== statusText) status.textContent = statusText;
    if (!range) return;
    range.disabled = !this._canSetTarget();
    if (this._draftTarget !== null) return; // Do not move an actively edited slider.
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    range.value = String(Number.isFinite(desired) ? desired : min);
    range.setAttribute("aria-valuetext", Number.isFinite(desired) ? `${this._format(desired)} grader Celsius` : "Återkoppling saknas");
    const pct = Number.isFinite(desired) && max > min ? Math.min(100, Math.max(0, 100*(desired-min)/(max-min))) : 0;
    range.style.background = `linear-gradient(to right, #a5a9ac 0%, #a5a9ac ${pct}%, #dce5ec ${pct}%, #dce5ec 100%)`;
  }

  _showTargetUpdate() {
    if (this._heatingDialogOpen) this._refreshTargetControls();
    else if (!this._favoriteDialogOpen) this._render();
  }

  _openHeatingDialog() {
    const dialog = this._root.querySelector("dialog.heating-dialog");
    if (!dialog || typeof dialog.showModal !== "function") return;
    this._draftTarget = null;
    this._heatingDialogOpen = true;
    this._refreshTargetControls();
    dialog.showModal();
    this._root.querySelector("input.target-range")?.focus();
  }

  _updateTargetPreview(value) {
    const target = this._effectiveTarget(value);
    if (!Number.isFinite(target) || !this._canSetTarget()) return;
    this._draftTarget = target;
    const output = this._root.querySelector("output.target-value");
    if (output) output.textContent = `${this._format(target)} °C`;
  }

  _commitTarget(climate, value) {
    const target = this._effectiveTarget(value);
    this._draftTarget = null;
    const { min, max, step } = this._targetLimits();
    const steps = (target - min) / step;
    if (!this._canSetTarget() || !Number.isFinite(target) || target < min || target > max ||
        Math.abs(steps - Math.round(steps)) > 1e-7) {
      this._showTargetUpdate();
      return;
    }
    // Latest distinct user intent wins for deduplication, not for confirmed display.
    const comparison = this._targetCommand?.target ?? this._feedback?.value;
    if (target === comparison) { this._showTargetUpdate(); return; }
    this._clearTargetCommand();
    this._targetNotice = null;
    const sequence = ++this._targetCommandSequence;
    const command = { target, baselineStamp: this._feedback?.stamp ?? null, sequence, deadline: Date.now() + 15000 };
    this._targetCommand = command;
    this._targetTimer = setTimeout(() => {
      if (this._targetCommand?.sequence !== sequence) return;
      this._expireTargetCommand(sequence);
      this._showTargetUpdate();
    }, 15000);
    const fail = (error) => {
      if (this._targetCommand?.sequence !== sequence) return;
      this._clearTargetCommand();
      this._targetNotice = { kind: "failed", target };
      this._showTargetUpdate();
      console.warn("ComfortClick floor-heating target update failed", error);
    };
    try {
      const request = this._hass.callService("climate", "set_temperature", {
        entity_id: this._config.entity, temperature: target
      });
      // Service resolution is not thermostat feedback.
      request?.catch?.(fail);
    } catch (error) { fail(error); }
    this._showTargetUpdate();
  }

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const climate = this._hass.states[this._config.entity];
    const attributes = climate?.attributes ?? {};
    const demandState = this._hass.states[this._config.demand_entity];
    const title = this._config.name || "Golvvärme";
    const favoriteEntity = favoriteEntityForUser(this._config, this._hass);
    const favorite = favoriteEntity && this._hass.states[favoriteEntity]?.state === "on";
    const cardBackground = this._config.card_background || "var(--ha-card-background,var(--card-background-color,#fff))";
    const reportedTarget = this._feedback?.value;
    const target = this._targetCommand?.target ?? reportedTarget;
    const { step: targetStep, min: minTarget, max: maxTarget } = this._targetLimits();
    const targetPercent = Number.isFinite(target) && maxTarget > minTarget
      ? Math.min(100, Math.max(0, ((target - minTarget) / (maxTarget - minTarget)) * 100))
      : 50;
    const demand = this._format(demandState?.state ?? attributes.command_value, 0);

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
        .tile { display:grid; width:100%; height:54px; min-width:0; grid-template-columns:minmax(0,1fr) 44px ${favoriteEntity ? "36px" : ""}; align-items:center; }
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
        .heating-dialog { position:fixed; inset:auto 0 0; box-sizing:border-box; width:100%; max-width:none; max-height:min(78dvh,620px); margin:0; padding:0; overflow:auto; color:var(--primary-text-color); background:var(--ha-card-background,var(--card-background-color,#fff)); border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-bottom:0; border-radius:28px 28px 0 0; box-shadow:0 12px 40px rgba(0,0,0,.24); font-family:inherit; }
        .heating-dialog::backdrop { background:rgba(0,0,0,.36); backdrop-filter:blur(2px); }
        .heating-content { padding:10px 14px calc(22px + env(safe-area-inset-bottom)); }
        .sheet-handle { width:38px; height:4px; margin:0 auto 13px; border-radius:4px; background:var(--disabled-text-color,#c7c7c7); }
        .heating-header { display:grid; grid-template-columns:40px minmax(0,1fr) 40px; align-items:center; gap:8px; margin:0 2px 18px; }
        .heating-header h2 { min-width:0; overflow:hidden; margin:0; color:var(--primary-text-color); font-size:var(--ha-font-size-xl,20px); font-weight:var(--ha-font-weight-medium,500); line-height:1.3; text-overflow:ellipsis; white-space:nowrap; }
        .sheet-close { width:40px; height:40px; border:0; border-radius:50%; color:var(--primary-text-color); background:transparent; font-size:28px; line-height:1; cursor:pointer; touch-action:manipulation; }
        .heating-panel { box-sizing:border-box; padding:18px; color:var(--primary-text-color); background:${cardBackground}; border:1px solid rgba(255,255,255,.92); border-radius:20px; box-shadow:0 6px 20px rgba(32,90,138,.13); }
        .actual-reading { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:0 2px 16px; border-bottom:1px solid var(--divider-color,#d7e2eb); }
        .actual-label { display:block; color:var(--secondary-text-color); font-size:var(--ha-font-size-s,12px); font-weight:var(--ha-font-weight-medium,500); letter-spacing:.02em; }
        .actual-value { display:block; margin-top:3px; color:var(--primary-text-color); font-size:30px; font-weight:var(--ha-font-weight-medium,500); line-height:1.12; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
        .actual-icon { width:24px; height:24px; color:var(--secondary-text-color); }
        .target-heading { display:flex; align-items:baseline; justify-content:space-between; gap:12px; padding:14px 2px 10px; }
        .target-label { color:var(--secondary-text-color); font-size:var(--ha-font-size-s,12px); font-weight:var(--ha-font-weight-medium,500); letter-spacing:.02em; }
        .target-value { color:var(--secondary-text-color); font-size:var(--ha-font-size-m,14px); font-weight:var(--ha-font-weight-medium,500); font-variant-numeric:tabular-nums; white-space:nowrap; }
        .target-range { display:block; width:100%; height:48px; margin:0; padding:0; appearance:none; border:0; border-radius:16px; outline:none; background:linear-gradient(to right, #7d8a92 0%, #7d8a92 ${targetPercent}%, #dce5ec ${targetPercent}%, #dce5ec 100%); cursor:pointer; touch-action:pan-y; }
        .target-range::-webkit-slider-thumb { width:26px; height:38px; appearance:none; border:2px solid rgba(255,255,255,.95); border-radius:14px; background:#fff; box-shadow:0 1px 5px rgba(0,0,0,.16); }
        .target-range::-moz-range-thumb { width:22px; height:34px; border:2px solid rgba(255,255,255,.95); border-radius:14px; background:#fff; box-shadow:0 1px 5px rgba(0,0,0,.16); }
        .target-range:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        .target-range:disabled { opacity:.5; cursor:not-allowed; }
        .target-status { min-height:1.2em; margin:8px 2px 0; color:var(--secondary-text-color); font-size:var(--ha-font-size-s,12px); overflow-wrap:anywhere; }
        .heating-readings { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:14px; padding:12px 2px 0; border-top:1px solid var(--divider-color,#d7e2eb); }
        .reading-label { color:var(--secondary-text-color); font-size:var(--ha-font-size-s,12px); font-weight:var(--ha-font-weight-medium,500); }
        .reading-value { color:var(--primary-text-color); font-size:var(--ha-font-size-m,14px); font-weight:var(--ha-font-weight-medium,500); font-variant-numeric:tabular-nums; white-space:nowrap; }
        .heating-close:focus-visible,.sheet-close:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        @media (min-width:600px) { .heating-dialog { inset:50% auto auto 50%; width:min(480px,calc(100vw - 40px)); max-height:calc(100dvh - 40px); margin:0; border:1px solid var(--ha-card-border-color,var(--divider-color,#dedede)); border-radius:24px; transform:translate(-50%,-50%); } .heating-content { padding:14px 18px 22px; } }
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
          <button class="tile-main" type="button" aria-label="${this._escape(title)}. Är ${this._format(attributes.current_temperature)} grader Celsius. Rapporterat börvärde ${this._format(reportedTarget, Number(reportedTarget) % 1 ? 1 : 0)} grader Celsius. ${this._escape(this._targetStatusText())} Styrstorhet ${this._format(demandState?.state ?? attributes.command_value, 0)} procent. Öppna värmeinställningar">
            <svg class="room-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="1"/><path d="M8 9v8m4-8v8m4-8v8M7 4v3m5-3v3m5-3v3"/></svg>
            <span class="info">
              <span class="heading"><h2>${this._escape(title)}</h2></span>
              <span class="metrics" aria-hidden="true">${this._format(attributes.current_temperature)}°·${this._format(reportedTarget, Number(reportedTarget) % 1 ? 1 : 0)}°${this._targetCommand ? "…" : this._targetNotice?.kind === "timeout" || this._targetNotice?.kind === "failed" ? "!" : ""}·${this._format(demandState?.state ?? attributes.command_value, 0)}%</span>
            </span>
          </button>
          <a class="history-link" href="${this._historyUrl()}" aria-label="Visa historik för Är, Bör och styrstorhet. Välj period i historikvyn" title="Visa historik">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3v18h17"/><path d="m7 15 4-4 4 3 5-7"/></svg>
          </a>
          <dialog class="heating-dialog" aria-labelledby="heating-dialog-title">
            <div class="heating-content">
              <div class="sheet-handle" aria-hidden="true"></div>
              <div class="heating-header"><button class="sheet-close" type="button" aria-label="Stäng">×</button><h2 id="heating-dialog-title">${this._escape(title)}</h2><span></span></div>
              <div class="heating-panel">
                <div class="actual-reading">
                  <div><span class="actual-label">ÄR · AKTUELL RUMSTEMPERATUR</span><strong class="actual-value">${this._format(attributes.current_temperature)} °C</strong></div>
                  <svg class="actual-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="12" rx="1"/><path d="M8 9v8m4-8v8m4-8v8M7 4v3m5-3v3m5-3v3"/></svg>
                </div>
                <div class="target-heading"><span class="target-label">RAPPORTERAT BÖRVÄRDE</span><strong class="target-reported">${this._format(reportedTarget)} °C</strong></div>
                <div class="target-heading"><span class="target-label">ÖNSKAT BÖRVÄRDE</span><output class="target-value" for="floor-target">${this._format(target)} °C</output></div>
                <input class="target-range" id="floor-target" type="range" min="${minTarget}" max="${maxTarget}" step="${targetStep}" value="${Number.isFinite(target) ? target : minTarget}" ${this._canSetTarget() ? "" : "disabled"} aria-label="Önskat börvärde" aria-valuetext="${Number.isFinite(target) ? this._format(target) + ' grader Celsius' : 'Återkoppling saknas'}">
                <p class="target-status" role="status" aria-live="polite">${this._escape(this._targetStatusText())}</p>
                <div class="heating-readings"><span class="reading-label">Styrstorhet</span><strong class="reading-value">${demand} %</strong></div>
              </div>
            </div>
          </dialog>
          ${favoriteEntity ? `<button class="favorite" type="button" aria-label="${favorite ? "Ta bort" : "Lägg till"} ${this._escape(title)} ${favorite ? "från" : "som"} favorit" aria-pressed="${favorite}" title="${favorite ? "Ta bort favorit" : "Lägg till favorit"}"><ha-icon icon="${favorite ? "mdi:star" : "mdi:star-outline"}" aria-hidden="true"></ha-icon></button>
          <dialog class="favorite-dialog" aria-labelledby="favorite-dialog-title" aria-describedby="favorite-dialog-message"><div class="dialog-content"><h2 class="dialog-title" id="favorite-dialog-title">${favorite ? "Ta bort favorit?" : "Lägg till favorit?"}</h2><p class="dialog-message" id="favorite-dialog-message">${favorite ? `Vill du ta bort ${this._escape(title)} från Favoriter?` : `Vill du lägga till ${this._escape(title)} i Favoriter?`}</p><div class="dialog-actions"><button class="dialog-cancel" type="button">Avbryt</button><button class="dialog-confirm" type="button">${favorite ? "Ta bort" : "Lägg till"}</button></div></div></dialog>` : ""}
        </div>
      </ha-card>`;

    const heatingDialog = this._root.querySelector("dialog.heating-dialog");
    const finishHeatingDialog = () => {
      this._heatingDialogOpen = false;
      this._draftTarget = null;
      this._render();
    };
    this._root.querySelector("button.tile-main")?.addEventListener("click", () => this._openHeatingDialog());
    const targetRange = this._root.querySelector("input.target-range");
    targetRange?.addEventListener("input", (event) => {
      this._updateTargetPreview(event.currentTarget.value);
      event.currentTarget.setAttribute("aria-valuetext", `${this._format(event.currentTarget.value)} grader Celsius`);
      const current = Number(event.currentTarget.value);
      const percent = maxTarget > minTarget ? ((current - minTarget) / (maxTarget - minTarget)) * 100 : 50;
      event.currentTarget.style.background = `linear-gradient(to right, #a5a9ac 0%, #a5a9ac ${percent}%, #dce5ec ${percent}%, #dce5ec 100%)`;
    });
    targetRange?.addEventListener("change", (event) => this._commitTarget(climate, event.currentTarget.value));
    this._root.querySelector("button.sheet-close")?.addEventListener("click", () => heatingDialog.close());
    heatingDialog?.addEventListener("click", (event) => {
      if (event.target === heatingDialog) heatingDialog.close();
    });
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
      const currentFavoriteEntity = favoriteEntityForUser(this._config, this._hass);
      if (!currentFavoriteEntity) return;
      const currentFavorite = this._hass.states[currentFavoriteEntity]?.state === "on";
      this._hass.callService("input_boolean", currentFavorite ? "turn_off" : "turn_on", { entity_id: currentFavoriteEntity });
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

/* A consistent LVP detail card with actual temperature first and an unmarked target slider. */
class ComfortClickLvpControlCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config.entity !== "string" || !/^climate\.[a-z0-9_]+$/.test(config.entity)) {
      throw new Error("Set entity to a Home Assistant climate entity.");
    }
    if (config.power_entity !== undefined && (typeof config.power_entity !== "string" || !/^switch\.[a-z0-9_]+$/.test(config.power_entity))) {
      throw new Error("Set power_entity to the LVP supply switch.");
    }
    this._config = config;
    this._editingTarget = false;
    this._root ??= this.attachShadow({ mode: "open" });
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._editingTarget) this._render();
  }

  getCardSize() { return 5; }

  _format(value, digits = 1) {
    const number = Number(value);
    return Number.isFinite(number)
      ? new Intl.NumberFormat("sv-SE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
      : "—";
  }

  _optionLabel(value, group) {
    const labels = {
      hvac: { off: "Av", heat: "Värme", cool: "Kyla", auto: "Auto", dry: "Avfuktning", fan_only: "Fläkt" },
      fan: { auto: "Auto", "0%": "Auto" },
      swing: { off: "Av", on: "På", vertical: "Vertikal", horizontal: "Horisontell", both: "Båda" }
    };
    return labels[group]?.[String(value).toLowerCase()] ?? String(value);
  }

  _render() {
    if (!this._root || !this._config || !this._hass) return;
    const climate = this._hass.states[this._config.entity];
    const attributes = climate?.attributes ?? {};
    const target = Number(attributes.temperature);
    const step = Number(attributes.target_temp_step) > 0 ? Number(attributes.target_temp_step) : 1;
    const min = Number.isFinite(Number(attributes.min_temp)) ? Number(attributes.min_temp) : 16;
    const max = Number.isFinite(Number(attributes.max_temp)) ? Number(attributes.max_temp) : 30;
    const percent = Number.isFinite(target) && max > min ? Math.min(100, Math.max(0, ((target - min) / (max - min)) * 100)) : 50;
    const options = (values, selected, group, service, key) => {
      if (!Array.isArray(values) || values.length < 2) return "";
      return `<label class="choice-row"><span class="choice-label">${group === "hvac" ? "Driftläge" : group === "fan" ? "Fläkthastighet" : "Swing"}</span><select data-service="${service}" data-key="${key}" aria-label="${group === "hvac" ? "Driftläge" : group === "fan" ? "Fläkthastighet" : "Swing"}">${values.map((value) => `<option value="${this._escape(value)}" ${String(value) === String(selected) ? "selected" : ""}>${this._escape(this._optionLabel(value, group))}</option>`).join("")}</select></label>`;
    };
    const power = this._config.power_entity ? this._hass.states[this._config.power_entity] : null;
    const powerOn = power?.state === "on";
    const cardBackground = this._config.card_background || "rgba(235, 246, 255, 0.88)";
    this._root.innerHTML = `
      <style>
        :host { display:block; min-width:0; }
        ha-card { box-sizing:border-box; width:100%; min-width:0; padding:18px; color:var(--primary-text-color); background:${cardBackground}; border:1px solid rgba(255,255,255,.92); border-radius:20px; box-shadow:0 6px 20px rgba(32,90,138,.13); font-family:inherit; }
        .actual { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:0 2px 16px; border-bottom:1px solid var(--divider-color,#d7e2eb); }
        .label { display:block; color:var(--secondary-text-color); font-size:var(--ha-font-size-s,12px); font-weight:var(--ha-font-weight-medium,500); letter-spacing:.02em; }
        .actual-value { display:block; margin-top:3px; color:var(--primary-text-color); font-size:30px; font-weight:var(--ha-font-weight-medium,500); line-height:1.12; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
        .icon { width:24px; height:24px; color:var(--secondary-text-color); }
        .target { padding:14px 2px 15px; border-bottom:1px solid var(--divider-color,#d7e2eb); }
        .target-head { display:flex; justify-content:space-between; align-items:baseline; gap:12px; margin-bottom:10px; }
        output { color:var(--secondary-text-color); font-size:var(--ha-font-size-m,14px); font-weight:var(--ha-font-weight-medium,500); font-variant-numeric:tabular-nums; }
        input[type=range] { display:block; width:100%; height:48px; margin:0; padding:0; appearance:none; border:0; border-radius:16px; outline:none; background:linear-gradient(to right,#7d8a92 0%,#7d8a92 ${percent}%,#dce5ec ${percent}%,#dce5ec 100%); cursor:pointer; touch-action:pan-y; }
        input[type=range]::-webkit-slider-thumb { width:26px; height:38px; appearance:none; border:2px solid rgba(255,255,255,.95); border-radius:14px; background:#fff; box-shadow:0 1px 5px rgba(0,0,0,.16); }
        input[type=range]::-moz-range-thumb { width:22px; height:34px; border:2px solid rgba(255,255,255,.95); border-radius:14px; background:#fff; box-shadow:0 1px 5px rgba(0,0,0,.16); }
        input[type=range]:focus-visible,select:focus-visible,button:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
        .choices { display:grid; gap:8px; padding-top:14px; }
        .choice-row { display:flex; min-height:46px; justify-content:space-between; align-items:center; gap:12px; padding:8px 12px; border-radius:13px; background:rgba(255,255,255,.58); }
        .choice-label { color:var(--secondary-text-color); font-size:var(--ha-font-size-m,14px); }
        select { max-width:62%; min-height:34px; padding:2px 26px 2px 8px; border:0; border-radius:8px; color:var(--primary-text-color); background:transparent; font:inherit; font-weight:var(--ha-font-weight-medium,500); text-align:right; }
        .power { display:flex; min-height:48px; justify-content:space-between; align-items:center; gap:12px; margin-top:10px; padding:5px 8px 5px 14px; border-radius:14px; background:rgba(255,255,255,.58); }
        .power-name { font-size:var(--ha-font-size-m,14px); font-weight:var(--ha-font-weight-medium,500); }
        .power-button { display:inline-flex; min-width:78px; min-height:38px; justify-content:center; align-items:center; gap:8px; padding:0 12px; border:0; border-radius:12px; color:${powerOn ? "#17684d" : "var(--secondary-text-color)"}; background:${powerOn ? "#d8f1e7" : "var(--secondary-background-color,#e4e9ed)"}; font:inherit; font-weight:var(--ha-font-weight-medium,500); touch-action:manipulation; }
        .power-dot { width:9px; height:9px; border-radius:50%; background:${powerOn ? "#1c9a6b" : "#8d969d"}; }
      </style>
      <ha-card>
        <div class="actual"><div><span class="label">ÄR · AKTUELL RUMSTEMPERATUR</span><strong class="actual-value">${this._format(attributes.current_temperature)} °C</strong></div><ha-icon class="icon" icon="mdi:heat-pump" aria-hidden="true"></ha-icon></div>
        <div class="target"><div class="target-head"><span class="label">BÖRVÄRDE</span><output for="lvp-target">${this._format(target, Number.isInteger(target) ? 0 : 1)} °C</output></div><input id="lvp-target" type="range" min="${min}" max="${max}" step="${step}" value="${Number.isFinite(target) ? target : min}" aria-label="Börvärde" aria-valuetext="${this._format(target)} grader Celsius"></div>
        <div class="choices">
          ${options(attributes.hvac_modes, climate?.state, "hvac", "set_hvac_mode", "hvac_mode")}
          ${options(attributes.fan_modes, attributes.fan_mode, "fan", "set_fan_mode", "fan_mode")}
          ${options(attributes.swing_modes, attributes.swing_mode, "swing", "set_swing_mode", "swing_mode")}
        </div>
        ${this._config.power_entity ? `<div class="power"><span class="power-name">Matning</span><button class="power-button" type="button" aria-label="Matning ${powerOn ? "på" : "av"}; tryck för att växla"><span class="power-dot" aria-hidden="true"></span>${powerOn ? "På" : "Av"}</button></div>` : ""}
      </ha-card>`;

    const range = this._root.querySelector("#lvp-target");
    range?.addEventListener("input", (event) => {
      this._editingTarget = true;
      this._root.querySelector("output").textContent = `${this._format(event.currentTarget.value, step < 1 ? 1 : 0)} °C`;
      const current = Number(event.currentTarget.value);
      const fill = max > min ? ((current - min) / (max - min)) * 100 : 50;
      event.currentTarget.style.background = `linear-gradient(to right,#7d8a92 0%,#7d8a92 ${fill}%,#dce5ec ${fill}%,#dce5ec 100%)`;
      event.currentTarget.setAttribute("aria-valuetext", `${this._format(current, step < 1 ? 1 : 0)} grader Celsius`);
    });
    range?.addEventListener("change", (event) => {
      const value = Number(event.currentTarget.value);
      const saved = Number(attributes.temperature);
      if (Number.isFinite(value) && value !== saved) {
        this._hass.callService("climate", "set_temperature", { entity_id: this._config.entity, temperature: value });
      }
      this._editingTarget = false;
      this._render();
    });
    this._root.querySelectorAll("select[data-service]").forEach((select) => {
      select.addEventListener("change", (event) => {
        const control = event.currentTarget;
        this._hass.callService("climate", control.dataset.service, {
          entity_id: this._config.entity,
          [control.dataset.key]: control.value
        });
      });
    });
    this._root.querySelector("button.power-button")?.addEventListener("click", () => {
      this._hass.callService("switch", "toggle", { entity_id: this._config.power_entity });
    });
  }

  _escape(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }
}

if (!customElements.get("comfortclick-lvp-control-card")) {
  customElements.define("comfortclick-lvp-control-card", ComfortClickLvpControlCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "comfortclick-lvp-control-card",
    name: "ComfortClick LVP control",
    description: "Current temperature first, step-aware target and LVP modes, fan, swing and supply controls.",
  });
}

/* A compact light tile with an integrated favorite hit target. */
class ComfortClickFavoriteLightCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config.entity !== "string" || !/^light\.[a-z0-9_]+$/.test(config.entity)) {
      throw new Error("Set entity to a Home Assistant light entity.");
    }
    if (!validateFavoriteEntities(config, true)) {
      throw new Error("Set favorite_entity or favorite_entities to the light's favorite helper(s).");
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
    const favoriteEntity = favoriteEntityForUser(this._config, hass);
    const favorite = favoriteEntity && hass.states[favoriteEntity];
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
    const favoriteEntity = favoriteEntityForUser(this._config, this._hass);
    const favorite = favoriteEntity && this._hass.states[favoriteEntity]?.state === "on";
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
        .favorite[hidden] { display:none !important; }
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
        ${favoriteEntity ? `<button class="favorite" type="button" aria-label="${favorite ? "Ta bort" : "Lägg till"} ${name} ${favorite ? "från" : "som"} favorit" aria-pressed="${favorite}" title="${favorite ? "Ta bort favorit" : "Lägg till favorit"}">
          <ha-icon icon="${favorite ? "mdi:star" : "mdi:star-outline"}" aria-hidden="true"></ha-icon>
        </button>` : ""}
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
    favoriteButton?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (typeof favoriteDialog.showModal === "function") {
        favoriteDialog.showModal();
        confirmFavoriteButton.focus();
      }
    });
    cancelFavoriteButton.addEventListener("click", () => favoriteDialog.close());
    confirmFavoriteButton.addEventListener("click", () => {
      const favoriteEntity = favoriteEntityForUser(this._config, this._hass);
      if (!favoriteEntity) return;
      const selected = this._hass.states[favoriteEntity]?.state === "on";
      this._hass.callService("input_boolean", selected ? "turn_off" : "turn_on", { entity_id: favoriteEntity });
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
    if (!validateFavoriteEntities(config, true)) {
      throw new Error("Set favorite_entity or favorite_entities to valid input_boolean favorite helpers.");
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
        .favorite[hidden] { display:none !important; }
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
    const favoriteEntity = favoriteEntityForUser(this._config, this._hass);
    button.hidden = !favoriteEntity;
    if (!favoriteEntity) return;
    const selected = this._hass?.states[favoriteEntity]?.state === "on";
    button.setAttribute("aria-pressed", String(selected));
    button.setAttribute("aria-label", `${selected ? "Ta bort" : "Lägg till"} ${this._config.name} ${selected ? "från" : "som"} favorit`);
    button.title = selected ? "Ta bort favorit" : "Lägg till favorit";
    button.querySelector("ha-icon")?.setAttribute("icon", selected ? "mdi:star" : "mdi:star-outline");
  }

  _openFavoriteDialog() {
    const favoriteEntity = favoriteEntityForUser(this._config, this._hass);
    if (!favoriteEntity) return;
    const selected = this._hass?.states[favoriteEntity]?.state === "on";
    this._pendingFavoriteEntity = favoriteEntity;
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
    const favoriteEntity = favoriteEntityForUser(this._config, this._hass);
    if (!favoriteEntity || favoriteEntity !== this._pendingFavoriteEntity) return;
    this._hass.callService("input_boolean", service, { entity_id: favoriteEntity });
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

