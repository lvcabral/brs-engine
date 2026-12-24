/*---------------------------------------------------------------------------------------------
 *  BrightScript Engine (https://github.com/lvcabral/brs-engine)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/* Device Information Interface
 *
 * This interface is used to simulate a Roku device environment in the engine.
 * It feeds the interpreter with several device features like registry, extensions,
 * audio codecs, video formats, and other device information provided by `roDeviceInfo`.
 *
 * Roku documentation: https://developer.roku.com/docs/references/brightscript/interfaces/ifdeviceinfo.md
 */
export interface DeviceInfo {
    developerId: string;
    friendlyName: string;
    deviceModel: string;
    firmwareVersion: string;
    serialNumber: string;
    clientId: string;
    RIDA: string;
    customerId: string;
    countryCode: string;
    timeZone: string;
    timeZoneIANA: string;
    timeZoneAuto: boolean;
    timeZoneOffset: number;
    locale: SupportedLocale;
    clockFormat: string;
    displayMode: DisplayMode;
    captionMode: CaptionMode;
    captionStyle: CaptionStyleOption[];
    captionLanguage: SupportedLanguage;
    assets: ArrayBufferLike;
    maxSimulStreams: 1 | 2;
    remoteControls: RemoteControl[];
    customFeatures: string[];
    connectionInfo: ConnectionInfo;
    localIps: string[];
    startTime: number;
    audioVolume: number;
    audioLanguage: SupportedLanguage;
    autoPlayEnabled: boolean;
    maxFps: number;
    minVideoBufferMs?: number;
    tmpVolSize: number;
    cacheFSVolSize: number;
    logLevel: LogLevel;
    registry?: Map<string, string>;
    registryBuffer?: SharedArrayBuffer;
    cacheFSBuffer?: SharedArrayBuffer;
    channelCredentials?: Map<string, string>;
    channelCredBuffer?: SharedArrayBuffer;
    models?: Map<string, string[]>;
    audioCodecs?: string[];
    videoFormats?: Map<string, string[]>;
    drmInfo?: Map<string, DrmInfoEntry>;
    appList?: AppData[];
    entryPoint?: boolean;
    debugOnCrash?: boolean;
    logRendezvous?: boolean;
    /** Plays SceneGraph nodes' intrinsic UI motion (PanelSet slides, list/grid focus scrolling). Default true. */
    uiTransitions?: boolean;
    corsProxy?: string;
    extensions?: Map<SupportedExtension, string>;
}

export enum LogLevel {
    Debug,
    Warning,
    Error,
}

export type SupportedLocale =
    | "en_US" // English (United States)
    | "en_GB" // English (United Kingdom)
    | "en_CA" // English (Canada)
    | "en_AU" // English (Australia)
    | "fr_CA" // French (Canada)
    | "es_ES" // Spanish (International)
    | "es_MX" // Spanish (Mexico)
    | "de_DE" // German (Germany)
    | "it_IT" // Italian (Italy)
    | "pt_BR"; // Portuguese (Brazil)

export type SupportedLanguage =
    | "en" // English
    | "es" // Spanish
    | "fr" // French
    | "de" // German
    | "it" // Italian
    | "pt" // Portuguese
    | "ru" // Russian
    | "tr" // Turkish
    | "pl" // Polish
    | "uk" // Ukrainian
    | "rm" // Romansh
    | "nl" // Dutch
    | "hr" // Croatian
    | "hu" // Hungarian
    | "el" // Greek
    | "cs" // Czech
    | "sv"; // Swedish

export const DisplayModes = ["480p", "720p", "1080p"] as const;
export type DisplayMode = (typeof DisplayModes)[number];
export const CaptionModes = ["Off", "On", "Instant replay", "When mute"] as const;
export type CaptionMode = (typeof CaptionModes)[number];
/**
 * Parses a caption mode string into a CaptionMode type.
 * @param mode The caption mode string to parse
 * @returns The parsed CaptionMode or undefined if invalid
 */
export function parseCaptionMode(mode: string): CaptionMode | undefined {
    const normalized = mode.trim().toLowerCase();
    return CaptionModes.find((mode) => mode.toLowerCase() === normalized);
}
export const DefaultCertificatesFile = "common:/certs/ca-bundle.crt";

