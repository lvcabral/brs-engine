import type { BrsCanvas, BrsCanvasContext2D } from "../brsTypes/interfaces/IfDraw2D";

let presentCanvas: OffscreenCanvas | undefined;
let presentContext: OffscreenCanvasRenderingContext2D | undefined;

/**
 * Posts the pixels of `canvas` to the host as a frame. The browser gets an ImageBitmap copied on the GPU and
 * transferred, so the frame is never read back to the CPU nor copied again by postMessage; Node gets an ImageData.
 */
export function postFrame(canvas: BrsCanvas, width: number, height: number) {
    /// #if BROWSER
    if (canvas instanceof OffscreenCanvas && transferFrame(canvas, width, height)) {
        return;
    }
    /// #endif
    const ctx = canvas.getContext("2d") as BrsCanvasContext2D;
    postMessage(ctx.getImageData(0, 0, width, height));
}

/**
 * Copies `canvas` into the present canvas and posts it as a transferred ImageBitmap. The copy keeps `canvas` as it
 * is: `transferToImageBitmap` empties the canvas it is called on, and a screen's shown buffer must keep its pixels.
 * @returns false if there is no 2D context to copy with, so the caller falls back to ImageData.
 */
export function transferFrame(canvas: OffscreenCanvas, width: number, height: number): boolean {
    if (presentCanvas?.width !== width || presentCanvas.height !== height) {
        presentCanvas = new OffscreenCanvas(width, height);
        presentContext = presentCanvas.getContext("2d") ?? undefined;
    }
    if (!presentContext) {
        return false;
    }
    presentContext.globalCompositeOperation = "copy";
    presentContext.drawImage(canvas, 0, 0);
    const frame = presentCanvas.transferToImageBitmap();
    (postMessage as (message: unknown, transfer: Transferable[]) => void)(frame, [frame]);
    return true;
}
