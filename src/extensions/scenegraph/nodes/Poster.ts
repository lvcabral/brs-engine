import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import {
    AAMember,
    Interpreter,
    BrsString,
    BrsType,
    Float,
    RoBitmap,
    getTextureManager,
    IfDraw2D,
    Rect,
    BrsDevice,
} from "brs-engine";
import { DeferredFieldWrites, Field } from "./Field";
import { Group } from "./Group";
import { sgRoot } from "../SGRoot";
import { brsValueOf, jsValueOf } from "../factory/Serializer";
import { normalizeBlendColor, optionNormalizer } from "../SGUtil";
import { applyNodeEffect } from "./Effect";

export class Poster extends Group {
    /**
     * A device stores `loadDisplayMode` lowercase with every whitespace character removed
     * (`" Scale To Fit"` reads `"scaletofit"`), and anything that is then not an option as `""`,
     * which draws like `noscale`. DEVICE-MEASURED, `poster-displaymode-probe`.
     */
    private static readonly normalizeDisplayMode = optionNormalizer(
        ["noscale", "scaletofit", "scaletofill", "scaletozoom", "limitsize"],
        true
    );

    readonly defaultFields: FieldModel[] = [
        { name: "uri", type: "uri" },
        { name: "width", type: "float", value: "0.0" },
        { name: "height", type: "float", value: "0.0" },
        { name: "loadSync", type: "boolean", value: "false" },
        { name: "loadWidth", type: "float", value: "0.0" },
        { name: "loadHeight", type: "float", value: "0.0" },
        { name: "loadDisplayMode", type: "string", value: "noscale", normalize: Poster.normalizeDisplayMode },
        { name: "loadStatus", type: "string", value: "none" },
        { name: "bitmapWidth", type: "float", value: "0.0" },
        { name: "bitmapHeight", type: "float", value: "0.0" },
        { name: "bitmapMargins", type: "assocarray" },
        { name: "blendColor", type: "color", value: "0xFFFFFFFF" },
        { name: "loadingBitmapUri", type: "uri" },
        { name: "loadingBitmapOpacity", type: "float", value: "1.0" },
        { name: "failedBitmapUri", type: "uri" },
        { name: "failedBitmapOpacity", type: "float", value: "1.0" },
        { name: "audioGuideText", type: "string" },
        { name: "effect", type: "node" },
    ];
    protected uri: string = "";
    protected bitmap?: RoBitmap;
    noScaling: boolean = false;
    private loadGeneration: number = 0;
    /** Commits `loadStatus`, queuing it instead when construction is in progress and no observer
     *  exists yet (e.g. `uri` set as an XML attribute, loaded before the owning component's
     *  `init()` can `observeField`) — see `DeferredFieldWrites`. An observer registered before the
     *  write (e.g. the "preload and swap" pattern) still dispatches synchronously. Mirrors
     *  `AnimatedImage.setState`. The `"loading"` write (`setValue`'s `uri` branch) is never
     *  deferred this way — it happens in the same instant as the `uri` write itself. */
    private readonly loadStatusWrites = new DeferredFieldWrites(
        () => this.resolveField("loadstatus"),
        (value) => super.setValue("loadStatus", new BrsString(value))
    );

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.Poster) {
        super([], name);
        this.setExtendsType(SGNodeType.Poster, SGNodeType.Group);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        if (fieldName === "uri") {
            const uri = jsValueOf(value);
            // Any new uri loads, an empty one too: it fails and shows `failedBitmapUri`, as on a device
            // (field-coercion-probe). A write the field rejects leaves everything as it is.
            if (typeof uri === "string" && this.uri !== uri && this.canAcceptValue(fieldName, value)) {
                super.setValue("loadStatus", new BrsString("loading"));
                // Every load resets the bitmap fields and notifies it, so the size after the load is a change too,
                // even when the new image is as big as the previous one (field-append-probe).
                const margins = brsValueOf({ left: 0, right: 0, top: 0, bottom: 0 });
                super.setValue("bitmapWidth", new Float(0));
                super.setValue("bitmapHeight", new Float(0));
                super.setValue("bitmapMargins", margins);
                this.uri = uri;
                // Commit the uri field BEFORE the (synchronous) load and the loadStatus
                // notification below, so that when the resulting loadStatus="ready"/"failed"
                // change is observed, .uri already holds the new value — matching Roku, where the
                // uri field is set before the asynchronous image load completes. Apps commonly
                // preload an image on an off-screen Poster and, in its loadStatus observer, copy
                // .uri onto a visible Poster and then clear the preloader's uri; if the uri were
                // committed only afterwards (the trailing super.setValue), that clear would be
                // clobbered by the deferred write and the real image would revert to a placeholder.
                // Returning here avoids that trailing re-commit.
                super.setValue(index, value, alwaysNotify, kind);
                const generation = ++this.loadGeneration;
                if (/^https?:\/\//i.test(uri)) {
                    // Defer remote image loads to the message loop so observers don't fire synchronously.
                    this.bitmap = this.loadBitmap(this.getValueJS("loadingBitmapUri") as string);
                    Field.runOnMessageLoop(() => {
                        if (this.loadGeneration !== generation) {
                            return;
                        }
                        this.finishLoad(uri, margins);
                    });
                    return;
                }
                this.finishLoad(uri, margins);
                return;
            }
        }
        super.setValue(index, value, alwaysNotify, kind);
    }

    private finishLoad(uri: string, margins: BrsType) {
        const loadStatus = this.loadUri(uri);
        if (loadStatus !== "ready") {
            // The placeholder's size is not reported: the bitmap fields stay 0 after a failed load.
            this.bitmap = this.loadBitmap(this.getValueJS("failedBitmapUri") as string);
            super.setValue("bitmapMargins", margins);
        }
        this.loadStatusWrites.set(loadStatus);
    }

    /**
     * Resolves the size `rect` draws `bitmap` at for display `mode`, before the effect clip is pushed from
     * it. `size` is the Poster's own width and height (0 when unset).
     */
    private resolveDrawSize(bitmap: RoBitmap, mode: string, rect: Rect, size: { width: number; height: number }) {
        if (mode === "limitsize") {
            // Resolved BEFORE `applyNodeEffect` runs, not inside its draw callback: the effect's
            // rounded clip is pushed from `rect` up front, so the clamped size has to be known
            // by then too — discovering it only while drawing left the clip sized to the
            // pre-clamp rect while the gradient/border (read after) used the clamped one.
            // The clamp limits the texture, not the Poster: a set width/height is still filled
            // (DEVICE-MEASURED, JellyRock's 300x300 limitSize profile images); only a 0 extent
            // draws at the clamped texture size.
            const loadWidth = this.getValueJS("loadWidth") as number;
            const loadHeight = this.getValueJS("loadHeight") as number;
            if (loadWidth > 0 && loadHeight > 0) {
                const clamped = this.clampLoadSize(bitmap.width, bitmap.height, loadWidth, loadHeight);
                if (size.width <= 0) {
                    rect.width = clamped.width;
                }
                if (size.height <= 0) {
                    rect.height = clamped.height;
                }
            }
        }
        if (!bitmap.ninePatch && mode !== "scaletofit" && mode !== "scaletozoom") {
            // `drawImage` draws a 0 extent at the bitmap's own size. Resolved here so the bounding
            // rects get that size too, in local units (`drawImage` writes back the scaled one).
            if (rect.width === 0) {
                rect.width = bitmap.width;
            }
            if (rect.height === 0) {
                rect.height = bitmap.height;
            }
        }
    }

    protected renderNodeContent(
        interpreter: Interpreter,
        origin: number[],
        angle: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        if (!this.isVisible()) {
            this.updateRenderTracking(true);
            return;
        }
        const scale = this.getValueJS("scale") as number[];
        const drawTrans = this.getDrawTranslation(origin, angle, scale);
        const size = this.getDimensions();
        const loadStatus = this.getValueJS("loadStatus") as string;
        const rect = { x: drawTrans[0], y: drawTrans[1], width: size.width, height: size.height };
        if (loadStatus === "ready" && !this.noScaling && (rect.width <= 0 || rect.height <= 0)) {
            this.scaleToResolution(rect);
        }
        const rotation = angle + this.getRotation();
        const center = this.getScaleRotateCenter();
        opacity = opacity * this.getOpacity();
        if (this.bitmap instanceof RoBitmap && this.bitmap.isValid()) {
            const bitmap = this.bitmap;
            // The aspect-preserving display modes do not apply to a 9-patch: its marker border is
            // what declares which regions stretch (fixed corners are blitted 1:1), so the target
            // rect is authoritative and the source aspect ratio is meaningless. Letterboxing it to
            // the source ratio collapses a wide pill drawn from a square asset to a square the
            // height of the rect — the app-assigned width is simply lost — and cropping it
            // (scaleToZoom) slices through the markers. Same rationale as loadUri skipping
            // loadWidth/loadHeight for 9-patches: the bitmap must reach drawNinePatch intact.
            const mode = bitmap.ninePatch ? "noscale" : (this.getValueJS("loadDisplayMode") as string);
            this.resolveDrawSize(bitmap, mode, rect, size);
            applyNodeEffect(
                this,
                this.getPivotDrawRect(rect, angle, scale, center),
                draw2D,
                opacity,
                (rect, rotation, scale) => {
                    // Normalize HERE, not only inside `drawImage`: the `scaletozoom` branch below goes
                    // straight to `doDrawCroppedBitmap`, so an un-normalized default (stored as -1)
                    // reached the draw and tinted the poster — washing out every partially transparent
                    // pixel.
                    let rgba = normalizeBlendColor(this.getValueJS("blendColor"));
                    let alpha = opacity;
                    if (loadStatus === "failed") {
                        // The placeholder draw is deliberately untinted; `0xffffffff` said that in the
                        // spelling that leaked through the unscrubbed path above.
                        rgba = undefined;
                        alpha = opacity * this.getValueJS("loadingBitmapOpacity");
                    }
                    bitmap.scaleMode = 1;
                    if (mode === "scaletofit") {
                        this.drawImage(bitmap, this.scaleToFit(rect), rotation, alpha, draw2D, rgba, scale);
                    } else if (mode === "scaletozoom") {
                        draw2D?.doDrawCroppedBitmap(bitmap, this.scaleToZoom(rect), rect, rgba, alpha);
                    } else {
                        // "limitsize" (already clamped above) and "noscale"/default both draw at `rect` as-is.
                        this.drawImage(bitmap, rect, rotation, alpha, draw2D, rgba, scale);
                    }
                },
                rotation,
                center,
                // Drawn at the scale `applyNodeEffect` hands back: the node's own outside an Effect,
                // [1,1] inside one, whose clip frame already carries it (as for a Rectangle), so the
                // image, its rounded clip and its border share one pivot.
                scale as [number, number]
            );
        }
        this.updateBoundingRects(rect, origin, rotation, scale);
        this.renderChildren(interpreter, drawTrans, rotation, opacity, draw2D, scale);
        this.nodeRenderingDone(origin, angle, opacity, draw2D);
    }

    private scaleToResolution(rect: Rect) {
        const bitmapHeight = this.bitmap?.height ?? 0;
        const bitmapWidth = this.bitmap?.width ?? 0;
        // Roku scales the Poster bitmap based on the current display mode
        if (this.resolution === BrsDevice.getDisplayMode()) {
            rect.height = rect.height <= 0 ? bitmapHeight : rect.height;
            rect.width = rect.width <= 0 ? bitmapWidth : rect.width;
        } else if (this.resolution === "FHD") {
            rect.height = rect.height <= 0 ? bitmapHeight * 1.5 : rect.height;
            rect.width = rect.width <= 0 ? bitmapWidth * 1.5 : rect.width;
        } else {
            rect.height = rect.height <= 0 ? bitmapHeight / 1.5 : rect.height;
            rect.width = rect.width <= 0 ? bitmapWidth / 1.5 : rect.width;
        }
    }

    private loadUri(uri: string): string {
        let loadStatus = "failed";
        this.bitmap = this.loadBitmap(uri);
        if (this.bitmap?.isValid()) {
            const margins = { left: 0, right: 0, top: 0, bottom: 0 };
            const sizes = this.bitmap.ninePatch ? this.bitmap.getPatchSizes() : undefined;
            if (sizes) {
                margins.left = sizes.margins.left;
                margins.right = sizes.margins.right;
                margins.top = sizes.margins.top;
                margins.bottom = sizes.margins.bottom;
            } else {
                const loadWidth = this.getValueJS("loadWidth") as number;
                const loadHeight = this.getValueJS("loadHeight") as number;
                if (loadWidth > 0 && loadHeight > 0) {
                    if (this.getValueJS("loadDisplayMode") === "limitsize") {
                        const size = this.clampLoadSize(this.bitmap.width, this.bitmap.height, loadWidth, loadHeight);
                        this.bitmap = getTextureManager().resizeTexture(this.bitmap, size.width, size.height);
                    } else {
                        this.bitmap = getTextureManager().resizeTexture(this.bitmap, loadWidth, loadHeight);
                    }
                }
            }
            const subSearch = sgRoot.autoSub.search.toLowerCase();
            this.noScaling = subSearch !== "" && uri.toLowerCase().includes(subSearch);
            if (this.noScaling) {
                super.setValue("bitmapWidth", new Float(this.bitmap.width));
                super.setValue("bitmapHeight", new Float(this.bitmap.height));
            } else {
                const rect = { x: 0, y: 0, width: 0, height: 0 };
                this.scaleToResolution(rect);
                super.setValue("bitmapWidth", new Float(rect.width));
                super.setValue("bitmapHeight", new Float(rect.height));
            }
            super.setValue("bitmapMargins", brsValueOf(margins));
            loadStatus = "ready";
        }
        return loadStatus;
    }

    private clampLoadSize(width: number, height: number, maxWidth: number, maxHeight: number) {
        if (width <= maxWidth && height <= maxHeight) {
            return { width, height };
        }
        const scale = Math.min(maxWidth / width, maxHeight / height);
        return { width: width * scale, height: height * scale };
    }

    private scaleToFit(rect: Rect): Rect {
        const aspectRatio = this.bitmap!.width / this.bitmap!.height;
        const targetAspectRatio = rect.width / rect.height;

        const drawRect: Rect = { ...rect };
        if (aspectRatio < targetAspectRatio) {
            // pillarbox
            drawRect.width = rect.height * aspectRatio;
            drawRect.x += (rect.width - drawRect.width) / 2;
        } else {
            // letterbox
            drawRect.height = rect.width / aspectRatio;
            drawRect.y += (rect.height - drawRect.height) / 2;
        }
        return drawRect;
    }

    private scaleToZoom(rect: Rect): Rect {
        // Calculate scaling factors to fill the target area while preserving aspect ratio
        const scaleX: number = rect.width / this.bitmap!.width;
        const scaleY: number = rect.height / this.bitmap!.height;
        const scale: number = Math.max(scaleX, scaleY); // Choose the larger scale factor to fill

        // Calculate the source rectangle for cropping
        const sourceWidth: number = rect.width / scale;
        const sourceHeight: number = rect.height / scale;
        const sourceX: number = (this.bitmap!.width - sourceWidth) / 2;
        const sourceY: number = (this.bitmap!.height - sourceHeight) / 2;

        return { x: sourceX, y: sourceY, width: sourceWidth, height: sourceHeight };
    }
}
