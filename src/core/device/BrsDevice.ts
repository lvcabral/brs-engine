/*---------------------------------------------------------------------------------------------
 *  BrightScript Engine (https://github.com/lvcabral/brs-engine)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import {
    AnalogAxesPerController,
    analogSlotBase,
    DataBufferIndex,
    DataType,
    DebugCommand,
    KeyArraySpots,
    KeyBufferSize,
    KeyEvent,
    RegistryInitialSize,
    RegistryMaxSize,
    RemoteType,
    DefaultDeviceInfo,
    DeviceInfo,
    DefaultSounds,
    MaxSoundStreams,
    RegistryData,
    AppPayload,
    TaskPayload,
    ExtVolInitialSize,
    ExtVolMaxSize,
    BufferType,
    AppData,
    ChannelCredData,
    ChannelCredInitialSize,
    ChannelCredMaxSize,
    MouseAxis,
    MouseBufferIndex,
    MouseCapturedIndex,
    AxisFixedPoint,
} from "../common";
import { collectGraphicsData } from "./Graphics";
import SharedObject from "../SharedObject";
import { FileSystem } from "./FileSystem";
import { OutputProxy } from "./OutputProxy";
import type { Lexeme } from "../lexer/Lexeme";

/** How long a device keeps running an app whose last screen closed, when Main reaches no message loop. */
const AppEndDelayMs = 1000;

/** A screen that can own the display: an `roScreen`, or a SceneGraph screen registered by its extension. */
export interface DisplayScreen {
    /** False once the screen is closed or released; it then gives the display back. */
    ownsDisplay(): boolean;
    /** Shows this screen's last frame again, when the screen above it gives the display back. */
    restoreDisplay?(): void;
}

export class BrsDevice {
    static readonly deviceInfo: DeviceInfo = DefaultDeviceInfo;
    static readonly registry: RegistryData = { current: new Map<string, string>(), removed: [], isDirty: false };
    static readonly fileSystem: FileSystem = new FileSystem();
    static readonly extVolume: SharedObject = new SharedObject(ExtVolInitialSize, ExtVolMaxSize);
    static readonly isDevMode = process.env.NODE_ENV === "development";
    static readonly keysBuffer: KeyEvent[] = [];
    private static readonly displayStack: DisplayScreen[] = [];
    /** `performance.now()` time the app ends at because its last screen closed; 0 is due now. */
    private static appEndAt: number | undefined;
    static readonly terms: Map<string, string> = new Map<string, string>();
    static readonly sfx: string[] = DefaultSounds.slice();
    static readonly bscs = new Map<string, number>();
    static readonly stats = new Map<Lexeme, number>();
    static readonly nodes = new Map<string, { name: string; count: number }>();

    static stdout: OutputProxy = new OutputProxy(process.stdout, true);
    static stderr: OutputProxy = new OutputProxy(process.stderr, true);

    static sharedArray: Int32Array = new Int32Array(0);
    /** Debug instrumentation / resource tracking enabled (false in production mode).
     * Mirrors `debugOnCrash`: when off, the engine skips counting components/nodes,
     * lexeme stats, the texture registry, and the crash/`bt` backtrace output. */
    static tracking: boolean = false;
    static displayEnabled: boolean = true;
    static singleKeyEvents: boolean = true; // Default Roku behavior is `true`
    static useCORSProxy: boolean = true; // If CORS proxy is configured, use it by default
    static multiControllers: boolean = false; // Reset every app run in setManifest(); off = no behavior change
    static mouseControls: boolean = false; // Reset every app run in setManifest(); off = no mouse capture
    static readonly perRemoteState: Map<string, { key: number; mod: number }> = new Map();
    static lastRemote: number = 0;
    static lastKey: number = -1;
    static lastMod: number = -1;
    static lastKeyTime: number = Date.now();
    static currKeyTime: number = Date.now();

    /** Current Thread ID for the environment */
    static threadId: number = 0;

    /** True when the engine is running inside a worker thread (Web Worker or Node worker_threads).
     * The Micro Debugger uses it to read commands from the shared array instead of blocking stdin. */
    static isWorkerThread: boolean = false;

    /** Monotonic counter published to the shared array by the render thread (see bumpRenderHeartbeat) */
    private static renderHeartbeat: number = 0;

