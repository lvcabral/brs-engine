import {
    BrsBoolean,
    BrsInvalid,
    BrsString,
    Callable,
    Float,
    RoAnimatedImage,
    RoBitmap,
    RoByteArray,
    RoFont,
    RoRegion,
    RoScreen,
    StdlibArgument,
    ValueKind,
} from "..";
import { numberToHex } from "../../common";
import { Interpreter } from "../../interpreter";
import { BrsComponent } from "../components/BrsComponent";
import { RoCompositor } from "../components/RoCompositor";
import type { TintCache } from "../components/TintCache";
import { Int32 } from "../Int32";
import { Canvas, CanvasRenderingContext2D, createCanvas, ImageData as NodeImageData } from "canvas";
import UPNG from "@lvcabral/upng";

export type BrsCanvas = OffscreenCanvas | Canvas;
export type BrsCanvasContext2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export type BrsImageData = ImageData | NodeImageData;
export type Rect = { x: number; y: number; width: number; height: number };
export type Circle = { x: number; y: number; r: number };
export type MeasuredText = { text: string; width: number; height: number; ellipsized: boolean };

/**
 * BrightScript Interface ifDraw2D
 * https://developer.roku.com/docs/references/brightscript/interfaces/ifdraw2d.md
 */
export class IfDraw2D {
    private readonly component: BrsDraw2D;
    /**
     * Depth of the active clip stack (pushClip/pushRoundedClip and pushScaleFrame entries), so an
     * unbalanced frame can be unwound.
     */
    private clipDepth: number = 0;

    constructor(component: BrsDraw2D) {
        this.component = component;
    }

    doClearCanvas(rgba: number) {
        this.component.clearCanvas(rgba);
    }

    doDrawScaledObject(
        x: number,
        y: number,
        scaleX: number,
        scaleY: number,
        object: RoBitmap | RoAnimatedImage,
        rgba?: number,
        opacity?: number
    ): boolean {
        const style = resolveBlitStyle(rgba, opacity);
        return this.component.drawImage(object, x, y, scaleX, scaleY, style.rgba, style.alpha);
    }

    doDrawCroppedBitmap(
        object: RoBitmap | RoAnimatedImage,
        sourceRect: Rect,
        destRect: Rect,
        rgba?: number,
        opacity?: number
    ): boolean {
        const ctx = this.component.getContext();
        const style = resolveBlitStyle(rgba, opacity);
        const image = getCanvasFromDraw2d(object, style.rgba);
        ctx.save();
        // Set context properties (alpha blending, smoothing)
        setContextGlobalAlpha(ctx, style.alpha);
        applyScaleModeSmoothing(ctx, object.scaleMode);
        // Draw the cropped and scaled image using ctx.drawImage directly
        const chunk: DrawChunk = {
            sx: sourceRect.x,
            sy: sourceRect.y,
            sw: sourceRect.width,
            sh: sourceRect.height,
            dx: destRect.x,
            dy: destRect.y,
            dw: destRect.width,
            dh: destRect.height,
        };
        drawChunk(ctx, image, chunk);
        ctx.restore();
        this.component.makeDirty();
        return true;
    }

    doDrawRotatedBitmap(
        x: number,
        y: number,
        scaleX: number,
        scaleY: number,
        rotation: number,
        object: RoBitmap | RoAnimatedImage,
        centerX?: number,
        centerY?: number,
        rgba?: number,
        opacity?: number
    ) {
        const { x: baseX, y: baseY } = this.component;
        const ctx = this.component.getContext();
        const style = resolveBlitStyle(rgba, opacity);
        ctx.save();
        const rotationCenterX = centerX ?? 0;
        const rotationCenterY = centerY ?? 0;
        // Apply translation for centering, regardless of rotation
        ctx.translate(baseX + x + rotationCenterX, baseY + y + rotationCenterY);
        // Apply rotation only if necessary
        if (rotation !== 0) {
            ctx.rotate(-rotation);
        }
        // Apply scaling
        ctx.scale(scaleX, scaleY);
        // Translate back to the origin after scaling and rotation
        ctx.translate(-rotationCenterX / scaleX, -rotationCenterY / scaleY);
        // Draw Bitmap
        this.component.drawImage(object, 0, 0, 1, 1, style.rgba, style.alpha);
        ctx.restore();
        this.component.makeDirty();
    }

    doDrawRotatedRect(
        rect: Rect,
        rgba: number,
        rotation: number,
        center?: number[],
        opacity: number = 1,
        scaleX: number = 1,
        scaleY: number = 1
    ) {
        const ctx = this.component.getContext();
        ctx.save();
        this.composeRotatedScale(ctx, rect, rotation, center, scaleX, scaleY);
        ctx.globalAlpha = opacity; // Set the opacity
        ctx.fillStyle = rgbaIntToHex(rgba, this.component.getCanvasAlpha());
        ctx.fillRect(0, 0, rect.width, rect.height); // Draw the rectangle at the origin
        ctx.restore();
        this.component.makeDirty();
    }

    /**
     * Composes the same translate/rotate/scale-around-pivot bracket `doDrawRotatedRect` uses onto
     * the canvas's CURRENT transform, so a caller drawing at local `(0, 0)` afterward lands at
     * `rect`'s position, rotated by `rotation` around `center` and scaled around `rect.x/y` — used
     * by `doDrawRotatedRect` itself and by the `Effect` node's rounded clip/border/gradient
     * primitives (`pushRoundedClip`/`strokeRoundedRect`/`strokeEffectGradient`) so a rotated/scaled
     * Rectangle or Poster's effect stays aligned with its rotated/scaled content. Caller owns
     * `ctx.save()`/`ctx.restore()`.
     */
    private composeRotatedScale(
        ctx: BrsCanvasContext2D,
        rect: Rect,
        rotation: number,
        center: number[] | undefined,
        scaleX: number,
        scaleY: number
    ) {
        const { x: baseX, y: baseY } = this.component;
        // Default to top-left corner if centerX and centerY are not provided
        const rotationCenterX = center === undefined ? 0 : center[0];
        const rotationCenterY = center === undefined ? 0 : center[1];
        if (scaleX !== 1 || scaleY !== 1) {
            // Division-free scale-around-pivot bracket: exactly a no-op at scale [1,1] for any
            // pivot, and collapses to a single point at scale [0,0] instead of the NaN/Infinity
            // risk a fused rotate+scale transform (see doDrawRotatedBitmap) would hit there.
            // Pivot is rect.x/y as-is, NOT + rotationCenterX/Y: rect.x/y already bakes in
            // scaleRotateCenter's position compensation via Group.getTranslation(), so adding the
            // center again here would double-count it (see Group.getTranslation).
            composeScalePivot(ctx, baseX + rect.x, baseY + rect.y, scaleX, scaleY);
        }
        if (rotation === 0) {
            ctx.translate(baseX + rect.x, baseY + rect.y);
        } else {
            ctx.translate(baseX + rect.x + rotationCenterX, baseY + rect.y + rotationCenterY);
            ctx.rotate(-rotation); // Apply the rotation
            ctx.translate(-rotationCenterX, -rotationCenterY); // Translate back
        }
    }

    /**
     * Fills a whole-pixel rect of the surface the way DrawRect/DrawLine/DrawPoint do on a device: with alpha
     * blending off the pixels are replaced with the color, alpha included, on any surface (roScreen, roBitmap,
     * roRegion); with it on they blend. An opaque fill replaces the pixels it covers either way.
     */
    private fillPixels(x: number, y: number, w: number, h: number, rgba: number) {
        const ctx = this.component.getContext();
        const left = this.component.x + x;
        const top = this.component.y + y;
        if ((rgba & 0xff) !== 0xff && !this.component.getCanvasAlpha()) {
            ctx.clearRect(left, top, w, h);
        }
        ctx.fillStyle = rgbaIntToHex(rgba, true);
        ctx.fillRect(left, top, w, h);
    }

