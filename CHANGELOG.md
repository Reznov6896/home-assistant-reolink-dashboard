# Changelog

## 1.4.0

- If Home Assistant restarts or a script is stopped during a snapshot or a clip taken in privacy mode, privacy mode is turned back on. Same thing if the camera is unreachable at the end of the capture. Before, the camera stayed on.
- The clip script no longer hangs when the camera's stream sends nothing. It gives up after 3 minutes, says the clip failed and restores privacy mode.
- The notifications say "saved" only when the file is on the disk and isn't empty. Before, a camera that was unavailable or gave no image was reported as saved.
- A snapshot or clip asked right after privacy mode was lifted waits for the camera. It used to start too early and fail.
- PTZ: Stop is always sent, even if the camera answers the move with an error. Before, it could go on to the end stop.
- Push-to-talk card: "MIC ON" goes away as soon as the connection drops. It could stay on screen while the microphone was already cut.
- Push-to-talk card: works with the keyboard too, hold Space or Enter. An unplugged microphone is reported.
- Demo page for the card, no camera needed.

When you update, copy the whole `scripts.yaml` (there is a seventh script, `camera_record_file`), add the `shell_command` of `configuration.yaml` to yours and restart, then add `automations.yaml`. Without the `shell_command`, the snapshot and clip scripts work but end with an error instead of the notification.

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