    /** External Storage Volume (ext1:) properties */
    private static extVolVersion: number = -1;
    private static extVolMounted: boolean = false;

    /** Clock Support properties */
    private static timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone;
    private static clockFormat: string = "12h";
    private static locale: string = "en-US";

    /** Memory Volumes Shared Buffers */
    private static tmpVolume?: SharedArrayBuffer;
    private static cacheFS?: SharedArrayBuffer;

    /** Array Buffer to Share the Registry across threads */
    private static registryVersion: number = 0;
    private static sharedRegistry?: SharedObject;

    /** Channel credential store: the simulated Roku cloud store behind StoreChannelCredData, keyed
     * `developerId.channelId`. Shared across threads through its own buffer and persisted by the host
     * — never part of the registry, which is the app's own storage. */
    private static channelCredentials = new Map<string, string>();
    private static channelCredVersion: number = 0;
    private static sharedChannelCreds?: SharedObject;

    /**
     * Returns the SharedArrayBuffer used for the tmp: volume.
     * Creates the buffer if it doesn't exist.
     * @returns SharedArrayBuffer for tmp: volume
     */
    static getTmpVolume(): SharedArrayBuffer {
        this.tmpVolume ??= new SharedArrayBuffer(this.deviceInfo.tmpVolSize);
        return this.tmpVolume;
    }

    /**
     * Returns the SharedArrayBuffer used for the cachefs: volume.
     * Creates the buffer if it doesn't exist.
     * @returns SharedArrayBuffer for cachefs: volume
     */
    static getCacheFS(): SharedArrayBuffer {
        this.cacheFS ??= new SharedArrayBuffer(this.deviceInfo.cacheFSVolSize);
        return this.cacheFS;
    }

    /**
     * Sets up the file system with provided application payload and memory volumes.
     * @param payload Partial application/task payload with device and zip information
     */
    static setupFileSystem(payload: Partial<AppPayload & TaskPayload>) {
        if (payload.device === undefined) {
            throw new Error("Device information is required to setup the file system.");
        }
        if (payload.extZip) {
            const uev = Atomics.load(this.sharedArray, DataType.EVE);
            this.extVolume.setBuffer(payload.extZip);
            this.extVolVersion = this.extVolume.getVersion();
            this.extVolMounted = uev === 1;
        }
        // The host keeps cachefs: across app launches (until the page or process restarts), as on a device.
        if (payload.device.cacheFSBuffer) {
            this.cacheFS = payload.device.cacheFSBuffer;
        }
        if (!payload.taskData) {
            // App launch: no other thread has the volume mounted yet.
            this.fileSystem.compactCacheFS(this.getCacheFS());
        }
        try {
            this.fileSystem.setup(
                payload.device.assets,
                payload.taskData?.tmp ?? this.getTmpVolume(),
                payload.taskData?.cacheFS ?? this.getCacheFS(),
                payload.pkgZip,
                this.extVolMounted ? this.extVolume.loadData() : undefined,
                payload.root,
                payload.ext
            );
        } catch (err: any) {
            this.stderr.write(`error,[BrsDevice] Error setting up file system: ${err.message}`);
        }
    }

    /**
     * Mounts the external storage volume (ext1:) from the provided shared array buffer.
     * @param extData ArrayBufferLike containing the external volume zip data
     * @returns True if mounted successfully, false otherwise
     */
    static mountExtVolume(extData: ArrayBufferLike) {
        if (this.extVolMounted || extData.byteLength === 0) {
            return false;
        }
        try {
            this.extVolume.storeData(extData);
            this.extVolVersion = this.extVolume.getVersion();
            const zipData = this.extVolume.loadData();
            if (!zipData) return false;
            this.fileSystem.mountExt(zipData);
            this.extVolMounted = true;
            return true;
        } catch (err: any) {
            this.stderr.write(`error,[BrsDevice] Error mounting external storage volume (ext1:): ${err.message}`);
        }
        return false;
    }

    /**
     * Mounts the external storage volume (ext1:) from the provided file path.
     * @param extPath Path to the external volume zip file
     * @returns True if mounted successfully, false otherwise
     */
    static mountExtPathVolume(extPath: string) {
        if (this.extVolMounted) {
            return false;
        }
        this.fileSystem.setExt(extPath);
        this.extVolMounted = true;
        return true;
    }

