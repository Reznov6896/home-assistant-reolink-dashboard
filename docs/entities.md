# Entity names

The files expect the names the Reolink integration gives in English, for a device named `Living room`:

| Domain | Entities |
| --- | --- |
| `binary_sensor.` | `living_room_animal`, `living_room_baby_crying`, `living_room_motion`, `living_room_person` |
| `button.` | `living_room_guard_go_to`, `living_room_guard_set_current_position`, `living_room_ptz_calibrate`, `living_room_ptz_down`, `living_room_ptz_left`, `living_room_ptz_right`, `living_room_ptz_stop`, `living_room_ptz_up` |
| `camera.` | `living_room_clear`, `living_room_fluent`, `living_room_snapshots_clear` |
| `light.` | `living_room_status_led` |
| `number.` | `living_room_ai_animal_sensitivity`, `living_room_ai_person_sensitivity`, `living_room_guard_return_time`, `living_room_motion_sensitivity`, `living_room_volume` |
| `select.` | `living_room_day_night_mode` |
| `sensor.` | `living_room_day_night_state`, `living_room_ptz_pan_position`, `living_room_ptz_tilt_position` |
| `siren.` | `living_room_siren` |
| `switch.` | `living_room_auto_tracking`, `living_room_email_on_event`, `living_room_guard_return`, `living_room_infrared_lights_in_night_mode`, `living_room_privacy_mode`, `living_room_push_notifications`, `living_room_siren_on_event` |

`camera.living_room_clear` and `camera.living_room_snapshots_clear` are off by default. The Detection section has a commented tile for a door sensor, which isn't from Reolink: uncomment it and put yours.

## Home Assistant in another language

Home Assistant makes an entity ID once, when the entity is added, from its name in the language of the system. That's the case for about 40 languages, French, German and Spanish included: `switch.living_room_privacy_mode` is `switch.living_room_mode_confidentialite` in French. The others get the English names.

Camera not added yet:

1. Settings > System > General: set the language to English.
2. Add the Reolink integration and name the device `Living room`.
3. Put your language back. The IDs stay in English, the names on the screen follow your language after a restart.

Camera already added:

1. Set the language to English as above and restart Home Assistant.
2. Settings > Devices & services > Reolink > your camera > three-dot menu: *Recreate entity IDs*. It lists the old and new names before it changes anything.
3. Put your language back and restart.

Recreating the IDs doesn't update your own automations and dashboards, change the names in them too.

Tried on Home Assistant 2026.12.2 in French, both ways, with a test device that uses the names of the Reolink integration.
