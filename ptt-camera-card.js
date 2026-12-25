/**
 * ptt-camera-card.js: camera live view with a HOLD-TO-TALK button.
 *
 * DEPENDENCIES (not redistributed here)
 *   - go2rtc (AlexxIT, MIT): https://github.com/AlexxIT/go2rtc
 *     `VideoRTC` comes from its `video-rtc.js` module; `createOffer` below is adapted from it.
 *   - WebRTC Camera integration (AlexxIT, MIT): https://github.com/AlexxIT/WebRTC
 *     Serves `video-rtc.js` under /webrtc/ and signs the stream connection.
 *
 * WHY
 *   `custom:webrtc-camera` (3.6.1) has no microphone button: as soon as `media` contains
 *   `microphone`, it opens the microphone and keeps it open while the page is displayed.
 *   Here the microphone is negotiated ONCE, left MUTED (`track.enabled = false`), and the
 *   button only unmutes it while held.
 *
 * ALSO FIXES: silent failure
 *   In video-rtc.js, `getUserMedia` sits in `try { } catch (e) { console.warn(e) }`: outside a
 *   secure context (http:// on an IP address), `navigator.mediaDevices` does not exist, the
 *   microphone is skipped silently and the video keeps playing. Here the failure is shown on screen.
 *
 * USAGE
 *   Dashboard resource (JavaScript module): /local/ptt-camera-card.js
 *   (added automatically when installed through HACS as a custom "Dashboard" repository)
 *   Card:  type: custom:ptt-camera-card
 *          url: <go2rtc stream name, the one carrying the backchannel>
 *
 * /config/www is served WITHOUT authentication: this file must not contain any secret.
 * The stream goes through `/api/webrtc/ws`, signed by Home Assistant.
 */

import { VideoRTC } from '/webrtc/video-rtc.js';

/** VideoRTC, with the microphone negotiated MUTED and controllable. */
class VideoRTCPTT extends VideoRTC {
    constructor() {
        super();
        this.micTracks = [];
        this.onMicState = null;   // callback to the card
    }

    async createOffer(pc) {
        // Same logic as the parent class, with three differences:
        // tracks are KEPT, created MUTED, and failures are REPORTED.
        // A new offer means a new peer connection: tracks from the previous one are dead
        // (WebRTC Camera 3.7 stops them itself when the connection fails), drop them.
        this.releaseMic();
        if (this.media.indexOf('microphone') >= 0) {
            if (!window.isSecureContext || !navigator.mediaDevices) {
                this.onMicState?.('insecure');
            } else {
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    if (this.pc !== pc) {
                        // disconnected while the browser was asking: don't keep a live microphone
                        stream.getTracks().forEach(track => track.stop());
                        throw Object.assign(new Error('disconnected'), { name: 'Disconnected' });
                    }
                    stream.getTracks().forEach(track => {
                        track.enabled = false;                       // muted by default
                        track.onended = () => this.onMicState?.('no-track');   // unplugged
                        this.micTracks.push(track);
                        pc.addTransceiver(track, { direction: 'sendonly' });
                    });
                    this.onMicState?.(this.micTracks.length ? 'ready' : 'no-track');
                } catch (e) {
                    if (e && e.name === 'Disconnected') this.onMicState?.('connecting');
                    else this.onMicState?.(e && e.name === 'NotAllowedError' ? 'denied' : 'error', e);
                }
            }
        }