    /**
     * Unmounts the external storage volume (ext1:) if it is currently mounted.
     * @returns True if unmounted successfully, false otherwise
     */
    static umountExtVolume() {
        if (!this.extVolMounted) {
            return false;
        }
        this.extVolMounted = false;
        this.fileSystem.umountExt();
        return true;
    }

    /**
     * Refreshes the external storage volume (ext1:) if it has been updated.
     * @returns True if the volume was refreshed or unmounted, false otherwise
     */
    static refreshExtVolume() {
        try {
            const uev = Atomics.load(this.sharedArray, DataType.EVE);
            if (uev === -1 || (!this.extVolMounted && uev === 0)) {
                // No update event or not mounted and event is 0 (unmounted)
                return false;
            } else if (this.extVolMounted && uev === 0) {
                // Mounted but event is 0 (unmounted)
                this.umountExtVolume();
                return true;
            }
            // Mounted and event is 1 (mounted) - check for updates
            if (this.fileSystem.ext) {
                // Mounted from path, no need to refresh
                return false;
            } else if (this.extVolume.getVersion() !== this.extVolVersion) {
                this.extVolVersion = this.extVolume.getVersion();
                const zipData = this.extVolume.loadData();
                if (zipData !== undefined) {
                    this.fileSystem.mountExt(zipData);
                    this.extVolMounted = true;
                    return true;
                } else if (this.isDevMode) {
                    this.stderr.write(
                        "warning,[BrsDevice] No data found in external storage volume (ext1:) to refresh."
                    );
                }
            }
        } catch (err: any) {
            Atomics.store(this.sharedArray, DataType.EVE, -1); // reset event on error
            if (this.isDevMode) {
                this.stderr.write(`error,[BrsDevice] Error refreshing external storage volume (ext1:): ${err.message}`);
            }
        }
        return false;
    }

    /**
     * Resets all memory volumes (tmp: and cachefs:) by clearing their buffers.
     * Reinitializes the file system with cleared volumes.
     */
    static resetMemoryVolumes() {
        const tmpView = new Uint8Array(this.getTmpVolume());
        tmpView.fill(0);
        const cacheView = new Uint8Array(this.getCacheFS());
        cacheView.fill(0);
        this.fileSystem.resetMemoryFS(this.tmpVolume!, this.cacheFS!);
    }

    /**
     * Updates the device registry with the provided data.
     * @param data Map or SharedArrayBuffer with registry content
     */
    static setRegistry(data: Map<string, string> | SharedArrayBuffer) {
        let registry: Map<string, string>;
        if (data instanceof SharedArrayBuffer) {
            this.sharedRegistry = new SharedObject(RegistryInitialSize, RegistryMaxSize);
            this.sharedRegistry.setBuffer(data);
            this.registryVersion = this.sharedRegistry.getVersion();
            registry = new Map(Object.entries(this.sharedRegistry.load()));
        } else {
            registry = data;
        }
        for (const [key, value] of registry) {
            this.registry.current.set(key, value);
        }
        this.registry.isDirty = false;
    }

    /**
     * Stores the current registry to the shared buffer and notifies the main thread for persistence.
     */
    static flushRegistry() {
        postMessage(this.registry);
        this.sharedRegistry?.store(Object.fromEntries(this.registry.current));
        // Clear removed keys after persistence
        this.registry.removed.length = 0;
        this.registry.isDirty = false;
    }

    /**
     * Refreshes the registry from the shared buffer if a newer version is available.
     */
    static refreshRegistry() {
        if (this.sharedRegistry && this.sharedRegistry.getVersion() !== this.registryVersion) {
            this.registryVersion = this.sharedRegistry.getVersion();
            const registry: Map<string, string> = new Map(Object.entries(this.sharedRegistry.load()));
            this.registry.current.clear();
            for (const [key, value] of registry) {
                this.registry.current.set(key, value);
            }
            this.registry.isDirty = false;
        }
    }

    /**
     * Returns the app currently running, as listed in the device's app list.
     * @returns The running app, or `undefined` when none is listed (e.g. a bare `.brs` run)
     */
    static getRunningApp(): AppData | undefined {
        return this.deviceInfo.appList?.find((app: AppData) => app.running);
    }