// Default Device Information
export const Platform = getPlatform();
export const DefaultDeviceInfo: DeviceInfo = {
    developerId: "34c6fceca75e456f25e7e99531e2425c6c1de443", // As in Roku devices, segregates Registry data (can't have a dot)
    friendlyName: "BrightScript Engine Library",
    deviceModel: "8000X", // Roku TV (Midland)
    firmwareVersion: "CRH.04E00806A", // v16.0
    serialNumber: "", // Will be set dynamically
    clientId: "6c5bf3a5-b2a5-4918-824d-7691d5c85364",
    RIDA: "f51ac698-bc60-4409-aae3-8fc3abc025c4", // Unique identifier for advertisement tracking
    customerId: "3f1e9a2c7b5d48e6a0c4d2b8e6f1a9c3", // Roku customer ID (ChannelStore `GetRokuCustomerId`)
    countryCode: "US", // App Store Country
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    timeZoneIANA: Intl.DateTimeFormat().resolvedOptions().timeZone,
    timeZoneAuto: true,
    timeZoneOffset: new Date().getTimezoneOffset(),
    locale: "en_US", // Used if app supports localization
    clockFormat: "12h",
    displayMode: "720p",
    captionMode: "Off",
    captionStyle: [],
    captionLanguage: "en",
    assets: new ArrayBuffer(0),
    maxSimulStreams: 2,
    remoteControls: [],
    customFeatures: [],
    connectionInfo: {
        type: "WiredConnection",
        name: "eth1",
        gateway: "127.0.0.1",
        ip: "127.0.0.1",
        dns: ["8.8.8.8", "8.8.4.4"],
        quality: "Excellent",
    },
    localIps: ["eth1,127.0.0.1"], // In a Browser is not possible to get a real IP, populate it on NodeJS or Electron.
    startTime: Date.now(),
    audioVolume: 50, // Defines the default volume level for system sounds - valid: (0-100)
    audioLanguage: "en",
    autoPlayEnabled: true, // Autoplay device setting - enabled by default, as on a real Roku device
    maxFps: 60,
    minVideoBufferMs: 700, // Simulated minimum buffering floor (ms) before playback starts; only affects instant/cached sources
    tmpVolSize: 32 * 1024 * 1024, // 32 MB
    cacheFSVolSize: 32 * 1024 * 1024, // 32 MB
    logLevel: LogLevel.Warning,
};

// Valid Closed Captions Options
export const CaptionFonts: Map<string, string> = new Map([
    ["default", "cc-serif"],
    ["serif fixed width", "cc-serif-fixed"],
    ["serif proportional", "cc-serif"],
    ["sans serif fixed width", "cc-sans-serif-fixed"],
    ["sans serif proportional", "cc-sans-serif"],
    ["casual", "cc-casual"],
    ["cursive", "cc-cursive"],
    ["small caps", "cc-small-caps"],
]);

export const CaptionSizes: Map<string, number[]> = new Map([
    ["default", [29, 43.5]],
    ["extra small", [20, 30]],
    ["small", [21.5, 32]],
    ["medium", [29, 43.5]],
    ["large", [37.5, 56]],
    ["extra large", [40.5, 61]],
]);

export const CaptionColors: Map<string, string> = new Map([
    ["default", "#B0B0B0"],
    ["bright white", "#FFFFFF"],
    ["white", "#B0B0B0"],
    ["black", "#000000"],
    ["red", "#CA0000"],
    ["green", "#00BB00"],
    ["blue", "#0304D0"],
    ["yellow", "#B2B400"],
    ["magenta", "#C500C5"],
    ["cyan", "#00BBB9"],
]);

export const CaptionOpacities: Map<string, number> = new Map([
    ["default", 1],
    ["off", 0],
    ["25%", 0.25],
    ["50%", 0.5],
    ["75%", 0.75],
    ["100%", 1],
]);

export const CaptionOptions: Map<string, string[]> = new Map([
    ["mode", Array.from(CaptionModes)],
    ["text/font", Array.from(CaptionFonts.keys())],
    ["text/effect", ["default", "none", "raised", "depressed", "uniform", "drop shadow (left)", "drop shadow (right)"]],
    ["text/size", Array.from(CaptionSizes.keys())],
    ["text/color", Array.from(CaptionColors.keys())],
    ["text/opacity", Array.from(CaptionOpacities.keys())],
    ["background/color", Array.from(CaptionColors.keys())],
    ["background/opacity", Array.from(CaptionOpacities.keys())],
    ["window/color", Array.from(CaptionColors.keys())],
    ["window/opacity", Array.from(CaptionOpacities.keys())],
    ["track", ["default"]],
    ["track_composite", ["default"]],
    ["track_analog", ["default"]],
    ["muted", ["unmuted", "muted"]],
]);

// Caption Style Option Interface
export type CaptionStyleOption = {
    id: string;
    style: string;
};

/**
 * Supported Extensions Enumerator
 *
 * This enumerator is used to define the supported BrightScript extensions
 *
 */
export enum SupportedExtension {
    SceneGraph = "brs-scenegraph",
    SDK1 = "brs-sdk1", // Legacy SDK1 extension - planned
    BrightSign = "brs-brightsign", // BrightSign extension - planned
}

/**
 * Extension Information Type
 */
export type ExtensionInfo = {
    name: string;
    library: string;
    version: string;
};

/** cachefs: volume a host keeps across app launches until the page or process restarts (the "reboot"). */
let cacheVolume: SharedArrayBuffer | undefined;

/**
 * Returns the cachefs: volume buffer shared by every app the host runs, replaced with an empty one
 * when the configured volume size changes. Unlike a device, it is not segregated by developer ID.
 * @param device Device configuration with the volume size
 * @returns SharedArrayBuffer backing the cachefs: volume
 */
export function getCacheVolume(device: DeviceInfo) {
    if (cacheVolume?.byteLength !== device.cacheFSVolSize) {
        cacheVolume = new SharedArrayBuffer(device.cacheFSVolSize);
    }
    return cacheVolume;
}

/** Type guard to check if a value is an ExtensionInfo object.
 * @param value the value to check
 * @returns true if the value is an ExtensionInfo object, false otherwise
 */
export function isExtensionInfo(value: any): value is ExtensionInfo {
    return (
        value &&
        typeof value.name === "string" &&
        typeof value.library === "string" &&
        typeof value.version === "string"
    );
}