    /**
     * Replaces the pixels of whole-pixel `runs` with the color, alpha included. One clipped clear and one fill
     * of a path of all the runs, which is cheaper than clearing and filling each run on its own.
     */
    private replacePixelRuns(runs: [number, number, number, number][], rgba: number) {
        if (runs.length === 0) {
            return;
        }
        const ctx = this.component.getContext();
        const { x: baseX, y: baseY } = this.component;
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        ctx.beginPath();
        for (const [x, y, w, h] of runs) {
            ctx.rect(baseX + x, baseY + y, w, h);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + w);
            bottom = Math.max(bottom, y + h);
        }
        ctx.save();
        ctx.clip();
        ctx.clearRect(baseX + left, baseY + top, right - left, bottom - top);
        ctx.restore();
        ctx.fillStyle = rgbaIntToHex(rgba, true);
        ctx.fill();
        // Drop the path: node-canvas copies the current path on every later fillRect/clearRect.
        ctx.beginPath();
    }

    doDrawClearedRect(rect: Rect) {
        const baseX = this.component.x + rect.x;
        const baseY = this.component.y + rect.y;
        const ctx = this.component.getContext();
        ctx.save();
        ctx.clearRect(baseX, baseY, rect.width, rect.height);
        ctx.restore();
        this.component.makeDirty();
    }

    /**
     * Builds the rounded-rectangle path shared by every `Effect` clip/stroke/fill primitive below.
     * Always in the CURRENT (already-transformed) local frame — callers that need rotation/scale
     * compose it first via `composeRotatedScale`.
     */
    private beginRoundedPath(ctx: BrsCanvasContext2D, rect: Rect, radii: [number, number, number, number]) {
        ctx.beginPath();
        ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radii);
    }

    /**
     * Strokes a rounded-rectangle outline — used by the `Effect` node's `borderColor`/`borderWidth`
     * rendering. Corner radii follow `roundRect()`'s own order: [topLeft, topRight, bottomRight,
     * bottomLeft] (`nodes/Effect.ts`'s `normalizeBorderRadius` remaps Roku's clockwise-from-top-right
     * order into this one).
     *
     * `pivotRect` is the CONTENT rect (for the rotate/scale pivot, matching `doDrawRotatedRect`'s
     * own convention) while `localRect` is the actual (typically larger, outset) geometry to
     * stroke, positioned relative to that same pivot — so the border rotates/scales as one rigid
     * unit with the content it surrounds, around the node's own `rotation`/`scale`/`center`.
     */
    strokeRoundedRect(
        pivotRect: Rect,
        localRect: Rect,
        radii: [number, number, number, number],
        lineWidth: number,
        rgba: number,
        opacity: number,
        rotation: number,
        center: number[],
        scaleX: number,
        scaleY: number
    ) {
        if (lineWidth <= 0) {
            return;
        }
        const ctx = this.component.getContext();
        ctx.save();
        this.composeRotatedScale(ctx, pivotRect, rotation, center, scaleX, scaleY);
        this.beginRoundedPath(ctx, localRect, radii);
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = rgbaIntToHex(rgba, this.component.getCanvasAlpha());
        ctx.globalAlpha = opacity;
        ctx.stroke();
        ctx.restore();
        this.component.makeDirty();
    }

    /**
     * Fills a rounded-rectangle area with a linear/radial gradient — used by the `Effect` node's
     * `gradientFillContent`. Confined to the rounded path via a clip, so it never bleeds past the
     * corners it is meant to respect. Always called from inside an already-transformed frame (the
     * `pushRoundedClip` bracket for the same node), so `rect` is already local — no rotation/scale
     * params here; see `strokeEffectGradient` for the border's self-contained equivalent.
     */
    fillEffectGradient(
        rect: Rect,
        radii: [number, number, number, number],
        style: "linear" | "radial",
        colors: number[],
        stops: number[],
        angleDeg: number,
        centre: [number, number],
        radius: [number, number],
        opacity: number
    ) {
        if (colors.length < 2) {
            return;
        }
        const ctx = this.component.getContext();
        const gradient = this.buildEffectGradient(
            ctx,
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            style,
            colors,
            stops,
            angleDeg,
            centre,
            radius
        );
        ctx.save();
        this.beginRoundedPath(ctx, rect, radii);
        ctx.clip();
        ctx.fillStyle = gradient;
        ctx.globalAlpha = opacity;
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
        ctx.restore();
        this.component.makeDirty();
    }

    /**
     * Strokes a rounded-rectangle outline with a gradient instead of a flat color
     * (`gradientFillBorder`). See `strokeRoundedRect` for the `pivotRect`/`localRect` split.
     */
    strokeEffectGradient(
        pivotRect: Rect,
        localRect: Rect,
        radii: [number, number, number, number],
        lineWidth: number,
        style: "linear" | "radial",
        colors: number[],
        stops: number[],
        angleDeg: number,
        centre: [number, number],
        radius: [number, number],
        opacity: number,
        rotation: number,
        center: number[],
        scaleX: number,
        scaleY: number
    ) {
        if (lineWidth <= 0 || colors.length < 2) {
            return;
        }
        const ctx = this.component.getContext();
        ctx.save();
        this.composeRotatedScale(ctx, pivotRect, rotation, center, scaleX, scaleY);
        const gradient = this.buildEffectGradient(
            ctx,
            localRect.x,
            localRect.y,
            localRect.width,
            localRect.height,
            style,
            colors,
            stops,
            angleDeg,
            centre,
            radius
        );
        this.beginRoundedPath(ctx, localRect, radii);
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = gradient;
        ctx.globalAlpha = opacity;
        ctx.stroke();
        ctx.restore();
        this.component.makeDirty();
    }

    /**
     * Builds the `CanvasGradient` shared by `fillEffectGradient`/`strokeEffectGradient`.
     *
     * Radial: `CanvasGradient`'s radial gradient is a circle, but `Effect.gradientRadius` is a
     * `vector2d` (independent x/y radii). Approximated as a circle sized to the LARGER of the two
     * requested radii, rather than an elliptical transform — a transform-based ellipse needs the
     * fill to overshoot the transformed clip by an amount that depends on the x/y ratio, which is
     * easy to get wrong (under-fill leaves a gap, over-fill wastes a large `fillRect`); a circle
     * sized to the larger radius always fully covers the node and never leaves a gap. Not
     * device-measured — no OS 16.0 device is available to compare against.
     */
    private buildEffectGradient(
        ctx: BrsCanvasContext2D,
        x: number,
        y: number,
        width: number,
        height: number,
        style: "linear" | "radial",
        colors: number[],
        stops: number[],
        angleDeg: number,
        centre: [number, number],
        radius: [number, number]
    ): CanvasGradient {
        let gradient: CanvasGradient;
        if (style === "radial") {
            const cx = x + centre[0] * width;
            const cy = y + centre[1] * height;
            const r = Math.max(radius[0] * width, radius[1] * height, 0.0001);
            gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        } else {
            const angleRad = (angleDeg * Math.PI) / 180;
            // "Clockwise from up": up is -Y, so the unit direction vector is (sin, -cos).
            const dx = Math.sin(angleRad);
            const dy = -Math.cos(angleRad);
            const cx = x + width / 2;
            const cy = y + height / 2;
            const half = (Math.abs(dx) * width + Math.abs(dy) * height) / 2;
            gradient = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
        }
        const alpha = this.component.getCanvasAlpha();
        for (const [index, color] of colors.entries()) {
            const stop = Math.min(Math.max(stops[index] ?? 0, 0), 1);
            gradient.addColorStop(stop, rgbaIntToHex(color, alpha));
        }
        return gradient;
    }

    doDrawText(text: string, x: number, y: number, rgba: number, opacity: number, font: RoFont) {
        if (text === "") {
            // nothing to draw
            return;
        }
        const { x: baseX, y: baseY } = this.component;
        const ctx = this.component.getContext();
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.fillStyle = rgbaIntToHex(rgba, this.component.getCanvasAlpha());
        ctx.font = font.toFontString();
        ctx.textBaseline = "alphabetic";
        drawLaidOutText(ctx, font, text, baseX + x, baseY + y + font.getBaselineOffset());
        ctx.restore();
        this.component.makeDirty();
    }

    doDrawRotatedText(
        text: string,
        x: number,
        y: number,
        rgba: number,
        opacity: number,
        font: RoFont,
        rotation: number
    ) {
        if (text === "") {
            // nothing to draw
            return;
        }
        const { x: baseX, y: baseY } = this.component;
        const ctx = this.component.getContext();
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.translate(baseX + x, baseY + y);
        if (rotation !== 0) {
            ctx.rotate(-rotation);
        }
        ctx.fillStyle = rgbaIntToHex(rgba, this.component.getCanvasAlpha());
        ctx.font = font.toFontString();
        ctx.textBaseline = "alphabetic";
        drawLaidOutText(ctx, font, text, 0, font.getBaselineOffset());
        ctx.restore();
        this.component.makeDirty();
    }

    /**
     * Saves the current drawing context state and applies a rectangular clipping region.
     * Subsequent drawing operations will be limited to this rectangle.
     * Must be paired with a call to popClip().
     * @param rect The clipping rectangle in the current coordinate system.
     */
    pushClip(rect: Rect) {
        const ctx = this.component.getContext();
        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, rect.width, rect.height);
        ctx.clip();
        this.clipDepth++;
    }

    /**
     * Saves the current drawing context state and applies a rounded-rectangle clipping region —
     * used by the `Effect` node's `borderRadius`. Shares `pushClip()`'s `clipDepth` counter, so
     * `popClip()`/`resetClips()` unwind it identically regardless of which push method built the
     * path. Corner radii follow `roundRect()`'s own order: [topLeft, topRight, bottomRight,
     * bottomLeft] (`nodes/Effect.ts`'s `normalizeBorderRadius` remaps Roku's clockwise-from-top-right
     * order into this one).
     *
     * Composes the same rotate/scale-around-pivot bracket `doDrawRotatedRect` uses (see
     * `composeRotatedScale`) before clipping, so content drawn afterward at local `(0, 0,
     * rect.width, rect.height)` — rather than re-applying its own rotation/scale — stays inside a
     * clip that rotates/scales together with it, keeping a rotated/scaled node's rounded corners
     * aligned with its rotated/scaled content.
     * @param rect The clipping rectangle, in the node's own (pre-rotation/scale) coordinate system.
     * @param radii Corner radii, in `roundRect()` order.
     * @param rotation Radians to rotate around `center`, matching `doDrawRotatedRect`.
     * @param center Rotation pivot (`getScaleRotateCenter()`), relative to `rect.x/y`.
     * @param scaleX Horizontal scale around `rect.x/y`, matching `doDrawRotatedRect`.
     * @param scaleY Vertical scale around `rect.x/y`, matching `doDrawRotatedRect`.
     */
    pushRoundedClip(
        rect: Rect,
        radii: [number, number, number, number],
        rotation: number,
        center: number[],
        scaleX: number,
        scaleY: number
    ) {
        const ctx = this.component.getContext();
        ctx.save();
        this.composeRotatedScale(ctx, rect, rotation, center, scaleX, scaleY);
        this.beginRoundedPath(ctx, { x: 0, y: 0, width: rect.width, height: rect.height }, radii);
        ctx.clip();
        this.clipDepth++;
    }

    /**
     * Restores the drawing context state that was saved by the corresponding pushClip() call,
     * effectively removing the last applied clipping region.
     */
    popClip() {
        if (this.clipDepth === 0) {
            return;
        }
        const ctx = this.component.getContext();
        ctx.restore();
        this.clipDepth--;
    }

    /**
     * Unwinds any clipping regions (and `pushScaleFrame` frames) still active, restoring the context
     * to its unclipped, untransformed state.
     *
     * `pushClip` is `ctx.save()` and `popClip` is `ctx.restore()`, so an unbalanced pair is not a
     * transient glitch: the canvas keeps the stale clip for the rest of its life, and every later
     * frame draws inside it. Render code brackets its own clips with try/finally, but an error
     * escaping from arbitrary BrightScript (an item component's `init()`, a field observer) can
     * still unwind past a bracket that has not been reached yet. Called from a `finally` around the
     * per-frame paint so one bad frame cannot poison the next.
     */
    resetClips() {
        while (this.clipDepth > 0) {
            this.popClip();
        }
    }

    /** Depth of the active clip stack. Exposed for the frame-level balance check and tests. */
    getClipDepth(): number {
        return this.clipDepth;
    }

    /**
     * Applies a division-free scale-around-pivot bracket: translate(pivot) -> scale -> translate(-pivot).
     * `pivotX`/`pivotY` are in the node's local (pre-canvas-origin) coordinate space - the same
     * convention every doDrawRotated* method uses - so this adds `this.component.x/y` internally.
     *
     * Mathematically an exact no-op at scale [1,1] for any pivot, so callers may compute the pivot
     * from whatever origin/scaleRotateCenter is convenient without perturbing the common, unscaled
     * case. Never divides by scale, so scale [0,0] just collapses everything drawn inside the
     * bracket to the pivot point rather than risking a NaN/Infinity translate.
     *
     * Kept independent of the clip stack: this only ever brackets a synchronous, JS-only draw call
     * with a try/finally around it (no BrightScript runs in between), so there's no equivalent of
     * the cross-frame clip leak that `resetClips()` guards against. A scale that brackets code which
     * can push clips or run BrightScript must use `pushScaleFrame` instead.
     *
     * @returns Whether a transform was pushed (false at scale [1,1] - caller can skip popScale()).
     */
    pushScale(pivotX: number, pivotY: number, scaleX: number, scaleY: number): boolean {
        if (scaleX === 1 && scaleY === 1) {
            return false;
        }
        const ctx = this.component.getContext();
        ctx.save();
        composeScalePivot(ctx, this.component.x + pivotX, this.component.y + pivotY, scaleX, scaleY);
        return true;
    }

    /** Pairs with a `pushScale()` call that returned true. */
    popScale(): void {
        this.component.getContext().restore();
    }

    /**
     * Opens a scale-around-pivot frame that stays on the canvas while a whole subtree draws inside
     * it: a SceneGraph `Group`'s `scale` applied to its children. Same transform as `pushScale`, but
     * the code inside runs app BrightScript (item `init()`, observers) and pushes clips of its own,
     * so the frame is an entry on the clip stack: `popScaleFrame` first unwinds any clip left open
     * inside it (otherwise its `ctx.restore()` would pop that clip and leave the scale on the
     * canvas for every later sibling), and `resetClips()` unwinds a frame that never got popped.
     *
     * @returns The depth to hand back to `popScaleFrame`, or -1 when nothing was pushed (scale [1,1]).
     */
    pushScaleFrame(pivotX: number, pivotY: number, scaleX: number, scaleY: number): number {
        if (!this.pushScale(pivotX, pivotY, scaleX, scaleY)) {
            return -1;
        }
        return this.enterFrame();
    }

    /**
     * Opens a frame that draws in the canvas's untransformed (screen) coordinates, discarding every
     * enclosing scale frame: a SceneGraph node with `inheritParentTransform` false. Clips already
     * pushed stay in force, since a canvas clip is fixed in device space when it is set. Same clip-stack
     * entry as `pushScaleFrame`; close it with `popScaleFrame`.
     *
     * @returns The depth to hand back to `popScaleFrame`.
     */
    pushTransformReset(): number {
        const ctx = this.component.getContext();
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return this.enterFrame();
    }

    /** Records a frame just saved on the context as a clip-stack entry; returns its depth. */
    private enterFrame(): number {
        const depth = this.clipDepth;
        this.clipDepth++;
        return depth;
    }

    /**
     * Closes the frame `pushScaleFrame` or `pushTransformReset` returned `depth` for, with every clip
     * still open inside it.
     */
    popScaleFrame(depth: number): void {
        if (depth < 0) {
            return;
        }
        while (this.clipDepth > depth) {
            this.popClip();
        }
    }

    drawNinePatch(bitmap: RoBitmap, rect: Rect, rgba?: number, opacity?: number) {
        const ctx = this.component.getContext();
        const style = resolveBlitStyle(rgba, opacity);
        const image = getCanvasFromDraw2d(bitmap, style.rgba);
        const patchSizes = bitmap.getPatchSizes();
        if (!patchSizes) {
            return;
        }
        const x = rect.x;
        const y = rect.y;
        const width = rect.width;
        const height = rect.height;
        const sw = image.width;
        const sh = image.height;

        const lw = patchSizes.left; // Left fixed-corner width
        const rw = patchSizes.right; // Right fixed-corner width
        const th = patchSizes.top; // Top fixed-corner height
        const bh = patchSizes.bottom; // Bottom fixed-corner height

        const cw = Math.max(0, sw - 2 - lw - rw); // Center source width (drawable area)
        const ch = Math.max(0, sh - 2 - th - bh); // Center source height (drawable area)

        // A 9-patch cannot render smaller than its fixed corners, so clamp the drawn size to the
        // corner sum. This keeps the rounded ends from overlapping/inverting at tiny sizes (e.g. a
        // progress-bar fill at 0.0, which collapses to a single pill/dot instead of disappearing or
        // rendering reversed). For normal sizes (width/height >= corner sum) this is a no-op.
        const drawW = Math.max(width, lw + rw); // Drawn width (never below the fixed corners)
        const drawH = Math.max(height, th + bh); // Drawn height (never below the fixed corners)

        const targetCW = Math.max(0, drawW - lw - rw); // Target center width
        const targetCH = Math.max(0, drawH - th - bh); // Target center height

        // The nine patches (corners fixed, edges/center stretched), in source and destination rects.
        const patches: DrawChunk[] = [
            { sx: 1, sy: 1, sw: lw, sh: th, dx: x, dy: y, dw: lw, dh: th }, // Top-left corner
            { sx: 1 + lw, sy: 1, sw: cw, sh: th, dx: x + lw, dy: y, dw: targetCW, dh: th }, // Top edge
            { sx: sw - 1 - rw, sy: 1, sw: rw, sh: th, dx: x + drawW - rw, dy: y, dw: rw, dh: th }, // Top-right corner
            { sx: 1, sy: 1 + th, sw: lw, sh: ch, dx: x, dy: y + th, dw: lw, dh: targetCH }, // Left edge
            { sx: 1 + lw, sy: 1 + th, sw: cw, sh: ch, dx: x + lw, dy: y + th, dw: targetCW, dh: targetCH }, // Center
            { sx: sw - 1 - rw, sy: 1 + th, sw: rw, sh: ch, dx: x + drawW - rw, dy: y + th, dw: rw, dh: targetCH }, // Right edge
            { sx: 1, sy: sh - 1 - bh, sw: lw, sh: bh, dx: x, dy: y + drawH - bh, dw: lw, dh: bh }, // Bottom-left corner
            { sx: 1 + lw, sy: sh - 1 - bh, sw: cw, sh: bh, dx: x + lw, dy: y + drawH - bh, dw: targetCW, dh: bh }, // Bottom edge
            {
                sx: sw - 1 - rw,
                sy: sh - 1 - bh,
                sw: rw,
                sh: bh,
                dx: x + drawW - rw,
                dy: y + drawH - bh,
                dw: rw,
                dh: bh,
            }, // Bottom-right corner
        ];

        ctx.save();
        // Set context properties (alpha blending, smoothing)
        setContextGlobalAlpha(ctx, style.alpha);
        applyScaleModeSmoothing(ctx, bitmap.scaleMode);

        for (const patch of patches) {
            drawNinePatchPart(ctx, image, patch);
        }

        ctx.restore();
        this.component.makeDirty();
    }

    /** Clear the bitmap, and fill with the specified RGBA color */
    readonly clear = new Callable("clear", {
        signature: {
            args: [new StdlibArgument("rgba", ValueKind.Int32)],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, rgba: Int32) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            this.doClearCanvas(rgba.getValue());
            return BrsBoolean.True;
        },
    });

    /** Draw the source object, where src is an roBitmap or an roRegion object, at position x,y */
    readonly drawObject = new Callable("drawObject", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("object", ValueKind.Object),
                new StdlibArgument("rgba", ValueKind.Int32, BrsInvalid.Instance),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, x: Int32, y: Int32, object: BrsComponent, rgba: Int32 | BrsInvalid) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            const didDraw = this.component.drawImage(
                object,
                x.getValue(),
                y.getValue(),
                1,
                1,
                rgba instanceof Int32 ? rgba.getValue() : undefined
            );
            return BrsBoolean.from(didDraw);
        },
    });

    /** Draw the source object at position x,y rotated by angle theta degrees. */
    readonly drawRotatedObject = new Callable("drawRotatedObject", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("theta", ValueKind.Float),
                new StdlibArgument("object", ValueKind.Object),
                new StdlibArgument("rgba", ValueKind.Int32, BrsInvalid.Instance),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, x: Int32, y: Int32, theta: Float, object: BrsComponent, rgba: Int32 | BrsInvalid) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            const didDraw = drawRotatedObject(
                this.component,
                object,
                x.getValue(),
                y.getValue(),
                theta.getValue(),
                rgba instanceof Int32 ? rgba.getValue() : undefined
            );
            this.component.makeDirty();
            return BrsBoolean.from(didDraw);
        },
    });

    /** Draw the source object, at position x,y, scaled horizontally by scaleX and vertically by scaleY. */
    readonly drawScaledObject = new Callable("drawScaledObject", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("scaleX", ValueKind.Float),
                new StdlibArgument("scaleY", ValueKind.Float),
                new StdlibArgument("object", ValueKind.Object),
                new StdlibArgument("rgba", ValueKind.Int32, BrsInvalid.Instance),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (
            _: Interpreter,
            x: Int32,
            y: Int32,
            scaleX: Float,
            scaleY: Float,
            object: BrsComponent,
            rgba: Int32 | BrsInvalid
        ) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            const didDraw = this.component.drawImage(
                object,
                x.getValue(),
                y.getValue(),
                scaleX.getValue(),
                scaleY.getValue(),
                rgba instanceof Int32 ? rgba.getValue() : undefined
            );
            return BrsBoolean.from(didDraw);
        },
    });

    /** Draw the source object, at position x,y, rotated by theta and scaled horizontally by scaleX and vertically by scaleY. */
    readonly drawTransformedObject = new Callable("drawTransformedObject", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("theta", ValueKind.Float),
                new StdlibArgument("scaleX", ValueKind.Float),
                new StdlibArgument("scaleY", ValueKind.Float),
                new StdlibArgument("object", ValueKind.Object),
                new StdlibArgument("rgba", ValueKind.Int32, BrsInvalid.Instance),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (
            _: Interpreter,
            x: Int32,
            y: Int32,
            theta: Float,
            scaleX: Float,
            scaleY: Float,
            object: BrsComponent,
            rgba: Int32 | BrsInvalid
        ) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            const ctx = this.component.getContext();
            const positionX = x.getValue();
            const positionY = y.getValue();
            const angleInRad = (-theta.getValue() * Math.PI) / 180;
            ctx.save();
            ctx.translate(positionX, positionY);
            ctx.rotate(angleInRad);
            const didDraw = this.component.drawImage(
                object,
                0,
                0,
                scaleX.getValue(),
                scaleY.getValue(),
                rgba instanceof Int32 ? rgba.getValue() : undefined
            );
            ctx.restore();
            return BrsBoolean.from(didDraw);
        },
    });

    /** Draw a line from (xStart, yStart) to (xEnd, yEnd) with RGBA color */
    readonly drawLine = new Callable("drawLine", {
        signature: {
            args: [
                new StdlibArgument("xStart", ValueKind.Int32),
                new StdlibArgument("yStart", ValueKind.Int32),
                new StdlibArgument("xEnd", ValueKind.Int32),
                new StdlibArgument("yEnd", ValueKind.Int32),
                new StdlibArgument("rgba", ValueKind.Int32),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, xStart: Int32, yStart: Int32, xEnd: Int32, yEnd: Int32, rgba: Int32) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            const [x0, y0, x1, y1] = [xStart.getValue(), yStart.getValue(), xEnd.getValue(), yEnd.getValue()];
            const rgbaValue = rgba.getValue();
            const rect = axisLineRect(x0, y0, x1, y1);
            if (rect) {
                this.fillPixels(...rect, rgbaValue);
            } else if (!this.component.getCanvasAlpha() && (rgbaValue & 0xff) !== 0xff) {
                // Exact device pixels: replacing a translucent color can't go through an anti-aliased stroke,
                // whose partly covered edges would mix the old pixels into the new alpha.
                this.replacePixelRuns(steppedLineRuns(x0, y0, x1, y1), rgbaValue);
            } else if (x0 !== x1 || y0 !== y1) {
                // Diagonal: stroked through pixel centers, so anti-aliased where the device steps it. Its
                // fully covered pixels get the color in either blending mode; only the edges blend.
                const { x: baseX, y: baseY } = this.component;
                const ctx = this.component.getContext();
                ctx.beginPath();
                ctx.moveTo(baseX + x0 + 0.5, baseY + y0 + 0.5);
                ctx.lineTo(baseX + x1 + 0.5, baseY + y1 + 0.5);
                ctx.strokeStyle = rgbaIntToHex(rgbaValue, true);
                ctx.stroke();
            }
            this.component.makeDirty();
            return BrsBoolean.True;
        },
    });

    /** Draws a point at (x,y) with the given size and RGBA color */
    readonly drawPoint = new Callable("drawPoint", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("size", ValueKind.Float),
                new StdlibArgument("rgba", ValueKind.Int32),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, x: Int32, y: Int32, size: Float, rgba: Int32) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            // Roku documents DrawPoint() as having a maximum point size of 100.
            const [cx, cy, cw, ch] = pointRect(x.getValue(), y.getValue(), Math.min(size.getValue(), 100));
            // A device cuts the point at the surface's left and top edges only: inside a region it still
            // paints past the right and bottom ones (test/simulator/probes/region-draw-probe).
            const px = Math.max(cx, 0);
            const py = Math.max(cy, 0);
            const w = cx + cw - px;
            const h = cy + ch - py;
            if (w > 0 && h > 0) {
                this.fillPixels(px, py, w, h, rgba.getValue());
            }
            this.component.makeDirty();
            return BrsBoolean.True;
        },
    });

    /** Fill the specified rectangle from left (x), top (y) to right (x + width), bottom (y + height) with the RGBA color */
    readonly drawRect = new Callable("drawRect", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("width", ValueKind.Int32),
                new StdlibArgument("height", ValueKind.Int32),
                new StdlibArgument("rgba", ValueKind.Int32),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, x: Int32, y: Int32, width: Int32, height: Int32, rgba: Int32) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            this.fillPixels(x.getValue(), y.getValue(), width.getValue(), height.getValue(), rgba.getValue());
            this.component.makeDirty();
            return BrsBoolean.True;
        },
    });

    /** Draws the text at position (x,y) using the specified RGBA color and roFont font object. */
    readonly drawText = new Callable("drawText", {
        signature: {
            args: [
                new StdlibArgument("text", ValueKind.String),
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("rgba", ValueKind.Int32),
                new StdlibArgument("font", ValueKind.Object),
            ],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter, text: BrsString, x: Int32, y: Int32, rgba: Int32, font: RoFont) => {
            if (!this.component.isDrawable()) {
                return BrsBoolean.False;
            }
            this.doDrawText(text.value, x.getValue(), y.getValue(), rgba.getValue(), 1, font);
            return BrsBoolean.True;
        },
    });

    /** Realize the bitmap by finishing all queued draw calls. */
    readonly finish = new Callable("finish", {
        signature: {
            args: [],
            returns: ValueKind.Void,
        },
        impl: (_: Interpreter) => {
            this.component.finishDraw();
            return BrsInvalid.Instance;
        },
    });

    /** Returns true if alpha blending is enabled */
    readonly getAlphaEnable = new Callable("getAlphaEnable", {
        signature: {
            args: [],
            returns: ValueKind.Boolean,
        },
        impl: (_: Interpreter) => {
            return BrsBoolean.from(this.component.getCanvasAlpha());
        },
    });

    /** If enable is true, do alpha blending when this bitmap is the destination */
    readonly setAlphaEnable = new Callable("setAlphaEnable", {
        signature: {
            args: [new StdlibArgument("alphaEnable", ValueKind.Boolean)],
            returns: ValueKind.Void,
        },
        impl: (_: Interpreter, alphaEnable: BrsBoolean) => {
            this.component.setCanvasAlpha(alphaEnable.toBoolean());
            return BrsInvalid.Instance;
        },
    });

    /** Return the width of the screen/bitmap/region. */
    readonly getWidth = new Callable("getWidth", {
        signature: {
            args: [],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter) => {
            return new Int32(this.component.width);
        },
    });

    /** Return the height of the screen/bitmap/region. */
    readonly getHeight = new Callable("getHeight", {
        signature: {
            args: [],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter) => {
            return new Int32(this.component.height);
        },
    });

    /** Returns an roByteArray representing the RGBA pixel values for the rectangle described by the parameters. */
    readonly getByteArray = new Callable("getByteArray", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("width", ValueKind.Int32),
                new StdlibArgument("height", ValueKind.Int32),
            ],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter, x: Int32, y: Int32, width: Int32, height: Int32) => {
            const imgData = this.getImageDataRect(x.getValue(), y.getValue(), width.getValue(), height.getValue());
            const byteArray = new Uint8Array(imgData.data.buffer);
            return new RoByteArray(byteArray);
        },
    });

    /** Returns an roByteArray object containing PNG image data for the specified area of the bitmap. */
    readonly getPng = new Callable("getPng", {
        signature: {
            args: [
                new StdlibArgument("x", ValueKind.Int32),
                new StdlibArgument("y", ValueKind.Int32),
                new StdlibArgument("width", ValueKind.Int32),
                new StdlibArgument("height", ValueKind.Int32),
            ],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter, x: Int32, y: Int32, width: Int32, height: Int32) => {
            const imgData = this.getImageDataRect(x.getValue(), y.getValue(), width.getValue(), height.getValue());
            return new RoByteArray(
                new Uint8Array(UPNG.encode([imgData.data.buffer as ArrayBuffer], imgData.width, imgData.height, 0))
            );
        },
    });

    /** Reads back the RGBA pixel data for a rectangle, offset by the component's origin. */
    private getImageDataRect(x: number, y: number, width: number, height: number): BrsImageData {
        const { x: baseX, y: baseY } = this.component;
        const ctx = this.component.getCanvas().getContext("2d") as BrsCanvasContext2D;
        return ctx.getImageData(baseX + x, baseY + y, width, height);
    }
}