    /**
     * Loads the channel credential store, from the buffer shared with the other threads or from a
     * plain map (a persisted copy, when no buffer is shared).
     * @param data Map or SharedArrayBuffer with the store content
     */
    static setChannelCredentials(data: Map<string, string> | SharedArrayBuffer) {
        if (data instanceof SharedArrayBuffer) {
            this.sharedChannelCreds = new SharedObject(ChannelCredInitialSize, ChannelCredMaxSize);
            this.sharedChannelCreds.setBuffer(data);
            this.channelCredVersion = -1;
            this.refreshChannelCredentials();
        } else {
            this.channelCredentials = new Map(data);
        }
    }

    /**
     * Reads an artifact from the channel credential store.
     * @param key Store key (`developerId.channelId`)
     * @returns The stored artifact, or `undefined` when nothing is stored
     */
    static getChannelCredential(key: string): string | undefined {
        this.refreshChannelCredentials();
        return this.channelCredentials.get(key);
    }

    /**
     * Writes an artifact to the channel credential store (an empty one clears the entry), then
     * publishes the store to the other threads and to the host, for persistence.
     * @param key Store key (`developerId.channelId`)
     * @param value Artifact to store
     */
    static setChannelCredential(key: string, value: string) {
        this.refreshChannelCredentials();
        if (value === "") {
            this.channelCredentials.delete(key);
        } else {
            this.channelCredentials.set(key, value);
        }
        if (this.sharedChannelCreds) {
            this.sharedChannelCreds.store(Object.fromEntries(this.channelCredentials));
            this.channelCredVersion = this.sharedChannelCreds.getVersion();
        }
        const data: ChannelCredData = { channelCredentials: this.channelCredentials };
        postMessage(data);
    }

    /** Reloads the channel credential store if another thread published a newer version. */
    private static refreshChannelCredentials() {
        const shared = this.sharedChannelCreds;
        if (shared && shared.getVersion() !== this.channelCredVersion) {
            this.channelCredVersion = shared.getVersion();
            this.channelCredentials = new Map(Object.entries(shared.load()));
        }
    }

    /**
     * Sets up the device shared array for inter-thread communication.
     * @param sharedArray Int32Array to be used as the shared array
     */
    static setSharedArray(sharedArray: Int32Array) {
        this.sharedArray = sharedArray;
    }

    /**
     * Sets the device info by merging provided values with existing configuration.
     * Normalizes and validates device info values before assignment.
     * @param deviceInfo DeviceInfo object with configuration to set
     */
    static setDeviceInfo(deviceInfo: DeviceInfo) {
        for (const key of Object.keys(deviceInfo) as (keyof DeviceInfo)[]) {
            if (
                key.startsWith("registry") ||
                key.startsWith("channelCred") ||
                key === "assets" ||
                key === "cacheFSBuffer"
            ) {
                continue;
            }
            const newValue = this.normalizeDeviceInfoValue(key, deviceInfo[key]);
            this.assignDeviceInfoValue(key, newValue);
        }
        this.clockFormat = BrsDevice.deviceInfo.clockFormat;
        this.timeZone = BrsDevice.deviceInfo.timeZone;
        this.locale = BrsDevice.deviceInfo.locale.replace("_", "-");
        this.tracking = BrsDevice.deviceInfo.debugOnCrash === true;
    }

    /**
     * Assigns the device info value to the static deviceInfo object
     * @param key Key of the DeviceInfo
     * @param value Value to be assigned
     */
    private static assignDeviceInfoValue<K extends keyof DeviceInfo>(key: K, value: DeviceInfo[K]) {
        this.deviceInfo[key] = value;
    }

    /**
     * Normalizes certain device info values before assignment
     * @param key Key of the DeviceInfo
     * @param value Value to be normalized
     * @returns Normalized value
     */
    private static normalizeDeviceInfoValue<K extends keyof DeviceInfo>(key: K, value: DeviceInfo[K]): DeviceInfo[K] {
        if (key === "developerId" && typeof value === "string") {
            // Prevent developerId from having "." to avoid issues on registry persistence
            return value.replace(".", ":") as DeviceInfo[K];
        }
        if (key === "corsProxy") {
            // make sure the CORS proxy is valid URL and ends with "/"
            const corsValue = typeof value === "string" ? value : "";
            if (corsValue.length === 0 || !corsValue.startsWith("http")) {
                return "" as DeviceInfo[K];
            }
            return (corsValue.endsWith("/") ? corsValue : `${corsValue}/`) as DeviceInfo[K];
        }
        return value;
    }

