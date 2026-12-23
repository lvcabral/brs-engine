/*---------------------------------------------------------------------------------------------
 *  BrightScript Engine (https://github.com/lvcabral/brs-engine)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import { SubscribeCallback, saveDataBuffer } from "./util";
import {
    DataType,
    RemoteType,
    DebugCommand,
    KeyBufferSize,
    KeyArraySpots,
    Platform,
    BufferType,
    AnalogAxis,
    analogSlotBase,
    MouseAxis,
    MouseBufferIndex,
    MouseButtonCodes,
    MouseCapturedIndex,
    MouseFixedPoint,
} from "../core/common";
/// #if BROWSER
import { deviceData } from "./package";
import gameControl, { GCGamepad, EventName } from "esm-gamecontroller.js";
/// #endif

// Control Mapping
// References:
// https://github.com/rokucommunity/vscode-brightscript-language/blob/master/docs/Debugging/remote-control-mode.md
// https://www.freecodecamp.org/news/javascript-keycode-list-keypress-event-key-codes/
// https://w3c.github.io/gamepad/#remapping
// https://www.toptal.com/developers/keycode

// Roku Remote Mapping
const rokuKeys: Map<string, number> = new Map([
    ["back", 0],
    ["up", 2],
    ["down", 3],
    ["left", 4],
    ["right", 5],
    ["select", 6],
    ["instantreplay", 7],
    ["rev", 8],
    ["fwd", 9],
    ["info", 10],
    ["backspace", 11],
    ["play", 13],
    ["pause", 13],
    ["enter", 15],
    ["a", 17],
    ["b", 18],
    ["playonly", 22],
    ["stop", 23],
    ["x", 24],
    ["y", 25],
    ["l1", 26],
    ["r1", 27],
    ["l2", 28],
    ["r2", 29],
    ["channelup", 1114134],
    ["channeldown", 1114135],
    ["red", 1114226],
    ["green", 1114227],
    ["yellow", 1114228],
    ["blue", 1114229],
    ["exit", 1114230],
    ...MouseButtonCodes,
]);

// Initialize Control Module
const controls = { keyboard: true, gamePads: true, mouse: false };
let sharedArray: Int32Array;
let sendKeysEnabled = false;
let disableDebug: boolean = false;

/**
 * Initializes the control module with shared array and options.
 * Sets up keyboard and gamepad controls.
 * @param array Shared Int32Array for control state
 * @param options Optional configuration for controls
 */
export function initControlModule(array: Int32Array, options: any = {}) {
    sharedArray = array;
    if (typeof options.disableDebug === "boolean") {
        disableDebug = options.disableDebug;
    }
    /// #if BROWSER
    if (typeof options.disableKeys === "boolean") {
        controls.keyboard = !options.disableKeys;
    }
    if (options.customKeys instanceof Map) {
        setCustomKeys(options.customKeys);
    }
    if (typeof options.disableGamePads === "boolean") {
        controls.gamePads = !options.disableGamePads;
    }
    if (options.customPadButtons instanceof Map) {
        setCustomPadButtons(options.customPadButtons);
    }
    if (options.customExtendedPadButtons instanceof Map) {
        setCustomExtendedPadButtons(options.customExtendedPadButtons);
    }
    if (typeof options.enableMouse === "boolean") {
        controls.mouse = options.enableMouse;
    }
    initMouseCapture();
    deviceData.remoteControls.push({ model: 10001, features: ["wifi", "keyboard"] });
    gameControl.on("connect", gamePadOnHandler);
    gameControl.on("disconnect", gamePadOffHandler);
    /// #endif
}

// Observers Handling
const observers = new Map();
/**
 * Subscribes an observer to control events.
 * @param observerId Unique identifier for the observer
 * @param observerCallback Callback function to receive events
 */
export function subscribeControl(observerId: string, observerCallback: SubscribeCallback) {
    observers.set(observerId, observerCallback);
}
/**
 * Unsubscribes an observer from control events.
 * @param observerId Unique identifier of the observer to remove
 */
export function unsubscribeControl(observerId: string) {
    observers.delete(observerId);
}
/**
 * Notifies all subscribed observers of a control event.
 * @param eventName Name of the event
 * @param eventData Optional data associated with the event
 */
