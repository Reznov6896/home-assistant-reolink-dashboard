# Reolink PTZ camera dashboard for Home Assistant, with push-to-talk over go2rtc and WebRTC

A Home Assistant dashboard for a Reolink PTZ camera with two-way audio (push-to-talk) through go2rtc and WebRTC: live view, PTZ pad, guard position, detection settings, siren, snapshots and clips. Everything stays local, no Reolink cloud.

It's a dashboard, a card and a package of scripts, not an integration. Entity IDs assume a Reolink device named `Living room`. Tested on a Reolink E1 Pro.

![Home Assistant dashboard for a Reolink PTZ camera: PTZ pad, detection, siren and capture controls (French UI)](screenshots/dashboard-controls.jpg)

The push-to-talk card while the button is held. This one is a picture of the [demo page](#try-the-card-without-a-camera), with a test pattern instead of a camera picture:

![Push-to-talk card with the button held down and the MIC ON badge](screenshots/push-to-talk.png)

<details>
<summary>The whole page (live view hidden)</summary>

![Whole dashboard page, live view hidden](screenshots/dashboard-full.jpg)

</details>

## Features

| Block | Controls |
| --- | --- |
| Live view | preview, fullscreen WebRTC view with a push-to-talk button; a one-line notice replaces the frame while privacy mode is on or the camera is offline |
| Image | privacy mode, day/night mode, actual day/night state, IR lights, status LED |
| PTZ | D-pad with Stop in the centre (250 ms pulses), pan/tilt position |
| Guard position | save current position, go to, auto-return and delay, auto-tracking, PTZ calibration |
| Detection | person, motion, animal, baby crying, a door contact sensor (optional, not Reolink); motion / AI person / AI animal sensitivity |
| Siren | trigger (with confirmation), stop, volume, siren on event |
| Alerts | camera push notifications and email on event |
| Capture | full-resolution snapshot, 2-minute clip (privacy mode is lifted for the capture and restored after it, even if Home Assistant restarts in between) |

On a phone, long tile names wrap onto two lines instead of being cut (needs card-mod).

## Requirements

- Home Assistant 2026.12 or newer (tested on 2026.12.2) with the core [Reolink integration](https://www.home-assistant.io/integrations/reolink/)
- [go2rtc](https://github.com/AlexxIT/go2rtc) running standalone (tested with 1.11.0)
- [WebRTC Camera](https://github.com/AlexxIT/WebRTC) 3.6.1, which serves the `video-rtc.js` player the card builds on
- HTTPS access to Home Assistant: browsers only give the microphone to a secure page
- Optional: [card-mod](https://github.com/thomasloven/lovelace-card-mod), to centre the title, hide the blank cells of the PTZ pad and wrap tile names on a phone

## Installation

1. Camera: turn on RTSP in its network settings (Reolink app or web page).
2. Reolink integration: enable the entities *Clear* and *Snapshots clear*, off by default. The captures use them.
3. go2rtc: add the stream of [`go2rtc.yaml`](go2rtc.yaml) and replace `USER`, `PASSWORD`, `CAMERA_IP`, `SERVER_IP` and both `CHANGE_ME`. It has two sources, the second one carries the microphone.
4. WebRTC Camera: install it from HACS and give it the address of your go2rtc, with the username and password you chose in step 3: `http://USERNAME:PASSWORD@SERVER_IP:1984`. Without them go2rtc answers 401 and WebRTC Camera says it can't connect. Use only letters and digits, they are part of an address. If Home Assistant reaches go2rtc on `http://localhost:1984` (same machine, both on the host network), give that instead, it needs no password.

   Home Assistant keeps the address in plain text in `.storage/core.config_entries`, so the password is in your backups too. The browser never gets it.
5. Card: add this repository to HACS as a custom repository of type *Dashboard*. Or copy [`ptt-camera-card.js`](ptt-camera-card.js) to `/config/www/` and add `/local/ptt-camera-card.js` as a dashboard resource (JavaScript module).
6. Scripts and automation: copy [`configuration.yaml`](configuration.yaml), [`scripts.yaml`](scripts.yaml) and [`automations.yaml`](automations.yaml) to a new folder `/config/reolink/`, and add this to your own `configuration.yaml`:

   ```yaml
   homeassistant:
     packages:
       reolink_dashboard: !include reolink/configuration.yaml
   ```

   If you already have `packages: !include_dir_named packages`, keep it and make a file `packages/reolink_dashboard.yaml` with a single line, `!include ../reolink/configuration.yaml`.
7. Dashboard: [`dashboard.yaml`](dashboard.yaml) is a complete YAML-mode dashboard. Use it as its own dashboard, or copy its two views under `views:` of yours. Replace `/lovelace/` in the two `navigation_path` lines with your dashboard path. Remove the door sensor tile, or point it at your own sensor.
8. Restart Home Assistant.

If your camera isn't named `Living room`, change the prefix before you copy the files, for example `sed -i 's/living_room_/front_yard_/g' dashboard.yaml scripts.yaml automations.yaml`. The stream name can stay: leave `go2rtc.yaml` and the `url:` of the card as they are.

Snapshots and clips go to `/media/reolink`, a folder Home Assistant makes itself. If you set `media_dirs` in your configuration, add `/media/reolink` to `allowlist_external_dirs`.

## Compatibility and limits

- Tested with one camera: a Reolink E1 Pro (indoor PTZ, the integration shows it as `E Series E330`), firmware v3.1.0.4417.
- The changes since 1.3.0 are covered by the tests, with a fake camera. They were run in a separate Home Assistant with a test video, not on the camera yet.
- Other Reolink PTZ cameras use the same entity names when they have the feature. A tile for a feature your camera lacks shows a warning instead: remove it. Not tested on other models.
- Dual-lens cameras and NVR channels get other entity names (the integration adds `lens 0` / `lens 1`), so the files need editing there.
- The card relies on WebRTC Camera's `video-rtc.js`. It runs on 3.6.1. Version 3.7.1 keeps the methods the card overrides (`createOffer`, `onconnect`, `ondisconnect`, `oninit`), checked in its source but not run.
- Over plain `http://` browsers don't expose the microphone; the card says so on the screen.
- Privacy mode is not restored if the server loses power during a capture: Home Assistant only saves the state of helpers every 15 minutes and when it stops normally.
- After a clip that failed because the stream sent nothing, the next one fails too until the stream has been back for about 2 minutes: Home Assistant is still holding the first recording. The notification says so.

## Stream setup

Reolink cameras accept a limited number of simultaneous connections ([integration docs](https://www.home-assistant.io/integrations/reolink/)). With Home Assistant and a relay both opening streams, both sides can time out at the same time, in a loop. Symptom to recognise: `Error demuxing stream` in Home Assistant and `i/o timeout` in go2rtc **at the same time**.

- Few RTSP clients: the fullscreen view and the microphone go through go2rtc. The preview uses the integration's own stream, and the main stream is only opened for captures. If you also run Frigate, point it at go2rtc's RTSP restream instead of the camera.
- Sub stream for live view, `h264Preview_01_sub` (explicit H.264). Measured through go2rtc (10 s sample, Oct 2026):

  | Codec | Resolution | Frame rate | Bit rate |
  | --- | --- | --- | --- |
  | H.264 High | 896 × 512 | 15 fps | ~300 kbit/s |

- Main stream for captures only (measured on a test clip: H.264 2560 × 1440 + AAC): snapshot from the HTTP snapshot endpoint, 2-minute clip from the *Clear* stream.
- Wake-up delay: leaving privacy mode, the camera reopens its API then its streams (6 s measured for the API, up to ~30 s for streams). The capture scripts wait for the entity, then a bit more, before capturing.

## PTZ pulses

The integration's PTZ buttons start a **continuous** move until Stop or the end stop. Each arrow calls a script: move, 250 ms, Stop (sent even if the move reports an error), which matches a short tap in the official app. Change `milliseconds` in the four scripts for a bigger or smaller step.

## Snapshot and clip

Both scripts lift privacy mode if it's on, wait until the camera has been back for a few seconds (also when you lifted privacy mode by hand just before), capture to `/media/reolink`, then put privacy mode back. They share `input_boolean.camera_privacy_to_restore`: the script that lifts privacy mode turns it on, and the last of the two to finish restores privacy mode. So a snapshot taken during a clip doesn't put privacy mode back and cut the clip.

If Home Assistant restarts during a capture, or the camera is unreachable at the end, the helper is still on. The automation sees it and restores privacy mode as soon as the camera answers.

`camera.record` never returns when the stream sends nothing (checked on 2026.12.2 with a server that stays silent, one that answers without video, and a closed port). So the recording runs in its own script, `camera_record_file`, and the clip script waits for it 3 minutes at most.

Home Assistant reports no error when a camera is unavailable or answers without an image. The notification says "saved" only if the file is on the disk and isn't empty.

## Push-to-talk card

The camera has two-way audio: an RTSP `DESCRIBE` with `Require: www.onvif.org/ver20/backchannel` exposes an extra `sendonly` audio track (PCMU). go2rtc carries it (`#backchannel=1`).

WebRTC Camera 3.6.1 opens the microphone as soon as the card is displayed and keeps it open, with no button. [`ptt-camera-card.js`](ptt-camera-card.js) extends go2rtc's `VideoRTC`:

- negotiates the microphone once, **muted**, and unmutes it only while the button is held;
- mutes on every exit path: release, pointer leaving the button, tab hidden, page closed;
- keeps the microphone working when the card comes back within the 5 s VideoRTC waits before closing (dashboard re-render, tab hidden then shown), and only releases it on the real disconnection;
- signs a fresh stream URL on every reconnection (signed URLs expire after 30 s);
- forces WebRTC (the microphone doesn't exist in the MSE fallback);
- reports the failure on screen (insecure context, permission denied, no input device, microphone unplugged) instead of failing silently.

```yaml
type: custom:ptt-camera-card
url: living_room   # go2rtc stream name, the one with the backchannel source
```

Home Assistant 2026.12 also has two-way audio for camera entities, as a Labs preview feature that needs HTTPS and WebRTC, and the Reolink integration declares it for cameras that support it on the RTSP protocol. Not tried on the E1 Pro. The card doesn't depend on it.

### Try the card without a camera

Run `python3 -m http.server` in this folder and open `http://localhost:8000/demo/`. It's the real card with a drawn picture. The browser asks for the microphone, but nothing is recorded or sent.

## Local only

- The camera is controlled through its local HTTP API (the integration's).
- The dashboard works with P2P disabled in the camera, the camera clock synced to a local NTP server and Reolink's domains blocked at the DNS (AdGuard Home).
- Recordings stay on the server.

## Notes

- Privacy mode shuts down the camera's API and streams: almost every entity of the camera becomes `unavailable` (the integration docs say so too) and the logs fill with demux/timeout errors. Not a failure; check the switch first.
- go2rtc's API echoes its source URLs, camera password included, to any client. Set `api.username`/`password` before exposing port 1984, and test from another machine (local requests bypass auth by default).
- go2rtc warnings contain the full source URL, and Home Assistant copies them into its log. A filter drops only the lines with credentials; a filter applies to one exact logger, so add one line per camera entity:

  ```yaml
  logger:
    filters:
      homeassistant.components.go2rtc.server:
        - 'rtsp://[^:/@ ]+:[^@ ]+@'
      homeassistant.components.stream.stream.camera.living_room_fluent:
        - 'rtsp://[^:/@ ]+:[^@ ]+@'
  ```

## Checks

Each push runs markdownlint, a link check, yamllint, `node --check`, the card's tests (`node --test tests/card.test.mjs`), the snapshot and clip scripts and the automation run in a Home Assistant test instance with a fake camera (`tests/test_scripts.py`), a consistency check of the YAML files (`python3 tests/check_config.py`: entity names against a list taken from the integration's English names in 2026.12, scripts, go2rtc stream, placeholders only) and the HACS validation.

What changed between versions is in [`CHANGELOG.md`](CHANGELOG.md).

## Credits

- [Reolink integration](https://www.home-assistant.io/integrations/reolink/) (Home Assistant core)
- [go2rtc](https://github.com/AlexxIT/go2rtc) and [WebRTC Camera](https://github.com/AlexxIT/WebRTC) by AlexxIT (MIT): `ptt-camera-card.js` extends `VideoRTC`, and its `createOffer` is adapted from it

Written with the help of [Claude Code](https://claude.com/product/claude-code).

## License

MIT, see [`LICENSE`](LICENSE). `createOffer` in `ptt-camera-card.js` is adapted from go2rtc (MIT, © AlexxIT).
