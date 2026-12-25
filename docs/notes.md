# Notes

## What leaves your network

The camera is controlled through its local HTTP API (the integration's), and recordings stay on the server. The dashboard works with P2P disabled in the camera, the camera clock synced to a local NTP server and Reolink's domains blocked at the DNS (AdGuard Home).

Two things go out:

- WebRTC asks public STUN servers (Cloudflare and Google) for your public address, to work away from home. go2rtc does it because of the `stun:8555` line of [`go2rtc.yaml`](../go2rtc.yaml), and the player of WebRTC Camera does it in the browser. Home Assistant's own player, used by the preview, has a STUN server too. They see your IP address, the picture and the sound don't go through them. If you only use the card at home, or over a VPN, remove `stun:8555`; the browser still asks.
- The *Phone notifications* and *Email alerts* tiles are functions of the camera. Phone notifications arrive in the Reolink app through Reolink's servers, emails go through the mail server you set. Turn both off if you don't want that. They can't work once the camera is blocked from the internet.

## Push-to-talk card

The camera has two-way audio: an RTSP `DESCRIBE` with `Require: www.onvif.org/ver20/backchannel` exposes an extra `sendonly` audio track (PCMU). go2rtc carries it (`#backchannel=1`).

WebRTC Camera 3.6.1 opens the microphone as soon as the card is displayed and keeps it open, with no button. [`ptt-camera-card.js`](../ptt-camera-card.js) extends go2rtc's `VideoRTC`:

- negotiates the microphone once, **muted**, and unmutes it only while the button is held;
- mutes on every exit path: release, pointer leaving the button, tab hidden, page closed;
- keeps the microphone working when the card comes back within the 5 s VideoRTC waits before closing (dashboard re-render, tab hidden then shown), and only releases it on the real disconnection;
- signs a fresh stream URL on every reconnection (signed URLs expire after 30 s);
- forces WebRTC (the microphone doesn't exist in the MSE fallback);
- reports the failure on screen (insecure context, permission denied, no input device, microphone unplugged) instead of failing silently.

Home Assistant 2026.12 also has two-way audio for camera entities, as a Labs preview feature that needs HTTPS and WebRTC, and the Reolink integration declares it for cameras that support it on the RTSP protocol. Not tried on the E1 Pro. The card doesn't depend on it.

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

## Privacy mode, passwords and logs

- Privacy mode shuts down the camera's API and streams: almost every entity of the camera becomes `unavailable` (the integration docs say so too) and the logs fill with demux/timeout errors. Check the switch before you look for a fault.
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