function notifyAll(eventName: string, eventData?: any) {
    for (const [_id, callback] of observers) {
        callback(eventName, eventData);
    }
}

/**
 * Sets the control mode configuration.
 * @param newState Object with control state properties (keyboard, gamePads, mouse)
 */
export function setControlMode(newState: object) {
    Object.assign(controls, newState);
    /// #if BROWSER
    if (!controls.mouse) {
        releaseMouse();
    }
    /// #endif
}

/**
 * Gets the current control mode configuration.
 * @returns Object with keyboard and gamePads boolean flags
 */
export function getControlMode() {
    return { ...controls };
}

export function enableSendKeys(enable: boolean) {
    /// #if BROWSER
    if (enable) {
        document.addEventListener("keydown", keyDownHandler);
        document.addEventListener("keyup", keyUpHandler);
    } else {
        document.removeEventListener("keydown", keyDownHandler);
        document.removeEventListener("keyup", keyUpHandler);
        // The app has ended (or stopped taking input): give the pointer back
        releaseMouse();
    }
    /// #endif
    if (!enable) {
        // The key-up events are missed from now on: the releases wait until keys are enabled again
        queueHeldKeys();
    }
    sendKeysEnabled = enable;
    flushReleases();
}

/**
 * Sends a key event to the shared array buffer.
 * @param key Key name to send
 * @param mod Key modifier (0 = down, 100 = up)
 * @param type Remote type (defaults to SIM)
 * @param index Remote index (defaults to 0)
 */
export function sendKey(key: string, mod: number, type: RemoteType = RemoteType.SIM, index = 0) {
    if (["home", "volumemute", "poweroff"].includes(key.toLowerCase())) {
        if (mod === 0) {
            notifyAll(key.toLowerCase());
        }
        notifyAll("control", { key: key.toLowerCase(), mod: mod });
    } else if (!sendKeysEnabled) {
        return;
    } else if (key.toLowerCase() === "break") {
        if (!disableDebug && mod === 0) {
            Atomics.store(sharedArray, DataType.DBG, DebugCommand.BREAK);
            notifyAll("control", { key: key.toLowerCase(), mod: mod });
        }
    } else if (rokuKeys.has(key.toLowerCase())) {
        const code = rokuKeys.get(key.toLowerCase());
        if (code !== undefined) {
            const next = getNext();
            Atomics.store(sharedArray, DataType.RID + next, type + index);
            Atomics.store(sharedArray, DataType.MOD + next, mod);
            Atomics.store(sharedArray, DataType.KEY + next, code + mod);
            trackHeld(key.toLowerCase(), mod, type, index);
            notifyAll("control", { key: key.toLowerCase(), mod: mod });
        }
    } else if (key.slice(0, 4).toLowerCase() === "lit_") {
        if (key.slice(4).length === 1) {
            const next = getNext();
            Atomics.store(sharedArray, DataType.RID + next, type + index);
            Atomics.store(sharedArray, DataType.MOD + next, mod);
            Atomics.store(sharedArray, DataType.KEY + next, key.codePointAt(4)! + mod);
            trackHeld(key, mod, type, index);
            notifyAll("control", { key: key, mod: mod });
        }
    }
}

// Keyboard and mouse keys currently held down, so they can be released when the mouse capture
// ends or the app is paused: their real key-up/button-up events may never arrive.
type HeldKey = { key: string; type: RemoteType; index: number };
const heldKeys: Map<string, HeldKey> = new Map();
// Releases waiting for a free slot in the key buffer, which would drop older events if overfilled.
const pendingReleases: Map<string, HeldKey> = new Map();
const ReleaseRetryMs = 10;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;

function trackHeld(key: string, mod: number, type: RemoteType, index: number) {
    if (type !== RemoteType.WD && type !== RemoteType.MS) {
        return;
    }
    const id = `${type + index}:${key}`;
    // A newer press or release of the same key replaces its pending release
    pendingReleases.delete(id);
    if (mod === 0) {
        heldKeys.set(id, { key, type, index });
    } else {
        heldKeys.delete(id);
    }
}