/**
 * Posted by a Node worker thread once the engine bundle, including its native modules, has loaded.
 * A host must not terminate a worker before this: see `src/node/workerLoad.ts`.
 */
export interface WorkerReady {
    workerReady: true;
}

/** Type guard to check if a value is a WorkerReady message.
 * @param value the value to check
 * @returns true if the value is a WorkerReady message, false otherwise
 */
export function isWorkerReady(value: any): value is WorkerReady {
    return value !== null && typeof value === "object" && value.workerReady === true;
}

/**
 * Frame (screen pixels) data wrapper used to send ImageData across Node worker_threads.
 * node-canvas `ImageData` exposes width/height as prototype getters, which are lost by the
 * structured clone, so the worker flattens frames into this plain shape and the host revives
 * them into a real ImageData instance.
 */
export type FrameData = {
    frameData: Uint8ClampedArray;
    frameWidth: number;
    frameHeight: number;
};

/** Type guard to check if a value is a FrameData object.
 * @param value the value to check
 * @returns true if the value is a FrameData object, false otherwise
 */
export function isFrameData(value: any): value is FrameData {
    return (
        value &&
        typeof value === "object" &&
        isTypeOf(value.frameData, "Uint8ClampedArray") &&
        typeof value.frameWidth === "number" &&
        typeof value.frameHeight === "number"
    );
}

/**
 * Realm-safe type-brand check: `instanceof` fails for objects deserialized from another JS
 * realm (e.g. worker_threads messages received while running under a VM-sandboxed test
 * runner pool, such as Vitest's `vmThreads`), so
 * built-in kinds are matched by their `Object.prototype.toString` brand instead.
 * @param value the value to check
 * @param brand the built-in type name (e.g. "SharedArrayBuffer", "Map", "Uint8ClampedArray")
 * @returns true if the value is of the given built-in kind, false otherwise
 */
export function isTypeOf(value: any, brand: string): boolean {
    return Object.prototype.toString.call(value) === `[object ${brand}]`;
}

/**
 * Registry Data Interface
 */
export interface RegistryData {
    readonly current: Map<string, string>;
    readonly removed: string[];
    isDirty: boolean;
}

/**
 * Channel credential store contents (see `BrsDevice.channelCredentials`), posted to the host whenever
 * an app stores an artifact, so it can persist the store.
 */
export interface ChannelCredData {
    readonly channelCredentials: Map<string, string>;
}

/**
 * Type guard to check if a value is a ChannelCredData object.
 * @param value the value to check
 * @returns true if the value is a ChannelCredData object, false otherwise
 */
export function isChannelCredData(value: any): value is ChannelCredData {
    return value && typeof value === "object" && isTypeOf(value.channelCredentials, "Map");
}

/**
 * Type guard to check if a value is a RegistryData object.
 * @param value the value to check
 * @returns true if the value is a RegistryData object, false otherwise
 */
export function isRegistryData(value: any): value is RegistryData {
    return (
        value &&
        typeof value === "object" &&
        isTypeOf(value.current, "Map") &&
        Array.isArray(value.removed) &&
        typeof value.isDirty === "boolean"
    );
}

/**
 * Graphics (texture memory) debug data, modeling Roku's internal `roGraphics`
 * object exposed via ECP `query/r2d2-bitmaps` and telnet `r2d2_bitmaps`. It lists
 * every bitmap currently loaded into texture memory (and the registered fonts),
 * plus the system/texture memory totals.
 */
export interface GraphicsBitmap {
    address: string; // Synthetic pointer-like id (hex)
    width: number;
    height: number;
    bpp: number; // Bytes per pixel: 4 with alpha, 3 opaque, 1 for font atlases
    size: number; // Approximate texture size in bytes (width * height * bpp)
    name: string; // File URI, URL or font descriptor
}

export interface GraphicsData {
    timestamp: number;
    channelId: string;
    systemMemory: { used: number };
    textureMemory: { used: number; available: number; max: number };
    bitmaps: GraphicsBitmap[];
}

/**
 * Type guard to check if a value is a graphics debug message ({ graphics: GraphicsData }).
 * @param value the value to check
 * @returns true if the value wraps a GraphicsData object, false otherwise
 */
export function isGraphicsData(value: any): value is { graphics: GraphicsData } {
    return (
        value &&
        typeof value === "object" &&
        value.graphics &&
        typeof value.graphics === "object" &&
        Array.isArray(value.graphics.bitmaps) &&
        typeof value.graphics.textureMemory === "object"
    );
}

// Default maximum texture memory (bytes) reported by the graphics debug data.
export const MaxTextureMemory = 100000000;

/**
 * A single cross-thread SceneGraph rendezvous, as reported by ECP `query/sgrendezvous`. Collected at
 * the same instrumentation points as the `logrendezvous` console trace, but only when ECP tracking
 * (`sgrendezvous/track`) is active.
 */
export interface RendezvousEvent {
    id: number; // Monotonic id, shared with the `logrendezvous` console trace sequence
    // Rendezvous start/end, monotonic ms (`sgClock.perfNow()` semantics) — device-observed `start-tm`/
    // `end-tm` are a small-magnitude uptime-like clock, not epoch time, so this is NOT `Date.now()`.
    startTm: number;
    endTm: number;
    line: number; // Source line of the call site that triggered the rendezvous
    file: string; // Source file (pkg:/...) of the call site
}

