# Reolink PTZ camera dashboard for Home Assistant, with push-to-talk over go2rtc and WebRTC

A Home Assistant dashboard for a Reolink PTZ camera with two-way audio (push-to-talk) through go2rtc and WebRTC: live view, PTZ pad, guard position, detection settings, siren, snapshots and clips. Everything stays local, no Reolink cloud.

It's a set of files to adapt (two dashboard views, six scripts, one custom card, a go2rtc stream), not an integration. Entity IDs assume a Reolink device named `Living room`. Tested on a Reolink E1 Pro.

![Home Assistant dashboard for a Reolink PTZ camera, live view hidden](screenshots/dashboard-full.jpg)

<details>
<summary>Controls, closer view (the UI in the screenshots is French)</summary>

![PTZ pad, guard position, detection, siren and capture controls](screenshots/dashboard-controls.jpg)

</details>

## Features

| Block | Controls |
| --- | --- |
| Live view | preview, fullscreen WebRTC view with a **push-to-talk** button; a one-line notice replaces the frame while privacy mode is on or the camera is offline |
| Image | privacy mode, day/night mode, actual day/night state, IR lights, status LED |
| PTZ | D-pad with Stop in the centre (250 ms pulses), pan/tilt position |
| Guard position | save current position, go to, auto-return and delay, auto-tracking, PTZ calibration |
| Detection | person, motion, animal, baby crying, a door contact sensor (optional, not Reolink); motion / AI person / AI animal sensitivity |
| Siren | trigger (with confirmation), stop, volume, siren on event |
| Alerts | camera push notifications and email on event |
| Capture | full-resolution snapshot, 2-minute clip (privacy mode is lifted and restored automatically) |

On a phone, long tile names wrap onto two lines instead of being cut (needs card-mod).

## Requirements

