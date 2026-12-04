# ComfortClick Floor Heating Card

A compact Home Assistant dashboard tile for floor heating, sized to match the measured 56 px height of a standard climate tile. It shows current temperature, target and Styrstorhet in one line beneath the title, without separate Är/Bör labels or colored value panels. The title matches a standard climate tile's primary text, and all other text matches its secondary state text. Tap the tile to open standard climate details and adjust the target. Tap the graph icon to see long-term room-temperature and control-value history in Home Assistant's History panel, where the date range can be changed. The climate entity is omitted from the graph selection because its current-temperature attribute duplicates the passive temperature sensor. The graph action has a 44 px touch target.

## Install

Add this public repository to Home Assistant Marketplace using **Add repository by URL**, then install **ComfortClick Floor Heating Card** from the Dashboard category. The Marketplace installer adds the JavaScript resource to the dashboard.

Add a card to a dashboard and set its climate entity:

```yaml
type: custom:comfortclick-floor-heating-card
entity: climate.your_floor_heating
name: Golvvärme
demand_entity: sensor.your_heating_control_value
temperature_entity: sensor.your_room_temperature
```

The `demand_entity` must be a numeric sensor for the controller output percentage. The `temperature_entity` must be a numeric room-temperature sensor. Both must be recorded by Home Assistant; the temperature sensor needs a measurement state class to provide long-term statistics. Monthly statistics accumulate from when that sensor is created and cannot be backfilled. History selects the room temperature sensor, climate entity and control-value sensor. Home Assistant plots the climate entity's current and target temperatures with the passive room-temperature series. The range selector can show a month of actual temperature, but the climate target attribute is only retained in detailed Recorder history (10 days by default); longer target history needs a separate recorded template sensor with a state class. The History page initially shows the previous 24 hours. The card does not configure KNX addresses or call KNX services directly.

## Updates

When a new version is published to this repository, update the card from Home Assistant's Marketplace updates page. The dashboard card configuration remains the same.

## Compatibility

Home Assistant Core 2026.11 or newer. No external frontend dependencies.

This is a community project and is not reviewed or supported by Home Assistant.