/**
 * Type guard to check if a value is a rendezvous debug message ({ rendezvous: RendezvousEvent }).
 * @param value the value to check
 * @returns true if the value wraps a RendezvousEvent object, false otherwise
 */
export function isRendezvousEvent(value: any): value is { rendezvous: RendezvousEvent } {
    return (
        value &&
        typeof value === "object" &&
        value.rendezvous &&
        typeof value.rendezvous === "object" &&
        typeof value.rendezvous.id === "number" &&
        typeof value.rendezvous.file === "string"
    );
}

/* Execution Payload Interfaces
 *
 * These interfaces are used to provide information to the interpreter about the
 * device, app/task that will be executed. It may contain the DeviceInfo object,
 * the app manifest, source code, deep link, encryption password, paths,
 * some execution flags and file system paths.
 *
 */
export type AppPayload = {
    device: DeviceInfo;
    launchTime: number;
    manifest: Map<string, string>;
    deepLink: Map<string, string>;
    paths: PkgFilePath[];
    source: string[];
    extensions?: SupportedExtension[];
    pkgZip?: ArrayBuffer;
    extZip?: SharedArrayBuffer;
    password?: string;
    root?: string;
    ext?: string;
};

/**
 * Type guard to check if a value is an AppPayload object.
 * @param value The value to check
 * @returns True if the value is a valid AppPayload
 */
export function isAppPayload(value: any): value is AppPayload {
    return (
        value &&
        typeof value.device === "object" &&
        typeof value.launchTime === "number" &&
        value.manifest instanceof Map &&
        value.deepLink instanceof Map &&
        Array.isArray(value.paths) &&
        Array.isArray(value.source) &&
        (value.pkgZip instanceof ArrayBuffer || value.pkgZip === undefined) &&
        (value.extZip instanceof SharedArrayBuffer || value.extZip === undefined) &&
        (typeof value.password === "string" || value.password === undefined) &&
        (typeof value.root === "string" || value.root === undefined) &&
        (typeof value.ext === "string" || value.ext === undefined)
    );
}

export type TaskPayload = {
    device: DeviceInfo;
    manifest: Map<string, string>;
    taskData: TaskData;
    extensions?: SupportedExtension[];
    paths: PkgFilePath[];
    pkgZip?: ArrayBuffer;
    extZip?: SharedArrayBuffer;
    password?: string;
    root?: string;
    ext?: string;
};

/**
 * Type guard to check if a value is a TaskPayload object.
 * @param value The value to check
 * @returns True if the value is a valid TaskPayload
 */
export function isTaskPayload(value: any): value is TaskPayload {
    return (
        value &&
        typeof value.device === "object" &&
        value.manifest instanceof Map &&
        isTaskData(value.taskData) &&
        (value.pkgZip instanceof ArrayBuffer || value.pkgZip === undefined) &&
        (value.extZip instanceof SharedArrayBuffer || value.extZip === undefined) &&
        (typeof value.root === "string" || value.root === undefined) &&
        (typeof value.ext === "string" || value.ext === undefined)
    );
}

export enum TaskState {
    INIT,
    RUN,
    STOP,
    DONE,
}

export type TaskData = {
    id: number;
    name: string;
    state: TaskState;
    buffer?: SharedArrayBuffer;
    /** Phase 3a: dedicated buffer for direct render→task rendezvous responses (bypasses the broker). */
    directToTask?: SharedArrayBuffer;
    /** Phase 3b: dedicated buffer for direct render→task fan-out of observed-field updates. */
    fanout?: SharedArrayBuffer;
    /** Dedicated buffer for replies to a render-initiated `callFunc` request. See `Task.requestTaskMethodCall`. */
    callBack?: SharedArrayBuffer;
    tmp?: SharedArrayBuffer;
    cacheFS?: SharedArrayBuffer;
    m?: any;
    /** roSGNodeEvents queued on ports held by the task's `m` before launch, keyed by m entry name. */
    portEvents?: Record<string, any[]>;
    render?: string;
};

/**
 * Type guard to check if a value is a TaskData object.
 * @param value The value to check
 * @returns True if the value is a valid TaskData
 */
export function isTaskData(value: any): value is TaskData {
    return (
        value &&
        typeof value.id === "number" &&
        typeof value.name === "string" &&
        Object.values(TaskState).includes(value.state) &&
        (isTypeOf(value.buffer, "SharedArrayBuffer") || value.buffer === undefined) &&
        (typeof value.m === "object" || value.m === undefined) &&
        (typeof value.render === "string" || value.render === undefined)
    );
}

// "post" is a fire-and-forget message used by roRenderThreadQueue (non-blocking, unlike a rendezvous).
export type SyncAction = "set" | "get" | "nil" | "ack" | "call" | "resp" | "post";

export function isSyncAction(value: any): value is SyncAction {
    return typeof value === "string" && ["set", "get", "nil", "ack", "call", "resp", "post"].includes(value);
}

export type SyncType = "global" | "task" | "scene" | "node";

export function isSyncType(value: any): value is SyncType {
    return typeof value === "string" && ["global", "task", "scene", "node"].includes(value);
}

export type ThreadUpdate = {
    id: number;
    action: SyncAction;
    type: SyncType;
    address: string;
    key: string;
    value: any;
    requestId?: number;
    /** Marks a request/reply that must travel over the dedicated `callBackBuffer`, not the broker. */
    direct?: true;
    /** Declared type of the field, in the reply to a read of one that isn't built-in. */
    fieldType?: string;
};

