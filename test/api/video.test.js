// Exercises `src/api/video.ts` directly because stream dispatch runs on the main thread.
import { newSharedArray } from "../testUtils/sharedArray";

const hlsInstances = [];
let hlsSupported = true;

class MockHls {
    static isSupported = vi.fn(() => hlsSupported);
    static Events = {
        ERROR: "hlsError",
        MANIFEST_LOADED: "hlsManifestLoaded",
        FRAG_LOADED: "hlsFragLoaded",
        FRAG_CHANGED: "hlsFragChanged",
        MEDIA_ENDED: "hlsMediaEnded",
    };
    static ErrorTypes = {
        MEDIA_ERROR: "mediaError",
        NETWORK_ERROR: "networkError",
    };

    constructor() {
        this.loadSource = vi.fn();
        this.attachMedia = vi.fn();
        this.detachMedia = vi.fn();
        this.destroy = vi.fn();
        this.on = vi.fn();
        this.audioTracks = [];
        this.subtitleTracks = [];
        hlsInstances.push(this);
    }
}

vi.mock("hls.js", () => ({ default: MockHls }));

const listeners = new Map();
const attributes = new Map();
const srcAssignments = [];
let currentSrc = "";

const fakePlayer = {
    get src() {
        return currentSrc;
    },
    set src(value) {
        currentSrc = value;
        srcAssignments.push(value);
        attributes.set("src", value);
    },
    muted: false,
    defaultMuted: false,
    currentTime: 0,
    duration: Number.NaN,
    paused: true,
    buffered: { length: 0, start: () => 0, end: () => 0 },
    textTracks: [],
    addEventListener(type, handler) {
        const handlers = listeners.get(type) ?? new Set();
        handlers.add(handler);
        listeners.set(type, handlers);
    },
    getAttribute(name) {
        return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
        attributes.set(name, value);
    },
    removeAttribute(name) {
        attributes.delete(name);
        if (name === "src") {
            currentSrc = "";
        }
    },
    canPlayType: vi.fn(() => ""),
    load: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
};

function firePlayerEvent(type, event = {}) {
    for (const handler of [...(listeners.get(type) ?? [])]) {
        handler({ type, ...event });
    }
}

globalThis.document = {
    getElementById: (id) => (id === "player" ? fakePlayer : null),
};

const { resolveStreamFormat, initVideoModule, addVideoPlaylist, handleVideoEvent, resetVideo } = await import(
    "../../src/api/video.ts"
);
const { DataBufferIndex, DataBufferSize } = await import("../../src/core/common.ts");

const sharedArray = newSharedArray(DataBufferIndex + DataBufferSize);
const deviceInfo = {
    locale: "en_US",
    audioLanguage: "en_US",
    captionLanguage: "en_US",
    minVideoBufferMs: 0,
};

describe("resolveStreamFormat", () => {
    test.each([
        ["empty string with .m3u8", "", "https://cdn.example.com/live/master.m3u8"],
        ["undefined with .m3u8", undefined, "https://cdn.example.com/live/master.m3u8"],
        ["null with .m3u8", null, "https://cdn.example.com/live/master.m3u8"],
        ["whitespace-only with .m3u8", "   ", "https://cdn.example.com/live/master.m3u8"],
        ["uppercase extension", "", "https://cdn.example.com/vod/INDEX.M3U8"],
        [
            "mixed-case extension with query and hash",
            "",
            "https://cdn.example.com/vod/Index.M3u8?token=abc&ext=.mp4#t=30",
        ],
        ["hash before query string", "", "https://cdn.example.com/stream.m3u8#frag?q=1"],
        ["path-prefix proxy URL", "", "https://proxy.example.com/https://cdn.example.com/stream.m3u8?sig=1"],
        ["pkg:/ URL", "", "pkg:/videos/stream.m3u8"],
        ["relative URL with query", "", "/live/stream.m3u8?a=1"],
    ])("infers 'hls' for %s", (_label, streamFormat, url) => {
        expect(resolveStreamFormat(streamFormat, url)).toBe("hls");
    });

    test.each([
        ["mp4", "https://cdn.example.com/stream.m3u8", "mp4"],
        ["dash", "https://cdn.example.com/stream.m3u8", "dash"],
        ["mkv", "https://cdn.example.com/stream.m3u8", "mkv"],
        ["ism", "https://cdn.example.com/stream.m3u8", "ism"],
        ["HLS", "https://cdn.example.com/video.mp4", "HLS"],
        [" MP4 ", "https://cdn.example.com/stream.m3u8", "MP4"],
    ])("preserves explicit streamFormat '%s' (trimmed without changing case)", (streamFormat, url, expected) => {
        expect(resolveStreamFormat(streamFormat, url)).toBe(expected);
    });

    test.each([
        ["mp4 URL", "", "https://cdn.example.com/video.mp4"],
        ["mkv URL", "", "https://cdn.example.com/video.mkv"],
        ["mpd URL (not inferred)", "", "https://cdn.example.com/manifest.mpd"],
        ["extensionless URL", "", "https://cdn.example.com/stream"],
        [".m3u8 only in query", "", "https://cdn.example.com/video.mp4?next=a.m3u8"],
        [".m3u8 only in hash", "", "https://cdn.example.com/video.mp4#a.m3u8"],
        ["m3u8 directory segment", "", "https://cdn.example.com/m3u8/video.mp4"],
        [".m3u8 followed by .mp4", "", "https://cdn.example.com/a.m3u8.mp4"],
        [".m3u8 followed by segment", "", "https://cdn.example.com/a.m3u8/seg.ts"],
        [".m3u8 as hostname", "", "https://example.m3u8"],
        ["trailing slash after .m3u8", "", "https://cdn.example.com/a.m3u8/"],
        ["empty URL", "", ""],
        ["missing URL", undefined, undefined],
    ])("returns '' for %s", (_label, streamFormat, url) => {
        expect(resolveStreamFormat(streamFormat, url)).toBe("");
    });
});

