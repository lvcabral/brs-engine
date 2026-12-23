// Exercises `src/api/control.ts` directly (not a compiled bundle): the mouse capture lives on the
// browser main thread, so a minimal `document` stands in for the page. Events are read back with the
// worker-side key buffer reader.
vi.mock("../../src/api/package", () => ({ deviceData: { remoteControls: [] } }));
vi.mock("esm-gamecontroller.js", () => ({ default: { on() {}, getGamepads: () => ({}) } }));

const listeners = new Map();
const canvas = { requestPointerLock: vi.fn(async () => {}) };

function fire(type, event = {}) {
    for (const handler of [...(listeners.get(type) ?? [])]) {
        handler({ type, preventDefault() {}, ...event });
    }
}

function setPointerLock(element) {
    document.pointerLockElement = element;
    fire("pointerlockchange");
}

globalThis.document = {
    pointerLockElement: null,
    visibilityState: "visible",
    getElementById: () => canvas,
    addEventListener(type, handler) {
        listeners.set(type, (listeners.get(type) ?? new Set()).add(handler));
    },
    removeEventListener(type, handler) {
        listeners.get(type)?.delete(handler);
    },
    // Like a browser, the lock ends asynchronously
    exitPointerLock: vi.fn(() => setTimeout(() => setPointerLock(null), 1)),
};

const control = await import("../../src/api/control.ts");
const { DataType, DataBufferIndex, DataBufferSize, MouseAxis, MouseBufferIndex, MouseBufferSize, MouseCapturedIndex } =
    await import("../../src/core/common.ts");
const { BrsDevice } = await import("../../src/core/device/BrsDevice.ts");

const sharedArray = new Int32Array(new SharedArrayBuffer((DataBufferIndex + DataBufferSize) * 4));
const captureEvents = [];

const keyDown = (code, key = code) => fire("keydown", { code, key });
const keyUp = (code, key = code) => fire("keyup", { code, key });
const mouseListeners = () =>
    ["mousemove", "mousedown", "mouseup", "wheel", "contextmenu"].filter((type) => listeners.get(type)?.size);

/** Reads every key event waiting in the shared array, as the app would. */
function readKeys() {
    const events = [];
    for (let i = 0; i < 20; i++) {
        const event = BrsDevice.updateKeysBuffer();
        if (event) {
            events.push(`${event.remote} ${event.key - event.mod} ${event.mod === 0 ? "down" : "up"}`);
        }
    }
    return events;
}