        for (const kind of ['video', 'audio']) {
            if (this.media.indexOf(kind) >= 0) {
                pc.addTransceiver(kind, { direction: 'recvonly' });
            }
        }

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        return offer;
    }

    /** Sign a FRESH stream URL on every (re)connection, like AlexxIT's webrtc-camera.js.
     *  `auth/sign_path` URLs are only valid for 30 s (Home Assistant default). Signing once, when the
     *  card was created, meant every reconnection (back to the app, screen on again, tab hidden > 5 s,
     *  camera leaving privacy mode) replayed an expired URL: HA refused it ("invalid authentication"
     *  on /api/webrtc/ws) and the picture never came back (VideoRTC retries every 15 s with the same URL). */
    onconnect() {
        if (!this.signer) return super.onconnect();
        if (!this.isConnected || this.ws || this.pc || this.signing) return false;
        this.onMicState?.('connecting');   // no connection any more: the microphone reaches nobody
        this.signing = true;
        this.signer().then(url => {
            this.signing = false;
            this.wsURL = url;
            super.onconnect();
        }).catch(e => {
            this.signing = false;
            if (this.onStreamError) this.onStreamError(e);
            // retry at VideoRTC's pace (every 15 s) while the card is shown
            if (this.isConnected && !this.reconnectTID) {
                this.reconnectTID = setTimeout(() => { this.reconnectTID = 0; this.onconnect(); }, this.RECONNECT_TIMEOUT);
            }
        });
        return true;
    }

    /** Black background while loading (without a poster, the Android WebView draws its grey video icon). */
    oninit() {
        super.oninit();
        this.video.poster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    }

    talk(active) {
        let n = 0;
        this.micTracks.forEach(t => { t.enabled = active; n++; });
        return n;
    }

    releaseMic() {
        this.micTracks.forEach(t => t.stop());
        this.micTracks = [];
    }

    /** Safety net: when the element leaves the page, the microphone is muted RIGHT AWAY. */
    disconnectedCallback() {
        this.talk(false);
        super.disconnectedCallback();
    }

    /** Tracks are only stopped on the real disconnection. VideoRTC waits 5 s (DISCONNECT_TIMEOUT)
     *  before closing, and keeps the connection if the element comes back in time (dashboard
     *  re-render, tab hidden then shown); the microphone has to keep working in that case. */
    ondisconnect() {
        this.releaseMic();
        this.onMicState?.('connecting');   // button disabled until the next offer has a microphone
        return super.ondisconnect();
    }
}

if (!customElements.get('video-rtc-ptt')) customElements.define('video-rtc-ptt', VideoRTCPTT);

const MESSAGES = {
    'ready':    ['Hold to talk', ''],
    'connecting': ['Connecting…', ''],
    'insecure': ['Microphone unavailable',
        'Browsers only allow the microphone in a secure context. Open Home Assistant over HTTPS (mobile app included). Chrome workaround: add the Home Assistant address to chrome://flags/#unsafely-treat-insecure-origin-as-secure, then restart Chrome.'],
    'denied':   ['Microphone denied', 'Permission was denied. Click the icon left of the address bar to grant it again.'],
    'no-track': ['No microphone found', 'The browser exposes no audio input device.'],
    'error':    ['Microphone error', ''],
};

class PttCameraCard extends HTMLElement {
    setConfig(config) {
        if (!config || !config.url) {
            throw new Error('ptt-camera-card: missing `url` (go2rtc stream name)');
        }
        const moved = this._mounted && this.config.url !== config.url;
        this.config = config;
        if (moved) {   // another stream: close this one now, start again from a new player
            this.disconnectedCallback();
            if (this._video.video) this._video.ondisconnect();   // no player inside yet if the card was never shown
            this.replaceChildren();
            this._build();
        }
    }

    /** What the card picker starts from: the stream name of go2rtc.yaml. */
    static getStubConfig() { return { url: 'living_room' }; }

    set hass(hass) {
        this._hass = hass;
        if (!this._mounted) { this._mounted = true; this._build(); }
    }

    getCardSize() { return 6; }