describe("video player streamFormat dispatch", () => {
    beforeAll(() => {
        initVideoModule(sharedArray, deviceInfo);
    });

    beforeEach(() => {
        hlsSupported = true;
        resetVideo();
        hlsInstances.length = 0;
        srcAssignments.length = 0;
        attributes.clear();
        currentSrc = "";
        MockHls.isSupported.mockClear();
        fakePlayer.canPlayType.mockReset();
        fakePlayer.canPlayType.mockReturnValue("");
        fakePlayer.load.mockClear();
        fakePlayer.play.mockClear();
        fakePlayer.pause.mockClear();
    });

    test("empty streamFormat with .m3u8 URL routes through hls.js without assigning player.src", () => {
        const url = "https://cdn.example.com/live/INDEX.M3U8?token=1#t=5";
        addVideoPlaylist([{ url, streamFormat: "", audioTrack: -1 }]);
        handleVideoEvent("video,play");

        expect(hlsInstances).toHaveLength(1);
        expect(hlsInstances[0].loadSource).toHaveBeenCalledWith(url);
        expect(hlsInstances[0].attachMedia).toHaveBeenCalledWith(fakePlayer);
        expect(srcAssignments).toEqual([]);
        expect(fakePlayer.load).not.toHaveBeenCalled();
    });

    test("missing streamFormat with .m3u8 URL routes through hls.js on prebuffer", () => {
        const url = "https://cdn.example.com/live/master.m3u8";
        addVideoPlaylist([{ url, audioTrack: -1 }]);
        handleVideoEvent("video,prebuffer");

        expect(hlsInstances).toHaveLength(1);
        expect(hlsInstances[0].loadSource).toHaveBeenCalledWith(url);
        expect(hlsInstances[0].attachMedia).toHaveBeenCalledWith(fakePlayer);
        expect(srcAssignments).toEqual([]);
    });

    test("explicit 'mp4' streamFormat with .m3u8 URL stays on native <video>", () => {
        const url = "https://cdn.example.com/live/master.m3u8";
        addVideoPlaylist([{ url, streamFormat: "mp4", audioTrack: -1 }]);
        handleVideoEvent("video,play");

        expect(hlsInstances).toHaveLength(0);
        expect(attributes.get("type")).toBe("video/mp4");
        expect(srcAssignments).toEqual([url]);
        expect(fakePlayer.load).toHaveBeenCalledTimes(1);
    });

    test("empty streamFormat with .mp4 URL stays on native <video> without type attribute", () => {
        const url = "https://cdn.example.com/vod/clip.mp4";
        addVideoPlaylist([{ url, streamFormat: "", audioTrack: -1 }]);
        handleVideoEvent("video,play");

        expect(hlsInstances).toHaveLength(0);
        expect(attributes.has("type")).toBe(false);
        expect(srcAssignments).toEqual([url]);
        expect(fakePlayer.load).toHaveBeenCalledTimes(1);
    });

    test("playlist advancement to an empty-format .m3u8 item routes through hls.js", () => {
        const firstUrl = "https://cdn.example.com/vod/intro.mp4";
        const secondUrl = "https://cdn.example.com/live/main.m3u8?session=abc";
        addVideoPlaylist([
            { url: firstUrl, streamFormat: "", audioTrack: -1 },
            { url: secondUrl, streamFormat: "", audioTrack: -1 },
        ]);
        handleVideoEvent("video,play");

        expect(hlsInstances).toHaveLength(0);
        expect(srcAssignments).toEqual([firstUrl]);

        srcAssignments.length = 0;
        fakePlayer.load.mockClear();
        firePlayerEvent("ended");

        expect(hlsInstances).toHaveLength(1);
        expect(hlsInstances[0].loadSource).toHaveBeenCalledWith(secondUrl);
        expect(hlsInstances[0].attachMedia).toHaveBeenCalledWith(fakePlayer);
        expect(srcAssignments).toEqual([]);
        expect(fakePlayer.load).not.toHaveBeenCalled();
    });

    test("uses native HLS fallback when hls.js is unsupported but browser supports mpegurl", () => {
        hlsSupported = false;
        fakePlayer.canPlayType.mockImplementation((mime) => (mime === "application/vnd.apple.mpegurl" ? "maybe" : ""));
        const url = "https://cdn.example.com/live/master.m3u8";
        addVideoPlaylist([{ url, streamFormat: "", audioTrack: -1 }]);
        handleVideoEvent("video,play");

        expect(hlsInstances).toHaveLength(0);
        expect(attributes.get("type")).toBe("application/vnd.apple.mpegurl");
        expect(srcAssignments).toEqual([url]);
        expect(fakePlayer.load).toHaveBeenCalledTimes(1);
    });
});
