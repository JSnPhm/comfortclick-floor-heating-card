# ComfortClick Floor Heating Card

A compact Home Assistant dashboard card for floor heating. It shows current temperature, target temperature and heating control value without inline adjustment buttons. Its title matches the size of a standard climate tile. Tap the target value to open the standard climate details. Open `Visa historik` to see temperature and control-value history in Home Assistant's History panel, where the date range can be changed.

## Install

Add this public repository to Home Assistant Marketplace using **Add repository by URL**, then install **ComfortClick Floor Heating Card** from the Dashboard category. The Marketplace installer adds the JavaScript resource to the dashboard.

Add a card to a dashboard and set its climate entity:

```yaml
type: custom:comfortclick-floor-heating-card
entity: climate.your_floor_heating
name: Golvvärme
demand_entity: sensor.your_heating_control_value
```

The `demand_entity` must be a numeric sensor for the controller output percentage. The History link selects the configured climate entity and percentage sensor, initially showing the previous 24 hours. Use the date-range selector in the History panel to choose another period, such as a day or month. The card does not configure KNX addresses or call KNX services directly.

## Updates

When a new version is published to this repository, update the card from Home Assistant's Marketplace updates page. The dashboard card configuration remains the same.

## Compatibility

Home Assistant Core 2026.11 or newer. No external frontend dependencies.

This is a community project and is not reviewed or supported by Home Assistant.

