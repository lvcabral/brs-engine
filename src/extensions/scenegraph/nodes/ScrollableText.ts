import {
    AAMember,
    Interpreter,
    BrsBoolean,
    isBrsString,
    BrsType,
    Float,
    IfDraw2D,
    RoBitmap,
    RoFont,
    Rect,
    isInvalid,
} from "brs-engine";
import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import { Group } from "./Group";
import { Font } from "./Font";

// Width reserved for the scrollbar (right side of the node)
const SCROLLBAR_WIDTH_HD = 36;
const SCROLLBAR_WIDTH_FHD = 54;

export class ScrollableText extends Group {
    readonly defaultFields: FieldModel[] = [
        { name: "text", type: "string", value: "" },
        { name: "color", type: "color", value: "0xddddddff" },
        { name: "font", type: "font" },
        { name: "width", type: "float", value: "0" },
        { name: "height", type: "float", value: "0" },
        { name: "lineSpacing", type: "float", value: "8" },
        { name: "horizAlign", type: "string", value: "left" },
        { name: "vertAlign", type: "string", value: "top" },
        { name: "scrollbarTrackBitmapUri", type: "uri", value: "" },
        { name: "scrollbarThumbBitmapUri", type: "uri", value: "" },
        { name: "scrollbarTrackBlendColor", type: "color", value: "0xFFFFFFFF" },
        { name: "scrollbarThumbBlendColor", type: "color", value: "0xFFFFFFFF" },
        { name: "scrollbarThumbFocusedBlendColor", type: "color", value: "0xFFFFFFFF" },
    ];

    private readonly scrollbarWidth: number;

    // Cached bitmaps for scrollbar assets
    private readonly trackBitmap: RoBitmap | undefined;
    private readonly thumbOnBitmap: RoBitmap | undefined;
    private readonly thumbOffBitmap: RoBitmap | undefined;
    private customTrackBitmap: RoBitmap | undefined;
    private customThumbBitmap: RoBitmap | undefined;

    // Scroll state
    private scrollTopLine: number = 0;
    private lineHeight: number = 0;
    private totalLines: number = 0;
    private visibleLines: number = 0;
    private needsScroll: boolean = false;

    // Line-break cache — invalidated when text/font/width/lineSpacing change
    private linesDirty: boolean = true;
    private cachedNarrowLines: { text: string; width: number; height: number; ellipsized: boolean }[] = [];
    private cachedWideLines: { text: string; width: number; height: number; ellipsized: boolean }[] = [];

