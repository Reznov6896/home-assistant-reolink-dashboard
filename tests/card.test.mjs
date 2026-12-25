// Tests for ptt-camera-card.js, run with `node --test tests/card.test.mjs`.
// The card imports VideoRTC from WebRTC Camera (/webrtc/video-rtc.js), which only exists inside
// Home Assistant. Here it is replaced by a small stand-in that keeps the parts the card relies on
// (same names and same guards as video-rtc.js 1.6.0, shipped with WebRTC Camera 3.6.1 and 3.7.1),
// and the browser objects are faked just enough to build the card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---------- minimal DOM ----------
class FakeTarget {
    constructor() { this.listeners = {}; }
    addEventListener(type, fn) { (this.listeners[type] ||= new Set()).add(fn); }
    removeEventListener(type, fn) { this.listeners[type]?.delete(fn); }
    fire(type, ev = {}) { [...(this.listeners[type] || [])].forEach(fn => fn({ preventDefault() {}, ...ev })); }
    count(type) { return this.listeners[type]?.size || 0; }
}

let offPage = false;   // true: elements are built but not shown yet, as in a card being edited

class FakeElement extends FakeTarget {
    constructor(tag = 'div') {
        super();
        this.tagName = tag;
        this.children = [];
        this.parts = {};
        this.textContent = '';
        this.disabled = false;
        const classes = new Set();
        this.classList = {
            add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
        };
    }
    set innerHTML(html) {
        this._html = html;
        // the card only looks up these classes; `button` starts disabled like in the markup
        for (const cls of ['frame', 'button', 'label', 'help', 'onair']) this.parts['.' + cls] = new FakeElement(cls);
        this.parts['.button'].disabled = true;
    }
    get innerHTML() { return this._html; }
    querySelector(sel) { return this.parts[sel] || null; }
    appendChild(child) {
        this.children.push(child);
        if (offPage) return child;
        child.isConnected = true;
        child.connectedCallback?.();
        return child;
    }
    replaceChildren() {
        for (const child of this.children.splice(0)) { child.isConnected = false; child.disconnectedCallback?.(); }
    }
}

const registry = new Map();
globalThis.HTMLElement = FakeElement;
globalThis.customElements = {
    get: name => registry.get(name),
    define: (name, cls) => { if (registry.has(name)) throw new Error('already defined: ' + name); registry.set(name, cls); },
};
globalThis.document = Object.assign(new FakeTarget(), {
    hidden: false,
    createElement: tag => (registry.has(tag) ? new (registry.get(tag))() : new FakeElement(tag)),
});
globalThis.window = Object.assign(new FakeTarget(), { isSecureContext: true });
console.info = () => {};

// ---------- stand-in for VideoRTC (video-rtc.js) ----------
class VideoRTC extends FakeElement {
    constructor() {
        super('video-rtc');
        this.DISCONNECT_TIMEOUT = 5000;
        this.RECONNECT_TIMEOUT = 15000;
        this.mode = 'webrtc,mse,hls,mjpeg';
        this.media = 'video,audio';
        this.background = false;
        this.isConnected = false;
        this.ws = null;
        this.pc = null;
        this.video = null;
        this.opened = [];
    }
    connectedCallback() { if (!this.video) this.oninit(); this.onconnect(); }
    disconnectedCallback() { this.disconnectRequested = true; }   // real one: ondisconnect() after 5 s
    oninit() { this.video = {}; }
    onconnect() {
        if (!this.isConnected || !this.wsURL || this.ws || this.pc) return false;
        this.ws = { url: this.wsURL };
        this.opened.push(this.wsURL);
        return true;
    }
    ondisconnect() {
        this.ws = null;
        this.pc = null;
        this.video.src = '';   // like the real one, fails if oninit() never ran
    }
}
globalThis.__pttStub = { VideoRTC };