/** Sends a release for every keyboard key and mouse button still held down. */
function releaseHeldKeys() {
    queueHeldKeys();
    flushReleases();
}

function queueHeldKeys() {
    for (const [id, held] of heldKeys) {
        pendingReleases.set(id, held);
    }
    heldKeys.clear();
}

/** Sends the pending releases that fit in the key buffer, and retries later for the others. */
function flushReleases() {
    clearTimeout(releaseTimer);
    releaseTimer = undefined;
    if (!sendKeysEnabled) {
        return;
    }
    for (const { key, type, index } of pendingReleases.values()) {
        if (!hasFreeSlot()) {
            releaseTimer = setTimeout(flushReleases, ReleaseRetryMs);
            return;
        }
        sendKey(key, 100, type, index);
    }
}

/** Forgets the held keys and pending releases, so they don't reach the next app. */
export function clearHeldKeys() {
    heldKeys.clear();
    pendingReleases.clear();
    clearTimeout(releaseTimer);
    releaseTimer = undefined;
}

function hasFreeSlot(): boolean {
    return Atomics.load(sharedArray, DataType.KEY + (KeyBufferSize - 1) * KeyArraySpots) < 0;
}

/**
 * Gets the next available slot in the key buffer.
 * Shifts buffer entries if full to make room.
 * @returns Index of next available key buffer slot
 */
function getNext() {
    for (let i = 0; i < KeyBufferSize; i++) {
        const next = i * KeyArraySpots;
        if (Atomics.load(sharedArray, DataType.KEY + next) < 0) {
            return next;
        }
    }
    // buffer full - shift RID/KEY/MOD together so a shifted key never ends up paired with a
    // stale remote id or modifier from a different slot (they must stay in sync per event).
    for (let i = 1; i < KeyBufferSize; i++) {
        const prev = (i - 1) * KeyArraySpots;
        const next = i * KeyArraySpots;
        Atomics.store(sharedArray, DataType.RID + prev, Atomics.load(sharedArray, DataType.RID + next));
        Atomics.store(sharedArray, DataType.KEY + prev, Atomics.load(sharedArray, DataType.KEY + next));
        Atomics.store(sharedArray, DataType.MOD + prev, Atomics.load(sharedArray, DataType.MOD + next));
    }
    return (KeyBufferSize - 1) * KeyArraySpots;
}

// Input API
export function sendInput(data: object) {
    saveDataBuffer(sharedArray, JSON.stringify(data), BufferType.INPUT);
}

// Debug API
export function setDebugState(enabled: boolean) {
    notifyAll("debugState", enabled);
    disableDebug = !enabled;
}
export function getDebugState() {
    return !disableDebug;
}

/// #if BROWSER

// Keyboard Mapping
const keysMap: Map<string, string> = new Map();
keysMap.set("ArrowUp", "up");
keysMap.set("ArrowDown", "down");
keysMap.set("ArrowLeft", "left");
keysMap.set("ArrowRight", "right");
keysMap.set("Enter", "select");
keysMap.set("Escape", "back");
keysMap.set("Delete", "back");
keysMap.set("Home", "home");
keysMap.set("Shift+Escape", "home");
keysMap.set("Control+Escape", "home");
keysMap.set("Backspace", "instantreplay");
keysMap.set("End", "play");
if (Platform.inIOS || Platform.inMacOS) {
    keysMap.set("Meta+Backspace", "backspace");
    keysMap.set("Meta+Enter", "play");
    keysMap.set("Meta+ArrowLeft", "rev");
    keysMap.set("Meta+ArrowRight", "fwd");
    keysMap.set("Control+KeyC", "break");
} else {
    keysMap.set("Control+Backspace", "backspace");
    keysMap.set("Control+Enter", "play");
    keysMap.set("Control+ArrowLeft", "rev");
    keysMap.set("Control+ArrowRight", "fwd");
    keysMap.set("Control+Pause", "break");
}
keysMap.set("PageUp", "rev");
keysMap.set("PageDown", "fwd");
keysMap.set("Insert", "info");
keysMap.set("Help", "info");
keysMap.set("Alt+Digit8", "info");
keysMap.set("Control+Digit8", "info");
keysMap.set("Control+KeyA", "a");
keysMap.set("Control+KeyZ", "b");
keysMap.set("F10", "volumemute");