    // Focus tracking
    private focused: boolean = false;

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.ScrollableText) {
        super([], name);
        this.setExtendsType(SGNodeType.ScrollableText, SGNodeType.Group);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);

        this.scrollbarWidth = this.resolution === "FHD" ? SCROLLBAR_WIDTH_FHD : SCROLLBAR_WIDTH_HD;

        if (this.resolution === "FHD") {
            this.setValueSilent("lineSpacing", new Float(8));
        } else {
            this.setValueSilent("lineSpacing", new Float(6));
        }

        // Make this node focusable
        this.setValueSilent("focusable", BrsBoolean.True);

        // Pre-load default scrollbar assets
        this.trackBitmap = this.loadBitmap(`common:/images/${this.resolution}/scrollBarTrack.9.png`);
        this.thumbOnBitmap = this.loadBitmap(`common:/images/${this.resolution}/scrollBarHandle_on.9.png`);
        this.thumbOffBitmap = this.loadBitmap(`common:/images/${this.resolution}/scrollBarHandle_off.9.png`);
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind, sync?: boolean) {
        const fieldName = index.toLowerCase();

        if (fieldName === "focusedchild") {
            // Track focus state: focusedChild is set to `this` when focused, BrsInvalid when unfocused
            this.focused = !isInvalid(value) && value !== null && value !== undefined;
        } else if (fieldName === "scrollbartrackbitmapuri") {
            const uri = isBrsString(value) ? value.getValue() : "";
            this.customTrackBitmap = uri ? this.loadBitmap(uri) : undefined;
        } else if (fieldName === "scrollbarthumbbitmapuri") {
            const uri = isBrsString(value) ? value.getValue() : "";
            this.customThumbBitmap = uri ? this.loadBitmap(uri) : undefined;
        }
        super.setValue(index, value, alwaysNotify, kind, sync);
        // Invalidate cached line layout when any relevant field changes
        const textFields = ["text", "font", "width", "linespacing"];
        if (textFields.includes(fieldName)) {
            this.scrollTopLine = 0;
            this.linesDirty = true;
        }
    }

    handleKey(key: string, press: boolean): boolean {
        if (!press || !this.needsScroll) {
            return false;
        }
        let handled = false;
        const maxScroll = this.totalLines - this.visibleLines;
        // Page size: last line of current page becomes first line of next page
        const pageSize = Math.max(1, this.visibleLines - 1);
        if (key === "up") {
            if (this.scrollTopLine > 0) {
                this.scrollTopLine--;
                this.isDirty = true;
                handled = true;
            }
        } else if (key === "down") {
            if (this.scrollTopLine < maxScroll) {
                this.scrollTopLine++;
                this.isDirty = true;
                handled = true;
            }
        } else if (key === "rewind") {
            if (this.scrollTopLine > 0) {
                this.scrollTopLine = Math.max(0, this.scrollTopLine - pageSize);
                this.isDirty = true;
                handled = true;
            }
        } else if (key === "fastforward") {
            if (this.scrollTopLine < maxScroll) {
                this.scrollTopLine = Math.min(maxScroll, this.scrollTopLine + pageSize);
                this.isDirty = true;
                handled = true;
            }
        }
        return handled;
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
        const rotation = angle + this.getRotation();
        opacity = opacity * this.getOpacity();

        const size = this.getDimensions();
        const rect: Rect = { x: drawTrans[0], y: drawTrans[1], width: size.width, height: size.height };

        if (draw2D && size.width > 0 && size.height > 0) {
            this.renderContent(draw2D, rect, rotation, opacity, scale);
        }

        this.updateBoundingRects(rect, origin, rotation, scale);
        this.renderChildren(interpreter, drawTrans, rotation, opacity, draw2D, scale);
        this.nodeRenderingDone(origin, angle, opacity, draw2D);
    }

    private renderContent(draw2D: IfDraw2D, rect: Rect, rotation: number, opacity: number, scale: number[]) {
        const drawFont = Font.drawFontOf(this.getValue("font"));
        if (!(drawFont instanceof RoFont)) {
            return;
        }

        const text = (this.getValueJS("text") as string) ?? "";
        const color = (this.getValueJS("color") as number) ?? 0xddddddff;
        const lineSpacing = (this.getValueJS("lineSpacing") as number) ?? 8;
        const horizAlign = (this.getValueJS("horizAlign") as string) ?? "left";
        const vertAlign = (this.getValueJS("vertAlign") as string) ?? "top";
        const nodeWidth = rect.width;
        const nodeHeight = rect.height;

        // Calculate layout dimensions
        if (this.linesDirty) {
            this.lineHeight = drawFont.measureTextHeight();
            const narrowWidth = nodeWidth - this.scrollbarWidth;
            this.cachedNarrowLines = this.computeLines(text, drawFont, narrowWidth);
            this.cachedWideLines = this.computeLines(text, drawFont, nodeWidth);
            this.linesDirty = false;
        }
        const effectiveLine = this.lineHeight + lineSpacing;

        // Determine max visible lines and whether we need a scrollbar
        const maxVisible = effectiveLine > 0 ? Math.floor((nodeHeight + lineSpacing) / effectiveLine) : 0;

        const showScrollbar = this.cachedNarrowLines.length > maxVisible;
        const textWidth = showScrollbar ? nodeWidth - this.scrollbarWidth : nodeWidth;
        const finalLines = showScrollbar ? this.cachedNarrowLines : this.cachedWideLines;

        this.totalLines = finalLines.length;
        this.visibleLines = Math.min(maxVisible, this.totalLines);
        this.needsScroll = showScrollbar;

        // Clamp scroll position
        const maxScroll = Math.max(0, this.totalLines - this.visibleLines);
        if (this.scrollTopLine > maxScroll) {
            this.scrollTopLine = maxScroll;
        }

        // Calculate vertical start position based on vertAlign
        let startY = rect.y;
        const renderedHeight = this.visibleLines * this.lineHeight + Math.max(0, this.visibleLines - 1) * lineSpacing;
        if (vertAlign === "center") {
            startY += (nodeHeight - renderedHeight) / 2;
        } else if (vertAlign === "bottom") {
            startY += nodeHeight - renderedHeight;
        }

        // Draw visible lines with clipping to prevent overflow
        const clipWidth = showScrollbar ? nodeWidth - this.scrollbarWidth : nodeWidth;
        const clipRect: Rect = { x: rect.x, y: rect.y, width: clipWidth, height: nodeHeight };
        this.withScale(draw2D, rect.x, rect.y, scale, () => {
            draw2D.pushClip(clipRect);
            try {
                const endLine = Math.min(this.scrollTopLine + this.visibleLines, this.totalLines);
                let y = startY;
                for (let i = this.scrollTopLine; i < endLine; i++) {
                    const line = finalLines[i];
                    let x = rect.x;
                    if (horizAlign === "center" && textWidth > line.width) {
                        x += (textWidth - line.width) / 2;
                    } else if (horizAlign === "right" && textWidth > line.width) {
                        x += textWidth - line.width;
                    }
                    draw2D.doDrawRotatedText(line.text, x, y, color, opacity, drawFont, rotation);
                    y += this.lineHeight + lineSpacing;
                }
            } finally {
                draw2D.popClip();
            }
        });

        // Draw scrollbar if needed. Not wrapped in the scale bracket above: drawImage (used for the
        // track/thumb bitmaps below) already applies this node's own scale to the bitmap dimensions
        // directly (Group.drawImage) — nesting it inside another canvas-transform bracket would
        // double-apply the scale.
        if (showScrollbar) {
            this.renderScrollbar(draw2D, rect, nodeWidth, nodeHeight, rotation, opacity, maxScroll, scale);
        }
    }

    private computeLines(text: string, drawFont: RoFont, width: number) {
        // Newlines and spaces at the end of the text add no lines to scroll to.
        text = text?.trimEnd();
        if (!text || width <= 0) {
            return [];
        }
        // Split on newlines first (paragraph breaks), then wrap each paragraph
        const paragraphs = text.split("\n");
        const allLines: { text: string; width: number; height: number; ellipsized: boolean }[] = [];
        for (const paragraph of paragraphs) {
            if (paragraph === "") {
                // Empty paragraph = blank line
                allLines.push({ text: "", width: 0, height: this.lineHeight, ellipsized: false });
                continue;
            }
            const paraLines = this.breakTextIntoLines(paragraph, drawFont, width);
            for (const line of paraLines) {
                allLines.push(line);
            }
        }
        return allLines;
    }

    private renderScrollbar(
        draw2D: IfDraw2D,
        rect: Rect,
        nodeWidth: number,
        nodeHeight: number,
        rotation: number,
        opacity: number,
        maxScroll: number,
        scale: number[]
    ) {
        const sbX = rect.x + nodeWidth - this.scrollbarWidth;
        const sbY = rect.y;

        // Draw track (tinted with its palette blend color, e.g. DialogFootprintColor in dialogs)
        const trackBlend = this.getValueJS("scrollbarTrackBlendColor") as number;
        const trackBmp = this.customTrackBitmap ?? this.trackBitmap;
        if (trackBmp?.isValid()) {
            const trackRect: Rect = { x: sbX, y: sbY, width: this.scrollbarWidth, height: nodeHeight };
            this.drawImage(trackBmp, trackRect, rotation, opacity, draw2D, trackBlend);
        } else {
            // Fallback: draw a semi-transparent rectangle as track. Passed scale directly (not the
            // canvas-transform withScale bracket) since doDrawRotatedRect already applies scale to a
            // single rect draw the same way Rectangle.renderNodeContent does.
            draw2D.doDrawRotatedRect(
                { x: sbX, y: sbY, width: this.scrollbarWidth, height: nodeHeight },
                0x333333aa,
                rotation,
                undefined,
                opacity,
                scale[0],
                scale[1]
            );
        }

        // Draw thumb
        const thumbBmp = this.customThumbBitmap ?? (this.focused ? this.thumbOnBitmap : this.thumbOffBitmap);
        if (thumbBmp?.isValid()) {
            // Minimum height preserves the image's natural aspect ratio at the scrollbar width
            const naturalHeight =
                thumbBmp.width > 0
                    ? Math.round(thumbBmp.height * (this.scrollbarWidth / thumbBmp.width))
                    : this.scrollbarWidth;
            const thumbHeight = Math.max(naturalHeight, Math.round(nodeHeight * (this.visibleLines / this.totalLines)));
            const thumbTrackRange = nodeHeight - thumbHeight;
            const thumbY = maxScroll > 0 ? sbY + Math.round((this.scrollTopLine / maxScroll) * thumbTrackRange) : sbY;
            const thumbRect: Rect = { x: sbX, y: thumbY, width: this.scrollbarWidth, height: thumbHeight };
            // Focused thumb uses its focus blend color (DialogFocusColor), unfocused uses the track
            // blend color (DialogFootprintColor) in dialogs.
            const thumbBlend = this.getValueJS(
                this.focused ? "scrollbarThumbFocusedBlendColor" : "scrollbarThumbBlendColor"
            ) as number;
            this.drawImage(thumbBmp, thumbRect, rotation, opacity, draw2D, thumbBlend);
        }
    }
}