/**
 * Type guard to check if a value is a ThreadUpdate object.
 * @param value The value to check
 * @returns True if the value is a valid ThreadUpdate
 */
export function isThreadUpdate(value: any): value is ThreadUpdate {
    return (
        value &&
        typeof value.id === "number" &&
        isSyncAction(value.action) &&
        isSyncType(value.type) &&
        typeof value.address === "string" &&
        typeof value.key === "string" &&
        (typeof value.requestId === "number" || value.requestId === undefined)
    );
}

/** Monotonic per-process counter ensuring addresses are unique within a thread/worker. */
let addressSequence = 0;

/**
 * Generates a unique hexadecimal address.
 *
 * The address combines a 24-bit random prefix with a monotonic per-process sequence suffix. The
 * sequence guarantees uniqueness within a single thread/worker, while the random prefix makes
 * collisions across threads (each of which has its own sequence) astronomically unlikely. This
 * replaces the previous 24-bit random-only scheme, whose ~16M space risked birthday-paradox
 * collisions in large, long-lived scenes.
 * @returns A unique hex string in uppercase format (e.g., "A1B2C3000001").
 */
export function genHexAddress(): string {
    const random = Math.floor(Math.random() * (0xffffff + 1))
        .toString(16)
        .padStart(6, "0");
    const sequence = (++addressSequence).toString(16).padStart(6, "0");
    return (random + sequence).toUpperCase();
}

/* Package File Path Interface
 *
 * This interface is used to provide information about the paths to the
 * source code and pcode files that are available in the app package.
 * It is sent to the interpreter via `ExecPayload.paths`.
 *
 */
export type PkgFilePath = {
    id: number;
    url: string;
    type: "source" | "pcode";
};

/* App Exit Reason Enumerator
 *
 * This enumerator is used to provide information about the reason
 * why the app was terminated.
 *
 * Roku documentation: https://developer.roku.com/docs/developer-program/getting-started/architecture/dev-environment.md#lastexitorterminationreason-parameter
 */
export enum AppExitReason {
    Unknown = "EXIT_UNKNOWN",
    Crashed = "EXIT_BRIGHTSCRIPT_CRASH",
    Stopped = "EXIT_BRIGHTSCRIPT_STOP",
    UnkFunction = "EXIT_BRIGHTSCRIPT_UNK_FUNC",
    UserNav = "EXIT_USER_NAV",
    Settings = "EXIT_SETTINGS_UPDATE",
    PowerMode = "EXIT_POWER_MODE",
    Packaged = "EXIT_PACKAGER_DONE",
    Invalid = "EXIT_INVALID_PCODE",
    NoPassword = "EXIT_MISSING_PASSWORD",
    UnpackFail = "EXIT_UNPACK_FAILED",
}

/* App Data Interface
 *
 * This interface is used to provide information about the apps that are
 * available in the device and status of the app that is currently running.
 *
 */
export type AppData = {
    id: string;
    title: string;
    subtitle?: string;
    version: string;
    path?: string;
    icon?: string;
    password?: string;
    exitReason?: AppExitReason;
    exitTime?: number;
    params?: Map<string, string>;
    running?: boolean;
};

/**
 * Type guard to check if a value is an AppData object.
 * @param value The value to check
 * @returns True if the value is a valid AppData
 */
export function isAppData(value: any): value is AppData {
    return (
        value &&
        typeof value.id === "string" &&
        typeof value.title === "string" &&
        typeof value.version === "string" &&
        (typeof value.path === "string" || value.path === undefined) &&
        (typeof value.icon === "string" || value.icon === undefined) &&
        (typeof value.password === "string" || value.password === undefined) &&
        (typeof value.exitReason === "string" || value.exitReason === undefined) &&
        (typeof value.exitTime === "number" || value.exitTime === undefined) &&
        (isTypeOf(value.params, "Map") || value.params === undefined) &&
        (typeof value.running === "boolean" || value.running === undefined)
    );
}

/**
 * NDK Start Interface
 */
export type NDKStart = {
    app: "roku_browser" | "SDKLauncher";
    params: string[];
    env: string[];
};

/**
 * Type guard to check if a value is an NDKStart object.
 * @param value The value to check
 * @returns True if the value is a valid NDKStart
 */
export function isNDKStart(value: any): value is NDKStart {
    return (
        value &&
        typeof value.app === "string" &&
        ["roku_browser", "SDKLauncher"].includes(value.app) &&
        Array.isArray(value.params) &&
        Array.isArray(value.env)
    );
}

/* Remote Control Interface
 *
 * This interface is used to provide information about the remote controls
 * that are available in the device.
 *
 */
export type RemoteControl = {
    model: number;
    features: string[];
};

/* Platform Interface
 *
 * This interface is used to provide information about the environment
 * where the engine is running.
 *
 */
export type PlatformInfo = {
    inBrowser: boolean;
    inChromium: boolean;
    inFirefox: boolean;
    inSafari: boolean;
    inElectron: boolean;
    inAndroid: boolean;
    inIOS: boolean;
    inMacOS: boolean;
    inWindows: boolean;
    inLinux: boolean;
    inChromeOS: boolean;
};

/* Connection Information Interface
 *
 * This interface is used to provide information about the connection
 * that is available in the device.
 *
 */