export interface BrsDraw2D {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    scaleMode: number;

    clearCanvas(rgba: number): void;

    getContext(): BrsCanvasContext2D;

    getCanvas(): BrsCanvas;

    getRgbaCanvas(rgba: number): BrsCanvas;

    setCanvasAlpha(alphaEnable: boolean): void;

    getCanvasAlpha(): boolean;

    /** Whether Clear()/the draw functions may modify this surface (see `roTextureRequest.SetDrawable`). */
    isDrawable(): boolean;

    /**
     * `alpha` is the blit transparency when it must be carried SEPARATELY from `rgba` — an untinted draw
     * at a reduced opacity has no color to pack an alpha byte into.
     *
     * It is the FINAL blit alpha, not an extra factor: when given, it REPLACES the one `rgba`'s low byte
     * would imply rather than multiplying with it. Callers that have both must fold them together first
     * (that is what `resolveBlitStyle` does), or the color's transparency is silently dropped. Omit it to
     * derive the alpha from `rgba`.
     */
    drawImage(
        object: BrsComponent,
        x: number,
        y: number,
        scaleX?: number,
        scaleY?: number,
        rgba?: number,
        alpha?: number
    ): boolean;

    makeDirty(): void;

    finishDraw(): void;
}

// In Chrome, when this is enabled, it slows down non-alpha draws. However, when this is true, it behaves the same as Roku
// Also, in Firefox, draws slow down when this is false. So it's a trade-off
const USE_IMAGE_DATA_WHEN_ALPHA_DISABLED = true;