describe("mouse capture", () => {
    beforeAll(() => {
        control.initControlModule(sharedArray, { enableMouse: true });
        control.subscribeControl("test", (event, data) => {
            if (event === "mouseCapture") {
                captureEvents.push(data);
            }
        });
        BrsDevice.setSharedArray(sharedArray);
    });

    beforeEach(() => {
        vi.useFakeTimers();
        sharedArray.fill(-1);
        sharedArray.fill(0, MouseBufferIndex, MouseBufferIndex + MouseBufferSize);
        Atomics.store(sharedArray, DataType.MSE, 1);
        BrsDevice.resetKeysBuffer();
        BrsDevice.singleKeyEvents = false;
        control.setControlMode({ keyboard: true, mouse: true });
        control.enableSendKeys(true);
        canvas.requestPointerLock.mockClear();
        document.exitPointerLock.mockClear();
        captureEvents.length = 0;
    });

    afterEach(() => {
        setPointerLock(null);
        control.enableSendKeys(false);
        control.clearHeldKeys();
        vi.advanceTimersByTime(1000);
        vi.useRealTimers();
    });

    test("a click captures the mouse only when the host and the app opt in", () => {
        fire("click", { target: canvas });
        expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);

        Atomics.store(sharedArray, DataType.MSE, 0);
        fire("click", { target: canvas });
        Atomics.store(sharedArray, DataType.MSE, 1);
        control.setControlMode({ mouse: false });
        fire("click", { target: canvas });
        expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
    });

    test("listens to the mouse, and tells the host and the app, only while captured", () => {
        expect(mouseListeners()).toEqual([]);
        setPointerLock(canvas);
        expect(mouseListeners()).toHaveLength(5);
        expect(Atomics.load(sharedArray, MouseCapturedIndex)).toBe(1);
        fire("mousemove", { movementX: 3, movementY: -2 });
        expect(Atomics.load(sharedArray, MouseBufferIndex + MouseAxis.X)).toBe(3000);
        expect(Atomics.load(sharedArray, MouseBufferIndex + MouseAxis.Y)).toBe(-2000);
        setPointerLock(null);
        expect(mouseListeners()).toEqual([]);
        expect(Atomics.load(sharedArray, MouseCapturedIndex)).toBe(0);
        expect(captureEvents).toEqual([true, false]);
    });

    test("gives back a lock granted after the app ended", () => {
        control.enableSendKeys(false);
        setPointerLock(canvas);
        expect(control.isMouseCaptured()).toBe(false);
        expect(document.exitPointerLock).toHaveBeenCalledTimes(1);
        expect(captureEvents).toEqual([]);
    });

    test("releases every held key, even when they don't fit in the key buffer", () => {
        setPointerLock(canvas);
        for (const key of ["w", "d", "e", "f"]) {
            keyDown(`Key${key.toUpperCase()}`, key);
            readKeys();
        }
        fire("mousedown", { button: 0 });
        fire("mousedown", { button: 2 });
        readKeys();

        setPointerLock(null);
        const released = readKeys();
        vi.advanceTimersByTime(50);
        released.push(...readKeys());
        expect(released).toEqual([
            "WD:0 119 up",
            "WD:0 100 up",
            "WD:0 101 up",
            "WD:0 102 up",
            "MS:1 1114300 up",
            "MS:1 1114302 up",
        ]);
    });

    test("a new press replaces the pending release of the same key", () => {
        setPointerLock(canvas);
        for (const key of ["a", "b", "c", "d", "e", "w"]) {
            keyDown(`Key${key.toUpperCase()}`, key);
            readKeys();
        }
        setPointerLock(null); // the release of "w" doesn't fit
        readKeys();
        keyDown("KeyW", "w");
        vi.advanceTimersByTime(50);
        expect(readKeys()).toEqual(["WD:0 119 down"]);
    });

    test("releases the held keys when the app continues from a debugger pause", () => {
        setPointerLock(canvas);
        keyDown("KeyW", "w");
        fire("mousedown", { button: 0 });
        readKeys();
        control.enableSendKeys(false);
        vi.advanceTimersByTime(5);
        expect(control.isMouseCaptured()).toBe(false);
        control.enableSendKeys(true);
        expect(readKeys()).toEqual(["WD:0 119 up", "MS:1 1114300 up"]);
    });

    test("doesn't send the keys held when an app ends to the next one", () => {
        keyDown("Escape");
        expect(readKeys()).toEqual(["WD:0 0 down"]);
        control.enableSendKeys(false);
        control.clearHeldKeys();
        control.enableSendKeys(true);
        setPointerLock(canvas);
        setPointerLock(null);
        expect(readKeys()).toEqual([]);
    });

    test("Esc releases the mouse and is not sent as Back, even with the keyboard disabled", () => {
        for (const keyboard of [true, false]) {
            control.setControlMode({ keyboard });
            setPointerLock(canvas);
            keyDown("Escape");
            vi.advanceTimersByTime(5);
            expect(control.isMouseCaptured()).toBe(false);
            keyUp("Escape");
            expect(readKeys()).toEqual([]);
        }
        control.setControlMode({ keyboard: true });
        keyDown("Escape");
        keyUp("Escape");
        expect(readKeys()).toEqual(["WD:0 0 down", "WD:0 0 up"]);
    });

    test("swallows an Esc that arrives after the browser released the mouse, only once", () => {
        setPointerLock(canvas);
        setPointerLock(null);
        keyDown("Escape");
        keyUp("Escape");
        expect(readKeys()).toEqual([]);
        keyDown("Escape");
        expect(readKeys()).toEqual(["WD:0 0 down"]);
    });

    test("Back works right after the host releases the mouse", () => {
        setPointerLock(canvas);
        control.releaseMouse();
        vi.advanceTimersByTime(5);
        keyDown("Escape");
        expect(readKeys()).toEqual(["WD:0 0 down"]);
    });
});