// ---------- load the card with the stand-in ----------
const here = dirname(fileURLToPath(import.meta.url));
const card = process.env.PTT_CARD || join(here, '..', 'ptt-camera-card.js');
const importLine = "import { VideoRTC } from '/webrtc/video-rtc.js';";
const source = readFileSync(card, 'utf8');
assert.ok(source.includes(importLine), 'the card must import VideoRTC from /webrtc/video-rtc.js');
const tmp = join(mkdtempSync(join(tmpdir(), 'ptt-')), 'card.mjs');
writeFileSync(tmp, source.replace(importLine, 'const { VideoRTC } = globalThis.__pttStub;'));
await import(pathToFileURL(tmp).href);

const VideoRTCPTT = registry.get('video-rtc-ptt');
const PttCameraCard = registry.get('ptt-camera-card');

// ---------- helpers ----------
function fakeTrack() {
    return { enabled: true, stopped: false, stop() { this.stopped = true; } };
}
function fakePc() {
    return {
        transceivers: [],
        addTransceiver(what, opts) { this.transceivers.push([typeof what === 'string' ? what : 'mic', opts.direction]); },
        async createOffer() { return { type: 'offer' }; },
        async setLocalDescription() {},
    };
}
function withMicrophone(impl) {
    Object.defineProperty(globalThis, 'navigator', {
        value: { mediaDevices: { getUserMedia: impl } }, configurable: true, writable: true,
    });
}
// Same order as VideoRTC.onwebrtc: createOffer(pc) is called, then this.pc = pc is set
// while the offer is still being built.
function offer(v, pc = fakePc()) {
    const done = v.createOffer(pc);
    v.pc = pc;
    return done;
}
function player() {
    const v = new VideoRTCPTT();
    v.oninit();
    v.media = 'video,audio,microphone';
    v.states = [];
    v.onMicState = (s) => v.states.push(s);
    return v;
}

// ---------- tests ----------
test('setConfig needs the go2rtc stream name', () => {
    const c = new PttCameraCard();
    assert.throws(() => c.setConfig({}), /url/);
    assert.doesNotThrow(() => c.setConfig({ url: 'living_room' }));
});

test('the card picker starts from a config the card accepts', () => {
    assert.doesNotThrow(() => new PttCameraCard().setConfig(PttCameraCard.getStubConfig()));
});

test('changing url closes the stream and opens the other one, same url changes nothing', async () => {
    const t = fakeTrack();
    withMicrophone(async () => ({ getTracks: () => [t] }));
    const c = new PttCameraCard();
    c.setConfig({ url: 'living_room' });
    c.hass = { callWS: async () => ({ path: '/api/webrtc/ws?authSig=x' }), hassUrl: p => 'https://ha' + p };
    await new Promise(r => setImmediate(r));
    const player = () => c.children[0].querySelector('.frame').children[0];
    const first = player();
    await offer(first);
    c.children[0].querySelector('.button').fire('pointerdown');
    c.setConfig({ url: 'living_room', other: 1 });
    assert.equal(player(), first);
    assert.equal(t.enabled, true);

    c.setConfig({ url: 'garden' });
    await new Promise(r => setImmediate(r));
    assert.equal(t.stopped, true, 'the microphone of the old stream is released');
    assert.equal(first.ws, null);
    assert.equal(c.children.length, 1);
    assert.deepEqual(player().opened, ['wss://ha/api/webrtc/ws?authSig=x&url=garden']);
    assert.equal(window.count('pagehide'), 1, 'one set of page listeners');
    c.disconnectedCallback();
    assert.equal(window.count('pagehide'), 0);
});

test('changing url on a card that has never been shown', () => {
    const c = new PttCameraCard();
    c.setConfig({ url: 'living_room' });
    offPage = true;
    try {
        c.hass = {};
        assert.doesNotThrow(() => c.setConfig({ url: 'garden' }));
    } finally {
        offPage = false;
    }
    assert.equal(c.children.length, 1);
    assert.equal(c.config.url, 'garden');
    c.disconnectedCallback();
});