// Keyboard API
export function setCustomKeys(newKeys: Map<string, string>) {
    for (let [key, value] of newKeys) {
        let newKey = key.replaceAll(/Windows|Command/gi, "Meta");
        keysMap.set(newKey.replace("Option", "Alt"), value);
    }
}

/**
 * Handles keyboard key down events.
 * Auto-repeated events are not sent to the app, but are still handled
 * to prevent the browser default action while a key is held down.
 * @param event Keyboard event
 */
function keyDownHandler(event: KeyboardEvent) {
    handleKeyboardEvent(event, 0, event.repeat);
}
/**
 * Handles keyboard key up events.
 * @param event Keyboard event
 */
function keyUpHandler(event: KeyboardEvent) {
    handleKeyboardEvent(event, 100);
}
/**
 * Processes keyboard events and sends appropriate key codes.
 * Handles modifier keys and maps to Roku remote keys.
 * @param event Keyboard event
 * @param mod Key modifier (0 = down, 100 = up)
 * @param repeat If true the key is auto-repeating: the browser default action is
 *               still prevented, but no key event is sent to the app
 */
function handleKeyboardEvent(event: KeyboardEvent, mod: number, repeat = false) {
    if (isCaptureEscape(event, mod) || !controls.keyboard) {
        return;
    }
    let keyCode: string = event.code;
    if (event.shiftKey && !keyCode.startsWith("Shift")) {
        keyCode = "Shift+" + keyCode;
    } else if (event.ctrlKey && !keyCode.startsWith("Control")) {
        keyCode = "Control+" + keyCode;
    } else if (event.altKey && !keyCode.startsWith("Alt")) {
        keyCode = "Alt+" + keyCode;
    } else if (event.metaKey && !keyCode.startsWith("Meta")) {
        keyCode = "Meta+" + keyCode;
    }
    const key = keysMap.get(keyCode);
    if (key && key.toLowerCase() !== "ignore") {
        if (!repeat) {
            sendKey(key, mod, RemoteType.WD);
        }
        event.preventDefault();
    } else if (!["Alt", "Control", "Meta", "Shift", "Tab", "Dead"].includes(event.key)) {
        if (!repeat) {
            sendKey(`lit_${event.key}`, mod, RemoteType.WD);
        }
        if (event.key === " ") {
            // Prevent Space on Browsers (that cause a PgDown)
            event.preventDefault();
        }
    }
}

// Game Pad Mapping
// Both sticks are mapped identically here (legacy behavior): with `multi_controllers` off, the
// right stick aliases the same d-pad keys as the left stick, for backward compatibility.
const axesMap = new Map([
    [0, ["up", "down", "left", "right"]],
    [1, ["up", "down", "left", "right"]],
]);
const buttonsMap = new Map([
    [0, "select"],
    [1, "back"],
    [2, "instantreplay"],
    [3, "play"],
    [4, "instantreplay"],
    [5, "info"],
    [6, "rev"],
    [7, "fwd"],
    [8, "play"],
    [9, "home"],
    [10, "a"],
    [11, "b"],
    [12, "up"],
    [13, "down"],
    [14, "left"],
    [15, "right"],
    [16, "info"],
    [17, "volumemute"],
]);

// Extended Game Pad Mapping - used only when the `multi_controllers` manifest flag is enabled
// (mirrored to the shared array as DataType.GPX). Assigns proper face buttons (X/Y, L1/R1/L2/R2)
// instead of the legacy map's aliasing (e.g. X and L1 both sending "instantreplay").
const extendedButtonsMap = new Map([
    [0, "a"],
    [1, "b"],
    [2, "x"],
    [3, "y"],
    [4, "l1"],
    [5, "r1"],
    [6, "l2"],
    [7, "r2"],
    [8, "back"],
    [9, "home"],
    [10, "select"],
    [11, "info"],
    [12, "up"],
    [13, "down"],
    [14, "left"],
    [15, "right"],
    [16, "instantreplay"],
    [17, "volumemute"],
]);

