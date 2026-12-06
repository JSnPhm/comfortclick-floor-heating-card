# ComfortClick Home Assistant Cards

A compact Home Assistant dashboard tile for floor heating, sized to match the measured 56 px height of a standard climate tile. It shows current temperature, target and Styrstorhet in one line beneath the title, without separate Är/Bör labels or colored value panels. The title matches a standard climate tile's primary text, and all other text matches its secondary state text. Tap the tile to open standard climate details and adjust the target. Tap the graph icon to see long-term Är, Bör and control-value history in Home Assistant's History panel, where the date range can be changed. The climate entity is omitted because it adds a duplicate current-temperature curve along with the target curve; passive feedback sensors supply Är and Bör separately. The graph action has a 44 px touch target.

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

When a new version is published to this repository, update the card from Home Assistant's Marketplace updates page. The dashboard card configuration remains the same.

## Favorite light card

This package also includes `custom:comfortclick-favorite-light-card`, a compact light tile with a small star inside the same card. Tapping the light area toggles the light; holding it opens the regular Home Assistant details. Tapping the star first asks for confirmation before adding or removing the light from Favorites. Cancel leaves the favorite selection unchanged; confirming changes only its `input_boolean` helper and never changes the light.

```yaml
type: custom:comfortclick-favorite-light-card
entity: light.your_light
favorite_entity: input_boolean.your_light_favorite
name: Downlights
icon: mdi:lightbulb
color: amber
```

The favorite helper is an ordinary Home Assistant `input_boolean`. The included dashboard deployer creates it once and preserves its selection across future updates. No separate star card is needed.

## Compatibility

Home Assistant Core 2026.11 or newer. No external frontend dependencies.

This is a community project and is not reviewed or supported by Home Assistant.