export type ConnectionInfo = {
    type: "WiFiConnection" | "WiredConnection" | "";
    name: string;
    ip: string;
    gateway: string;
    quality: "Excellent" | "Good" | "Fair" | "Poor";
    dns?: string[];
    protocol?: string;
    ssid?: string;
};

// Shared array data types enumerator
export enum DataType {
    DBG, // Debug Command
    DBT, // Debug Thread Id
    BUF, // Buffer flag
    VDO, // Video Event
    VDX, // Video Event Index
    VSE, // Video Selected
    VLP, // Video Load Progress
    VPS, // Video Position
    VDR, // Video Duration
    VAT, // Video Audio Track
    VTT, // Video Text Track
    SND, // Sound Event
    SDX, // Sound Event Index
    SPS, // Sound Position
    SDR, // Sound Duration
    WAV, // Wave Audio
    WAV1, // Reserved for second stream
    WAV2, // Reserved for third stream
    EVE, // External Volume Event
    MUHS, // Memory Used Heap Size
    MHSL, // Memory Heap Size Limit
    MBWD, // Measured Bandwidth
    CEC, // Consumer Electronics Control
    HDMI, // HDMI Status
    RHB, // Render Thread Heartbeat (statement counter, render thread writes only)
    RDN, // Rendezvous sequence Number (monotonic id shared by all threads for logRendezvous tracing)
    RDT, // Rendezvous Data Tracking (0/1), ECP `sgrendezvous` track/untrack state
    RDZ, // Rendezvous Logging (0/1), enable/disable logRendezvous console trace
    GPX, // Multiple Controllers Support (0/1), mirrors the `multi_controllers` manifest flag
    MSE, // Mouse Controls Support (0/1), mirrors the `mouse_controls` manifest flag
    // Key Buffer starts here: KeyBufferSize * KeyArraySpots
    RID, // Remote Id
    KEY, // Key Code
    MOD, // Key State (down/up)
}

// External Volume constants
export const ExtVolInitialSize = 32 * 1024;
export const ExtVolMaxSize = 32 * 1024 * 1024;

// Registry constants
export const RegistryInitialSize = 32 * 1024;
export const RegistryMaxSize = 64 * 1024;

// Channel credential store constants (the simulated Roku cloud store behind StoreChannelCredData)
export const ChannelCredInitialSize = 4 * 1024;
export const ChannelCredMaxSize = 256 * 1024;
/** Largest artifact a single app may store, in UTF-8 bytes (an engine limit; Roku documents none). */
export const ChannelCredMaxDataSize = 16 * 1024;

// Key Buffer Constants
export const KeyBufferSize = 5;
export const KeyArraySpots = 3;

// Analog Controller State - fixed block right after the key buffer, one slice per possible
// gamepad. Holds continuous stick/trigger values (fixed-point *1000 ints on the wire). This is
// NOT part of the discrete key-event ring buffer above: it always reflects the *current* live
// axis position (polled continuously), independent of press/release event flow. Only populated
// when the `multi_controllers` manifest flag is enabled - see `roUniversalControlEvent.GetValue()`.
export const MaxControllers = 4;
export const AnalogAxesPerController = 6; // LeftX, LeftY, RightX, RightY, LeftTrigger, RightTrigger
export const AnalogBufferIndex = DataType.RID + KeyBufferSize * KeyArraySpots;
export const AnalogBufferSize = MaxControllers * AnalogAxesPerController;
export const AxisFixedPoint = 1000; // Scale of the fixed-point ints in the analog and mouse buffers

// Mouse Movement State - fixed block right after the analog buffer. Each slot accumulates the
// relative mouse motion (fixed-point *AxisFixedPoint ints, summed with `Atomics.add` by the
// main thread while the pointer is captured) until BrightScript reads it, which swaps it back
// to 0 (`Atomics.exchange`), so no motion is lost between reads. Only populated when the
// `mouse_controls` manifest flag is enabled - see `roRemoteInfo.GetMouseMovement()`.
export const MouseBufferIndex = AnalogBufferIndex + AnalogBufferSize;
export const MouseBufferSize = 4; // X, Y, Wheel, Captured
export const MouseCapturedIndex = MouseBufferIndex + 3; // 1 while the display has captured the mouse

// Index where the data buffer starts and the size of the data buffer.
// Derived from the mouse buffer so the data buffer always begins right after it, no matter how
// many status/key/analog/mouse slots are added above it.
export const DataBufferIndex = MouseBufferIndex + MouseBufferSize;
export const DataBufferSize = 1024;

// Remote control type
export enum RemoteType {
    IR = 10, // Infra Red (default)
    WD = 20, // Wifi Direct (keyboard simulation)
    BT = 30, // Bluetooth (gamepad simulation)
    SIM = 40, // Simulated
    ECP = 50, // External Control Protocol
    RMOB = 60, // Roku Mobile App (ECP2)
    MS = 70, // Mouse (brs-engine extension, pointer-lock capture - see `mouse_controls`)
}
// Other RBI valid remote codes:
// CEC - Consumer Electronics Control
// MHL - Mobile High-Definition Link
// FP - Front Panel (for on-device controls)

// Key Event Interface
export interface KeyEvent {
    remote: string; // Remote Id (Remote Type:Remote Index)
    key: number; // Key Code
    mod: number; // Modifier (0 = press, 100 = release)
}