/**
 * The `globalAlpha` a blend color implies, as a 0..1 factor. `1` (fully opaque) when there is no color.
 *
 * The ONE place that answers "what transparency does this rgba mean", so nothing can disagree about it.
 * Two inputs made that a real bug rather than a tidiness concern: `0x00000000` is a legitimate color
 * whose entire packed value is falsy, so a truthiness guard here painted a fully transparent blend as
 * SOLID BLACK (`TintCache` applies the RGB tint at full strength regardless of alpha,
 * #935, so there is nothing to fall back on); and `NaN` used to mean "no tint" to `getCanvasFromDraw2d`
 * and "alpha 0" to the alpha path, which made a NaN blend color an invisible draw.
 */
function blitAlphaOf(rgba?: number): number {
    return hasTint(rgba) ? (rgba & 0xff) / 255 : 1;
}

/** Whether `rgba` is a blend color: `undefined` and `NaN` both mean "no color". */
function hasTint(rgba?: number): rgba is number {
    return rgba !== undefined && !Number.isNaN(rgba);
}

/** Writes `globalAlpha` when the blit is not fully opaque, and reports whether it wrote. */
function setContextGlobalAlpha(ctx: BrsCanvasContext2D, alpha: number): boolean {
    if (alpha < 1) {
        ctx.globalAlpha = Math.max(0, alpha);
        return true;
    }
    return false;
}