    /**
     * Loads the localized terms based on the current locale ID to the terms map.
     * Note: Only to be called after filesystem volumes are mounted.
     */
    static loadLocaleTerms() {
        const locale = this.locale.replace("-", "_");
        const termsFile = `common:/locale/${locale}/terms.json`;
        if (this.fileSystem.existsSync(termsFile)) {
            const termsJson = this.fileSystem.readFileSync(termsFile, "utf8");
            if (termsJson) {
                for (const [key, value] of Object.entries(JSON.parse(termsJson))) {
                    if (typeof value === "string") {
                        this.terms.set(key, value);
                    }
                }
            }
        }
    }

    /**
     * Gets the current display mode based on device info.
     * @returns Display mode string ("FHD", "HD", or "SD")
     */
    static getDisplayMode(): string {
        if (this.deviceInfo?.displayMode?.startsWith("1080")) {
            return "FHD";
        } else if (this.deviceInfo?.displayMode?.startsWith("480")) {
            return "SD";
        }
        return "HD";
    }

    /**
     * Returns the translated term based on current locale ID.
     * @param term Term to be translated
     * @returns Translated term or original if not found
     */
    static getTerm(term: string): string {
        return this.terms.get(term) ?? term;
    }

    /**
     * Returns the configured CORS proxy with the URL if applicable.
     * Skips proxy for localhost and 127.0.0.1.
     * @param url Optional URL to be fetched (defaults to empty string)
     * @returns Proxied URL or original URL
     */
    static getCORSProxy(url: string = "") {
        const corsProxy = this.deviceInfo.corsProxy ?? "";
        const useProxy = this.useCORSProxy && !url.includes("//localhost") && !url.includes("//127.0.0.1");
        return useProxy ? `${corsProxy}${url}` : url;
    }

    /**
     * Checks if the Break/Pause Command or Debug Thread is set in the shared array.
     * Handles debug pause and continue states.
     * @param debugSession Whether debug session is active
     * @returns Debug command code
     */
    static checkBreakCommand(debugSession: boolean): number {
        this.bumpRenderHeartbeat();
        // Serve on-demand graphics/texture-memory debug requests (r2d2-bitmaps). The
        // request flag is set in the shared buffer by the ECP/API thread; collect the
        // current texture memory state and post it back as a data object.
        if (Atomics.load(this.sharedArray, DataType.BUF) === BufferType.R2D2) {
            Atomics.store(this.sharedArray, DataType.BUF, -1);
            postMessage({ graphics: collectGraphicsData("dev") });
        }
        let cmd = debugSession ? DebugCommand.BREAK : -1;
        if (!debugSession) {
            cmd = Atomics.load(this.sharedArray, DataType.DBG);
            if (cmd === DebugCommand.BREAK) {
                Atomics.store(this.sharedArray, DataType.DBG, -1);
            } else if (cmd === DebugCommand.PAUSE) {
                postMessage("command,pause");
                Atomics.wait(this.sharedArray, DataType.DBG, DebugCommand.PAUSE);
                Atomics.store(this.sharedArray, DataType.DBG, -1);
                cmd = -1;
                postMessage("command,continue");
            }
            if (this.pauseIfDebugging()) {
                cmd = -1;
            }
        }
        return cmd;
    }

    /**
     * Publishes the render thread's liveness for threads blocked on a rendezvous. Called from the
     * statement poll (see `Interpreter.checkDebugger`), so the counter advances whenever the render
     * thread is executing BrightScript — including a long stretch of app code that never returns to
     * the message loop, which is the only place incoming rendezvous requests are served. Task threads
     * never write it: a waiter must not keep its own execution from timing out.
     */
    private static bumpRenderHeartbeat() {
        if (this.threadId === 0 && this.sharedArray.length > DataType.RHB) {
            // Wrapped to int32 on purpose: only a *change* is meaningful, never the magnitude.
            this.renderHeartbeat = (this.renderHeartbeat + 1) | 0;
            Atomics.store(this.sharedArray, DataType.RHB, this.renderHeartbeat);
        }
    }

