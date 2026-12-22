// Stand-in for the video-rtc.js of WebRTC Camera, for the demo page: a drawn test pattern instead of a camera.
// The microphone permission is really asked, nothing is recorded or sent.
const BARS = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
const PICTURE = `<svg class="picture" viewBox="0 0 896 512" role="img" aria-label="Test pattern">
  ${BARS.map((color, i) => `<rect x="${i * 128}" width="129" height="512" fill="${color}"/>`).join('')}
  <rect y="216" width="896" height="80" fill="#000" fill-opacity=".75"/>
  <text x="448" y="268" fill="#fff" font-size="36" font-family="sans-serif" text-anchor="middle">Demo page, no camera connected</text>
</svg>`;

export class VideoRTC extends HTMLElement {
    constructor() {
        super();
        this.RECONNECT_TIMEOUT = 15000;
        this.pc = null;
        this.ws = null;
    }
    connectedCallback() {
        if (!this.video) this.oninit();
        this.onconnect();
    }
    disconnectedCallback() {}
    oninit() {
        this.video = {};
        this.innerHTML = PICTURE;
    }
    onconnect() {
        if (!this.isConnected || !this.wsURL || this.pc) return false;
        const pc = { addTransceiver() {}, createOffer: async () => ({}), setLocalDescription: async () => {} };
        this.createOffer(pc);
        this.pc = pc;
        return true;
    }
    ondisconnect() { this.pc = null; }
}
