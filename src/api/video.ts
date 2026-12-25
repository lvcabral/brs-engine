/*---------------------------------------------------------------------------------------------
 *  BrightScript Engine (https://github.com/lvcabral/brs-engine)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { SubscribeCallback, formatLocale, saveDataBuffer } from "./util";
import {
    BufferType,
    DataType,
    MediaEvent,
    MediaErrorCode,
    Platform,
    MediaTrack,
    DeviceInfo,
    DrmInfoEntry,
} from "../core/common";
import Hls from "hls.js";
import type { MediaPlayerClass, MediaInfo } from "dashjs";

// dash.js touches `window` at module-load time (imsc/TTML dependency), which breaks a static
// import outside a browser (e.g. the Node test suite). Deferred to a dynamic import instead.
// `webpackMode: "eager"` keeps it in the main bundle rather than a separate chunk, since
// brs-engine's deployment contract is exactly `brs.api.js` + `brs.worker.js` (docs/integrating.md).
async function loadDashjs() {
    return import(/* webpackMode: "eager" */ "dashjs");
}

// Video Objects
export let player: HTMLVideoElement;
let hls: Hls | undefined;
let dash: MediaPlayerClass | undefined;
let dashjsModule: typeof import("dashjs") | undefined; // needed by destroyDash() to unregister listeners
let dashCueEnterHandler: ((cue: any) => void) | undefined;
let dashCueExitHandler: ((event: any) => void) | undefined;
// Bumped by loadVideo()/stopVideo() so a loadDash() suspended on the dashjs import can detect
// it was superseded and must not attach a stale instance.
let dashLoadToken = 0;
let deviceData: DeviceInfo;
let packageVideos = new Map();
let currentFrame = 0;
let playerState: string = "stop";
let videosState = false;
let playList = new Array();
let playIndex = 0;
let playLoop = false;
let playNext = -1;
let sharedArray: Int32Array;
let notifyTime = false;
let bufferOnly = false;
let canPlay = false;
let loadProgress = 0;
let videoDuration = 0;
let startPosition = 0;
let videoMuted = false;
let uiMuted = false;
let previousBuffered = 0;
let previousTime = Date.now();
const DEFAULT_MIN_VIDEO_BUFFER_MS = 700; // fallback floor if DeviceInfo omits minVideoBufferMs
let bufferFloorStart = 0; // Date.now() when the current load began
let playFloorTimer: ReturnType<typeof setTimeout> | undefined; // pending deferred play
let priming = false; // HLS audio-track priming play in flight; suppress its "playing" side effects
// Set by the "error" listener while a dash.js/hls.js decode-error recovery is in flight, so the
// next "canplay" refire knows to force-resume playback (see that listener for why this can't be
// inferred from player.paused alone). Cleared once consumed, or by a fresh load/stop.
let recoveringDecodeError = false;
const audioTracks: MediaTrack[] = [];
const textTracks: MediaTrack[] = [];
// dash.js MediaInfo objects backing audioTracks/textTracks (same index); dash.setCurrentTrack()
// takes the track object itself, not an index.
const dashAudioTrackInfos: MediaInfo[] = [];
const dashTextTrackInfos: MediaInfo[] = [];
// Active dash.js subtitle cues, keyed by cueID (see createDashInstance/onDashCueEnter). Kept as
// plain JS state rather than a native TextTrack on `player` - that stalled playback outright.
const dashActiveCues = new Map<string, string>();

// Initialize Video Module
if (typeof document !== "undefined") {
    player = document.getElementById("player") as HTMLVideoElement;
}
/**
 * Initializes the video module with shared array buffer and device configuration.
 * Sets up video player event listeners and state tracking.
 * @param array Shared Int32Array for inter-thread communication
 * @param deviceInfo Device information including locale and language preferences
 * @param mute Initial mute state (defaults to false)
 */
export function initVideoModule(array: Int32Array, deviceInfo: DeviceInfo, mute: boolean = false) {
    if (player) {
        player.addEventListener("canplay", (e: Event) => {
            // Publish load progress only while a load is in progress (loadVideo resets it to 0
            // per load): canplay also refires after every seek and when the buffer refills
            // during playback, and per the Roku spec bufferingStatus / state "buffering" are
            // only valid at stream startup or during an actual rebuffer — a republished 1000
            // would surface as a spurious buffering transition that resets the trick-play
            // state machine (stuck spinner, pause/FF/REW keys gated off).
            if (loadProgress < 1000) {
                loadProgress = 1000;
                Atomics.store(sharedArray, DataType.VLP, loadProgress);
            }
            canPlay = true;
            // recoveringDecodeError (see the "error" listener below) catches a dash.js/hls.js
            // decode-error recovery: resetting the MediaSource detaches/reattaches player.src,
            // which pauses the element even though playerState never left "play" - without this,
            // the resource-selection algorithm's canplay refire is ignored (since playerState
            // already says "play") and playback stays silently paused until the app pause/plays
            // it. Gated on the flag rather than a bare player.paused check, which would also fire
            // on switchVideoState's debugger-pause (src/api/index.ts "command,pause"), which pauses
            // the element while intentionally leaving playerState at "play" - a bare paused check
            // would resume playback out from under an active debugger break.
            if ((playerState !== "play" || recoveringDecodeError) && !bufferOnly) {
                recoveringDecodeError = false;
                playVideo();
            }
        });
        player.addEventListener("playing", (e: Event) => {
            if (priming) {
                // HLS audio-track priming play: halt immediately and report nothing to the
                // worker (no StartStream, no notifyAll("play") — playerState stays non-"play"
                // so the canplay handler still routes the real start through the buffering
                // floor). The actual playback begins later via beginPlayback().
                priming = false;
                player.pause();
                return;
            }
            if (playerState !== "pause") {
                setAudioTrack(playList[playIndex]?.audioTrack ?? -1);
                // VDX must be stored before VDO — VDO is the publish flag the worker consumes.
                Atomics.store(sharedArray, DataType.VDX, currentFrame);
                Atomics.store(sharedArray, DataType.VDO, MediaEvent.StartStream);
            }
            notifyAll("play");
        });
        player.addEventListener("timeupdate", (e: Event) => {
            if (notifyTime) {
                Atomics.store(sharedArray, DataType.VPS, Math.round(player.currentTime));
            }
        });
        player.addEventListener("error", (e: Event) => {
            const isDecodeError = player.error?.code === MediaError.MEDIA_ERR_DECODE;
            if (isDecodeError && (dash !== undefined || hls !== undefined)) {
                // dash.js/hls.js also listen for this same native event and self-heal a decode
                // error (dash.js resets the MediaSource internally, bounded by its own retry
                // count; hls.js's fatal MEDIA_ERROR path calls recoverMediaError() - see
                // createHlsInstance). If recovery is ultimately exhausted, the backend raises its
                // own fatal error, which is already routed to reportMediaFailure() separately.
                // Reporting failure here too would race ahead of that recovery and stop playback
                // (this is the dominant cause of the intermittent "PIPELINE_ERROR_DECODE" on the
                // first DASH playback attempt - the stream recovers on its own within a second).
                recoveringDecodeError = true;
                notifyAll(
                    "warning",
                    `[video] Player Media Error ${player.error?.code}; ${player.error?.message} (recovering)`
                );
                return;
            }
            canPlay = false;
            const errorCode = isDecodeError ? MediaErrorCode.Unsupported : MediaErrorCode.Http;
            Atomics.store(sharedArray, DataType.VDX, errorCode);
            Atomics.store(sharedArray, DataType.VDO, MediaEvent.Failed);
            notifyAll("warning", `[video] Player Media Error ${player.error?.code}; ${player.error?.message}`);
        });
        player.addEventListener("ended", nextVideo);
        player.addEventListener("loadstart", startProgress);
        player.addEventListener("durationchange", setDuration);
        player.addEventListener("loadedmetadata", startProgress);
        player.addEventListener("loadeddata", startProgress);
        player.addEventListener("progress", calculateBandwidth);
        player.muted = true;
        player.defaultMuted = true;
        uiMuted = mute;
    }
    deviceData = deviceInfo;
    sharedArray = array;
    resetVideo();
    initDrmDetection();
}
/**
 * Calculates video download bandwidth based on buffered data.
 * Updates bandwidth estimate for non-HLS playback.
 * @param e Progress event from video player
 */