    /**
     * Reads the render thread's liveness counter. A change between two reads means the render
     * thread executed BrightScript in the interim, so it is busy rather than stuck.
     * @returns The current heartbeat value (0 when the shared array is not allocated).
     */
    static readRenderHeartbeat(): number {
        return this.sharedArray.length > DataType.RHB ? Atomics.load(this.sharedArray, DataType.RHB) : 0;
    }

    /**
     * Blocks the current thread while another thread owns the debug session, mirroring a real
     * device where every thread freezes while the Micro Debugger is active. Used both by the
     * statement/message-port poll (`checkBreakCommand`) and by the blocking cross-thread
     * rendezvous waits, which would otherwise keep running (or time out) during a debug session.
     * @returns True if this thread paused waiting for the debug session to end.
     */
    static pauseIfDebugging(): boolean {
        const dbt = Atomics.load(this.sharedArray, DataType.DBT);
        if (dbt >= 0 && dbt !== this.threadId) {
            // Another thread is in debug mode, pause this one until the session ends.
            Atomics.wait(this.sharedArray, DataType.DBT, dbt);
            return true;
        }
        return false;
    }

    /**
     * Extracts the data buffer from the shared array.
     * Reads characters until null terminator and clears buffer flag.
     * @returns Data buffer content as string
     */
    static readDataBuffer(): string {
        let data = "";
        this.sharedArray.slice(DataBufferIndex).every((char) => {
            if (char > 0) {
                // Decodes UTF-16 code units stored one-per-slot by saveDataBuffer (util.ts); not code points.
                // eslint-disable-next-line unicorn/prefer-code-point
                data += String.fromCharCode(char);
            }
            return char; // if \0 stops decoding
        });
        Atomics.store(this.sharedArray, DataType.BUF, -1);
        return data;
    }

    /**
     * Notifies the other threads that debugging has started for this thread.
     */
    static notifyDebugStarted() {
        postMessage("command,stop");
        Atomics.store(this.sharedArray, DataType.DBT, this.threadId);
    }

    /**
     * Notifies the other threads that debugging has ended for this thread.
     */
    static notifyDebugEnded() {
        postMessage("command,continue");
        Atomics.store(this.sharedArray, DataType.DBT, -1);
        Atomics.notify(this.sharedArray, DataType.DBT);
    }

    /**
     * Puts a screen on top of the display: the most recently created screen owns it, and the one below
     * takes it back once that screen is closed or released. Released screens are dropped here, so
     * temporary screens don't accumulate.
     * @param screen the screen just created
     */
    static pushDisplay(screen: DisplayScreen) {
        const stack = this.displayStack;
        let kept = 0;
        for (const entry of stack) {
            if (entry.ownsDisplay()) {
                stack[kept] = entry;
                kept++;
            }
        }
        stack.length = kept;
        stack.push(screen);
    }

    /**
     * Returns the screen that owns the display: the most recent one still open.
     * @returns the owner, or undefined when no screen is left
     */
    static displayOwner(): DisplayScreen | undefined {
        const stack = this.displayStack;
        while (stack.length > 0 && !stack.at(-1)!.ownsDisplay()) {
            stack.pop();
        }
        return stack.at(-1);
    }

    /** Forgets every screen and any pending app end, at the start of an app run. */
    static resetDisplay() {
        this.displayStack.length = 0;
        this.appEndAt = undefined;
    }

    /**
     * Called when a screen closes. With no screen left on the display the app ends, as an `end` statement
     * would (`EXIT_USER_NAV`): at Main's next message-loop pass, or after {@link AppEndDelayMs} if Main
     * never reaches one. Not at once: a device still runs the statements right after `close()`.
     */
    static releaseDisplay() {
        if (this.appEndAt === undefined && this.displayOwner() === undefined) {
            this.appEndAt = performance.now() + AppEndDelayMs;
        }
    }

    /** Main reached its message loop: a pending app end is due now. */
    static onMessageLoop() {
        if (this.appEndAt !== undefined) {
            this.appEndAt = 0;
        }
    }

    /**
     * Checked before every statement, so with no pending end it is a single field read.
     * @returns True when the app must end now
     */
    static appEndDue(): boolean {
        return this.appEndAt !== undefined && performance.now() >= this.appEndAt;
    }

