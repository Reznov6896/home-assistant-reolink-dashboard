# Changelog

## 1.4.0

- The door sensor tile of the Detection section is commented out. It showed an error if you had no `binary_sensor.front_door`.
- Installation: the go2rtc address to give WebRTC Camera now carries the username and password of `go2rtc.yaml`. With the old one, WebRTC Camera could not connect. If yours already works, there is nothing to change.
- Home Assistant 2026.12 is the minimum in HACS too, it said 2026.11.
- If Home Assistant restarts or a script is stopped during a snapshot or a clip taken in privacy mode, privacy mode is turned back on. Same thing if the camera is unreachable or refuses at the end of the capture: it is asked again every minute. Before, the camera stayed on.
- The clip script no longer hangs when the camera's stream sends nothing. It gives up after 3 minutes, says the clip failed and restores privacy mode.
- The notifications say "saved" only when the file is on the disk and isn't empty. Before, a camera that was unavailable or gave no image was reported as saved.
- A snapshot or clip asked right after privacy mode was lifted waits for the camera. It used to start too early and fail.
- PTZ: Stop is sent even if the camera answers the move with an error. Before, it could go on to the end stop.
- Push-to-talk card: "MIC ON" goes away as soon as the connection drops. It could stay on screen while the microphone was already cut.
- Push-to-talk card: works with the keyboard too, hold Space or Enter. An unplugged microphone is reported.
- Push-to-talk card: changing `url` switches to the other stream, it kept the first one until the page was reloaded. Added from the card picker, it starts with `url: living_room` instead of an error.
- A snapshot and a clip that cross at the wrong moment no longer leave privacy mode off.
- Installation: in a container, `/media` has to be a folder of the host, otherwise the snapshots and clips are lost at the next update.
- Installation: which version of WebRTC Camera to pick in HACS (3.6.1).
- Demo page for the card, no camera needed.
- The README says which language the entity names must be in, with [the list](docs/entities.md), and what still leaves your network. The long notes moved to [docs/notes.md](docs/notes.md).
- The scripts, the automation and the few settings they need load with one line in `configuration.yaml` instead of four blocks to paste.

When you update from 1.3.0: remove the six `camera_*` scripts from your `scripts.yaml`, then follow step 6 of the installation. If you made the helper `input_boolean.camera_privacy_to_restore` in the UI, delete it first, the package brings its own. Copy the new card, or update it in HACS.

## 1.3.0

- Push-to-talk card: the microphone keeps working when the card comes back within 5 s, a late microphone grant is released, and a long press on Android no longer cuts the talk.
- Snapshot and clip share privacy mode through a new helper, `input_boolean.camera_privacy_to_restore`. A snapshot taken during a clip no longer cuts the clip.
- Long tile names wrap on phones.
- `dashboard.yaml` is now a full YAML dashboard (starts with `views:`). If you pasted the old fragment, take what is under `views:` now.
- The card can be installed from HACS as a custom Dashboard repository.

## 1.2.0

- Push-to-talk card: the stream URL is signed again on every reconnection (signed URLs only last 30 s), so the picture comes back after going back to the app, turning the screen on or leaving privacy mode.
- Black background while the stream loads.

## 1.1.0

- One-line notice instead of an empty frame while privacy mode is on or the camera is offline.
- Blank cells of the PTZ pad hidden (needs card-mod), larger arrows.

## 1.0.0

- First release.