test('the microphone is negotiated muted, sendonly, next to recvonly video and audio', async () => {
    window.isSecureContext = true;
    const t = fakeTrack();
    withMicrophone(async () => ({ getTracks: () => [t] }));
    const v = player();
    const pc = fakePc();
    await offer(v, pc);
    assert.equal(t.enabled, false);
    assert.deepEqual(pc.transceivers, [['mic', 'sendonly'], ['video', 'recvonly'], ['audio', 'recvonly']]);
    assert.deepEqual(v.states, ['ready']);
    assert.equal(v.talk(true), 1);
    assert.equal(t.enabled, true);
    v.talk(false);
    assert.equal(t.enabled, false);
});

test('an insecure context is reported, not skipped silently', async () => {
    window.isSecureContext = false;
    let asked = false;
    withMicrophone(async () => { asked = true; return { getTracks: () => [] }; });
    const v = player();
    await offer(v);
    assert.deepEqual(v.states, ['insecure']);
    assert.equal(asked, false);
    window.isSecureContext = true;
});

test('a denied permission is reported as such', async () => {
    withMicrophone(async () => { const e = new Error('no'); e.name = 'NotAllowedError'; throw e; });
    const v = player();
    await offer(v);
    assert.deepEqual(v.states, ['denied']);
});

test('leaving the page mutes at once but keeps the track until the real disconnection', async () => {
    const t = fakeTrack();
    withMicrophone(async () => ({ getTracks: () => [t] }));
    const v = player();
    await offer(v);
    v.talk(true);
    v.disconnectedCallback();
    assert.equal(t.enabled, false, 'muted right away');
    assert.equal(t.stopped, false, 'a card back within 5 s must keep a working microphone');
    assert.equal(v.talk(true), 1);
    v.ondisconnect();
    assert.equal(t.stopped, true);
    assert.equal(v.talk(true), 0);
    assert.equal(v.states.at(-1), 'connecting', 'button disabled until the next offer');
});

test('a microphone granted after the connection closed is stopped, not kept', async () => {
    const t = fakeTrack();
    let v;
    withMicrophone(async () => { await null; v.pc = null; return { getTracks: () => [t] }; });   // closed while asking
    v = player();
    await offer(v);
    assert.equal(t.stopped, true);
    assert.equal(v.talk(true), 0);
    assert.deepEqual(v.states, ['connecting']);
});

test('a new offer drops the tracks of the previous connection', async () => {
    const first = fakeTrack();
    const second = fakeTrack();
    const tracks = [first, second];
    withMicrophone(async () => ({ getTracks: () => [tracks.shift()] }));
    const v = player();
    await offer(v);
    await offer(v);
    assert.equal(first.stopped, true);
    assert.equal(v.talk(true), 1);
    assert.equal(second.enabled, true);
});

test('every connection signs a fresh URL', async () => {
    const v = new VideoRTCPTT();
    v.oninit();
    let n = 0;
    v.signer = async () => 'wss://ha/api/webrtc/ws?authSig=' + (++n);
    v.isConnected = true;
    assert.equal(v.onconnect(), true);
    assert.equal(v.onconnect(), false, 'no second signature while one is running');
    await new Promise(r => setImmediate(r));
    v.ondisconnect();
    v.onconnect();
    await new Promise(r => setImmediate(r));
    assert.deepEqual(v.opened, ['wss://ha/api/webrtc/ws?authSig=1', 'wss://ha/api/webrtc/ws?authSig=2']);
});

test('a signing failure is shown and retried', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const v = new VideoRTCPTT();
    let calls = 0;
    const errors = [];
    v.signer = async () => { calls++; throw new Error('offline'); };
    v.onStreamError = (e) => errors.push(String(e));
    v.isConnected = true;
    v.onconnect();
    await new Promise(r => setImmediate(r));
    assert.deepEqual(errors, ['Error: offline']);
    t.mock.timers.tick(v.RECONNECT_TIMEOUT);
    assert.equal(calls, 2);
});