/**
 * Composes `translate(pivot) -> scale -> translate(-pivot)` onto the canvas's CURRENT transform.
 * Caller owns `ctx.save()`/`ctx.restore()` — shared by `IfDraw2D.composeRotatedScale` (which
 * composes onto its own already-open save, alongside rotation), `IfDraw2D.pushScale` (which opens
 * its own save for text drawing, since `doDrawRotatedText` never takes a scale param), and
 * `drawChunk` (mirroring a blit around its destination origin at scale -1 for a negative dw/dh).
 */
function composeScalePivot(ctx: BrsCanvasContext2D, pivotX: number, pivotY: number, scaleX: number, scaleY: number) {
    ctx.translate(pivotX, pivotY);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-pivotX, -pivotY);
}

/** Applies the object's `scaleMode` (1 = smooth) to the context's image smoothing settings. */
function applyScaleModeSmoothing(ctx: BrsCanvasContext2D, scaleMode: number) {
    const smoothing = scaleMode === 1;
    ctx.imageSmoothingEnabled = smoothing;
    if (smoothing && "imageSmoothingQuality" in ctx) {
        ctx.imageSmoothingQuality = "high";
    }
}

/** The smallest scale a draw with `scaleX`/`scaleY` lands at, through the context's transform (e.g. a rotation). */
function drawnScale(ctx: BrsCanvasContext2D, scaleX: number, scaleY: number): number {
    const m = ctx.getTransform();
    return Math.min(Math.hypot(m.a, m.b) * Math.abs(scaleX), Math.hypot(m.c, m.d) * Math.abs(scaleY));
}

