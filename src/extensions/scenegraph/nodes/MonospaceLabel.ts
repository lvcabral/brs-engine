import { AAMember, BrsType, IfDraw2D, MeasuredText, Rect, RoFont } from "brs-engine";
import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import { Label } from "./Label";
import { Font } from "./Font";
import { rotateTranslation } from "../SGUtil";

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();
const Ellipsis = utf8Encoder.encode("...");
const BoundaryEllipsis = utf8Encoder.encode(" ...");
const Space = 0x20;

/**
 * MonospaceLabel draws a single line of text with every character spaced at a fixed
 * distance, transforming a proportional font into a monospaced one. Each glyph is drawn
 * centered within its fixed-width character cell (see `firstCharTrueLeftAlign` for the
 * first-character exception). Available since Roku OS 14.0.
 *
 * A device lays the text out per UTF-8 byte: every byte takes a cell, only ASCII bytes draw a
 * glyph, and the ellipsis cut counts bytes. It always ellipsizes with "...", ignoring the
 * inherited `ellipsisText`. With `ellipsizeOnBoundary` it matches break characters byte by byte
 * (test/simulator/probes/monospace-grapheme-probe).
 */
export class MonospaceLabel extends Label {
    readonly defaultFields: FieldModel[] = [
        { name: "characterWidth", type: "float", value: "0" },
        { name: "firstCharTrueLeftAlign", type: "boolean", value: "false" },
    ];

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.MonospaceLabel) {
        super([], name);
        this.setExtendsType(SGNodeType.MonospaceLabel, SGNodeType.Label);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        super.setValue(index, value, alwaysNotify, kind);
        const fieldName = index.toLowerCase();
        if (fieldName === "characterwidth" || fieldName === "firstchartrueleftalign") {
            // Cell layout changed: drop the cached measurement and re-measure.
            this.measured = undefined;
            this.getMeasured();
        }
    }

    protected renderLabel(
        rect: Rect,
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D,
        scale?: number[]
    ): MeasuredText {
        const drawFont = Font.drawFontOf(this.getValue("font"));
        const fullText = (this.getValueJS("text") as string) ?? "";
        if (!(drawFont instanceof RoFont)) {
            return { text: fullText, width: 0, height: 0, ellipsized: false };
        }

        const color = this.getValueJS("color") as number;
        const horizAlign = (this.getValueJS("horizAlign") as string) || "left";
        const vertAlign = (this.getValueJS("vertAlign") as string) || "top";
        const characterWidth = (this.getValueJS("characterWidth") as number) ?? 0;
        const firstCharTrueLeftAlign = (this.getValueJS("firstCharTrueLeftAlign") as boolean) ?? false;
        const ellipsizeOnBoundary = (this.getValueJS("ellipsizeOnBoundary") as boolean) ?? false;
        const wordBreakChars = (this.getValueJS("wordBreakChars") as string) || "";

        // MonospaceLabel renders a single line only.
        const newlineIndex = fullText.indexOf("\n");
        let text = newlineIndex === -1 ? fullText : fullText.substring(0, newlineIndex);

        // If characterWidth is zero, use the natural width of the font's 'M' character.
        const cellWidth = characterWidth > 0 ? characterWidth : drawFont.measureTextWidth("M").width;

        let cells = utf8Encoder.encode(text);
        let ellipsized = false;
        if (rect.width > 0 && cellWidth > 0 && cells.length * cellWidth > rect.width) {
            const maxCells = Math.floor(rect.width / cellWidth);
            const tail = ellipsizeOnBoundary ? BoundaryEllipsis : Ellipsis;
            const head = cells.subarray(0, Math.max(0, maxCells - tail.length));
            const kept = ellipsizeOnBoundary ? keptToBoundary(head, wordBreakChars) : withoutPartialSequence(head);
            cells = new Uint8Array(kept.length + tail.length);
            cells.set(kept);
            cells.set(tail, kept.length);
            text = utf8Decoder.decode(cells);
            ellipsized = true;
        }

        const lineHeight = drawFont.measureTextHeight();
        const totalWidth = cells.length * cellWidth;

        // Align the whole run within the label box (same rules as Group.drawText).
        let startX = 0;
        if (rect.width > totalWidth) {
            if (horizAlign === "center") {
                startX = (rect.width - totalWidth) / 2;
            } else if (horizAlign === "right") {
                startX = rect.width - totalWidth;
            }
        }
        let startY = 0;
        if (rect.height > lineHeight) {
            if (vertAlign === "center") {
                startY = (rect.height - lineHeight) / 2;
            } else if (vertAlign === "bottom") {
                startY = rect.height - lineHeight;
            }
        }

        if (draw2D) {
            scale ??= this.getValueJS("scale") as number[];
            this.withScale(draw2D, rect.x, rect.y, scale, () => {
                for (const [i, cell] of cells.entries()) {
                    if (cell >= 0x80) {
                        continue; // a byte of a non-ASCII character draws nothing
                    }
                    const char = String.fromCodePoint(cell);
                    const centerOffset =
                        i === 0 && firstCharTrueLeftAlign ? 0 : (cellWidth - drawFont.measureTextWidth(char).width) / 2;
                    const local = [startX + i * cellWidth + centerOffset, startY];
                    const screen = rotation === 0 ? local : rotateTranslation(local, rotation);
                    draw2D.doDrawRotatedText(
                        char,
                        rect.x + screen[0],
                        rect.y + screen[1],
                        color,
                        opacity,
                        drawFont,
                        rotation
                    );
                }
            });
        }

        this.setEllipsized(ellipsized);
        return { text, width: totalWidth, height: lineHeight, ellipsized };
    }
}

/**
 * Keeps `cells` up to the last break byte (space, hyphen or any byte of `wordBreakChars`, even
 * one inside another character), dropping a space but keeping any other break. Keeps nothing
 * when there is no break.
 */
function keptToBoundary(cells: Uint8Array, wordBreakChars: string): Uint8Array {
    const breakBytes = utf8Encoder.encode(" -" + wordBreakChars);
    const last = cells.findLastIndex((cell) => breakBytes.includes(cell));
    if (last === -1) {
        return cells.subarray(0, 0);
    }
    return cells.subarray(0, cells[last] === Space ? last : last + 1);
}

/** Drops a UTF-8 sequence cut short at the end of `cells`: its bytes take no cells. */
function withoutPartialSequence(cells: Uint8Array): Uint8Array {
    let start = cells.length - 1;
    while (start >= 0 && (cells[start] & 0xc0) === 0x80) {
        start--;
    }
    if (start < 0 || cells[start] < 0xc0) {
        return cells;
    }
    let length = 2;
    if (cells[start] >= 0xf0) {
        length = 4;
    } else if (cells[start] >= 0xe0) {
        length = 3;
    }
    return cells.length - start < length ? cells.subarray(0, start) : cells;
}