test('"MIC ON" goes away when the connection drops while talking', async () => {
    const tracks = [fakeTrack(), fakeTrack()];
    const [t, later] = tracks;
    withMicrophone(async () => ({ getTracks: () => [tracks.shift()] }));
    const c = new PttCameraCard();
    c.setConfig({ url: 'living_room' });
    let offline = false;
    c.hass = {
        callWS: async () => { if (offline) throw new Error('offline'); return { path: '/api/webrtc/ws?authSig=x' }; },
        hassUrl: p => 'https://ha' + p,
    };
    await new Promise(r => setImmediate(r));
    const button = c.children[0].querySelector('.button');
    const onair = c.children[0].querySelector('.onair');
    const video = c.children[0].querySelector('.frame').children[0];
    const lost = () => { video.ws = null; video.pc = null; video.onconnect(); };   // what VideoRTC does on "failed"
    await offer(video);
    button.fire('pointerdown');
    assert.equal(onair.classList.contains('on'), true);

    lost();
    assert.equal(onair.classList.contains('on'), false, 'right away, before the new connection');
    assert.equal(t.enabled, false);
    assert.equal(button.disabled, true);

    // connected again, still holding the button: the new track is muted, the display says so
    await new Promise(r => setImmediate(r));
    await offer(video);
    assert.equal(later.enabled, false);
    assert.equal(onair.classList.contains('on'), false);
    assert.equal(button.disabled, false);

    button.fire('pointerdown');
    offline = true;
    lost();
    await new Promise(r => setImmediate(r));
    assert.equal(onair.classList.contains('on'), false);
    assert.equal(c.children[0].querySelector('.label').textContent, 'Stream unavailable');
    clearTimeout(video.reconnectTID);
    c.disconnectedCallback();
});

test('the button talks only while held, and page-level listeners follow the card', async () => {
    const t = fakeTrack();
    withMicrophone(async () => ({ getTracks: () => [t] }));
    const c = new PttCameraCard();
    c.setConfig({ url: 'living_room' });
    c.hass = { callWS: async () => ({ path: '/api/webrtc/ws?authSig=x' }), hassUrl: p => 'https://ha' + p };
    await new Promise(r => setImmediate(r));
    const haCard = c.children[0];
    const button = haCard.querySelector('.button');
    const video = haCard.querySelector('.frame').children[0];
    await offer(video);
    assert.equal(button.disabled, false);

    let prevented = false;
    button.fire('contextmenu', { preventDefault() { prevented = true; } });
    assert.equal(prevented, true, 'long press must not open the context menu');

    button.fire('pointerdown');
    assert.equal(t.enabled, true);
    button.fire('pointerleave');
    assert.equal(t.enabled, false);

    button.fire('keydown', { key: 'a' });
    assert.equal(t.enabled, false);
    for (const key of [' ', 'Enter']) {
        button.fire('keydown', { key });
        button.fire('keydown', { key, repeat: true });
        assert.equal(t.enabled, true, 'held with the keyboard');
        button.fire('keyup', { key });
        assert.equal(t.enabled, false);
    }

    button.fire('pointerdown');
    document.hidden = true;
    document.fire('visibilitychange');
    document.hidden = false;
    assert.equal(t.enabled, false, 'hidden tab = muted');

    assert.equal(document.count('visibilitychange'), 1);
    assert.equal(window.count('pagehide'), 1);
    c.disconnectedCallback();
    assert.equal(document.count('visibilitychange'), 0, 'listeners removed with the card');
    assert.equal(window.count('pagehide'), 0);
    c.connectedCallback();
    assert.equal(document.count('visibilitychange'), 1, 'and added back when it returns');
    c.disconnectedCallback();
});

test('a microphone unplugged while the card is open is reported', async () => {
    const t = fakeTrack();
    withMicrophone(async () => ({ getTracks: () => [t] }));
    const v = player();
    await offer(v);
    t.onended?.();
    assert.equal(v.states.at(-1), 'no-track');
});