function calculateBandwidth(e: Event) {
    if (hls === undefined && dash === undefined && player && player.buffered.length > 0) {
        let totalBuffered = 0;
        for (let i = 0; i < player.buffered.length; i++) {
            totalBuffered += player.buffered.end(i) - player.buffered.start(i);
        }
        totalBuffered = player.videoWidth * player.videoHeight * 4 * totalBuffered;
        const bufferedSinceLast = totalBuffered - previousBuffered;
        let downloadedBits = bufferedSinceLast * 8;
        const currentTime = Date.now();
        const timeElapsed = (currentTime - previousTime) / 1000; // Convert to seconds
        const bandwidth = downloadedBits / timeElapsed / 1024;
        previousBuffered = totalBuffered;
        previousTime = currentTime;
        notifyAll("bandwidth", Math.round(bandwidth));
    }
}
// Observers Handling
const observers = new Map();
/**
 * Subscribes an observer to video events.
 * @param observerId Unique identifier for the observer
 * @param observerCallback Callback function to receive events
 */
export function subscribeVideo(observerId: string, observerCallback: SubscribeCallback) {
    observers.set(observerId, observerCallback);
}
/**
 * Unsubscribes an observer from video events.
 * @param observerId Unique identifier of the observer to remove
 */
export function unsubscribeVideo(observerId: string) {
    observers.delete(observerId);
}
/**
 * Notifies all subscribed observers of a video event.
 * Updates playerState for play/pause/stop events.
 * @param eventName Name of the event
 * @param eventData Optional data associated with the event
 */
function notifyAll(eventName: string, eventData?: any) {
    if (["play", "pause", "stop"].includes(eventName)) {
        playerState = eventName;
    }
    for (const [_id, callback] of observers) {
        callback(eventName, eventData);
    }
}

/**
 * Handles video playback events from the engine.
 * Processes commands like play, load, stop, pause, resume, mute, loop, next, seek, audio, subtitle.
 * @param eventData Comma-separated event string with command and parameters
 */
export function handleVideoEvent(eventData: string) {
    const data = eventData.split(",");
    if (data[1] === "play") {
        playVideo();
    } else if (data[1] === "load" || data[1] === "prebuffer") {
        loadVideo(true);
    } else if (data[1] === "rect" && data.length === 6) {
        notifyAll("rect", {
            x: Number.parseInt(data[2]),
            y: Number.parseInt(data[3]),
            w: Number.parseInt(data[4]),
            h: Number.parseInt(data[5]),
        });
    } else if (data[1] === "notify" && data.length === 3) {
        notifyTime = Number.parseInt(data[2]) >= 1;
    } else if (data[1] === "stop") {
        stopVideo();
    } else if (data[1] === "pause") {
        pauseVideo();
    } else if (data[1] === "resume") {
        resumeVideo();
    } else if (data[1] === "mute") {
        if (data[2] && player) {
            videoMuted = data[2] === "true";
            player.muted = uiMuted || videoMuted;
        }
    } else if (data[1] === "loop") {
        if (data[2]) {
            setVideoLoop(data[2] === "true");
        }
    } else if (data[1] === "next") {
        const newIndex = data[2];
        if (newIndex && !Number.isNaN(Number.parseInt(newIndex))) {
            setNextVideo(Number.parseInt(newIndex));
        } else {
            Atomics.store(sharedArray, DataType.VDX, MediaErrorCode.EmptyList);
            Atomics.store(sharedArray, DataType.VDO, MediaEvent.Failed);
            notifyAll("warning", `[video] Invalid next index: ${eventData}`);
        }
    } else if (data[1] === "seek") {
        const position = data[2];
        if (position && !Number.isNaN(Number.parseInt(position))) {
            seekVideo(Math.round(Number.parseInt(position) / 1000));
        } else {
            notifyAll("warning", `[video] Invalid seek position: ${eventData}`);
        }
    } else if (data[1] === "audio") {
        setAudioTrack(audioTracks.findIndex((t) => t.id === data[2]));
    } else if (data[1] === "subtitle") {
        setSubtitleTrack(textTracks.findIndex((t) => t.id === data[2]));
    } else if (data[1] === "error") {
        stopVideo(true);
    }
}

/**
 * Mutes or unmutes video audio output.
 * @param mute True to mute video, false to unmute (defaults to false)
 */
export function muteVideo(mute: boolean = false) {
    if (player) {
        uiMuted = mute;
        player.muted = mute || videoMuted;
    }
}

/**
 * Checks if video is currently muted by the UI.
 * @returns True if UI mute is enabled
 */
export function isVideoMuted() {
    return uiMuted ?? false;
}

/**
 * Switches video playback state (play/pause).
 * @param play True to resume playback, false to pause
 */
export function switchVideoState(play: boolean) {
    if (play && videosState) {
        player.play();
        videosState = false;
    } else {
        videosState = false;
        if (playerState === "play") {
            videosState = true;
            player.pause();
        }
    }
}

/**
 * Gets the list of supported video codecs and containers in the current browser.
 * @returns Map with 'codecs' and 'containers' arrays of supported formats
 */
export function videoFormats() {
    const codecs: string[] = [];
    const containers: string[] = [];
    if (Platform.inBrowser) {
        // Mime and Codecs browser test page
        // https://cconcolato.github.io/media-mime-support/
        const formats = new Map([
            ["av1", `video/mp4; codecs="av01.0.05M.08"`],
            ["mpeg4 avc", `video/mp4; codecs="avc1.42E01E"`],
            ["hevc", `video/mp4; codecs="hev1.2.4.L120.B0"`],
            ["vp8", `video/webm; codecs="vp8, vorbis"`],
            ["vp9", `video/mp4; codecs="vp09.00.50.08"`],
            ["mpeg1", "video/mpeg"],
            ["mpeg2", "video/mpeg2"],
        ]);
        for (const [codec, mime] of formats) {
            if (player.canPlayType(mime) !== "") {
                codecs.push(codec);
            }
        }
        // All Browsers Support mp4, m4v and mov, only Chromium supports mkv natively
        // https://stackoverflow.com/questions/57060193/browser-support-for-mov-video
        containers.push.apply(containers, ["mp4", "m4v", "mov"]);
        if (player.canPlayType("application/vnd.apple.mpegurl") || Hls.isSupported()) {
            containers.push("hls");
        }
        if (typeof MediaSource !== "undefined") {
            // Equivalent to dash.js's supportsMediaSource(), checked natively to avoid loading it here.
            containers.push("dash");
        }
        if (player.canPlayType("video/mp2t") !== "") {
            containers.push("ts");
        }
        if (Platform.inChromium) {
            containers.push("mkv");
        }
    }
    return new Map([
        ["codecs", codecs],
        ["containers", containers],
    ]);
}