    /**
     * Discards any buffered-but-undelivered key events and resets the press/release
     * debounce state. Call this when a screen closes, so a key event still in flight
     * for that screen (e.g. the release half of a press/release pair) is not later
     * delivered to a different screen that becomes active next, as would never happen
     * on a real device where key events are scoped to the currently displayed screen.
     */
    static resetKeysBuffer() {
        this.keysBuffer.length = 0;
        this.lastKey = -1;
        this.lastMod = -1;
        this.perRemoteState.clear();
    }

    /**
     * Updates the control keys buffer from shared array and returns the next key.
     * Handles single key event mode and remote button press/release logic.
     * @returns Next key event to be handled or undefined if queue is empty
     */
    static updateKeysBuffer(): KeyEvent | undefined {
        for (let i = 0; i < KeyBufferSize; i++) {
            const idx = i * KeyArraySpots;
            const key = Atomics.load(this.sharedArray, DataType.KEY + idx);
            if (key === -1) {
                break;
            }
            const remoteId = Atomics.load(this.sharedArray, DataType.RID + idx);
            const remoteType = Math.trunc(remoteId / 10) * 10;
            const remoteStr = RemoteType[remoteType] ?? RemoteType[RemoteType.SIM];
            const remoteIdx = remoteId - remoteType;
            const remote = `${remoteStr}:${remoteIdx}`;
            const mod = Atomics.load(this.sharedArray, DataType.MOD + idx);
            const last = this.keysBuffer.at(-1);
            const isDuplicate = this.multiControllers
                ? last?.key === key && last?.remote === remote
                : key === last?.key;
            // Legacy behavior (flag off) only cleared the slot when the event was accepted,
            // leaking a stuck slot on a dedup drop (fixed here for the multi-controller path).
            if (this.multiControllers || !isDuplicate) {
                Atomics.store(this.sharedArray, DataType.KEY + idx, -1);
            }
            if (!isDuplicate) {
                this.keysBuffer.push({ remote, key, mod });
                this.lastRemote = remoteIdx;
            }
        }
        const nextKey = this.keysBuffer.shift();
        if (!nextKey) {
            return;
        }
        if (this.multiControllers) {
            return this.updateKeysBufferPerRemote(nextKey);
        }
        if (nextKey.key === this.lastKey) {
            return;
        }
        if (this.singleKeyEvents) {
            if (nextKey.mod === 0) {
                if (this.lastMod === 0) {
                    this.keysBuffer.unshift({ ...nextKey });
                    nextKey.key = this.lastKey + 100;
                    nextKey.mod = 100;
                }
            } else if (nextKey.key !== this.lastKey + 100) {
                return;
            }
        }
        this.lastKeyTime = this.currKeyTime;
        this.currKeyTime = Date.now();
        this.lastKey = nextKey.key;
        this.lastMod = nextKey.mod;
        return nextKey;
    }

    /**
     * Per-remote counterpart of the single-key debounce logic above, used only when
     * `multiControllers` is enabled. Each remote gets its own `{key, mod}` state, so a press on
     * one controller no longer forces a synthetic release of another controller's held key.
     */
    private static updateKeysBufferPerRemote(nextKey: KeyEvent): KeyEvent | undefined {
        const state = this.perRemoteState.get(nextKey.remote) ?? { key: -1, mod: -1 };
        if (nextKey.key === state.key) {
            return;
        }
        if (this.singleKeyEvents) {
            if (nextKey.mod === 0) {
                if (state.mod === 0) {
                    this.keysBuffer.unshift({ ...nextKey });
                    nextKey = { ...nextKey, key: state.key + 100, mod: 100 };
                }
            } else if (nextKey.key !== state.key + 100) {
                return;
            }
        }
        this.lastKeyTime = this.currKeyTime;
        this.currKeyTime = Date.now();
        state.key = nextKey.key;
        state.mod = nextKey.mod;
        this.perRemoteState.set(nextKey.remote, state);
        return nextKey;
    }

