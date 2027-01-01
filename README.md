# ComfortClick Home Assistant Cards

Version 1.21.1 separates reported and requested floor-heating setpoints. It shows pending feedback for at most 15 seconds, never retries automatically, handles delayed/external feedback and rapid adjustments, and disables setpoint editing when feedback is unavailable. The existing card configuration is unchanged.

A compact Home Assistant dashboard tile for floor heating, sized to match the measured 56 px height of a standard climate tile. It shows current temperature, target and Styrstorhet beneath the title. Tap the tile to open a blue bottom sheet where the actual room temperature is prominent, Börvärde is secondary and Styrstorhet remains visible. Its smooth target slider follows the climate entity's configured step and sends a target only after the user finishes moving it. The heating-only mode selector is omitted. Tap the graph icon to see long-term Är, Bör and control-value history in Home Assistant's History panel, where the date range can be changed. The climate entity is omitted because it adds a duplicate current-temperature curve along with the target curve; passive feedback sensors supply Är and Bör separately. The graph action has a 44 px touch target.

This bundle also includes `custom:comfortclick-lvp-control-card` for the Allrum/kök LVP detail popup. It uses the same temperature hierarchy and smooth slider, and keeps driftläge, fläkthastighet, swing and the Matning switch together. The target step comes from the climate entity (1 °C for the LVP); no tick dots are shown.

## Install

Add this public repository to Home Assistant Marketplace using **Add repository by URL**, then install **ComfortClick Floor Heating Card** from the Dashboard category. The Marketplace installer adds the JavaScript resource to the dashboard.

Add a card to a dashboard and set its climate entity:

```yaml
type: custom:comfortclick-floor-heating-card
entity: climate.your_floor_heating
name: Golvvärme
demand_entity: sensor.your_heating_control_value
temperature_entity: sensor.your_room_temperature
target_entity: sensor.your_heating_setpoint_feedback
```

The `temperature_entity` and `target_entity` must be numeric passive sensors for room temperature and setpoint feedback; the `demand_entity` must be a numeric sensor for controller output percentage. The room-temperature and setpoint sensors use existing feedback addresses, no write address and `sync_state: false`. History selects those two sensors and the control-value sensor. The climate entity is excluded because its current-temperature curve duplicates the passive room-temperature series. Monthly statistics accumulate from when temperature sensors are created and cannot be backfilled. The History page initially shows the previous 24 hours. The card does not configure KNX addresses or call KNX services directly.

## Updates

When a new version is published to this repository, update the card from Home Assistant's Marketplace updates page. The floor-heating card configuration remains the same. The Allrum/kök LVP popup uses `custom:comfortclick-lvp-control-card` with its existing climate and supply entities; it reads the configured 1 °C step and shows the actual room temperature before the smaller target control.

## Favorite cards

This package includes `custom:comfortclick-favorite-light-card` for lamps and `custom:comfortclick-favorite-card` for other existing Lovelace cards. The generic wrapper keeps the wrapped card's controls and appearance, adding a small star inside the same card. The compact floor-heating card can also show its own star beside the history control.

Tapping a star asks for confirmation before adding or removing that item from Favorites. Cancel leaves the selection unchanged; confirming changes only its `input_boolean` helper and never triggers the wrapped control. The Favorites section can show the same card while its helper is on.

```yaml
type: custom:comfortclick-favorite-light-card
entity: light.your_light
favorite_entity: input_boolean.your_light_favorite
name: Downlights
icon: mdi:lightbulb
color: amber
```

For personal Favorites, use `favorite_entities` keyed by HA user ID. The card reads the active user's ID and uses only that user's helper; it hides the star when no helper is mapped. The bounded deployer must create and map the per-user helpers before using this option. The old singular `favorite_entity` remains available for shared Favorites.

```yaml
favorite_entities:
  "<home-assistant-user-id>": input_boolean.user_a_light_favorite
  "<another-home-assistant-user-id>": input_boolean.user_b_light_favorite
```

The generic wrapper keeps the original card configuration nested:

```yaml
type: custom:comfortclick-favorite-card
entity: cover.your_awning
favorite_entity: input_boolean.your_awning_favorite
name: Markis
card:
  type: tile
  entity: cover.your_awning
  features:
    - type: cover-open-close
```

For `custom:comfortclick-floor-heating-card`, set `favorite_entity` directly on the card. Favorite helpers are ordinary Home Assistant `input_boolean` entities. The included bounded dashboard deployer creates missing helpers and preserves existing selections. No separate star card is needed. The compact card opens the climate-style bottom sheet on tap, with a temperature slider and Är/Styrstorhet readings. `card_background` optionally sets the inner card surface to an `rgb()` or `rgba()` color.

## Compatibility

Home Assistant Core 2026.11 or newer. No external frontend dependencies.

This is a community project and is not reviewed or supported by Home Assistant.