/**
 * Whether `multi_controllers` is currently enabled by the running app's manifest, as mirrored
 * into the shared array by the worker thread (this module runs on the main/API thread, which
 * has no direct access to BrsDevice).
 */
function isExtendedMode(): boolean {
    return sharedArray !== undefined && Atomics.load(sharedArray, DataType.GPX) === 1;
}

// Game Pad API
export function setCustomPadButtons(newButtons: Map<number, string>) {
    for (const [button, value] of newButtons) {
        if (button >= 0 && button < 32 && value.length) {
            buttonsMap.set(button, value);
        }
    }
}

export function setCustomExtendedPadButtons(newButtons: Map<number, string>) {
    for (const [button, value] of newButtons) {
        if (button >= 0 && button < 32 && value.length) {
            extendedButtonsMap.set(button, value);
        }
    }
}

/**
 * Handles gamepad connection events.
 * Registers device and subscribes to button/axis events.
 * @param gamePad Connected gamepad object
 */
function gamePadOnHandler(gamePad: GCGamepad) {
    deviceData.remoteControls.push({ model: 10002, features: ["bluetooth", "gamepad"] });
    for (const [index, events] of axesMap.entries()) {
        for (const key of events) {
            if (gamePad.axes > index) {
                const eventName = `${key}${index}` as EventName;
                gamePadSubscribe(gamePad, eventName, index, key);
            }
        }
    }
    for (const [index, key] of buttonsMap.entries()) {
        if (gamePad.buttons > index) {
            const eventName = `button${index}` as EventName;
            gamePadSubscribe(gamePad, eventName, index, key);
        }
    }
    startAnalogPolling();
}
/**
 * Resolves the Roku key name for a gamepad button/axis event, based on whether the
 * `multi_controllers` extended mapping is currently active.
 * @param eventName Event name being dispatched
 * @param index Button or axis index
 * @param key Legacy Roku key name (fallback when extended mode is off)
 */
function resolveGamePadKey(eventName: EventName, index: number, key: string): string {
    if (eventName.startsWith("button")) {
        return (isExtendedMode() ? extendedButtonsMap : buttonsMap).get(index) ?? "";
    }
    if (index === 1 && isExtendedMode()) {
        // Extended mode: the right stick is analog-only (GetValue()), not aliased to the d-pad.
        return "";
    }
    return key;
}
/**
 * Subscribes to gamepad button or axis events.
 * Sets up before/after handlers to send key press/release events.
 * @param gamePad Gamepad object
 * @param eventName Event name to subscribe to
 * @param index Button or axis index
 * @param key Roku key name to map to
 */
function gamePadSubscribe(gamePad: GCGamepad, eventName: EventName, index: number, key: string) {
    gamePad.before(eventName, () => {
        const resolved = resolveGamePadKey(eventName, index, key);
        if (controls.gamePads && resolved !== "") {
            sendKey(resolved, 0, RemoteType.BT, gamePad.id + 1);
        }
    });
    gamePad.after(eventName, () => {
        const resolved = resolveGamePadKey(eventName, index, key);
        if (controls.gamePads && resolved !== "") {
            sendKey(resolved, 100, RemoteType.BT, gamePad.id + 1);
        }
    });
}
/**
 * Handles gamepad disconnection events.
 * @param id Gamepad ID that was disconnected
 */
function gamePadOffHandler(id: number) {
    console.info(`GamePad ${id} disconnected!`);
    stopAnalogPollingIfIdle();
}

// Continuous Analog Polling
// esm-gamecontroller.js only exposes binary threshold-crossing for axes/buttons - it never
// surfaces continuous stick/trigger values - so this polls navigator.getGamepads() directly.
// Runs unconditionally whenever >=1 gamepad is connected (not gated on isExtendedMode()): it's
// cheap and writes to a shared-array region nothing reads unless the app both enables
// `multi_controllers` and calls GetValue(), so it has no observable effect otherwise. This also
// avoids a startup-ordering race between a gamepad connecting and the worker parsing the
// manifest (and mirroring DataType.GPX).
let analogPollHandle: number | undefined;

function startAnalogPolling() {
    if (analogPollHandle !== undefined) {
        return;
    }
    const step = () => {
        pollAnalogGamepads();
        analogPollHandle = requestAnimationFrame(step);
    };
    analogPollHandle = requestAnimationFrame(step);
}