    /**
     * Live analog axis read for the brs-engine `roUniversalControlEvent.GetValue()` extension.
     * Returns `undefined` when `multiControllers` is off, the remote isn't a tracked gamepad, the
     * axis index is out of range, or no analog data has been polled yet for that slot (the shared
     * array's "no data" sentinel, -1, is indistinguishable from a real reading otherwise) - callers
     * should fall back to digital 0/1 semantics in that case.
     * @param remote Remote id string, e.g. "BT:1" (see KeyEvent.remote)
     * @param axis Axis index (see AnalogAxis)
     */
    static getAnalogValue(remote: string, axis: number): number | undefined {
        if (!this.multiControllers || axis < 0 || axis >= AnalogAxesPerController) {
            return undefined;
        }
        const [remoteStr, idxStr] = remote.split(":");
        const remoteType = RemoteType[remoteStr as keyof typeof RemoteType];
        const remoteIdx = Number(idxStr);
        const base = analogSlotBase(remoteType, remoteIdx);
        if (base < 0) {
            return undefined;
        }
        const raw = Atomics.load(this.sharedArray, base + axis);
        return raw === -1 ? undefined : raw / AxisFixedPoint;
    }

    /**
     * Mouse movement read for the brs-engine `roRemoteInfo.GetMouseMovement()` extension.
     * Returns the relative motion accumulated since the previous read (X/Y in screen pixels,
     * Wheel in pixels of vertical scroll) and resets it, so each call reports only new motion.
     * The swap is atomic, so motion added by the main thread between reads is never lost.
     * `captured` tells whether the display has the mouse captured now.
     * Returns zeros (and leaves the buffer untouched) when `mouse_controls` is off.
     */
    static getMouseMovement(): { x: number; y: number; wheel: number; captured: boolean } {
        if (!this.mouseControls || this.sharedArray.length <= MouseCapturedIndex) {
            return { x: 0, y: 0, wheel: 0, captured: false };
        }
        const read = (axis: MouseAxis) => {
            const raw = Atomics.exchange(this.sharedArray, MouseBufferIndex + axis, 0);
            // -1 is the shared array's "never written" sentinel (a host without mouse capture)
            return raw === -1 ? 0 : raw / AxisFixedPoint;
        };
        const captured = Atomics.load(this.sharedArray, MouseCapturedIndex) === 1;
        return { x: read(MouseAxis.X), y: read(MouseAxis.Y), wheel: read(MouseAxis.Wheel), captured };
    }

    /**
     * Plays a system navigation sound if it exists in default sounds.
     * @param sound Sound name to play
     */
    static playSound(sound: string) {
        if (DefaultSounds.includes(sound)) {
            const id = this.sfx.indexOf(sound);
            const stream = this.getSfxStream(id);
            if (stream >= 0) {
                postMessage(`sfx,trigger,${sound},${this.deviceInfo.audioVolume},${stream}`);
            }
        }
    }

    /**
     * Gets the next available sound effect stream.
     * @param id Sound effect ID
     * @returns Index of the stream or -1 if not available
     */
    static getSfxStream(id: number): number {
        for (let i = 0; i < MaxSoundStreams; i++) {
            const sfxId = Atomics.load(this.sharedArray, DataType.WAV + i);
            if (sfxId === id || sfxId === -1) {
                Atomics.store(this.sharedArray, DataType.WAV + i, id);
                return i;
            }
        }
        return -1;
    }

    /**
     * Gets the current time in the Roku beacon format.
     * Formats time based on configured clock format (12h/24h) and locale.
     * @returns Formatted time string
     */
    static getTime() {
        const now = new Date();
        if (this.clockFormat === "12h") {
            return new Intl.DateTimeFormat(this.locale, {
                hour: "numeric",
                minute: "numeric",
                hour12: true,
                timeZone: this.timeZone,
            })
                .format(now)
                .toLowerCase();
        }
        return new Intl.DateTimeFormat(this.locale, {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: this.timeZone,
        }).format(now);
    }

    static sleep(ms: number) {
        ms += performance.now();
        while (performance.now() < ms) {}
    }

    /**
     * Adds/Increments the count for a SceneGraph node type in the statistics map.
     * @param nodeType The type of the node to add/increment
     */
    static addNodeStat(nodeType: string) {
        if (!this.tracking) {
            return;
        }
        const count = this.nodes.get(nodeType.toLowerCase())?.count || 0;
        this.nodes.set(nodeType.toLowerCase(), { name: nodeType, count: count + 1 });
    }
}