// brs-engine extension: analog stick/trigger axis indices for `roUniversalControlEvent.GetValue()`.
// No equivalent on real Roku hardware - see docs/remote-control.md.
export enum AnalogAxis {
    LeftX = 0,
    LeftY = 1,
    RightX = 2,
    RightY = 3,
    LeftTrigger = 4,
    RightTrigger = 5,
}

// brs-engine extension: mouse movement axes, offsets into the mouse buffer (MouseBufferIndex).
// No equivalent on real Roku hardware - see docs/remote-control.md.
export enum MouseAxis {
    X = 0,
    Y = 1,
    Wheel = 2,
}

// brs-engine extension: key codes for the mouse buttons, delivered as `roUniversalControlEvent`s
// from the `MS` remote. Kept above the Unicode range (0x10FFFF) so `GetChar()`/SceneGraph never
// read them as characters, and above the channel/color keys (1114134-1114230).
export const MouseButtonCodes: ReadonlyMap<string, number> = new Map([
    ["mouseleft", 1114300],
    ["mousemiddle", 1114301],
    ["mouseright", 1114302],
    ["mouseback", 1114303],
    ["mouseforward", 1114304],
]);

/**
 * Shared-array base index for a remote's analog state slice, or -1 when not applicable (only
 * Bluetooth gamepad remotes within `MaxControllers` get one). Shared by the writer
 * (src/api/control.ts, main thread) and the reader (BrsDevice, worker thread) so both sides
 * agree on the wire layout.
 */
export function analogSlotBase(remoteType: RemoteType, remoteIdx: number): number {
    if (remoteType !== RemoteType.BT || remoteIdx < 1 || remoteIdx > MaxControllers) {
        return -1;
    }
    return AnalogBufferIndex + (remoteIdx - 1) * AnalogAxesPerController;
}

// Debug prompt
export const DebugPrompt = "Brightscript Debugger> ";

// Debug commands enumerator
export enum DebugCommand {
    BSCS,
    BT,
    CLASSES,
    CONT,
    EXIT,
    EXPR,
    HELP,
    LAST,
    LIST,
    NEXT,
    SGNODES,
    STATS,
    STEP,
    THREAD,
    THREADS,
    VAR,
    BREAK,
    PAUSE,
}

// Media events enumerator
export enum MediaEvent {
    Selected,
    Full,
    Partial,
    Paused,
    Resumed,
    Finished,
    Failed,
    Loading,
    StartStream,
    StartPlay,
    Position,
    TooMany,
}

// Media playback error codes enumerator
export enum MediaErrorCode {
    Network = 0,
    Http = -1,
    TimeOut = -2,
    Unknown = -3,
    EmptyList = -4,
    Unsupported = -5,
    DRM = -6,
}

// Media Track Interface
export interface MediaTrack {
    id: string;
    name: string;
    lang: string;
    codec?: string;
}

/**
 * Type guard to check if a value is a MediaTrack object.
 * @param value The value to check
 * @returns True if the value is a valid MediaTrack
 */
export function isMediaTrack(value: any): value is MediaTrack {
    return (
        value &&
        typeof value.id === "string" &&
        typeof value.name === "string" &&
        typeof value.lang === "string" &&
        (typeof value.codec === "string" || value.codec === undefined)
    );
}

// Buffer Data Types enumerator
export enum BufferType {
    DEBUG_EXPR,
    MEDIA_TRACKS,
    SYS_LOG,
    INPUT,
    R2D2, // Request flag for graphics/texture-memory debug data (r2d2-bitmaps)
}

// Default Roku Sounds
export const DefaultSounds = ["select", "navsingle", "navmulti", "deadend"];

// Maximum number of simultaneous sound streams
export const MaxSoundStreams = 3;

// Media Files Extensions
export const AudioExt = new Set<string>(["wav", "mp2", "mp3", "m4a", "aac", "ogg", "oga", "ac3", "wma", "flac"]);

export const VideoExt = new Set<string>(["mp4", "m4v", "mkv", "mov"]);

// DRM Info Entry
export type DrmInfoEntry = {
    multikey: boolean;
    securestop: boolean;
    tee: boolean;
    version: string;
    securityLevel: string;
    keySystem: string;
    robustness: string;
};

/**
 * Detects the platform where the BrightScript engine is running.
 * Checks for browser type, OS, and runtime environment.
 * @returns PlatformInfo object with boolean flags for each platform
 */