    async _build() {
        const card = document.createElement('ha-card');
        card.innerHTML = `
            <style>
              .frame { position: relative; background: #000; border-radius: var(--ha-card-border-radius, 12px); overflow: hidden; }
              .frame video { width: 100%; display: block; }
              .bar { display: flex; align-items: center; gap: 12px; padding: 10px 12px; }
              .button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 10px;
                        padding: 16px; border: none; border-radius: 10px; cursor: pointer;
                        font-size: 1.05em; font-weight: 600; user-select: none; -webkit-user-select: none;
                        touch-action: none; background: var(--primary-color); color: #fff;
                        transition: background .12s, transform .12s; }
              .button[disabled] { background: var(--disabled-color, #555); cursor: not-allowed; }
              .button.talking { background: #d32f2f; transform: scale(0.99); }
              .help { padding: 0 12px 12px; font-size: .85em; color: var(--secondary-text-color); }
              .onair { position: absolute; top: 10px; left: 10px; display: none; align-items: center; gap: 8px;
                       background: rgba(211,47,47,.92); color: #fff; padding: 6px 12px; border-radius: 999px;
                       font-size: .85em; font-weight: 700; letter-spacing: .04em; }
              .onair.on { display: flex; }
              .dot { width: 10px; height: 10px; border-radius: 50%; background: #fff; animation: blink 1s infinite; }
              @keyframes blink { 50% { opacity: .25; } }
            </style>
            <div class="frame">
              <div class="onair"><span class="dot"></span>MIC ON</div>
            </div>
            <div class="bar">
              <button class="button" disabled>
                <ha-icon icon="mdi:microphone"></ha-icon><span class="label">Connecting…</span>
              </button>
            </div>
            <div class="help"></div>`;
        this.appendChild(card);

        const frame  = card.querySelector('.frame');
        const button = card.querySelector('.button');
        const label  = card.querySelector('.label');
        const help   = card.querySelector('.help');
        const onair  = card.querySelector('.onair');

        const video = this._video = document.createElement('video-rtc-ptt');
        // WebRTC is FORCED: the microphone only exists there. With an `mse` fallback,
        // a page that falls back to MSE would show a button that does NOTHING.
        video.mode = 'webrtc';
        video.media = 'video,audio,microphone';
        video.background = false;
        // Sign on EVERY connection (VideoRTCPTT.onconnect). Set BEFORE inserting the element,
        // because inserting it starts the first connection.
        video.signer = async () => {
            const data = await this._hass.callWS({ type: 'auth/sign_path', path: '/api/webrtc/ws' });
            return 'ws' + this._hass.hassUrl(data.path).substring(4) + '&url=' + encodeURIComponent(this.config.url);
        };
        video.onStreamError = (e) => { close(); label.textContent = 'Stream unavailable'; help.textContent = String(e); };
        frame.appendChild(video);

        video.onMicState = (state, err) => {
            close();   // a new connection starts muted, even if the button is still held
            const [title, detail] = MESSAGES[state] || ['Microphone: ' + state, ''];
            label.textContent = title;
            help.textContent = detail || (err ? String(err) : '');
            button.disabled = state !== 'ready';
        };

        // --- press / release ---
        const open = (e) => {
            if (button.disabled) return;
            e.preventDefault();
            if (video.talk(true) > 0) { button.classList.add('talking'); onair.classList.add('on'); }
        };
        const close = () => {
            video.talk(false);
            button.classList.remove('talking');
            onair.classList.remove('on');
        };
        button.addEventListener('pointerdown', open);
        // keyboard: hold Space or Enter
        const key = (fn) => (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) fn(e); };
        button.addEventListener('keydown', key(open));
        button.addEventListener('keyup', key(close));
        // a long press on Android opens the context menu, which cancels the pointer and cuts the talk
        button.addEventListener('contextmenu', e => e.preventDefault());
        // Every exit path mutes the microphone: release, leaving the button, lost pointer,
        // tab switch, page closed.
        ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach(
            ev => button.addEventListener(ev, close));
        this._close = close;
        this._onVisibility = () => { if (document.hidden) close(); };
        this._listen();

        // --- open the stream: VideoRTCPTT.onconnect signs a fresh URL on every connection ---
        video.onconnect();
    }

    // Page-level listeners follow the card: removed when it leaves the page, added back if it returns.
    _listen() {
        if (!this._close || this._listening) return;
        this._listening = true;
        document.addEventListener('visibilitychange', this._onVisibility);
        window.addEventListener('pagehide', this._close);
    }

    connectedCallback() { this._listen(); }

    disconnectedCallback() {
        if (!this._listening) return;
        this._listening = false;
        this._close();
        document.removeEventListener('visibilitychange', this._onVisibility);
        window.removeEventListener('pagehide', this._close);
    }
}

if (!customElements.get('ptt-camera-card')) customElements.define('ptt-camera-card', PttCameraCard);

window.customCards = window.customCards || [];
window.customCards.push({
    type: 'ptt-camera-card',
    name: 'Camera with push-to-talk',
    description: 'go2rtc WebRTC stream + hold-to-talk microphone.',
});

console.info('%c PTT-CAMERA-CARD %c 1.4.0 ', 'background:#d32f2f;color:#fff', '');