function stopAnalogPollingIfIdle() {
    if (analogPollHandle !== undefined && Object.keys(gameControl.getGamepads()).length === 0) {
        cancelAnimationFrame(analogPollHandle);
        analogPollHandle = undefined;
    }
}

function pollAnalogGamepads() {
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gps) {
        if (!gp) {
            continue;
        }
        const base = analogSlotBase(RemoteType.BT, gp.index + 1);
        if (base < 0) {
            continue;
        }
        writeAnalogAxis(base + AnalogAxis.LeftX, gp.axes[0]);
        writeAnalogAxis(base + AnalogAxis.LeftY, gp.axes[1]);
        writeAnalogAxis(base + AnalogAxis.RightX, gp.axes[2]);
        writeAnalogAxis(base + AnalogAxis.RightY, gp.axes[3]);
        writeAnalogAxis(base + AnalogAxis.LeftTrigger, gp.buttons[6]?.value);
        writeAnalogAxis(base + AnalogAxis.RightTrigger, gp.buttons[7]?.value);
    }
}

/**
 * Writes a normalized analog value into the shared array as a fixed-point integer (*1000),
 * decoded back to a float by `BrsDevice.getAnalogValue()`.
 * @param index Absolute shared-array index for the axis slot
 * @param value Raw value from the Gamepad API, in [-1,1] (sticks) or [0,1] (triggers)
 */
function writeAnalogAxis(index: number, value: number | undefined) {
    const v = Math.max(-1, Math.min(1, value ?? 0));
    Atomics.store(sharedArray, index, Math.round(v * 1000));
}

// Mouse Capture (brs-engine extension - no equivalent on real Roku hardware)
// Opt-in on both sides: the host enables it (`enableMouse` option or `setControlMode({ mouse: true })`)
// and the running app sets `mouse_controls=1` in its manifest (mirrored as DataType.MSE). Clicking
// the display canvas then locks the pointer to it; while locked, relative motion and the wheel
// are summed into the shared array (read and reset by `roRemoteInfo.GetMouseMovement()`) and the
// buttons are sent as key events from the `MS:1` remote. Esc (the browser's rule), losing focus,
// hiding the page, turning the mode off or the app ending releases it.
const mouseButtons = ["mouseleft", "mousemiddle", "mouseright", "mouseback", "mouseforward"];
const MouseRemoteIndex = 1;
const WheelLinePixels = 16;
let mouseCaptured = false;
let captureEndedAt = 0;
let releaseRequested = false;
let escapeSwallowed = false;
// Chrome still delivers the Esc keydown that releases the pointer lock, sometimes after the
// `pointerlockchange`; this window covers that ordering. Not used when the engine asked for the
// release, as no Esc is due then.
const CaptureEscapeWindowMs = 500;
let mouseInitialized = false;

function getDisplayCanvas(): HTMLCanvasElement | null {
    return document.getElementById("display") as HTMLCanvasElement | null;
}

/** Whether the host enabled the mouse and the running app takes input and has `mouse_controls=1`. */
function canCaptureMouse(): boolean {
    return controls.mouse && sendKeysEnabled && Atomics.load(sharedArray, DataType.MSE) === 1;
}

/**
 * Whether the pointer is currently captured by the display.
 * @returns True while the mouse is locked to the display canvas
 */
export function isMouseCaptured() {
    return mouseCaptured;
}

/** Releases the pointer if it is captured by the display (no-op otherwise). */
export function releaseMouse() {
    if (
        typeof document !== "undefined" &&
        document.pointerLockElement &&
        document.pointerLockElement === getDisplayCanvas()
    ) {
        releaseRequested = true;
        document.exitPointerLock();
    }
}

function initMouseCapture() {
    if (mouseInitialized || typeof document === "undefined") {
        return;
    }
    mouseInitialized = true;
    document.addEventListener("click", mouseClickHandler);
    document.addEventListener("pointerlockchange", pointerLockChangeHandler);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            releaseMouse();
        }
    });
    globalThis.addEventListener?.("blur", releaseMouse);
}