function getCanvasFromDraw2d(object: BrsDraw2D, rgba?: number): BrsCanvas {
    let cvs: BrsCanvas;
    if (hasTint(rgba) && !(object instanceof RoScreen)) {
        cvs = object.getRgbaCanvas(rgba);
    } else {
        cvs = object.getCanvas();
    }
    return cvs;
}

/** An roAnimatedImage whose content loaded but did not decode: the device reports its draws as done. */
function loadedWithoutFrame(object: BrsComponent): boolean {
    return object instanceof RoAnimatedImage && object.loaded;
}

function isCanvasValid(cvs?: BrsCanvas): boolean {
    if (!cvs) {
        return false;
    }
    const sizeOk = !!(cvs.height && cvs.height >= 1 && cvs.width && cvs.width >= 1);
    return sizeOk;
}

export class DrawOffset {
    x: number = 0;
    y: number = 0;
}

export function getDrawOffset(object: BrsDraw2D | RoCompositor): DrawOffset {
    let x = 0,
        y = 0;
    if (object instanceof RoRegion) {
        x = object.getPosX();
        y = object.getPosY();
    }
    return { x, y };
}

function getPreTranslation(object: BrsDraw2D): DrawOffset {
    let x = 0,
        y = 0;
    if (object instanceof RoRegion || object instanceof RoAnimatedImage) {
        x = object.getTransX();
        y = object.getTransY();
    }
    return { x, y };
}

export class Dimensions {
    constructor(public width: number, public height: number) {}
}

export function getDimensions(object: BrsDraw2D | RoCompositor | BrsCanvas): Dimensions {
    if (object instanceof RoRegion || object instanceof RoBitmap) {
        return new Dimensions(object.width, object.height);
    } else if (object instanceof RoScreen) {
        return new Dimensions(object.getCanvas().width, object.getCanvas().height);
    } else if (object instanceof RoCompositor) {
        return new Dimensions(object.getContext().canvas.width, object.getContext().canvas.height);
    }
    return new Dimensions(object.width, object.height);
}

interface DrawChunk {
    sx: number;
    sy: number;
    sw: number;
    sh: number;
    dx: number;
    dy: number;
    dw: number;
    dh: number;
}

/**
 *  Sometimes (eg. with roCompositor) a drawn region might wrap.
 *  This means there could be multiple canvas draws that are needed for a single object drawn to screen
 *  This function figures that out, and returns the correct pieces of the original to draw, and where they should go
 */
function getDrawChunks(
    destOffset: DrawOffset,
    allowWrap: boolean,
    object: BrsDraw2D,
    x: number,
    y: number,
    scaleX: number = 1,
    scaleY: number = 1
): DrawChunk[] {
    const chunks: DrawChunk[] = [];
    const offset = getDrawOffset(object);
    const preTrans = getPreTranslation(object);
    const tx = preTrans.x * scaleX;
    const ty = preTrans.y * scaleY;
    const sx = offset.x;
    const sy = offset.y;
    const sw = object.width;
    const sh = object.height;

    const dx = x + tx + destOffset.x;
    const dy = y + ty + destOffset.y;

    const dw = sw * scaleX;
    const dh = sh * scaleY;

    if (dw === 0 || dh === 0) {
        return [];
    }

    chunks.push({ sx, sy, sw, sh, dx, dy, dw, dh });

    if (
        !allowWrap ||
        object instanceof RoBitmap ||
        object instanceof RoScreen ||
        (object instanceof RoRegion && !object.getWrapValue())
    ) {
        // No wraps, so just one image chunk to draw
        return chunks;
    } else if (!(object instanceof RoRegion)) {
        return chunks;
    }

    const sourceDimensions = getDimensions(object.getSourceBitmap());
    const actualDrawWidth = Math.min(sourceDimensions.width - offset.x, sw);
    const actualDrawHeight = Math.min(sourceDimensions.height - offset.y, sh);

    const missingHorizontal = sw - actualDrawWidth;
    const missingVertical = sh - actualDrawHeight;

    if (missingHorizontal <= 0 && missingVertical <= 0) {
        // region fits over destination - no need to wrap
        return chunks;
    }

    const rightDx = actualDrawWidth + dx;
    const bottomDy = actualDrawHeight + dy;

    if (missingHorizontal > 0) {
        // missing right chunk
        chunks.push({
            sx: 0,
            sy: offset.y,
            sw: missingHorizontal,
            sh: actualDrawHeight,
            dx: rightDx,
            dy,
            dw: missingHorizontal,
            dh: actualDrawHeight,
        });
    }
    if (missingVertical > 0) {
        // missing bottom chunk
        chunks.push({
            sx: offset.x,
            sy: 0,
            sw: actualDrawWidth,
            sh: missingVertical,
            dx: dx,
            dy: bottomDy,
            dw: actualDrawWidth,
            dh: missingVertical,
        });
    }
    if (missingHorizontal > 0 && missingVertical > 0) {
        // missing bottom/right chunk
        chunks.push({
            sx: 0,
            sy: 0,
            sw: missingHorizontal,
            sh: missingVertical,
            dx: rightDx,
            dy: bottomDy,
            dw: missingHorizontal,
            dh: missingVertical,
        });
    }
    return chunks;
}

export function drawObjectToComponent(
    component: BrsDraw2D | RoCompositor,
    object: BrsComponent,
    x: number,
    y: number,
    scaleX: number = 1,
    scaleY: number = 1,
    rgba?: number,
    alpha?: number,
    scaleMode?: number
): boolean {
    const ctx = component.getContext();
    if (
        !(
            object instanceof RoBitmap ||
            object instanceof RoRegion ||
            object instanceof RoScreen ||
            object instanceof RoAnimatedImage
        )
    ) {
        return false;
    }
    // Resolved and checked BEFORE the tint: a fully transparent blit contributes nothing, and
    // `getCanvasFromDraw2d` would otherwise build a whole tinted canvas — a fresh surface plus a
    // full-surface multiply — to draw with it. Measured at 0.71ms for a cold 300x300 tint, ~4x a real
    // blit, thrown away. Validity is still reported off the untinted source, which a tint never changes the
    // size of, so the return value is what it would have been. It must also leave the destination ALONE: on a
    // non-alpha target the draw loop replaces the rect rather than compositing over it, so drawing a 0-alpha
    // blit would erase what was there (an `roScreen` defaults to alphaEnable false — a transparent hole in an
    // opaque screen). Only reachable since alpha 0 started being honored; before that it drew opaque.
    const blitAlpha = alpha ?? blitAlphaOf(rgba);
    if (blitAlpha === 0) {
        return isCanvasValid(object.getCanvas()) || loadedWithoutFrame(object);
    }
    const smoothing = scaleMode ?? object.scaleMode;
    // A region is tinted with just the area around it, so its chunks are shifted from the bitmap to that area.
    let areaTint: TintCache | undefined;
    let image: BrsCanvas | undefined;
    if (hasTint(rgba) && object instanceof RoRegion) {
        const smoothScale = smoothing === 1 ? () => drawnScale(ctx, scaleX, scaleY) : undefined;
        areaTint = object.getAreaTint(rgba, smoothScale);
        image = areaTint?.get(rgba);
    }
    image ??= getCanvasFromDraw2d(object, rgba);
    if (!isCanvasValid(image)) {
        return loadedWithoutFrame(object);
    }
    const alphaEnable = component.getCanvasAlpha();
    // `globalAlpha` is PERSISTENT canvas state, and this function is reached from every
    // `RoBitmap`/`RoScreen`/`RoRegion`/`RoCompositor` drawImage — so the reset lives here, at the shared
    // choke point, rather than in each caller. A leak would be inherited by every later draw on the
    // canvas, and since a blend color of 0x00000000 legitimately sets the alpha to 0, it would blank the
    // canvas permanently rather than merely tint it. Reset only when the alpha was actually written
    // (the opaque draw, which is the overwhelmingly common one, then costs nothing) and in a `finally`,
    // so a throw mid-blit cannot strand it. Targeted rather than `ctx.save()`/`restore()`: that pair
    // copies the whole drawing state on every single blit, and shares its stack with `pushClip`.
    const alphaSet = setContextGlobalAlpha(ctx, blitAlpha);
    try {
        applyScaleModeSmoothing(ctx, smoothing);

        const destOffset = getDrawOffset(component);

        // Only Compositor and Region uses wraps
        const allowWrap = component instanceof RoCompositor || object instanceof RoRegion;

        const chunks = getDrawChunks(destOffset, allowWrap, object, x, y, scaleX, scaleY);
        const areaX = areaTint?.x ?? 0;
        const areaY = areaTint?.y ?? 0;
        for (const chunk of chunks) {
            chunk.sx -= areaX;
            chunk.sy -= areaY;
            if (!alphaEnable) {
                // Use the chunk's own (already-signed) dw/dh, not sw/sh * scaleX/scaleY: a wrap
                // sub-chunk's sw/sh (eg. missingHorizontal) aren't the same value its dw/dh are
                // derived from, so re-multiplying by the outer scale would clear the wrong rect.
                ctx.clearRect(chunk.dx, chunk.dy, chunk.dw, chunk.dh);
            }
            drawChunk(ctx, image, chunk);
        }
        return true;
    } finally {
        if (alphaSet) {
            ctx.globalAlpha = 1;
        }
    }
}