/**
 * Adds a video file to the package video registry.
 * @param path Path identifier for the video
 * @param data Blob data for the video file
 */
export function addVideo(path: string, data: Blob) {
    packageVideos.set(path.toLowerCase(), data);
}

/** Resolves the stream format, inferring "hls" from a .m3u8 URL when none is set. */
export function resolveStreamFormat(streamFormat: unknown, url?: unknown): string {
    const explicit = typeof streamFormat === "string" ? streamFormat.trim() : "";
    if (explicit.length > 0) {
        return explicit;
    }
    if (typeof url === "string") {
        const trimmedUrl = url.trim();
        if (trimmedUrl.length > 0) {
            let urlPath: string;
            try {
                urlPath = new URL(trimmedUrl).pathname;
            } catch {
                urlPath = trimmedUrl.split(/[?#]/, 1)[0];
            }
            if (urlPath.toLowerCase().endsWith(".m3u8")) {
                return "hls";
            }
        }
    }
    return "";
}

/**
 * Sets a new video playlist, stopping any current playback.
 * @param newList Array of video objects with url and format properties
 */
export function addVideoPlaylist(newList: any[]) {
    if (playList.length > 0) {
        stopVideo();
    }
    playList = newList;
    playIndex = 0;
    playNext = -1;
    startPosition = 0;
    if (newList.some((item) => resolveStreamFormat(item?.streamFormat, item?.url) === "dash")) {
        // Warm the dash.js import ahead of the play/prebuffer command that triggers loadDash(),
        // shortening the delay before it attaches to the video element. Failure is reported later
        // when loadDash() retries the same import.
        loadDashjs().catch(() => {});
    }
}

/**
 * Resets all video state and clears the playlist and package videos.
 */
export function resetVideo() {
    stopVideo();
    if (player) {
        // stopVideo() is a no-op once a video has finished or was already stopped
        // (playerState === "stop"), which leaves the previous video's source, buffered
        // frames and text tracks attached to the shared player element. Release them
        // unconditionally here so nothing bleeds into the next app that gets loaded.
        destroyActiveEngine();
        if (player.src.startsWith("blob:")) {
            revokeVideoURL(player.src);
        }
        if (player.getAttribute("src") !== null) {
            player.removeAttribute("src");
            player.load();
        }
        clearVideoTracking();
    }
    playList = new Array();
    packageVideos = new Map();
    playIndex = 0;
    playLoop = false;
    playNext = -1;
    startPosition = 0;
    playerState = "stop";
    videosState = false;
    bufferOnly = false;
    canPlay = false;
    clearPlayFloor(); // stopVideo() is a no-op when already stopped, so clear unconditionally here
    priming = false;
}

/**
 * Handles video load progress events.
 * Loads audio/subtitle tracks and updates shared array progress.
 * @param e Load event (loadeddata or loadedmetadata)
 */
function startProgress(e: Event) {
    if (e.type === "loadeddata") {
        const currAudioTrack = loadAudioTracks();
        const currSubtitleTrack = loadSubtitleTracks();
        const tracks = { audio: audioTracks, text: textTracks };
        saveDataBuffer(sharedArray, JSON.stringify(tracks), BufferType.MEDIA_TRACKS);
        Atomics.store(sharedArray, DataType.VAT, currAudioTrack);
        Atomics.store(sharedArray, DataType.VTT, currSubtitleTrack);
    } else if (e.type === "loadedmetadata") {
        if (startPosition > 0) {
            player.currentTime = startPosition;
            startPosition = 0;
        }
    }
    // Only progress an in-flight load: durationchange can refire after playback started
    // (e.g. HLS updates while paused) and must not publish stale load progress.
    if (loadProgress < 1000) {
        loadProgress += 200;
        Atomics.store(sharedArray, DataType.VLP, loadProgress);
    }
}

/**
 * Sets the video duration in the shared array when available.
 * @param e Duration change event from video player
 */
function setDuration(e: Event) {
    if (!Number.isNaN(player.duration)) {
        videoDuration = Math.round(player.duration);
        Atomics.store(sharedArray, DataType.VDR, videoDuration);
    }
    if (playerState !== "play") {
        startProgress(e);
    }
}

/**
 * Picks the best-matching track id/index by priority: preferred locale > device locale > English.
 * Shared by the HLS/DASH audio and subtitle track loaders, which differ only in how they build
 * their candidate list and what id/index they key selection by.
 * @param langs Formatted (via formatLocale) language code per candidate track, in source order
 * @param preferredLocale Two-letter locale to prioritize (audio or caption language)
 * @param idOf Maps a candidate's index to the id/index value the caller selects by
 * @returns The selected id/index, or 0 if no candidate matched any priority
 */
function selectPreferredTrack(langs: string[], preferredLocale: string, idOf: (index: number) => number): number {
    let preferredTrackId = -1;
    let deviceTrackId = -1;
    let englishTrackId = -1;
    const deviceLocale = deviceData.locale.toLowerCase().slice(0, 2);
    for (const [index, lang] of langs.entries()) {
        if (preferredTrackId === -1 && lang === preferredLocale) {
            preferredTrackId = idOf(index);
        } else if (deviceTrackId === -1 && lang === deviceLocale) {
            deviceTrackId = idOf(index);
        } else if (englishTrackId === -1 && lang === "en") {
            englishTrackId = idOf(index);
        }
    }
    if (preferredTrackId > -1) {
        return preferredTrackId;
    } else if (deviceTrackId > -1) {
        return deviceTrackId;
    } else if (englishTrackId > -1) {
        return englishTrackId;
    }
    return 0;
}

/**
 * Loads audio tracks from the active HLS/DASH stream and selects the preferred track.
 * @returns Active audio track index
 */
function loadAudioTracks() {
    audioTracks.length = 0;
    if (hls) {
        return loadHlsAudioTracks();
    } else if (dash) {
        return loadDashAudioTracks();
    }
    return -1;
}

/**
 * Loads audio tracks from HLS stream and selects preferred track.
 * Prioritizes: audio language > device locale > English.
 * @returns Active audio track index
 */
function loadHlsAudioTracks() {
    if (!hls) {
        return -1;
    }
    const langs: string[] = [];
    for (const [index, track] of hls.audioTracks.entries()) {
        const audioTrack: MediaTrack = {
            id: `${index + 1}`,
            name: track.name,
            lang: track.lang ?? "",
            codec: track.audioCodec,
        };
        audioTracks.push(audioTrack);
        langs.push(formatLocale(audioTrack.lang));
    }
    if (audioTracks.length === 0) {
        return 0;
    }
    const audioLocale = deviceData.audioLanguage.toLowerCase().slice(0, 2);
    const activeTrack = selectPreferredTrack(langs, audioLocale, (index) => hls!.audioTracks[index].id);
    hls.audioTrack = activeTrack;
    playList[playIndex].audioTrack = activeTrack;
    if (activeTrack > -1 && playerState !== "play") {
        player.currentTime = 1; // Force HLS to load audio track
        // This play() only primes the audio-track load; the "playing" handler pauses it and
        // swallows its side effects (priming flag), so the real start still goes through the
        // buffering floor and prebuffer never starts audible playback.
        priming = true;
        const promise = player.play();
        promise?.catch(() => {
            priming = false; // autoplay rejection: no "playing" event will fire to swallow
        });
    }
    return activeTrack;
}

/**
 * Loads audio tracks from a dash.js stream and selects the preferred track.
 * Prioritizes: audio language > device locale > English.
 * @returns Active audio track index
 */
function loadDashAudioTracks() {
    dashAudioTrackInfos.length = 0;
    if (!dash) {
        return -1;
    }
    const langs: string[] = [];
    for (const track of dash.getTracksFor("audio")) {
        const audioTrack: MediaTrack = {
            id: `${dashAudioTrackInfos.length + 1}`,
            name: track.labels?.[0]?.text ?? track.lang ?? "",
            lang: track.lang ?? "",
            codec: track.codec ?? undefined,
        };
        audioTracks.push(audioTrack);
        dashAudioTrackInfos.push(track);
        langs.push(formatLocale(audioTrack.lang));
    }
    if (audioTracks.length === 0) {
        return 0;
    }
    const audioLocale = deviceData.audioLanguage.toLowerCase().slice(0, 2);
    const activeTrack = selectPreferredTrack(langs, audioLocale, (index) => index);
    dash.setCurrentTrack(dashAudioTrackInfos[activeTrack]);
    playList[playIndex].audioTrack = activeTrack;
    return activeTrack;
}

/**
 * Loads subtitle tracks from the active HLS/DASH stream and selects the preferred track.
 * @returns Active subtitle track index
 */
function loadSubtitleTracks() {
    textTracks.length = 0;
    if (hls) {
        return loadHlsSubtitleTracks();
    } else if (dash) {
        return loadDashSubtitleTracks();
    }
    return -1;
}

/**
 * Loads subtitle tracks from HLS stream and selects preferred track.
 * Prioritizes: caption language > device locale > English.
 * @returns Active subtitle track index
 */
function loadHlsSubtitleTracks() {
    if (!hls?.subtitleTracks?.length) {
        return -1;
    }
    const langs: string[] = [];
    for (const [index, track] of hls.subtitleTracks.entries()) {
        const textTrack: MediaTrack = {
            id: `webvtt/${index + 1}`,
            name: track.name,
            lang: track.lang ?? "",
        };
        textTracks.push(textTrack);
        langs.push(formatLocale(textTrack.lang));
    }
    const captionLocale = deviceData.captionLanguage.toLowerCase().slice(0, 2);
    const activeTrack = selectPreferredTrack(langs, captionLocale, (index) => index);
    hls.subtitleTrack = activeTrack;
    playList[playIndex].subtitleTrack = activeTrack;
    return activeTrack;
}

/**
 * Loads subtitle tracks from a dash.js stream and selects the preferred track.
 * Prioritizes: caption language > device locale > English.
 * @returns Active subtitle track index
 */
function loadDashSubtitleTracks() {
    dashTextTrackInfos.length = 0;
    if (!dash) {
        return -1;
    }
    const tracks = dash.getTracksFor("text");
    notifyAll("debug", `[video] dash text tracks found: ${tracks.length}`);
    if (!tracks.length) {
        return -1;
    }
    const langs: string[] = [];
    for (const track of tracks) {
        const textTrack: MediaTrack = {
            id: `webvtt/${dashTextTrackInfos.length + 1}`,
            name: track.labels?.[0]?.text ?? track.lang ?? "",
            lang: track.lang ?? "",
        };
        textTracks.push(textTrack);
        dashTextTrackInfos.push(track);
        langs.push(formatLocale(textTrack.lang));
    }
    const captionLocale = deviceData.captionLanguage.toLowerCase().slice(0, 2);
    const activeTrack = selectPreferredTrack(langs, captionLocale, (index) => index);
    dash.setCurrentTrack(dashTextTrackInfos[activeTrack]);
    playList[playIndex].subtitleTrack = activeTrack;
    notifyAll(
        "debug",
        `[video] dash subtitle track selected: index=${activeTrack} lang=${langs[activeTrack]} mimeType=${dashTextTrackInfos[activeTrack]?.mimeType} codec=${dashTextTrackInfos[activeTrack]?.codec}`
    );
    return activeTrack;
}

/**
 * Sets the active audio track for HLS/DASH playback.
 * @param index Audio track index to activate
 */
function setAudioTrack(index: number) {
    if (!audioTracks.length || index < 0 || index >= audioTracks.length) {
        return;
    }
    if (hls) {
        hls.audioTrack = index;
        playList[playIndex].audioTrack = index;
        Atomics.store(sharedArray, DataType.VAT, hls.audioTrack);
    } else if (dash && dashAudioTrackInfos[index]) {
        dash.setCurrentTrack(dashAudioTrackInfos[index]);
        playList[playIndex].audioTrack = index;
        Atomics.store(sharedArray, DataType.VAT, index);
    }
}

/**
 * Sets the active subtitle track for HLS/DASH playback.
 * @param index Subtitle track index to activate
 */
function setSubtitleTrack(index: number) {
    if (!textTracks.length || index < 0 || index >= textTracks.length) {
        return;
    }
    if (hls) {
        hls.subtitleTrack = index;
        playList[playIndex].subtitleTrack = index;
        Atomics.store(sharedArray, DataType.VTT, hls.subtitleTrack);
    } else if (dash && dashTextTrackInfos[index]) {
        dashActiveCues.clear(); // drop the outgoing track's cues so its captions can't linger
        dash.setCurrentTrack(dashTextTrackInfos[index]);
        playList[playIndex].subtitleTrack = index;
        Atomics.store(sharedArray, DataType.VTT, index);
    }
}

/**
 * Returns the text of every active subtitle cue, from both player.textTracks (HLS) and dashActiveCues.
 */
export function getActiveSubtitleLines(): string[] {
    const lines: string[] = [];
    for (const track of player.textTracks) {
        if (track.mode !== "showing" || !track.activeCues?.length) {
            continue;
        }
        for (const cue of track.activeCues) {
            // Safely access cue.text if it exists (VTTCue/WebKitTextTrackCue)
            const cueText = (cue as any)?.text ?? "";
            if (cueText) {
                lines.push(cueText);
            }
        }
    }
    for (const text of dashActiveCues.values()) {
        lines.push(text);
    }
    return lines;
}

/**
 * Clears video tracking state (progress, tracks, captions).
 * Resets shared array values to initial state.
 */
function clearVideoTracking() {
    Atomics.store(sharedArray, DataType.VLP, -1);
    loadProgress = 0;
    currentFrame = 0;
    audioTracks.length = 0;
    textTracks.length = 0;
    dashAudioTrackInfos.length = 0;
    dashTextTrackInfos.length = 0;
    if (player.textTracks?.length) {
        // Disable all text tracks
        for (const track of player.textTracks) {
            track.mode = "disabled";
        }
    }
    dashActiveCues.clear();
}

/**
 * Publishes a fatal media failure: stores the error code, marks the event as failed, and warns.
 * @param code MediaErrorCode to report
 * @param message Warning message logged via notifyAll
 */
function reportMediaFailure(code: MediaErrorCode, message: string) {
    Atomics.store(sharedArray, DataType.VDX, code);
    Atomics.store(sharedArray, DataType.VDO, MediaEvent.Failed);
    notifyAll("warning", message);
}

/**
 * Loads a video from the playlist into the player.
 * Handles different formats (mp4, mkv, hls) and sets up source.
 * @param buffer Whether to only buffer without playing (defaults to false)
 */
function loadVideo(buffer = false) {
    canPlay = false;
    dashLoadToken++; // invalidate any loadDash() still awaiting the dashjs import from a prior load
    destroyHls(); // no-op when inactive; at most one adaptive backend is ever attached
    destroyDash();
    const video = playList[playIndex];
    if (video && player) {
        notifyAll("load");
        // Start the buffering floor now and cancel any deferred play from the previous content,
        // so a rapid navigation can never fire a stale play onto the wrong item.
        bufferFloorStart = Date.now();
        clearPlayFloor();
        priming = false; // a stale armed priming flag would swallow this load's first real "playing"
        recoveringDecodeError = false; // a stale flag would force-resume this fresh load's first canplay
        let videoSrc = getVideoUrl(video);
        clearVideoTracking();
        bufferOnly = buffer;
        const streamFormat = resolveStreamFormat(video.streamFormat, video.url);
        if (["mp4", "mkv"].includes(streamFormat)) {
            player.setAttribute("type", "video/mp4");
        } else if (streamFormat === "hls") {
            if (!loadHls(videoSrc)) {
                return;
            }
        } else if (streamFormat === "dash") {
            loadDash(videoSrc);
            return; // dash.js owns the media source; never fall through to player.src = videoSrc
        } else {
            player.removeAttribute("type");
        }
        if (videoSrc.length) {
            player.src = videoSrc;
            player.load();
        }
    } else if (player) {
        reportMediaFailure(MediaErrorCode.EmptyList, `[video] Can't find video index: ${playIndex}`);
    } else {
        notifyAll("error", `[video] Can't find a video player!`);
    }
}

/**
 * Loads an HLS stream using HLS.js or native browser support.
 * @param videoSrc URL of the HLS stream
 * @returns True if using native HLS, false if using HLS.js
 */
function loadHls(videoSrc: string): boolean {
    let native = false;
    if (Hls.isSupported()) {
        createHlsInstance();
        hls?.loadSource(videoSrc);
        hls?.attachMedia(player);
    } else if (player.canPlayType("application/vnd.apple.mpegurl")) {
        // Fallback to native HLS support
        player.setAttribute("type", "application/vnd.apple.mpegurl");
        native = true;
    } else {
        reportMediaFailure(MediaErrorCode.Unsupported, "[video] HLS is not supported");
    }
    return native;
}

/**
 * Loads a DASH stream using dash.js (no browser has native DASH support).
 * @param videoSrc URL of the DASH manifest (.mpd)
 */
async function loadDash(videoSrc: string) {
    if (typeof MediaSource === "undefined") {
        reportMediaFailure(MediaErrorCode.Unsupported, "[video] DASH is not supported");
        return;
    }
    const token = dashLoadToken;
    try {
        const dashjs = await loadDashjs();
        if (token !== dashLoadToken) {
            return; // superseded by a newer loadVideo()/stopVideo() while the import was in flight
        }
        createDashInstance(dashjs);
        dash?.initialize(player, videoSrc, false);
    } catch (error: any) {
        if (token !== dashLoadToken) {
            return;
        }
        reportMediaFailure(MediaErrorCode.Unsupported, `[video] Failed to load dash.js: ${error?.message ?? error}`);
    }
}

/**
 * Gets the video URL from the video object.
 * Handles http URLs, pkg:// paths, and blob URLs.
 * @param video Video object with url property
 * @returns Video URL string
 */
function getVideoUrl(video: any): string {
    if (player.src.startsWith("blob:")) {
        revokeVideoURL(player.src);
    }
    if (video.url.startsWith("http")) {
        return video.url;
    } else if (video.url.startsWith("pkg:/")) {
        const videoUrl = video.url.toLowerCase().replaceAll("//", "/");
        const pkgVideo = packageVideos.get(videoUrl);
        if (pkgVideo instanceof Blob) {
            return createVideoURL(pkgVideo);
        }
    }
    notifyAll("warning", `[video] Invalid video url: ${video.url}`);
    return "";
}

/**
 * Cancels any pending deferred play scheduled by the buffering floor.
 */
function clearPlayFloor() {
    if (playFloorTimer !== undefined) {
        clearTimeout(playFloorTimer);
        playFloorTimer = undefined;
    }
}

/**
 * Plays the loaded video.
 * Loads video first if not ready, handles autoplay restrictions.
 */
function playVideo() {
    if (canPlay) {
        scheduleBufferedPlay();
    } else {
        loadVideo();
    }
}

/**
 * Enforces a minimum buffering floor before actual playback starts, mirroring a real Roku
 * device where network buffering guarantees a visible gap before the video appears. The floor
 * is measured from load-start (see loadVideo), so it is self-limiting: real network video
 * already spends longer than the floor loading and incurs no added latency, while instant
 * (cached/local) sources are held back just enough to let a preceding poster overlay render
 * first, restoring the "poster first, then video" ordering.
 */
function scheduleBufferedPlay() {
    clearPlayFloor();
    const floor = deviceData?.minVideoBufferMs ?? DEFAULT_MIN_VIDEO_BUFFER_MS;
    const remaining = floor - (Date.now() - bufferFloorStart);
    if (remaining <= 0) {
        beginPlayback();
    } else {
        playFloorTimer = setTimeout(() => {
            playFloorTimer = undefined;
            // A stop or a new load cancels this timer via clearPlayFloor(); canPlay guards
            // against the source having been torn down while the floor was pending.
            if (canPlay) {
                beginPlayback();
            }
        }, remaining);
    }
}

/**
 * Starts the actual media playback and handles autoplay restrictions.
 */
function beginPlayback() {
    // A real start supersedes any pending priming pause: if the floor elapses before the
    // priming "playing" event fires, that single event must take the normal branch and
    // publish StartStream (play() on an already-playing element fires no second event).
    priming = false;
    previousBuffered = 0;
    previousTime = Date.now();
    const promise = player.play();
    if (promise !== undefined) {
        promise
            .then(function () {
                player.muted = uiMuted || videoMuted;
            })
            .catch(function (error) {
                notifyAll(
                    "warning",
                    `[video] Browser prevented the auto-play, press pause and play to start the video.`
                );
            });
    }
}

// Flag to prevent double event call
let ending = false;

/**
 * Advances to the next video in the playlist.
 * Handles looping, single video repeat, and end-of-playlist.
 * Called on video 'ended' event or explicitly via setNextVideo.
 */
function nextVideo() {
    if (ending) {
        return;
    }
    ending = true;
    Atomics.store(sharedArray, DataType.VDX, playIndex);
    Atomics.store(sharedArray, DataType.VDO, MediaEvent.Finished);
    if (playNext < 0) {
        playNext = playIndex + 1;
    }
    if (playNext < playList.length) {
        playIndex = playNext;
    } else if (playLoop) {
        playIndex = 0;
        if (playList.length === 1) {
            player.currentTime = startPosition;
            resumeVideo(false);
            ending = false;
            return;
        }
    } else {
        Atomics.store(sharedArray, DataType.VDX, playIndex);
        Atomics.store(sharedArray, DataType.VDO, MediaEvent.Full);
        playIndex = 0;
        playNext = -1;
        canPlay = false;
        startPosition = 0;
        clearVideoTracking();
        notifyAll("stop");
        ending = false;
        return;
    }
    playNext = -1;
    playerState = "stop";
    canPlay = false;
    Atomics.store(sharedArray, DataType.VSE, playIndex);
    loadVideo();
    ending = false;
}

/**
 * Stops video playback and clears state.
 * @param error Whether video stopped due to error (defaults to false)
 */
function stopVideo(error?: boolean) {
    dashLoadToken++; // placed before the guard below: playerState can still read "stop" while a load is in flight
    if (player && (playerState !== "stop" || error)) {
        player.pause();
        if (!destroyActiveEngine()) {
            player.removeAttribute("src"); // empty source
            player.load();
        }
        notifyAll("stop");
        Atomics.store(sharedArray, DataType.VDX, playIndex);
        Atomics.store(sharedArray, DataType.VDO, error ? MediaEvent.Finished : MediaEvent.Partial);
        clearVideoTracking();
        startPosition = 0;
        canPlay = false;
        clearPlayFloor(); // drop any pending deferred play so it can't fire after stop
        priming = false; // a stop before the priming "playing" fires must not leave the flag armed
        recoveringDecodeError = false; // a stop mid-recovery must not leave the flag armed
    }
}

/**
 * Pauses video playback.
 * Updates shared array state to indicate pause.
 */
function pauseVideo() {
    if (player) {
        player.pause();
        notifyAll("pause");
        Atomics.store(sharedArray, DataType.VDO, MediaEvent.Paused);
        clearPlayFloor(); // pausing during the buffering floor drops the deferred start
    }
}

/**
 * Resumes paused video playback.
 * @param notify Whether to update shared array state (defaults to true)
 */
function resumeVideo(notify = true) {
    if (player?.paused) {
        player.play();
        player.muted = uiMuted || videoMuted;
        if (notify) {
            Atomics.store(sharedArray, DataType.VDO, MediaEvent.Resumed);
        }
    }
}

/**
 * Seeks to a specific position in the video.
 * Handles seek before play, during playback, and before next video.
 * @param position Position in seconds to seek to
 */
function seekVideo(position: number) {
    if (!player) {
        return;
    }
    if (playerState === "stop") {
        // Seek before play set the start of the video to a specific position
        // Replicate Roku behavior and start a few seconds before the seek position
        startPosition = position < 3 ? 0 : position - 2;
    } else if (playNext === -1 || playNext === playIndex) {
        if (position > videoDuration || position < 0) {
            // Replicate Roku behavior: go to a few seconds before the end of video
            position = videoDuration - 2;
        }
        player.currentTime = position;
        if (playerState === "pause") {
            resumeVideo(false);
        }
    } else {
        startPosition = position;
        nextVideo();
    }
}

/**
 * Sets whether the video playlist should loop.
 * @param enable True to enable looping
 */
function setVideoLoop(enable: boolean) {
    playLoop = enable;
}

/**
 * Sets the next video index to play after current finishes.
 * @param index Next video index in playlist
 */
function setNextVideo(index: number) {
    playNext = index;
    if (playNext >= playList.length) {
        playNext = -1;
        notifyAll("warning", `[video] Next index out of range: ${index}`);
    }
}

/**
 * Creates an object URL for a video blob.
 * @param blob Video blob data
 * @returns Object URL string
 */
function createVideoURL(blob: Blob) {
    return URL.createObjectURL(blob);
}

/**
 * Revokes a video object URL to free memory.
 * @param url Object URL to revoke
 */
function revokeVideoURL(url: string) {
    URL.revokeObjectURL(url);
}

/**
 * Creates and configures a new HLS.js instance with error handlers.
 * Sets up event listeners for manifest, fragments, and errors.
 */
function createHlsInstance() {
    hls?.detachMedia();
    hls?.destroy();
    hls = new Hls();
    // Unlike dash.js (bounded internally at 5 MediaSource resets, see createDashInstance), hls.js
    // places no cap of its own on a fatal MEDIA_ERROR - calling recoverMediaError() forever on a
    // persistently failing stream would silently stall playback with no Failed event ever
    // reported. Mirror hls.js's own documented recovery ladder instead: reset, then swap the
    // audio codec once, then give up and report failure.
    let mediaErrorRecoverAt = 0;
    let mediaErrorSwapAt = 0;
    hls.on(Hls.Events.ERROR, function (event, data) {
        if (data.fatal) {
            switch (data.type) {
                case Hls.ErrorTypes.MEDIA_ERROR: {
                    const now = Date.now();
                    if (now - mediaErrorRecoverAt > 3000) {
                        mediaErrorRecoverAt = now;
                        hls?.recoverMediaError();
                    } else if (now - mediaErrorSwapAt > 3000) {
                        mediaErrorSwapAt = now;
                        hls?.swapAudioCodec();
                        hls?.recoverMediaError();
                    } else {
                        reportMediaFailure(
                            MediaErrorCode.Unsupported,
                            "[video] fatal media error encountered, cannot recover"
                        );
                    }
                    break;
                }
                case Hls.ErrorTypes.NETWORK_ERROR:
                    // All retries and media options have been exhausted.
                    Atomics.store(sharedArray, DataType.VDX, MediaErrorCode.Http);
                    Atomics.store(sharedArray, DataType.VDO, MediaEvent.Failed);
                    notifyAll("warning", `[video] fatal network error encountered: ${data.details}`);
                    break;
                default:
                    // cannot recover
                    Atomics.store(sharedArray, DataType.VDX, MediaErrorCode.Unknown);
                    Atomics.store(sharedArray, DataType.VDO, MediaEvent.Failed);
                    notifyAll("warning", "[video] fatal media error encountered, cannot recover");
                    break;
            }
        }
    });

    hls.on(Hls.Events.MANIFEST_LOADED, function (event, data) {
        if (data.networkDetails) {
            notifyAll("http.connect", data.networkDetails);
        }
    });

    hls.on(Hls.Events.FRAG_LOADED, (event, data) => {
        const bandwidth = hls?.bandwidthEstimate || Number.NaN;
        if (!Number.isNaN(bandwidth)) {
            notifyAll("bandwidth", Math.round(bandwidth / 1000));
        }
    });

    hls.on(Hls.Events.FRAG_CHANGED, function (event, data) {
        if (typeof data.frag.sn === "number") {
            currentFrame = data.frag.sn;
        }
    });

    hls.on(Hls.Events.MEDIA_ENDED, nextVideo);
}

/**
 * Destroys the HLS.js instance and frees resources.
 */
function destroyHls() {
    hls?.detachMedia();
    hls?.destroy();
    hls = undefined;
}

/**
 * Creates and configures a new dash.js instance with error handlers.
 * Sets up event listeners for errors and bandwidth reporting.
 * @param dashjs The lazily-loaded dash.js module (see `loadDashjs`)
 */
function createDashInstance(dashjs: typeof import("dashjs")) {
    // destroy(), not reset(): reset() reconfigures for reuse but does not free the instance's
    // memory; a new MediaPlayer is created on every load, so the outgoing one must be destroyed.
    dash?.destroy();
    dash = dashjs.MediaPlayer().create();
    dashjsModule = dashjs;
    // We have no attachTTMLRenderingDiv() container, so dispatchForManualRendering makes dash.js
    // fire CUE_ENTER/CUE_EXIT (see onDashCueEnter/onDashCueExit) instead of rendering TTML itself.
    dash.updateSettings({ streaming: { text: { dispatchForManualRendering: true } } });
    // destroyDash() unregisters these handlers before destroy(), but dash.js can't remove its own
    // native TextTrack from `player`, so this token guard also drops any cue that still slips
    // through from a superseded instance.
    const token = dashLoadToken;
    const guardCue = (handler: (arg: any) => void) => (arg: any) => {
        if (token === dashLoadToken) {
            handler(arg);
        }
    };
    dashCueEnterHandler = guardCue(onDashCueEnter);
    dashCueExitHandler = guardCue(onDashCueExit);
    dash.on(dashjs.MediaPlayer.events.CUE_ENTER, dashCueEnterHandler);
    dash.on(dashjs.MediaPlayer.events.CUE_EXIT, dashCueExitHandler);
    dash.on(dashjs.MediaPlayer.events.ERROR, function (event) {
        if (typeof event.error === "string") {
            switch (event.error) {
                case "capability":
                case "mediasource":
                    reportMediaFailure(
                        MediaErrorCode.Unsupported,
                        `[video] fatal dash error encountered: ${event.error}`
                    );
                    break;
                case "download":
                    // All retries and media options have been exhausted.
                    reportMediaFailure(
                        MediaErrorCode.Http,
                        `[video] fatal dash download error encountered: ${event.event.url}`
                    );
                    break;
                default:
                    // cannot recover
                    reportMediaFailure(MediaErrorCode.Unknown, "[video] fatal dash error encountered, cannot recover");
                    break;
            }
        } else {
            reportMediaFailure(
                MediaErrorCode.Unknown,
                `[video] fatal dash error ${event.error.code}: ${event.error.message}`
            );
        }
    });

    dash.on(dashjs.MediaPlayer.events.FRAGMENT_LOADING_COMPLETED, () => {
        const bandwidth = dash?.getAverageThroughput("video");
        if (bandwidth && !Number.isNaN(bandwidth)) {
            notifyAll("bandwidth", Math.round(bandwidth));
        }
    });
}

/**
 * Flattens an imsc.js ISD content tree (region/body/div/p/span/br) to plain text - dash.js only
 * renders TTML through its own DOM path, which dispatchForManualRendering skips.
 * @param node An ISD element (or the ISD root, which has `contents` but no `kind`)
 */
function isdToText(node: any): string {
    if (!node) {
        return "";
    }
    if (node.kind === "br") {
        return "\n";
    }
    if (typeof node.text === "string") {
        return node.text;
    }
    if (!Array.isArray(node.contents)) {
        return "";
    }
    const text = node.contents.map(isdToText).join("");
    // Newline after each block container so simultaneous regions don't run together.
    return ["region", "body", "div", "p"].includes(node.kind) ? `${text}\n` : text;
}

/**
 * Records a dash.js CUE_ENTER into dashActiveCues. The event *is* the cue (a VTTCue plus dash.js
 * extensions like cueID/cueHTMLElement/isd), read untyped since dash.js's public types don't match.
 * @param cue The dash.js cue entering its active window
 */
function onDashCueEnter(cue: any) {
    // dash.js re-adds cues to its native TextTrack periodically, re-firing onenter for a cue
    // that's already active - dedupe by cueID since it's the same cue object each time.
    if (dashActiveCues.has(cue.cueID)) {
        return;
    }
    if (!cue.text && cue.cueHTMLElement instanceof HTMLElement) {
        // CEA-608 cue: dash.js pre-builds a styled DOM fragment instead of `isd`.
        cue.text = cue.cueHTMLElement.textContent ?? "";
    } else if (!cue.text && cue.isd) {
        cue.text = isdToText(cue.isd).trim();
    }
    const start = cue.startTime?.toFixed?.(2);
    const end = cue.endTime?.toFixed?.(2);
    notifyAll("debug", `[video] dash cue enter id=${cue.cueID} start=${start} end=${end} text="${cue.text}"`);
    if (cue.text) {
        dashActiveCues.set(cue.cueID, cue.text);
    }
}

/**
 * Drops a dash.js cue from dashActiveCues on CUE_EXIT, matched by cueID.
 * @param event Event payload containing the exiting cue's `cueID`
 */
function onDashCueExit(event: any) {
    if (dashActiveCues.delete(event.cueID)) {
        notifyAll("debug", `[video] dash cue exit id=${event.cueID}`);
    }
}

/**
 * Destroys the dash.js instance. Unregisters the CUE listeners first, since dash.js can't remove
 * its native TextTrack from `player` and could otherwise keep firing after destroy().
 */
function destroyDash() {
    if (dash && dashjsModule && dashCueEnterHandler && dashCueExitHandler) {
        dash.off(dashjsModule.MediaPlayer.events.CUE_ENTER, dashCueEnterHandler);
        dash.off(dashjsModule.MediaPlayer.events.CUE_EXIT, dashCueExitHandler);
    }
    dash?.destroy();
    dash = undefined;
    dashCueEnterHandler = undefined;
    dashCueExitHandler = undefined;
    dashActiveCues.clear();
}

/**
 * Tears down whichever adaptive-streaming backend (HLS or DASH) is currently active.
 * @returns True if a backend was torn down, false if neither was active.
 */
function destroyActiveEngine(): boolean {
    if (hls) {
        destroyHls();
        return true;
    } else if (dash) {
        destroyDash();
        return true;
    }
    return false;
}

/**
 * Initializes DRM detection asynchronously and updates device data.
 * Should be called during module initialization.
 */
export function initDrmDetection() {
    if (Platform.inBrowser) {
        detectDrmInfo()
            .then((drmInfo) => {
                deviceData.drmInfo = drmInfo;
            })
            .catch((err: any) => {
                notifyAll("error", `[video] Failed to detect DRM info: ${err.message}`);
            });
    }
}

type DrmSystemDefinition = { name: "PlayReady" | "Widevine" | "FairPlay"; keySystems: string[]; version: string };

const DRM_SYSTEMS: DrmSystemDefinition[] = [
    {
        name: "PlayReady",
        version: "2.5",
        keySystems: [
            "com.microsoft.playready",
            "com.microsoft.playready.recommendation",
            "com.microsoft.playready.hardware",
        ],
    },
    {
        name: "Widevine",
        version: "widevine 16.4.0",
        keySystems: ["com.widevine.alpha"],
    },
];

const DRM_INIT_DATA_TYPES = ["cenc", "keyids", "webm"];
const DRM_VIDEO_CONTENT_TYPES = ['video/mp4; codecs="avc1.42E01E"', 'video/webm; codecs="vp9"'];
const DRM_AUDIO_CONTENT_TYPES = ['audio/mp4; codecs="mp4a.40.2"'];
const DRM_SESSION_TYPES: MediaKeySessionType[] = ["temporary", "persistent-license"];

const ROBUSTNESS_PRESETS = {
    hardware: { video: "HW_SECURE_ALL", audio: "HW_SECURE_CRYPTO" },
    software: { video: "SW_SECURE_DECODE", audio: "SW_SECURE_CRYPTO" },
} as const;

const DRM_FALLBACK = new Map<string, DrmInfoEntry>([
    [
        "PlayReady",
        {
            multikey: false,
            securestop: false,
            tee: false,
            version: "playready 2.5",
            securityLevel: "2000",
            keySystem: "com.microsoft.playready",
            robustness: ROBUSTNESS_PRESETS.software.video,
        },
    ],
    [
        "Widevine",
        {
            multikey: true,
            securestop: true,
            tee: false,
            version: "widevine 16.4.0",
            securityLevel: "2",
            keySystem: "com.widevine.alpha",
            robustness: ROBUSTNESS_PRESETS.software.video,
        },
    ],
]);

const DRM_SAFARI = new Map<string, DrmInfoEntry>([
    [
        "FairPlay",
        {
            multikey: true,
            securestop: true,
            tee: true,
            version: "fairplay 4.0",
            securityLevel: "1",
            keySystem: "com.apple.fps.1_0",
            robustness: ROBUSTNESS_PRESETS.hardware.video,
        },
    ],
]);

const DRM_CAPABILITY_PRESETS: { video?: string; audio?: string }[] = [
    { video: ROBUSTNESS_PRESETS.hardware.video, audio: ROBUSTNESS_PRESETS.hardware.audio },
    { video: ROBUSTNESS_PRESETS.software.video, audio: ROBUSTNESS_PRESETS.software.audio },
];

const DRM_SESSION_VARIANTS: { sessionTypes: MediaKeySessionType[]; persistentState: MediaKeysRequirement }[] = [
    { sessionTypes: DRM_SESSION_TYPES, persistentState: "required" },
    { sessionTypes: DRM_SESSION_TYPES, persistentState: "optional" },
    { sessionTypes: ["temporary"], persistentState: "optional" },
];

/**
 * Gets DRM system information and capabilities from the browser.
 * Uses Encrypted Media Extensions (EME) API to detect PlayReady and Widevine support.
 * Adds explicit robustness requirements to avoid UA warnings and surface the selected security tier.
 * @returns Promise that resolves to a Map with DRM system info objects
 */
async function detectDrmInfo(): Promise<Map<string, DrmInfoEntry>> {
    const drmInfo = new Map<string, DrmInfoEntry>();
    const probeErrors: string[] = [];
    if (!Platform.inBrowser || !navigator.requestMediaKeySystemAccess) {
        notifyAll("warning", "[video] DRM detection not supported in this environment.");
        return new Map(DRM_FALLBACK);
    } else if (typeof globalThis !== "undefined" && !globalThis.isSecureContext) {
        notifyAll("warning", "[video] DRM detection requires a secure context (https or electron secure).");
        return new Map(DRM_FALLBACK);
    }
    if (Platform.inSafari) {
        return new Map(DRM_SAFARI);
    }
    for (const system of DRM_SYSTEMS) {
        for (const keySystem of system.keySystems) {
            try {
                const configs = buildMediaKeyConfigs(system.name, keySystem);
                const access = await navigator.requestMediaKeySystemAccess(keySystem, configs);
                const configUsed = access.getConfiguration();
                const robustness = configUsed.videoCapabilities?.[0]?.robustness ?? "";
                const hardware = robustness.startsWith("HW_") || keySystem.includes("hardware");
                const sessionTypes = configUsed.sessionTypes ?? [];
                const persistentState = configUsed.persistentState ?? "optional";
                const securestop = persistentState === "required" || sessionTypes.includes("persistent-license");
                const securityLevel = system.name === "Widevine" ? (hardware ? "1" : "3") : hardware ? "3000" : "2000";

                drmInfo.set(system.name, {
                    multikey: sessionTypes.includes("persistent-license"),
                    securestop,
                    tee: hardware,
                    version: system.version,
                    securityLevel,
                    keySystem,
                    robustness,
                });
                break;
            } catch (error: any) {
                probeErrors.push(error?.message ?? String(error));
            }
        }
    }
    if (drmInfo.size === 0) {
        notifyAll(
            "warning",
            `[video] DRM detection fallback due to: ${
                probeErrors.length ? "unsupported key systems" : "no drm interfaces"
            }`
        );
        return new Map(DRM_FALLBACK);
    }
    notifyAll("debug", `[video] DRM info detected: ${JSON.stringify(Array.from(drmInfo.entries()))}`);
    return drmInfo;
}

/**
 * Builds MediaKeySystemConfiguration array for DRM capability testing.
 * Creates configurations with different robustness and session type combinations.
 * @param systemName DRM system name ("PlayReady" or "Widevine")
 * @param keySystem Key system identifier string
 * @returns Array of MediaKeySystemConfiguration objects to test
 */
function buildMediaKeyConfigs(systemName: string, keySystem: string): MediaKeySystemConfiguration[] {
    const prefersHardware = keySystem.includes("hardware") || systemName === "Widevine";
    const configs: MediaKeySystemConfiguration[] = [];
    const seen = new Set<string>();
    for (const preset of DRM_CAPABILITY_PRESETS) {
        if (preset === DRM_CAPABILITY_PRESETS[0] && !prefersHardware) {
            continue;
        }
        for (const session of DRM_SESSION_VARIANTS) {
            const signature = `${preset.video ?? "none"}-${preset.audio ?? "none"}-${session.sessionTypes.join(",")}-${
                session.persistentState
            }`;
            if (seen.has(signature)) {
                continue;
            }
            seen.add(signature);
            configs.push({
                initDataTypes: DRM_INIT_DATA_TYPES,
                distinctiveIdentifier: "optional",
                persistentState: session.persistentState,
                sessionTypes: session.sessionTypes,
                videoCapabilities: DRM_VIDEO_CONTENT_TYPES.map((contentType) =>
                    preset.video && preset.video.length > 0
                        ? { contentType, robustness: preset.video }
                        : { contentType }
                ),
                audioCapabilities: DRM_AUDIO_CONTENT_TYPES.map((contentType) =>
                    preset.audio && preset.audio.length > 0
                        ? { contentType, robustness: preset.audio }
                        : { contentType }
                ),
            });
        }
    }
    return configs;
}
