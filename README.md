# ComfortClick Floor Heating Card

A compact Home Assistant dashboard card for floor heating. It shows current and target temperature, target +/- controls, and the heating control value in one card. The card fits narrow dashboard columns and can expand to show 24-hour temperature and control-value graphs.

## Install

Add this public repository to Home Assistant Marketplace using **Add repository by URL**, then install **ComfortClick Floor Heating Card** from the Dashboard category. The Marketplace installer adds the JavaScript resource to the dashboard.

Add a card to a dashboard and set its climate entity:

```yaml
type: custom:comfortclick-floor-heating-card
entity: climate.your_floor_heating
name: Golvvärme
demand_entity: sensor.your_heating_control_value
```

The `demand_entity` must be a numeric sensor for the controller output percentage. The +/- buttons use Home Assistant's `climate.set_temperature` action for the configured climate entity. Opening the graphs reads the previous 24 hours for the climate entity's current temperature and the configured percentage sensor. This card does not configure KNX addresses or call KNX services directly.

## Updates

When a new version is published to this repository, update the card from Home Assistant's Marketplace updates page. The dashboard card configuration remains the same.

## Compatibility

Home Assistant Core 2026.11 or newer. No external frontend dependencies.

This is a community project and is not reviewed or supported by Home Assistant.

