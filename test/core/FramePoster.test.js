import { createCanvas } from "canvas";

// The browser path runs on OffscreenCanvas, which Node lacks: a fake records what the poster does with it.
class FakeOffscreenCanvas {
    static created = [];
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.calls = [];
        this.context = {
            globalCompositeOperation: "source-over",
            drawImage: (image, x, y) =>
                this.calls.push(["drawImage", image, x, y, this.context.globalCompositeOperation]),
        };
        FakeOffscreenCanvas.created.push(this);
    }
    getContext() {
        return this.context;
    }
    transferToImageBitmap() {
        const bitmap = { bitmapOf: this, width: this.width, height: this.height };
        this.calls.push(["transferToImageBitmap", bitmap]);
        return bitmap;
    }
}

describe("FramePoster", () => {
    let posted;
    let poster;

    beforeEach(async () => {
        vi.resetModules();
        FakeOffscreenCanvas.created = [];
        globalThis.OffscreenCanvas = FakeOffscreenCanvas;
        posted = [];
        globalThis.postMessage = (message, transfer) => posted.push({ message, transfer });
        poster = await import("../../src/core/device/FramePoster.ts");
    });

    afterEach(() => {
        delete globalThis.OffscreenCanvas;
        delete globalThis.postMessage;
    });

    it("posts a copy of the screen as a transferred ImageBitmap", () => {
        const screen = new FakeOffscreenCanvas(1280, 720);
        expect(poster.transferFrame(screen, 1280, 720)).toBe(true);
        const present = FakeOffscreenCanvas.created[1];
        // "copy" replaces the present canvas's pixels, translucent ones included, rather than blending over them.
        expect(present.calls[0]).toEqual(["drawImage", screen, 0, 0, "copy"]);
        const [, bitmap] = present.calls[1];
        expect(posted).toEqual([{ message: bitmap, transfer: [bitmap] }]);
        // The screen itself is left alone: its shown buffer must keep its pixels.
        expect(screen.calls).toEqual([]);
    });

    it("reuses the present canvas until the frame size changes", () => {
        const screen = new FakeOffscreenCanvas(1280, 720);
        poster.transferFrame(screen, 1280, 720);
        poster.transferFrame(screen, 1280, 720);
        expect(FakeOffscreenCanvas.created).toHaveLength(2);
        const big = new FakeOffscreenCanvas(1920, 1080);
        poster.transferFrame(big, 1920, 1080);
        expect(FakeOffscreenCanvas.created).toHaveLength(4);
        expect(posted[2].message).toMatchObject({ width: 1920, height: 1080 });
    });

    it("reports a present canvas without a 2D context, so the caller falls back to ImageData", () => {
        globalThis.OffscreenCanvas = class extends FakeOffscreenCanvas {
            getContext() {
                return null;
            }
        };
        expect(poster.transferFrame(new FakeOffscreenCanvas(8, 8), 8, 8)).toBe(false);
        expect(posted).toEqual([]);
    });

    it("posts the ImageData of a node-canvas surface", () => {
        const canvas = createCanvas(4, 2);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ff0000";
        ctx.fillRect(0, 0, 4, 2);
        poster.postFrame(canvas, 4, 2);
        expect(posted).toHaveLength(1);
        const { message } = posted[0];
        expect([message.width, message.height]).toEqual([4, 2]);
        expect(Array.from(message.data.slice(0, 4))).toEqual([255, 0, 0, 255]);
    });

    it("transfers an OffscreenCanvas surface instead of reading it back", () => {
        poster.postFrame(new FakeOffscreenCanvas(16, 9), 16, 9);
        expect(posted).toHaveLength(1);
        expect(posted[0].transfer).toEqual([posted[0].message]);
    });
});
