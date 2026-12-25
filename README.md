# Reolink PTZ camera dashboard for Home Assistant, with push-to-talk over go2rtc and WebRTC

A Home Assistant dashboard for a Reolink PTZ camera with two-way audio (push-to-talk) through go2rtc and WebRTC: live view, PTZ pad, guard position, detection settings, siren, snapshots and clips. It runs on your network, with no Reolink account. Two things can still go out, see [what leaves your network](docs/notes.md#what-leaves-your-network).

You get a card, a dashboard and a package of scripts. The dashboard needs a Reolink device named `Living room` and [English entity names](docs/entities.md). Tested on a Reolink E1 Pro.

## The push-to-talk card

![Push-to-talk card with the button held down and the MIC ON badge](screenshots/push-to-talk.png)

Hold the button to talk through the camera, release it to mute. The microphone is muted when the page opens, and on every way out: release, finger leaving the button, tab hidden, page closed. If the browser has no microphone to give, the card says why.

Home Assistant 2026.12 has two-way audio of its own for camera entities, as a preview feature under Settings > System > Labs. It needs HTTPS and WebRTC, and the Reolink integration offers it for cameras that support it over RTSP. It hasn't been tested with the E1 Pro. Have a look at it before you install this card, it may be all you need.

It works without the rest of this repo. It uses no Reolink entity, only a go2rtc stream with an audio backchannel. The E1 Pro is the only camera it was tested with. For the card alone, do steps 3 to 5 of the [installation](#installation), open Home Assistant over HTTPS, and add:

```yaml
type: custom:ptt-camera-card
url: living_room   # go2rtc stream name, the one with the backchannel source
```

To try it without a camera, run `python3 -m http.server` in this folder and open `http://localhost:8000/demo/`. It's the real card with a drawn picture, the one of the screenshot. The browser asks for the microphone, but nothing is recorded or sent.

How it works: [notes](docs/notes.md#push-to-talk-card).

## The dashboard

![Home Assistant dashboard for a Reolink PTZ camera: PTZ pad, detection, siren and capture controls (French UI)](screenshots/dashboard-controls.jpg)

<details>
<summary>The whole page (live view hidden)</summary>

![Whole dashboard page, live view hidden](screenshots/dashboard-full.jpg)

</details>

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
2. Reolink integration: Home Assistant makes the entity IDs in its own language. If it doesn't run in English, switch it to English before you add the camera (Settings > System > General) and switch it back after. The IDs stay. Camera already added: see [entity names](docs/entities.md).

   Then enable the entities *Clear* and *Snapshots clear*, off by default. The captures use them.
3. go2rtc: add the stream of [`go2rtc.yaml`](go2rtc.yaml) and replace `USER`, `PASSWORD`, `CAMERA_IP`, `SERVER_IP` and both `CHANGE_ME`. It has two sources, the second one carries the microphone.
4. WebRTC Camera: install version 3.6.1 from HACS, the only one the card was tested with. In the download window, open *Need a different version?* and pick `v3.6.1` under *Release*. If you already have a newer one, *Redownload* in the menu of its page opens the same window. HACS then offers 3.7.1 as an update, see [the limits](#compatibility-and-limits).

   Then give it the address of your go2rtc, with the username and password you chose in step 3: `http://USERNAME:PASSWORD@SERVER_IP:1984`. Without them go2rtc answers 401 and WebRTC Camera says it can't connect. Use only letters and digits, they are part of an address. If Home Assistant reaches go2rtc on `http://localhost:1984` (same machine, both on the host network), give that instead, it needs no password.

   Home Assistant keeps the address in plain text in `.storage/core.config_entries`, so the password is in your backups too. The browser never gets it.
5. Card: add this repository to HACS as a custom repository of type *Dashboard*. Or copy [`ptt-camera-card.js`](ptt-camera-card.js) to `/config/www/` and add `/local/ptt-camera-card.js` as a dashboard resource (JavaScript module).
6. Scripts and automation: copy [`configuration.yaml`](configuration.yaml), [`scripts.yaml`](scripts.yaml) and [`automations.yaml`](automations.yaml) to a new folder `/config/reolink/`, and add this to your own `configuration.yaml`:

   ```yaml
   homeassistant:
     packages:
       reolink_dashboard: !include reolink/configuration.yaml
   ```

   If you already have `packages: !include_dir_named packages`, keep it and make a file `packages/reolink_dashboard.yaml` with a single line, `!include ../reolink/configuration.yaml`.
7. Dashboard: [`dashboard.yaml`](dashboard.yaml) is a complete YAML-mode dashboard. Use it as its own dashboard, or copy its two views under `views:` of yours. Replace `/lovelace/` in the two `navigation_path` lines with your dashboard path. If you have a door sensor, uncomment its tile in the Detection section and put your entity in it.
8. Restart Home Assistant.

If your camera isn't named `Living room`, change the prefix before you copy the files, for example `sed -i 's/living_room_/front_yard_/g' dashboard.yaml scripts.yaml automations.yaml`. The stream name can stay: leave `go2rtc.yaml` and the `url:` of the card as they are.

Snapshots and clips go to `/media/reolink`, a folder Home Assistant makes itself. If you run the Home Assistant container yourself, map a folder of the host to `/media`. Otherwise the files stay inside the container and are lost when it is replaced, at the next update for example. If you set `media_dirs` in your configuration, add `/media/reolink` to `allowlist_external_dirs`.

## Compatibility and limits

- Tested with one camera: a Reolink E1 Pro (indoor PTZ, the integration shows it as `E Series E330`), firmware v3.1.0.4417.
- The changes since 1.3.0 are covered by the tests, with a fake camera. They were run in a separate Home Assistant with a test video, not on the camera yet.
- Other Reolink PTZ cameras use the same entity names (in English) when they have the feature. A tile for a feature your camera lacks shows a warning instead: remove it. Not tested on other models.
- Dual-lens cameras and NVR channels get other entity names (the integration adds `lens 0` / `lens 1`), so the files need editing there.
- The card relies on WebRTC Camera's `video-rtc.js`. It runs on 3.6.1. Version 3.7.1 keeps the methods the card overrides (`createOffer`, `onconnect`, `ondisconnect`, `oninit`), checked in its source but not run.
- Over plain `http://` browsers don't expose the microphone; the card says so on the screen.
- Privacy mode is not restored if the server loses power during a capture: Home Assistant only saves the state of helpers every 15 minutes and when it stops normally.
- After a clip that failed because the stream sent nothing, the next one fails too until the stream has been back for about 2 minutes: Home Assistant is still holding the first recording. The notification says so.

## More

- [Entity names](docs/entities.md): the list the files expect, and how to get them in another language.
- [Notes](docs/notes.md): what leaves your network, streams, PTZ pulses, captures, how the card works, passwords in the logs.
- [Changelog](CHANGELOG.md)

## Checks

Each push runs markdownlint, a link check, yamllint, `node --check`, ruff, the card's tests (`node --test tests/card.test.mjs`), the snapshot and clip scripts and the automation run in a Home Assistant test instance with a fake camera (`tests/test_scripts.py`), a consistency check of the YAML files (`python3 tests/check_config.py`: entity names against a list taken from the integration's English names in 2026.12, scripts, go2rtc stream, placeholders only) and the HACS validation.

## Credits

- [Reolink integration](https://www.home-assistant.io/integrations/reolink/) (Home Assistant core)
- [go2rtc](https://github.com/AlexxIT/go2rtc) and [WebRTC Camera](https://github.com/AlexxIT/WebRTC) by AlexxIT (MIT): `ptt-camera-card.js` extends `VideoRTC`, and its `createOffer` is adapted from it

Written with the help of [Claude Code](https://claude.com/product/claude-code).

## License

MIT, see [`LICENSE`](LICENSE). `createOffer` in `ptt-camera-card.js` is adapted from go2rtc (MIT, © AlexxIT).
