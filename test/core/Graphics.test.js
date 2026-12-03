import v8 from "node:v8";
import vm from "node:vm";

const { BrsDevice, BufferType, DataType } = require("../../packages/node/bin/brs.node.js");
const { RoBitmap, RoAssociativeArray, BrsString, BrsBoolean, Int32 } = require("../../packages/node/bin/brs.node.js");

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

function newBitmap(name, alpha = true) {
    const member = (key, value) => ({ name: new BrsString(key), value });
    return new RoBitmap(
        new RoAssociativeArray([
            member("width", new Int32(20)),
            member("height", new Int32(10)),
            member("alphaEnable", BrsBoolean.from(alpha)),
            member("name", new BrsString(name)),
        ])
    );
}

/** The bitmaps a `query/r2d2-bitmaps` request gets. */
function listed() {
    const post = vi.fn();
    vi.stubGlobal("postMessage", post);
    Atomics.store(BrsDevice.sharedArray, DataType.BUF, BufferType.R2D2);
    BrsDevice.checkBreakCommand(false);
    vi.unstubAllGlobals();
    return post.mock.calls[0][0].graphics.bitmaps;
}

describe("texture-memory registry", () => {
    beforeAll(() => {
        BrsDevice.setDeviceInfo({ ...BrsDevice.deviceInfo, debugOnCrash: true });
    });

    test("lists a bitmap until it's disposed, with its current alpha", () => {
        const bitmap = newBitmap("first");
        const { address } = bitmap;
        expect(listed()).toEqual([{ address, width: 20, height: 10, bpp: 4, size: 800, name: "first" }]);
        bitmap.setCanvasAlpha(false);
        expect(listed()).toEqual([{ address, width: 20, height: 10, bpp: 3, size: 600, name: "first" }]);
        bitmap.dispose();
        expect(listed()).toEqual([]);
    });

    test("doesn't keep a bitmap nobody disposed alive, even while the app's job runs", async () => {
        const heapMB = () => process.memoryUsage().heapUsed / 2 ** 20;
        gc();
        const before = heapMB();
        for (let i = 0; i < 50; i++) {
            newBitmap(`lost ${i}`).payload = new Array(2 ** 17).fill(i); // 1 MB each
        }
        gc(); // same job: nothing has been awaited since the bitmaps were made
        expect(heapMB() - before).toBeLessThan(25);

        // Their entries go once the thread yields.
        await vi.waitFor(() => {
            gc();
            expect(listed().length).toBeLessThan(5);
        });
    });
});