export function getPlatform(): PlatformInfo {
    let inBrowser = false;
    let inChromium = false;
    let inFirefox = false;
    let inSafari = false;
    let inElectron = false;
    let inAndroid = false;
    let inChromeOS = false;
    let inIOS = false;
    let inMacOS = false;
    let inLinux = false;
    let inWindows = false;
    if (typeof window !== "undefined") {
        inBrowser = true;
        inChromium = ("chrome" in window || (window.Intl && "v8BreakIterator" in Intl)) && "CSS" in window;
    }
    if (typeof navigator !== "undefined" && typeof navigator.userAgent === "string") {
        let ua = navigator.userAgent;
        // Check Browsers
        if (ua.includes("Electron")) {
            inElectron = true;
            inChromium = true;
        } else if (/Firefox\D+(\d+)/.test(ua)) {
            inFirefox = true;
        } else if (/^((?!chrome|android).)*safari/i.test(ua)) {
            inSafari = true;
        }
        // Check OS
        if (/Android/.test(ua)) {
            inAndroid = true;
        } else if (/CrOS/.test(ua)) {
            inChromeOS = true;
        } else if (/iP[ao]d|iPhone/i.test(ua)) {
            inIOS = true;
        } else if (/Mac OS/.test(ua) && !/like Mac OS/.test(ua)) {
            inMacOS = true;
        } else if (/Linux/.test(ua)) {
            inLinux = true;
        } else if (/Windows/.test(ua)) {
            inWindows = true;
        }
    } else if (process.platform === "android") {
        inAndroid = true;
    } else if (process.platform === "darwin") {
        inMacOS = true;
    } else if (process.platform === "linux") {
        inLinux = true;
    } else if (process.platform === "win32") {
        inWindows = true;
    }

    return {
        inBrowser: inBrowser,
        inChromium: inChromium,
        inFirefox: inFirefox,
        inSafari: inSafari,
        inElectron: inElectron,
        inAndroid: inAndroid,
        inChromeOS: inChromeOS,
        inIOS: inIOS,
        inLinux: inLinux,
        inMacOS: inMacOS,
        inWindows: inWindows,
    };
}

/**
 * Parses a Roku manifest file into a Map of key-value pairs.
 * Ignores empty lines and comments starting with #.
 * @param contents The manifest file content as a string
 * @returns Map containing the parsed manifest entries
 */
export function parseManifest(contents: string) {
    const keyValuePairs = contents
        // for each line
        .split("\n")
        // remove trailing carriage return
        .map((line) => line.replaceAll("\r", ""))
        // separate keys and values
        .map((line) => {
            // skip empty lines and comments
            if (line.trim() === "" || line.startsWith("#")) {
                return ["", ""];
            }
            const equals = line.indexOf("=");
            if (equals === -1) {
                // no equals sign found, skip this line
                return ["", ""];
            }
            return [line.slice(0, equals), line.slice(equals + 1)];
        })
        // keep only non-empty keys and values
        .filter(([key, value]) => key && value)
        // return as string pairs
        .map(([key, value]): [string, string] => [key, value]);

    return new Map<string, string>(keyValuePairs);
}

/**
 * Returns the AppExitReason enum value from a string.
 * @param value The exit reason string to parse
 * @returns The corresponding AppExitReason or AppExitReason.Unknown if invalid
 */
export function getExitReason(value: string): AppExitReason {
    if (Object.values(AppExitReason).includes(value as any)) {
        return value as AppExitReason;
    } else {
        return AppExitReason.Unknown;
    }
}

/**
 * Converts a number to an 8-character hexadecimal string.
 * @param value The number to convert
 * @param pad Optional padding character (defaults to "0")
 * @returns Hexadecimal string representation padded to 8 characters
 */
export function numberToHex(value: number, pad: string = ""): string {
    return (value >>> 0).toString(16).padStart(8, pad);
}

/**
 * Parses text file content into an array of lines.
 * @param content Optional text file content as a string
 * @returns Array of lines from the text file (empty array if no content)
 */
export function parseTextFile(content?: string): string[] {
    let lines: string[] = [];
    if (content) {
        lines = content.trimEnd().split("\n");
    }
    return lines;
}

/**
 * Extracts Roku OS version components from a firmware string.
 * @param firmware The firmware version string (e.g., "48G.04E05531A")
 * @returns Map with keys: major, minor, revision, build, plid
 */
export function getRokuOSVersion(firmware: string) {
    const osVersion: Map<string, string> = new Map();
    if (firmware.length > 0) {
        const versions = "0123456789ACDEFGHJKLMNPRSTUVWXY";
        osVersion.set("major", versions.indexOf(firmware.charAt(2)).toString());
        osVersion.set("minor", firmware.slice(4, 5));
        osVersion.set("revision", firmware.slice(5, 6));
        osVersion.set("build", firmware.slice(8, 12));
        osVersion.set("plid", firmware.slice(0, 2));
    }
    return osVersion;
}

/**
 * Returns the current UTC timestamp in Roku beacon date format.
 *
 * `Intl.DateTimeFormat`'s `2-digit` style only zero-pads reliably when the field is formatted
 * alongside a full date/time context; requested in isolation (as each component is here, so UTC
 * conversion can be applied per-field) it silently drops the leading zero below 10 — so each part
 * is padded manually instead of trusting the formatter's `2-digit` option.
 * @returns Formatted date string (MM-DD HH:MM:SS.mmm)
 */
export function getNow(): string {
    let d = new Date();
    let pad = (value: string | number, width: number = 2) => String(value).padStart(width, "0");
    let mo = pad(new Intl.DateTimeFormat("en-GB", { month: "2-digit", timeZone: "UTC" }).format(d));
    let da = pad(new Intl.DateTimeFormat("en-GB", { day: "2-digit", timeZone: "UTC" }).format(d));
    let hr = pad(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", timeZone: "UTC" }).format(d));
    let mn = pad(new Intl.DateTimeFormat("en-GB", { minute: "2-digit", timeZone: "UTC" }).format(d));
    let se = pad(new Intl.DateTimeFormat("en-GB", { second: "2-digit", timeZone: "UTC" }).format(d));
    let ms = pad(d.getMilliseconds(), 3);
    return `${mo}-${da} ${hr}:${mn}:${se}.${ms}`;
}