- Home Assistant with the core [Reolink integration](https://www.home-assistant.io/integrations/reolink/) (running on 2026.12.2 here)
- [go2rtc](https://github.com/AlexxIT/go2rtc) running standalone (1.11.0 here)
- [WebRTC Camera](https://github.com/AlexxIT/WebRTC) 3.6.1, which serves the `video-rtc.js` player the card builds on
- HTTPS access to Home Assistant: browsers only give the microphone to a secure page
- Optional: [card-mod](https://github.com/thomasloven/lovelace-card-mod), to centre the title, hide the blank cells of the PTZ pad and wrap tile names on a phone

## Installation

| File | Content |
| --- | --- |
| [`dashboard.yaml`](dashboard.yaml) | YAML dashboard: security view and fullscreen view |
| [`scripts.yaml`](scripts.yaml) | 4 PTZ pulses, snapshot, 2-minute clip |
| [`ptt-camera-card.js`](ptt-camera-card.js) | push-to-talk card |
| [`go2rtc.yaml`](go2rtc.yaml) | go2rtc stream with backchannel |

1. **Camera**: enable RTSP in the camera's network settings (Reolink app or web UI), if it's off.
2. **go2rtc**: one stream, two sources on the camera's sub stream, the second one carrying the audio backchannel. Copy [`go2rtc.yaml`](go2rtc.yaml) and replace `USER`, `PASSWORD`, `CAMERA_IP`, `SERVER_IP` and both `CHANGE_ME`.
3. **WebRTC Camera**: install it (HACS) and, when adding the integration, give it the URL of your go2rtc (for example `http://SERVER_IP:1984`). The card signs its connection through this integration.
4. **Reolink integration**: enable the disabled-by-default entities *Clear* and *Snapshots clear* (used for captures). If your device isn't named `Living room`, change the prefix in both files, for example `sed -i 's/living_room_/front_yard_/g' dashboard.yaml scripts.yaml`, and the go2rtc stream name (`url:` of the card).
5. **Card**: either copy [`ptt-camera-card.js`](ptt-camera-card.js) to `/config/www/` and add `/local/ptt-camera-card.js` as a dashboard resource (JavaScript module), or add this repository to HACS as a custom repository of type *Dashboard*. HACS serves it as `/hacsfiles/home-assistant-reolink-dashboard/ptt-camera-card.js` and registers the resource itself, unless your resources are managed in YAML.
6. **Media folder**: create `/media/reolink` and add it to `allowlist_external_dirs`, then restart Home Assistant.
7. **Helper**: create a toggle helper `input_boolean.camera_privacy_to_restore` (Settings > Devices & services > Helpers > Toggle, name it *Camera privacy to restore*). The snapshot and clip scripts share it, see below.
8. **Scripts**: add [`scripts.yaml`](scripts.yaml) to your scripts.
9. **Dashboard**: [`dashboard.yaml`](dashboard.yaml) is a complete YAML-mode dashboard. Register it as its own dashboard, or copy its two views under `views:` of yours. Replace `/lovelace/` in the two `navigation_path` lines with your dashboard path. Remove the door sensor tile, or point it at your own sensor.

## Compatibility and limits

- Tested with one camera: a Reolink E1 Pro (indoor PTZ, the integration shows it as `E Series E330`), firmware v3.1.0.4417.
- Other Reolink PTZ cameras use the same entity names when they have the feature. A tile for a feature your camera lacks shows a warning instead: remove it. Not tested on other models.
- Dual-lens cameras and NVR channels get other entity names (the integration adds `lens 0` / `lens 1`), so the files need editing there.
- The card relies on WebRTC Camera's `video-rtc.js`. It runs on 3.6.1. Version 3.7.1 keeps the methods the card overrides (`createOffer`, `onconnect`, `ondisconnect`, `oninit`), checked in its source but not run here.
- Over plain `http://` browsers don't expose the microphone; the card says so instead of failing silently.

## Stream setup

Reolink cameras accept a limited number of simultaneous connections ([integration docs](https://www.home-assistant.io/integrations/reolink/)). When Home Assistant and a relay both opened streams, both sides timed out at the same time, in a loop. Symptom to recognise: `Error demuxing stream` in Home Assistant and `i/o timeout` in go2rtc **at the same time**.

- **Few RTSP clients**: the fullscreen view and the microphone go through go2rtc. The preview uses the integration's own stream, and the main stream is only opened for captures. If you also run Frigate, point it at go2rtc's RTSP restream instead of the camera.
- **Sub stream for live view**, `h264Preview_01_sub` (explicit H.264). Measured through go2rtc (10 s sample, Oct 2026):

  | Codec | Resolution | Frame rate | Bit rate |
  | --- | --- | --- | --- |
  | H.264 High | 896 × 512 | 15 fps | ~300 kbit/s |

- **Main stream for captures only** (measured on a test clip: H.264 2560 × 1440 + AAC): snapshot from the HTTP snapshot endpoint, 2-minute clip from the *Clear* stream.
- **Wake-up delay**: leaving privacy mode, the camera reopens its API then its streams (6 s measured for the API, up to ~30 s for streams). Recording too early can hang `camera.record`, so the capture scripts wait for the entity before capturing.

## PTZ pulses

The integration's PTZ buttons start a **continuous** move until Stop or the end stop. Each arrow calls a script: move, 250 ms, Stop, which matches a short tap in the official app. Change `milliseconds` in the four scripts for a bigger or smaller step.

## Snapshot and clip

Both scripts lift privacy mode if it's on, wait for the camera, capture to `/media/reolink`, then put privacy mode back. They share `input_boolean.camera_privacy_to_restore`: the script that lifts privacy mode turns it on, and the last of the two to finish restores privacy mode. So a snapshot taken during a clip doesn't put privacy mode back and cut the clip. A flag left on by an interrupted script is cleared at the next capture.

## Push-to-talk card

The camera has two-way audio: an RTSP `DESCRIBE` with `Require: www.onvif.org/ver20/backchannel` exposes an extra `sendonly` audio track (PCMU). go2rtc carries it (`#backchannel=1`).

WebRTC Camera 3.6.1 opens the microphone as soon as the card is displayed and keeps it open, with no button. [`ptt-camera-card.js`](ptt-camera-card.js) extends go2rtc's `VideoRTC`:

- negotiates the microphone once, **muted**, and unmutes it only while the button is held;
- mutes on every exit path: release, pointer leaving the button, tab hidden, page closed;
- keeps the microphone working when the card comes back within the 5 s VideoRTC waits before closing (dashboard re-render, tab hidden then shown), and only releases it on the real disconnection;
- signs a fresh stream URL on every reconnection (signed URLs expire after 30 s);
- forces WebRTC (the microphone doesn't exist in the MSE fallback);
- reports the failure on screen (insecure context, permission denied, no input device) instead of failing silently.

```yaml
type: custom:ptt-camera-card
url: living_room   # go2rtc stream name, the one with the backchannel source
```

Home Assistant 2026.12 also has two-way audio for camera entities, as a Labs preview feature that needs HTTPS and WebRTC, and the Reolink integration declares it for cameras that support it on the RTSP protocol. I haven't tried it on this camera. The card doesn't depend on it.

## Local only

- The camera is controlled through its local HTTP API (the integration's). P2P is disabled on mine.
- On my network, the time comes from a local NTP server and Reolink domains are blocked at the DNS (AdGuard Home).
- Recordings stay on the server.

## Notes

- **Privacy mode shuts down the camera's API and streams**: almost every entity of the camera becomes `unavailable` (the integration docs say so too) and the logs fill with demux/timeout errors. Not a failure; check the switch first.
- **go2rtc's API echoes its source URLs, camera password included**, to any client. Set `api.username`/`password` before exposing port 1984, and test from another machine (local requests bypass auth by default).
- **go2rtc warnings contain the full source URL**, and Home Assistant copies them into its log. A filter drops only the lines with credentials; a filter applies to one exact logger, so add one line per camera entity:

  ```yaml
  logger:
    filters:
      homeassistant.components.go2rtc.server:
        - 'rtsp://[^:/@ ]+:[^@ ]+@'
      homeassistant.components.stream.stream.camera.living_room_fluent:
        - 'rtsp://[^:/@ ]+:[^@ ]+@'
  ```

## Checks

Each push runs markdownlint, a link check, yamllint, `node --check`, the card's tests (`node --test tests/card.test.mjs`), a consistency check of the YAML files (`python3 tests/check_config.py`: entity names against a list taken from the integration's English names in 2026.12, scripts, go2rtc stream, placeholders only) and the HACS validation.

## Credits

- [Reolink integration](https://www.home-assistant.io/integrations/reolink/) (Home Assistant core)
- [go2rtc](https://github.com/AlexxIT/go2rtc) and [WebRTC Camera](https://github.com/AlexxIT/WebRTC) by AlexxIT (MIT): `ptt-camera-card.js` extends `VideoRTC`, and its `createOffer` is adapted from it

Written with the help of [Claude Code](https://claude.com/product/claude-code).

## License

MIT, see [`LICENSE`](LICENSE). `createOffer` in `ptt-camera-card.js` is adapted from go2rtc (MIT, © AlexxIT).
