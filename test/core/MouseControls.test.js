const brs = require("../../packages/node/bin/brs.node");
const { Interpreter } = brs;
const { RoRemoteInfo, RoUniversalControlEvent, BrsString, Int32, Float } = brs.types;
const {
    BrsDevice,
    DataType,
    DataBufferIndex,
    DataBufferSize,
    KeyArraySpots,
    RemoteType,
    MouseAxis,
    MouseBufferIndex,
    MouseBufferSize,
    MouseCapturedIndex,
    AxisFixedPoint,
    MouseButtonCodes,
} = brs;
const { newSharedArray } = require("../testUtils/sharedArray");

/** Sums motion into a mouse slot the way the API thread does (src/api/control.ts). */
function addMotion(array, axis, value) {
    Atomics.add(array, MouseBufferIndex + axis, Math.round(value * AxisFixedPoint));
}

function getMouseMovement(interpreter) {
    const remoteInfo = new RoRemoteInfo();
    const result = remoteInfo.getMethod("getmousemovement").call(interpreter);
    const read = (name) => result.get(new BrsString(name));
    return { x: read("x"), y: read("y"), wheel: read("wheel") };
}

describe("mouse controls (brs-engine extension)", () => {
    let interpreter;
    let sharedArray;

    beforeEach(() => {
        interpreter = new Interpreter();
        sharedArray = newSharedArray(DataBufferIndex + DataBufferSize);
        BrsDevice.setSharedArray(sharedArray);
        BrsDevice.resetKeysBuffer();
        BrsDevice.singleKeyEvents = true;
        BrsDevice.multiControllers = false;
        BrsDevice.mouseControls = false;
    });

    test("the mouse buffer sits between the analog buffer and the data buffer", () => {
        expect(MouseBufferIndex + MouseBufferSize).toBe(DataBufferIndex);
    });

    describe("manifest flag", () => {
        test("mouse_controls=1 enables it and mirrors it to the shared array", () => {
            interpreter.setManifest(new Map([["mouse_controls", "1"]]));
            expect(BrsDevice.mouseControls).toBe(true);
            expect(Atomics.load(sharedArray, DataType.MSE)).toBe(1);
        });

        test("is off by default, and reset by the next app's manifest", () => {
            interpreter.setManifest(new Map([["mouse_controls", "1"]]));
            interpreter.setManifest(new Map([["title", "next app"]]));
            expect(BrsDevice.mouseControls).toBe(false);
            expect(Atomics.load(sharedArray, DataType.MSE)).toBe(0);
        });
    });

    describe("roRemoteInfo.GetMouseMovement()", () => {
        test("returns Float zeros and leaves the buffer alone when mouse_controls is off", () => {
            addMotion(sharedArray, MouseAxis.X, 5);
            const move = getMouseMovement(interpreter);
            expect(move.x).toBeInstanceOf(Float);
            expect(move.x.getValue()).toBe(0);
            expect(move.y.getValue()).toBe(0);
            expect(move.wheel.getValue()).toBe(0);
            expect(Atomics.load(sharedArray, MouseBufferIndex + MouseAxis.X)).not.toBe(0);
        });

        test("returns the motion summed since the last read, then resets it", () => {
            BrsDevice.mouseControls = true;
            for (let i = 0; i < 3; i++) {
                Atomics.store(sharedArray, MouseBufferIndex + i, 0);
            }
            addMotion(sharedArray, MouseAxis.X, 3);
            addMotion(sharedArray, MouseAxis.X, -1.5);
            addMotion(sharedArray, MouseAxis.Y, 7);
            addMotion(sharedArray, MouseAxis.Wheel, 120);

            const first = getMouseMovement(interpreter);
            expect(first.x.getValue()).toBeCloseTo(1.5);
            expect(first.y.getValue()).toBeCloseTo(7);
            expect(first.wheel.getValue()).toBeCloseTo(120);

            const second = getMouseMovement(interpreter);
            expect(second.x.getValue()).toBe(0);
            expect(second.y.getValue()).toBe(0);
            expect(second.wheel.getValue()).toBe(0);
        });

        test("reads the never-written sentinel as no motion", () => {
            BrsDevice.mouseControls = true;
            expect(BrsDevice.getMouseMovement()).toEqual({ x: 0, y: 0, wheel: 0, captured: false });
        });

        test("reports whether the mouse is captured", () => {
            const captured = () => {
                const result = new RoRemoteInfo().getMethod("getmousemovement").call(interpreter);
                return result.get(new BrsString("captured")).toBoolean();
            };
            Atomics.store(sharedArray, MouseCapturedIndex, 1);
            expect(captured()).toBe(false); // mouse_controls is off
            BrsDevice.mouseControls = true;
            expect(captured()).toBe(true);
            Atomics.store(sharedArray, MouseCapturedIndex, 0);
            expect(captured()).toBe(false);
        });

        test('HasFeature("mouse_controls") is true whatever the manifest says', () => {
            const remoteInfo = new RoRemoteInfo();
            const hasFeature = remoteInfo.getMethod("hasfeature");
            expect(hasFeature.call(interpreter, new BrsString("mouse_controls"), new Int32(0)).toBoolean()).toBe(true);
        });
    });

    describe("mouse buttons", () => {
        test("arrive as key events from the MS remote, outside the character range", () => {
            const code = MouseButtonCodes.get("mouseleft");
            expect(code).toBeGreaterThan(0x10ffff);
            const idx = 0 * KeyArraySpots;
            Atomics.store(sharedArray, DataType.RID + idx, RemoteType.MS + 1);
            Atomics.store(sharedArray, DataType.MOD + idx, 0);
            Atomics.store(sharedArray, DataType.KEY + idx, code);

            const keyEvent = BrsDevice.updateKeysBuffer();
            expect(keyEvent).toEqual({ remote: "MS:1", key: code, mod: 0 });

            const event = new RoUniversalControlEvent(keyEvent);
            expect(event.getMethod("getremoteid").call(interpreter).value).toBe("MS:1");
            expect(event.getMethod("getid").call(interpreter).getValue()).toBe(code);
            expect(event.getMethod("getkey").call(interpreter).getValue()).toBe(0);
            expect(event.getMethod("ispress").call(interpreter).toBoolean()).toBe(true);
        });

        test("GetChar() is 0 on press and release, so apps don't read them as typed characters", () => {
            const getChar = (key, mod) =>
                new RoUniversalControlEvent({ remote: "MS:1", key: key + mod, mod })
                    .getMethod("getchar")
                    .call(interpreter)
                    .getValue();
            for (const code of MouseButtonCodes.values()) {
                expect(getChar(code, 0)).toBe(0);
                expect(getChar(code, 100)).toBe(0);
            }
            expect(getChar(0x10ffff, 0)).toBe(0x10ffff); // the last character
        });
    });
});