export function drawBitmapOnBitmap(source: RoBitmap, destiny: RoBitmap, scaleMode?: number) {
    const canvas = source.getCanvas();
    const ctx = destiny.getContext();
    ctx.save();
    applyScaleModeSmoothing(ctx, scaleMode ?? destiny.scaleMode);
    const chunk = {
        sx: 0,
        sy: 0,
        sw: source.width,
        sh: source.height,
        dx: 0,
        dy: 0,
        dw: destiny.width,
        dh: destiny.height,
    };
    drawChunk(ctx, canvas, chunk);
    ctx.restore();
}

export function drawImageToContext(
    ctx: BrsCanvasContext2D,
    image: BrsCanvas,
    alphaEnable: boolean,
    x: number,
    y: number
): boolean {
    if (!isCanvasValid(image)) {
        return false;
    }
    if (!USE_IMAGE_DATA_WHEN_ALPHA_DISABLED) {
        if (!alphaEnable) {
            ctx.clearRect(x, y, image.width, image.height);
        }
        drawImageAtPos(image, ctx, x, y);
    } else if (alphaEnable) {
        drawImageAtPos(image, ctx, x, y);
    } else {
        const ctc = image.getContext("2d") as BrsCanvasContext2D;
        let imageData = ctc.getImageData(0, 0, image.width, image.height);
        let pixels = imageData.data;
        for (let i = 3, n = image.width * image.height * 4; i < n; i += 4) {
            pixels[i] = 255;
        }
        putImageAtPos(imageData, ctx, x, y);
    }
    return true;
}

export function drawRotatedObject(
    component: BrsDraw2D,
    object: BrsComponent,
    x: number,
    y: number,
    angle: number,
    rgba?: number
): boolean {
    const ctx = component.getContext();
    const angleInRad = (-angle * Math.PI) / 180;
    ctx.save();
    ctx.translate(x, y);
    if (angleInRad !== 0) {
        ctx.rotate(angleInRad);
    }
    const didDraw = component.drawImage(object, 0, 0, 1, 1, rgba);
    ctx.restore();
    return didDraw;
}

export function createNewCanvas(width: number, height: number) {
    /// #if BROWSER
    return new OffscreenCanvas(width, height);
    /// #else
    return createCanvas(width, height);
    /// #endif
}

export function releaseCanvas(canvas: BrsCanvas) {
    canvas.width = 0;
    canvas.height = 0;
}

export function drawImageAtPos(image: BrsCanvas, ctx: BrsCanvasContext2D, x: number, y: number) {
    if (image.width === 0 || image.height === 0) {
        return;
    }
    /// #if BROWSER
    if (ctx instanceof OffscreenCanvasRenderingContext2D && image instanceof OffscreenCanvas) {
        ctx.drawImage(image, x, y);
    }
    /// #else
    if (ctx instanceof CanvasRenderingContext2D && image instanceof Canvas) {
        ctx.drawImage(image, x, y);
    }
    /// #endif
}

export function putImageAtPos(imageData: BrsImageData, ctx: BrsCanvasContext2D, x: number, y: number) {
    /// #if BROWSER
    if (ctx instanceof OffscreenCanvasRenderingContext2D && imageData instanceof ImageData) {
        ctx.putImageData(imageData, x, y);
    }
    /// #else
    if (ctx instanceof CanvasRenderingContext2D) {
        ctx.putImageData(imageData, x, y);
    }
    /// #endif
}

/**
 * The `[x, y, width, height]` a device's DrawLine paints for a horizontal or vertical line, or undefined
 * for a diagonal or zero-length one. Measured on a Roku Ultra (test/simulator/probes/drawline-probe): a
 * horizontal line covers both end points, a vertical one runs from the smaller y up to, not including,
 * the larger one, whichever way it's drawn. A zero-length line paints nothing.
 */
export function axisLineRect(
    x0: number,
    y0: number,
    x1: number,
    y1: number
): [number, number, number, number] | undefined {
    if (y0 === y1 && x0 !== x1) {
        return [Math.min(x0, x1), y0, Math.abs(x1 - x0) + 1, 1];
    } else if (x0 === x1 && y0 !== y1) {
        return [x0, Math.min(y0, y1), 1, Math.abs(y1 - y0)];
    }
    return undefined;
}

/**
 * The pixels a device's DrawLine paints for a diagonal, as `[x, y, width, height]` runs. Measured on a Roku
 * Ultra (test/simulator/probes/drawline-probe): an x-major line covers every column from end to end, at
 * the line's y rounded to the nearest pixel; a y-major or 45° line covers the rows from the smaller y up
 * to, not including, the larger one, at the line's x through each row's center, rounded half down.
 */
export function steppedLineRuns(x0: number, y0: number, x1: number, y1: number): [number, number, number, number][] {
    const runs: [number, number, number, number][] = [];
    const [dx, dy] = [x1 - x0, y1 - y0];
    if (Math.abs(dx) > Math.abs(dy)) {
        const [xa, ya] = dx > 0 ? [x0, y0] : [x1, y1];
        for (let x = xa; x <= xa + Math.abs(dx); x++) {
            const y = Math.round(ya + ((x - xa) * dy) / dx);
            const last = runs.at(-1);
            if (last?.[1] === y) {
                last[2]++;
            } else {
                runs.push([x, y, 1, 1]);
            }
        }
    } else if (dy !== 0) {
        const [xa, ya] = dy > 0 ? [x0, y0] : [x1, y1];
        for (let y = ya; y < ya + Math.abs(dy); y++) {
            const x = Math.ceil(xa + ((y + 0.5 - ya) * dx) / dy - 0.5);
            const last = runs.at(-1);
            if (last?.[0] === x) {
                last[3]++;
            } else {
                runs.push([x, y, 1, 1]);
            }
        }
    }
    return runs;
}

/**
 * The `[x, y, width, height]` of whole pixels a device's DrawPoint paints: a square centered on (x, y),
 * covering each pixel whose center falls in [x + 0.5 - size / 2, x + 0.5 + size / 2). Measured on a Roku
 * Ultra (test/simulator/probes/drawpoint-probe): exact for whole sizes, and for every height. A fractional
 * size's width can come out a pixel off (1.5 and 2.5 are 2 wide on the device, 3.5 is 4).
 */
export function pointRect(x: number, y: number, size: number): [number, number, number, number] {
    const left = Math.ceil(x - size / 2);
    const top = Math.ceil(y - size / 2);
    return [left, top, Math.ceil(x + size / 2) - left, Math.ceil(y + size / 2) - top];
}

export function rgbaIntToHex(rgba: number, alpha: boolean = true): string {
    if (!alpha) {
        rgba = rgbaToOpaque(rgba);
    }
    return "#" + numberToHex(rgba, "0");
}

export function rgbaToTransparent(rgba: number): number {
    return rgba - (rgba & 0xff);
}

export function rgbaToOpaque(rgba: number): number {
    return rgba - (rgba & 0xff) + 0xff;
}

export function RectRect(rect1: Rect, rect2: Rect): boolean {
    return (
        rect1.x < rect2.x + rect2.width &&
        rect1.x + rect1.width > rect2.x &&
        rect1.y < rect2.y + rect2.height &&
        rect1.y + rect1.height > rect2.y
    );
}

// return true if the rectangle and circle are colliding
// from: https://stackoverflow.com/questions/21089959/detecting-collision-of-rectangle-with-circle
export function RectCircle(rect: Rect, circle: Circle): boolean {
    const distX = Math.abs(circle.x - rect.x - rect.width / 2);
    const distY = Math.abs(circle.y - rect.y - rect.height / 2);

    if (distX > rect.width / 2 + circle.r) {
        return false;
    }
    if (distY > rect.height / 2 + circle.r) {
        return false;
    }

    if (distX <= rect.width / 2) {
        return true;
    }
    if (distY <= rect.height / 2) {
        return true;
    }

    const dx = distX - rect.width / 2;
    const dy = distY - rect.height / 2;
    return dx * dx + dy * dy <= circle.r * circle.r;
}