/** Listens to the mouse only while captured: a non-passive wheel listener slows the page scrolling. */
function toggleMouseListeners(enable: boolean) {
    const toggle = enable ? document.addEventListener : document.removeEventListener;
    toggle.call(document, "mousemove", mouseMoveHandler as EventListener);
    toggle.call(document, "mousedown", mouseButtonHandler as EventListener);
    toggle.call(document, "mouseup", mouseButtonHandler as EventListener);
    toggle.call(document, "wheel", mouseWheelHandler as EventListener, { passive: false });
    toggle.call(document, "contextmenu", preventDefaultHandler);
}

function preventDefaultHandler(event: Event) {
    event.preventDefault();
}

function mouseClickHandler(event: MouseEvent) {
    const display = getDisplayCanvas();
    if (!display || event.target !== display || mouseCaptured || !canCaptureMouse()) {
        return;
    }
    // Raw (unaccelerated) motion where supported, which is what mouselook wants
    // (older browsers return nothing and ignore the option, so they never reach the warning)
    const lockDisplay = display.requestPointerLock as (options?: object) => Promise<void> | void;
    const lock = async (options?: object) => {
        await lockDisplay.call(display, options);
    };
    lock({ unadjustedMovement: true })
        .catch(async () => lock())
        .catch(() => {
            notifyAll("warning", "[control] Unable to capture the mouse (pointer lock was refused)");
        });
}

function pointerLockChangeHandler() {
    const captured = document.pointerLockElement !== null && document.pointerLockElement === getDisplayCanvas();
    if (captured && !canCaptureMouse()) {
        // The app ended or the mouse was disabled while the lock was being granted
        releaseMouse();
        return;
    }
    if (captured !== mouseCaptured) {
        updateMouseCapture(captured);
    }
    releaseRequested = false;
}

function updateMouseCapture(captured: boolean) {
    mouseCaptured = captured;
    Atomics.store(sharedArray, MouseCapturedIndex, captured ? 1 : 0);
    toggleMouseListeners(captured);
    if (!captured) {
        captureEndedAt = releaseRequested ? 0 : Date.now();
        releaseHeldKeys();
    }
    notifyAll("mouseCapture", captured);
}

/**
 * Whether this keyboard event is the Esc that releases the mouse capture (the browser's rule), or
 * its key-up. It is swallowed so the app doesn't also get a Back press from it. The mouse is also
 * released here, for hosts where the browser doesn't do it.
 * @param event Keyboard event
 * @param mod Key modifier (0 = down, 100 = up)
 */
function isCaptureEscape(event: KeyboardEvent, mod: number): boolean {
    if (event.code !== "Escape") {
        return false;
    }
    if (mod === 100 && escapeSwallowed) {
        escapeSwallowed = false;
        event.preventDefault();
        return true;
    }
    if (mod === 0 && (mouseCaptured || Date.now() - captureEndedAt < CaptureEscapeWindowMs)) {
        escapeSwallowed = true;
        captureEndedAt = 0;
        releaseMouse();
        event.preventDefault();
        return true;
    }
    if (mod === 0 && !event.repeat) {
        escapeSwallowed = false;
    }
    return false;
}

function addMouseMotion(axis: MouseAxis, value: number) {
    const fixed = Math.round(value * MouseFixedPoint);
    if (fixed !== 0) {
        Atomics.add(sharedArray, MouseBufferIndex + axis, fixed);
    }
}

function mouseMoveHandler(event: MouseEvent) {
    addMouseMotion(MouseAxis.X, event.movementX);
    addMouseMotion(MouseAxis.Y, event.movementY);
}

function mouseButtonHandler(event: MouseEvent) {
    const key = mouseButtons[event.button];
    if (key) {
        sendKey(key, event.type === "mousedown" ? 0 : 100, RemoteType.MS, MouseRemoteIndex);
    }
    event.preventDefault();
}

function mouseWheelHandler(event: WheelEvent) {
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        delta *= WheelLinePixels;
    } else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        delta *= getDisplayCanvas()?.clientHeight ?? 1;
    }
    addMouseMotion(MouseAxis.Wheel, delta);
    event.preventDefault();
}
/// #endif
