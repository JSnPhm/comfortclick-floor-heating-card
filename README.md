# ComfortClick Floor Heating Card

A compact Home Assistant dashboard card for floor heating. Its three rows show the title and a history icon, Är and Bör side by side, then Styrstorhet. The title matches a standard climate tile's primary text, and all other text matches its secondary state text. Tap Bör to open standard climate details. Tap the graph icon to see temperature and control-value history in Home Assistant's History panel, where the date range can be changed. Both controls have 44 px touch targets.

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

The `demand_entity` must be a numeric sensor for the controller output percentage. The `temperature_entity` must be a numeric room-temperature sensor. Both must be recorded by Home Assistant; the temperature sensor needs a measurement state class to provide long-term statistics. Monthly statistics accumulate from when that sensor is created and cannot be backfilled. The History link selects both sensors and initially shows the previous 24 hours. Use the date-range selector to choose a day, week, month or other period. The card does not configure KNX addresses or call KNX services directly.

## Updates

When a new version is published to this repository, update the card from Home Assistant's Marketplace updates page. The dashboard card configuration remains the same.

## Compatibility

Home Assistant Core 2026.11 or newer. No external frontend dependencies.

This is a community project and is not reviewed or supported by Home Assistant.