// ported from: https://github.com/Romans-I-XVI/monoEngine/blob/master/MonoEngine/CollisionChecking.cs
export function CircleCircle(circle1: Circle, circle2: Circle): boolean {
    const distanceX = circle1.x - circle2.x;
    const distanceY = circle1.y - circle2.y;
    const dist = Math.sqrt(distanceX * distanceX + distanceY * distanceY);
    return dist <= circle1.r + circle2.r;
}

/**
 * Blits a scaled sub-region of a source canvas onto a destination context, handling the
 * OffscreenCanvas (browser) vs node `Canvas` type guards in one place so callers in other
 * bundles don't have to duplicate them.
 */
export function drawCanvasRegion(
    ctx: BrsCanvasContext2D,
    image: BrsCanvas,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
) {
    drawChunk(ctx, image, { sx, sy, sw, sh, dx, dy, dw, dh });
}

function drawChunk(ctx: BrsCanvasContext2D, image: BrsCanvas, chunk: DrawChunk) {
    if (image.width === 0 || image.height === 0) {
        return;
    }
    const { sx, sy, sw, sh, dx, dy, dw, dh } = chunk;
    // A negative scaleX/scaleY (eg. DrawScaledObject mirroring per the Roku docs) needs a manual
    // flip: mirror around the (dx, dy) pivot via the shared scale-pivot bracket, then draw with
    // the equivalent positive width/height (dx/dy stay as-is - only the pivot mirroring flips it).
    const flipX = dw < 0;
    const flipY = dh < 0;
    const w = flipX ? -dw : dw;
    const h = flipY ? -dh : dh;
    if (flipX || flipY) {
        ctx.save();
    }
    try {
        if (flipX || flipY) {
            composeScalePivot(ctx, dx, dy, flipX ? -1 : 1, flipY ? -1 : 1);
        }
        /// #if BROWSER
        if (ctx instanceof OffscreenCanvasRenderingContext2D && image instanceof OffscreenCanvas) {
            ctx.drawImage(image, sx, sy, sw, sh, dx, dy, w, h);
        }
        /// #else
        if (ctx instanceof CanvasRenderingContext2D && image instanceof Canvas) {
            ctx.drawImage(image, sx, sy, sw, sh, dx, dy, w, h);
        }
        /// #endif
    } finally {
        if (flipX || flipY) {
            ctx.restore();
        }
    }
}

/**
 * Draws one nine-patch corner/edge/center piece, rounding destination coords/dims to integers to
 * potentially avoid sub-pixel gaps/overlaps between adjoining pieces, and skipping the draw if the
 * source or rounded destination has no area.
 */
function drawNinePatchPart(ctx: BrsCanvasContext2D, image: BrsCanvas, chunk: DrawChunk) {
    const dw = Math.round(chunk.dw);
    const dh = Math.round(chunk.dh);
    if (chunk.sw > 0 && chunk.sh > 0 && dw > 0 && dh > 0) {
        chunk.dx = Math.round(chunk.dx);
        chunk.dy = Math.round(chunk.dy);
        chunk.dw = dw;
        chunk.dh = dh;
        drawChunk(ctx, image, chunk);
    }
}

/** The two independent things a blend color and a node opacity resolve to for one blit. */
type BlitStyle = {
    /** The color to MULTIPLY the source by, or `undefined` for no tint at all. */
    rgba?: number;
    /** The `globalAlpha` to blit at, 0..1. `1` means "leave globalAlpha alone". */
    alpha: number;
};

/**
 * Resolves a blend color and an opacity into the tint and the blit alpha.
 *
 * These are deliberately NOT folded back into one packed integer. Doing that forced a base color to
 * exist whenever an opacity was given, and the old `rgba ?? 0xffffffff` FABRICATED opaque white —
 * re-injecting the very "no blend color" value the caller had just resolved away. Every partially
 * transparent image drawn at opacity < 1 therefore took the tint path: measured RGB drift of
 * [+29,+77,+103] on a 50%-alpha pixel at opacity 0.5, i.e. every fade of an image with soft or
 * antialiased edges faded toward WHITE rather than merely fading. It also paid for a
 * `getRgbaCanvas` canvas allocation and a full-surface pass on every frame of every fade.
 *
 * A negative `opacity` means "not given", matching the pre-existing behavior that
 * `.claude/docs/scenegraph-invariants.md` records as an unmeasured divergence and leaves alone.
 */
function resolveBlitStyle(rgba?: number, opacity?: number): BlitStyle {
    const factor = opacity === undefined || opacity < 0 || opacity >= 1 ? 1 : opacity;
    return { rgba: hasTint(rgba) ? rgba : undefined, alpha: Math.max(0, blitAlphaOf(rgba) * factor) };
}

/** One character's ink, drawn once in a color: `canvas` holds it with its pen origin at (`x`, `y`). */
interface GlyphImage {
    canvas: BrsCanvas;
    x: number;
    y: number;
}

/**
 * Caps on the glyph images `drawLaidOutText` keeps, shared by all fonts: entries, and pixels
 * (4 bytes each), about 16 MB at most.
 */
const GlyphImageLimit = 4096;
const GlyphImagePixelLimit = 1 << 22;

/** Glyph images keyed by font, fill style and character; null for a character without ink (a space). */
const glyphImages = new Map<string, GlyphImage | null>();
let glyphImagePixels = 0;

/**
 * The image of `cluster` drawn with `ctx`'s font and fill style, made on first use. `style` is the
 * key of that font and fill style, read once per text.
 */
function glyphImageOf(ctx: BrsCanvasContext2D, style: string, cluster: string): GlyphImage | null {
    const key = style + cluster;
    let glyph = glyphImages.get(key);
    if (glyph !== undefined) {
        return glyph;
    }
    glyph = null;
    const ink = ctx.measureText(cluster);
    const left = Math.ceil(ink.actualBoundingBoxLeft) + 1;
    const top = Math.ceil(ink.actualBoundingBoxAscent) + 1;
    const width = left + Math.ceil(ink.actualBoundingBoxRight) + 1;
    const height = top + Math.ceil(ink.actualBoundingBoxDescent) + 1;
    if (ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight > 0 && width > 0 && height > 0) {
        const canvas = createNewCanvas(width, height);
        const gctx = canvas.getContext("2d") as BrsCanvasContext2D;
        gctx.font = ctx.font;
        gctx.fillStyle = ctx.fillStyle;
        gctx.textBaseline = "alphabetic";
        gctx.fillText(cluster, left, top);
        glyph = { canvas, x: left, y: top };
    }
    const pixels = glyph ? width * height : 0;
    if (glyphImages.size >= GlyphImageLimit || glyphImagePixels + pixels > GlyphImagePixelLimit) {
        for (const image of glyphImages.values()) {
            if (image) {
                releaseCanvas(image.canvas);
            }
        }
        glyphImages.clear();
        glyphImagePixels = 0;
    }
    glyphImages.set(key, glyph);
    glyphImagePixels += pixels;
    return glyph;
}

/**
 * Draws `text` with its baseline at `y` and its characters at the whole-pixel pen positions of
 * `RoFont.layoutGlyphs`, so it covers exactly the width it is measured with, as on a device. Text
 * without a glyph layout is drawn by the canvas as a whole.
 *
 * Drawing each character with `fillText` would make text about 3x slower to draw, so on an
 * unscaled, unrotated context each character is drawn once into a small image, kept per font,
 * color and character, and copied to its whole-pixel position (which is pixel-identical to
 * `fillText` there). The text's origin is rounded to whole pixels for that. On a scaled or rotated
 * context, where those images would be resampled, the text is drawn whole, fitted to its laid-out
 * width.
 */
function drawLaidOutText(ctx: BrsCanvasContext2D, font: RoFont, text: string, x: number, y: number) {
    const m = ctx.getTransform();
    if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1) {
        const left = Math.round(m.e + x) - m.e;
        const baseline = Math.round(m.f + y) - m.f;
        const style = `${ctx.font}\u0000${ctx.fillStyle}\u0000`;
        const width = font.layoutGlyphs(text, ctx, (cluster, pen) => {
            const glyph = glyphImageOf(ctx, style, cluster);
            if (glyph) {
                drawImageAtPos(glyph.canvas, ctx, left + pen - glyph.x, baseline - glyph.y);
            }
        });
        if (width !== null) {
            return;
        }
    } else {
        const width = font.layoutGlyphs(text, ctx);
        if (width !== null) {
            ctx.fillText(text, x, y, Math.max(width, 1));
            return;
        }
    }
    ctx.fillText(text, x, y);
}
