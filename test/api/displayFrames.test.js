import { Canvas, createCanvas, ImageData } from "canvas";

// display.ts runs on the browser's main thread; node-canvas stands in for the display <canvas>, OffscreenCanvas,
// ImageData and the ImageBitmap frames the worker transfers.
function frame(width, height, rgba) {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    const data = ctx.createImageData(width, height);
    for (let i = 0; i < data.data.length; i += 4) {
        data.data.set(rgba, i);
    }
    ctx.putImageData(data, 0, 0);
    canvas.closed = false;
    canvas.close = () => {
        canvas.closed = true;
    };
    return canvas;
}

describe("display buffer frames", () => {
    let display;

    beforeEach(async () => {
        vi.resetModules();
        const element = createCanvas(1280, 720);
        element.style = {};
        element.focus = () => {};
        globalThis.HTMLCanvasElement = Canvas;
        globalThis.OffscreenCanvas = function (width, height) {
            return createCanvas(width, height);
        };
        globalThis.ImageData = ImageData;
        globalThis.createImageBitmap = async (data) => {
            const canvas = createCanvas(data.width, data.height);
            canvas.getContext("2d").putImageData(data, 0, 0);
            return canvas;
        };
        globalThis.requestAnimationFrame = (callback) => {
            callback();
            return 1;
        };
        globalThis.cancelAnimationFrame = () => {};
        globalThis.document = { getElementById: () => element };
        display = await import("../../src/api/display.ts");
        display.initDisplayModule({ displayMode: "720p", captionStyle: [] });
        display.showDisplay();
    });

    afterEach(() => {
        for (const name of [
            "HTMLCanvasElement",
            "OffscreenCanvas",
            "createImageBitmap",
            "requestAnimationFrame",
            "cancelAnimationFrame",
            "document",
        ]) {
            delete globalThis[name];
        }
    });

    function shown(x = 0, y = 0) {
        const shot = display.getScreenshot();
        const i = (y * shot.width + x) * 4;
        return Array.from(shot.data.slice(i, i + 4));
    }

    it("replaces the buffer with a transferred ImageBitmap frame, translucent pixels included", () => {
        display.updateBuffer(frame(64, 32, [0, 0, 255, 255]));
        display.updateBuffer(frame(64, 32, [255, 0, 0, 128]));
        // Not blended over the blue frame: the same pixels putImageData would have left.
        const [r, g, b, a] = shown(5, 5);
        expect([g, b, a]).toEqual([0, 0, 128]);
        expect(Math.abs(r - 255)).toBeLessThanOrEqual(1);
    });

    it("sizes the buffer to the frame", () => {
        display.updateBuffer(frame(1920, 1080, [0, 255, 0, 255]));
        const shot = display.getScreenshot();
        expect([shot.width, shot.height]).toEqual([1920, 1080]);
        expect(shown(1919, 1079)).toEqual([0, 255, 0, 255]);
    });

    it("closes the previous ImageBitmap frame", () => {
        const first = frame(16, 16, [1, 2, 3, 255]);
        const second = frame(16, 16, [4, 5, 6, 255]);
        display.updateBuffer(first);
        expect(first.closed).toBe(false);
        display.updateBuffer(second);
        expect(first.closed).toBe(true);
        expect(second.closed).toBe(false);
    });

    it("still shows an ImageData frame", () => {
        const data = new ImageData(new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]), 2, 1);
        display.updateBuffer(data);
        expect(shown(0, 0)).toEqual([10, 20, 30, 255]);
        expect(shown(1, 0)).toEqual([40, 50, 60, 255]);
    });
});
