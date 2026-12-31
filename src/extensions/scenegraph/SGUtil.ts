import { Rect } from "brs-engine";
import Long from "long";
import { easeOutCubic, easeOutQuint } from "./SGTransition";

/**
 * Checks if all properties of a Rect are finite numbers.
 * @param rect Rectangle to validate
 * @returns True if all rect properties are finite, false otherwise
 */
function isFiniteRect(rect: Rect) {
    return (
        Number.isFinite(rect.x) &&
        Number.isFinite(rect.y) &&
        Number.isFinite(rect.width) &&
        Number.isFinite(rect.height)
    );
}

/**
 * Determines if one rectangle is completely contained within another rectangle.
 * Both rectangles must have finite properties to be considered valid.
 * @param outer The rectangle that is expected to contain the other rectangle
 * @param inner The rectangle that is expected to be contained within the other rectangle
 * @returns "full" if inner is fully contained within outer, "partial" if inner is partially contained, or "none" if inner is not contained at all
 */
export function rectContainsRect(outer: Rect, inner: Rect) {
    if (!isFiniteRect(outer) || !isFiniteRect(inner)) {
        return "none";
    }
    if (
        inner.x >= outer.x &&
        inner.y >= outer.y &&
        inner.x + inner.width <= outer.x + outer.width &&
        inner.y + inner.height <= outer.y + outer.height
    ) {
        return "full";
    } else if (
        inner.x < outer.x + outer.width &&
        inner.x + inner.width > outer.x &&
        inner.y < outer.y + outer.height &&
        inner.y + inner.height > outer.y
    ) {
        return "partial";
    } else {
        return "none";
    }
}

/**
 * Calculates the bounding box of a rotated rectangle.
 * Rotates the rectangle around a specified center point.
 * @param rect Rectangle to rotate
 * @param rotation Rotation angle in radians
 * @param center Optional rotation center point [x, y] (defaults to top-left corner)
 * @returns New Rect representing the bounding box of the rotated rectangle
 */
export function rotateRect(rect: Rect, rotation: number, center?: number[]): Rect {
    // Default to top-left corner if centerX and centerY are not provided
    const rotationCenterX = center === undefined ? 0 : center[0];
    const rotationCenterY = center === undefined ? 0 : center[1];

    // Calculate the bounding box of the rotated rectangle
    const cos = Math.cos(-rotation);
    const sin = Math.sin(-rotation);

    // Original corners of the rectangle
    const corners = [
        { x: -rotationCenterX, y: -rotationCenterY },
        { x: rect.width - rotationCenterX, y: -rotationCenterY },
        { x: rect.width - rotationCenterX, y: rect.height - rotationCenterY },
        { x: -rotationCenterX, y: rect.height - rotationCenterY },
    ];

    // Rotated corners
    const rotatedCorners = corners.map((corner) => ({
        x: corner.x * cos - corner.y * sin,
        y: corner.x * sin + corner.y * cos,
    }));

    // Find the bounding box
    const minX = Math.min(...rotatedCorners.map((corner) => corner.x));
    const maxX = Math.max(...rotatedCorners.map((corner) => corner.x));
    const minY = Math.min(...rotatedCorners.map((corner) => corner.y));
    const maxY = Math.max(...rotatedCorners.map((corner) => corner.y));

    return {
        x: rect.x + minX + rotationCenterX,
        y: rect.y + minY + rotationCenterY,
        width: maxX - minX,
        height: maxY - minY,
    };
}

/**
 * Axis-aligned map from the coordinates a node draws in to scene (screen) coordinates:
 * `scene = s * v + b` per axis. Ancestor `scale` is applied once, as a canvas transform around each
 * scaled Group's children, so nodes keep drawing in their parent's local units and only their
 * scene-space bounding rects need this map.
 */
export interface SceneMap {
    sx: number;
    sy: number;
    bx: number;
    by: number;
}

export const IDENTITY_SCENE_MAP: SceneMap = Object.freeze({ sx: 1, sy: 1, bx: 0, by: 0 });

/** The default `scale` field value, for code that needs one without reading a field. Never mutated. */
export const UNIT_SCALE: number[] = [1, 1];

/**
 * The map back from scene coordinates to the ones `map` maps from, or undefined when `map`
 * collapses an axis (scale 0: nothing to map back).
 */
export function invertSceneMap(map: SceneMap): SceneMap | undefined {
    if (map === IDENTITY_SCENE_MAP) {
        return map;
    }
    if (map.sx === 0 || map.sy === 0) {
        return undefined;
    }
    return { sx: 1 / map.sx, sy: 1 / map.sy, bx: -map.bx / map.sx, by: -map.by / map.sy };
}

/** Composes `map` with an inner scale of `[sx, sy]` around the pivot `(px, py)`. */
export function composeSceneScale(map: SceneMap, px: number, py: number, sx: number, sy: number): SceneMap {
    return {
        sx: map.sx * sx,
        sy: map.sy * sy,
        bx: map.sx * px * (1 - sx) + map.bx,
        by: map.sy * py * (1 - sy) + map.by,
    };
}

export function sameSceneMap(a: SceneMap, b: SceneMap) {
    return a === b || (a.sx === b.sx && a.sy === b.sy && a.bx === b.bx && a.by === b.by);
}

/** Maps a rect through `map`, keeping a non-negative width/height under a negative scale. */
export function mapRectToScene(map: SceneMap, rect: Rect): Rect {
    if (map === IDENTITY_SCENE_MAP) {
        return rect;
    }
    return normalizedRect(
        rect.x * map.sx + map.bx,
        rect.y * map.sy + map.by,
        rect.width * map.sx,
        rect.height * map.sy
    );
}

/**
 * Bounding box of a node-local rect placed in the space its node draws in: `anchor + scale * v`,
 * rotated by `rotation` around `anchor + scale * center`. `center` is the node's unscaled
 * `scaleRotateCenter`; `anchor` is its pivot-compensated translation (parent space) or draw
 * translation.
 */
export function transformLocalRect(
    rect: Rect,
    anchor: number[],
    scale: number[],
    rotation: number,
    center: number[]
): Rect {
    const box = normalizedRect(
        anchor[0] + rect.x * scale[0],
        anchor[1] + rect.y * scale[1],
        rect.width * scale[0],
        rect.height * scale[1]
    );
    if (rotation === 0) {
        return box;
    }
    const pivot = [anchor[0] + center[0] * scale[0] - box.x, anchor[1] + center[1] * scale[1] - box.y];
    return rotateRect(box, rotation, pivot);
}

/**
 * The anchor that puts a node's pivot where an inherited rotation `angle` turns it. A node at draw
 * translation `drawTrans` (its unrotated local origin, `origin + R(angle) * translation`) has its
 * pivot at `drawTrans + R(angle)(scale * center)`. Draws that rotate around
 * `anchor + scale * center` must therefore start at `drawTrans + R(angle)(scale * center) -
 * scale * center`.
 */
export function pivotAnchor(drawTrans: number[], angle: number, scale: number[], center: number[]): number[] {
    if (angle === 0 || (center[0] === 0 && center[1] === 0)) {
        return drawTrans;
    }
    const scaledCenter = [center[0] * scale[0], center[1] * scale[1]];
    const turned = rotateTranslation(scaledCenter, angle);
    return [drawTrans[0] + turned[0] - scaledCenter[0], drawTrans[1] + turned[1] - scaledCenter[1]];
}

/**
 * A rect from a corner and a signed extent: a negative width/height (a mirroring scale) moves x/y
 * to the new left/top edge and is made non-negative, so `unionRect`'s far-edge math keeps working.
 */
export function normalizedRect(x: number, y: number, width: number, height: number): Rect {
    return {
        x: width < 0 ? x + width : x,
        y: height < 0 ? y + height : y,
        width: Math.abs(width),
        height: Math.abs(height),
    };
}

/**
 * Rotates a translation vector by a given angle.
 * @param translation Translation vector [x, y]
 * @param rotation Rotation angle in radians
 * @returns Rotated translation vector [x, y]
 */
export function rotateTranslation(translation: number[], rotation: number) {
    const cos = Math.cos(-rotation);
    const sin = Math.sin(-rotation);
    return [translation[0] * cos - translation[1] * sin, translation[0] * sin + translation[1] * cos];
}

/** The offset of content aligned in a box that is `space` larger than it, which is negative when it doesn't fit. */
export function alignOffset(align: string, space: number): number {
    if (align === "center") {
        return space / 2;
    }
    return align === "right" || align === "bottom" ? space : 0;
}

/** `origin + R(angle) * translation`: where `translation` lands under `origin`. */
export function drawTranslationOf(translation: number[], origin: number[], angle: number): number[] {
    const turned = angle === 0 ? translation : rotateTranslation(translation, angle);
    return [origin[0] + turned[0], origin[1] + turned[1]];
}

/**
 * Merges two bounding rectangles into a single bounding box.
 * Returns a copy of valid rect if the other is invalid.
 * @param rectChild Child rectangle to merge
 * @param rectParent Parent rectangle to merge
 * @returns New Rect representing the union of both rectangles
 */
export function unionRect(rectChild: Rect, rectParent: Rect) {
    if (!isFiniteRect(rectChild)) {
        return { ...rectParent };
    }
    if (!isFiniteRect(rectParent)) {
        return { ...rectChild };
    }
    const x = Math.min(rectChild.x, rectParent.x);
    const y = Math.min(rectChild.y, rectParent.y);
    const width = Math.max(rectChild.x + rectChild.width, rectParent.x + rectParent.width) - x;
    const height = Math.max(rectChild.y + rectChild.height, rectParent.y + rectParent.height) - y;
    return { x, y, width, height };
}

/**
 * Applies a node's scale factor to a measured extent (width or height), normalizing a mirrored
 * (negative) scale to a non-negative magnitude — callers that assume a non-negative extent
 * (`unionRect`'s `x + width` far-edge math, a `width > 0` gate) need this rather than the raw,
 * possibly-negative product.
 * @param extent The unscaled width or height.
 * @param scale The matching scale component (`scale[0]` for width, `scale[1]` for height).
 * @returns The scaled, non-negative extent.
 */
export function scaledExtent(extent: number, scale: number): number {
    return Math.abs(extent * scale);
}

/**
 * Converts a string representation of a number to a numeric value.
 * @param strNumber String representation of the number
 * @returns Numeric value of the string
 */
export function convertNumber(strNumber: string): number {
    let value = Number.NaN;
    strNumber = strNumber.trim();
    if (strNumber.length) {
        // Check if is Hexadecimal (prefix #, 0x or &h)
        if (strNumber.startsWith("#")) {
            value = Number.parseInt(strNumber.slice(1), 16);
        } else if (strNumber.toLowerCase().startsWith("0x") || strNumber.toLowerCase().startsWith("&h")) {
            value = Number.parseInt(strNumber.slice(2), 16);
        } else if (strNumber.includes(".")) {
            value = Number.parseFloat(strNumber);
        } else {
            value = Number.parseInt(strNumber);
        }
    }
    return value;
}

/** Hex prefix and digits a device reads at the start of a string written to a numeric field. */
const leadingHex = /^(?:0x|&h|#)([\da-f]+)/i;
/** Decimal number a device reads at the start of a string written to a numeric field. */
const leadingDecimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i;

/** First character of any string `parseFieldString` reads: spares the usual uri the parsing. */
const readableStart = /^[\d.+\-#&tf]/i;

/**
 * Reads a string an app writes to a numeric or boolean field, as a device does: the number at the start of
 * the string (`"12abc"` is 12, `"1e2"` is 100), in hex after `0x`, `&h` or `#`, or `true`/`false` in any case,
 * also at the start (`"trueabc"` is true).
 * DEVICE-MEASURED, `field-coercion-probe`.
 * @param text String the app wrote.
 * @returns The number or boolean read, or undefined when the string doesn't start with one (`""`, `" 1"`,
 *   `"abc"`), which a device rejects as a type mismatch.
 */
export function parseFieldString(text: string): number | boolean | undefined {
    if (!readableStart.test(text)) {
        return undefined;
    }
    const lower = text.slice(0, 5).toLowerCase();
    if (lower.startsWith("true")) {
        return true;
    } else if (lower === "false") {
        return false;
    }
    const hex = leadingHex.exec(text);
    if (hex) {
        return Number.parseInt(hex[1], 16);
    }
    const decimal = leadingDecimal.exec(text);
    return decimal ? Number.parseFloat(decimal[0]) : undefined;
}

/**
 * The whole number a string written to an integer or longinteger field starts with, spelled for
 * `Int32.fromString` and `Int64.fromString`: they wrap a hex number, and the latter keeps all 64 bits.
 * @param text String the app wrote.
 * @returns Undefined when the string doesn't start with a whole number (`parseFieldString` reads it then).
 */
export function parseFieldLong(text: string): string | undefined {
    const hex = leadingHex.exec(text);
    if (hex) {
        return `&h${hex[1]}`;
    }
    const decimal = leadingDecimal.exec(text);
    return decimal && /^[+-]?\d+$/.test(decimal[0]) ? decimal[0].replace(/^\+/, "") : undefined;
}

/**
 * Converts a string representation of a number to a Long value.
 * @param strNumber String representation of the number
 * @returns Long value or undefined if conversion fails
 */
export function convertLong(strNumber: string): Long | undefined {
    let valueLong: Long | undefined;
    strNumber = strNumber.trim();
    if (strNumber.length) {
        if (strNumber.startsWith("#")) {
            valueLong = Long.fromString(strNumber.slice(1), false, 16);
        } else if (strNumber.toLowerCase().startsWith("0x") || strNumber.toLowerCase().startsWith("&h")) {
            valueLong = Long.fromString(strNumber.slice(2), false, 16);
        } else {
            valueLong = Long.fromString(strNumber, false, 10);
            if (valueLong.isZero() && !strNumber.startsWith("0")) {
                valueLong = undefined;
            }
        }
    }
    return valueLong;
}

/**
 * Converts a hex color string to a number.
 * Handles various formats: #RRGGBB, 0xRRGGBB, &hRRGGBB.
 * Automatically adds FF alpha channel if not provided.
 * @param strColor Hex color string to convert
 * @returns Color as 32-bit integer (RRGGBBAA) or -1 if invalid
 */
export function convertHexColor(strColor: string): number {
    let color = -1;
    strColor = strColor.trim();
    if (strColor.length) {
        strColor = strColor.startsWith("#") ? strColor.slice(1) : strColor;
        strColor = strColor.toLowerCase().startsWith("0x") ? strColor.slice(2) : strColor;
        strColor = strColor.toLowerCase().startsWith("&h") ? strColor.slice(2) : strColor;
        strColor = strColor.padStart(6, "0");
        if (strColor.length === 6) {
            strColor = strColor + "FF";
        }
        color = Number.parseInt(strColor, 16);
        color = Number.isNaN(color) ? -1 : color | 0;
    }
    return color;
}

/**
 * Resolves a SceneGraph blend-color field to a tint, or `undefined` for "no color blending".
 *
 * The `0xFFFFFFFF` these fields default to means exactly that per the reference (arraygrid.md,
 * poster.md: "If set to the default, 0xFFFFFFFF, no color blending will occur"). Multiplying by white
 * is a mathematical identity, so skipping it is spec-correct AND avoids `RoBitmap.getRgbaCanvas`'s
 * canvas allocation and full-surface pass per (bitmap, color) pair.
 *
 * A color field is not a clean channel, so every spelling the value can arrive in has to be accepted:
 *   `undefined`        - field unset, or `getValueJS` on an absent field
 *   `-1`               - what `convertHexColor("0xFFFFFFFF")` stores, because of its `| 0`. This is
 *                        the spelling that actually reaches production; it doubles as that function's
 *                        parse-failure sentinel and as `NodeFactory`'s "no declared default", and all
 *                        three want the same answer here.
 *   `0xffffffff`       - an unsigned read (`>>> 0`) or a hand-written literal
 *   `NaN` / non-number - a non-numeric value assigned to a `type: "color"` field
 *
 * NOT treated as the default: `0x7fffffff`, which is what `new Int32(0xFFFFFFFF)` clamps to. It is also a
 * legitimate opaque light-cyan (R=0x7F, G=0xFF, B=0xFF, A=0xFF), and no engine path produces the clamp —
 * `convertHexColor` and `Int32.fromString("&hFFFFFFFF")` both yield `-1`, so only an app passing the
 * decimal literal `4294967295` could hit it. Swallowing a real color to catch that is the wrong trade.
 *
 * Applied in the extension rather than in `IfDraw2D` because "the default means no blending" is a
 * SceneGraph *field* rule, not an ifDraw2D one — the BrightScript Callables map `BrsInvalid` to
 * `undefined`, so core already has a clean two-state world and no sentinel to resolve. Note the saving is
 * now purely cost, not pixels: `getRgbaCanvas` short-circuits an all-white tint to a copy, so
 * `drawObject(x, y, bmp, -1)` and an untinted draw are byte-identical (verified at source alpha 1 and
 * 0.5). What normalizing avoids is a white tinted copy in the bitmap's `TintCache`, which is shared by every
 * node drawing that bitmap.
 */
export function normalizeBlendColor(rgba: unknown): number | undefined {
    if (typeof rgba !== "number" || Number.isNaN(rgba)) {
        return undefined;
    }
    return rgba >>> 0 === 0xffffffff ? undefined : rgba;
}

/** A row-based grid's ifSGNodeBoundingRect sub part: the focused item, a row, or one cell. */
export type RowSubpart = { kind: "focus" } | { kind: "row"; row: number } | { kind: "cell"; row: number; col: number };

/**
 * Parses a row-based grid's (RowList, ZoomRowList) sub-part id: `focusItem` / `focusIndicator`, `item<row>`
 * (the row) and `item<row>_<col>` (one cell, split on `_` before parsing). Undefined for any other id.
 */
export function parseRowSubpart(itemNumber: string): RowSubpart | undefined {
    const name = itemNumber.trim().toLowerCase();
    if (name === "focusitem" || name === "focusindicator") {
        return { kind: "focus" };
    }
    if (!name.startsWith("item")) {
        return undefined;
    }
    const parts = name.slice(4).split("_");
    const row = Number.parseInt(parts[0], 10);
    if (!Number.isInteger(row)) {
        return undefined;
    }
    if (parts.length === 1) {
        return { kind: "row", row };
    }
    const col = Number.parseInt(parts[1], 10);
    return Number.isInteger(col) ? { kind: "cell", row, col } : undefined;
}

/**
 * Maps a row-based grid's cell sub part (`focusItem` / `focusIndicator` or `item<row>_<col>`) to its
 * rendered item component in `rowItemComps[row][col]`. Generic over the element type to avoid a
 * Group/Node import here (SGUtil is dependency-free). Undefined for a row, an out-of-range or a
 * not-yet-rendered cell.
 * @param itemNumber The sub-part identifier.
 * @param rowItemComps The grid's per-row component arrays.
 * @param focusIndex The focused row index.
 * @param rowFocus Per-row focused column indices.
 */
export function resolveRowItemSubpart<T>(
    itemNumber: string,
    rowItemComps: T[][],
    focusIndex: number,
    rowFocus: number[]
): T | undefined {
    const part = parseRowSubpart(itemNumber);
    if (part?.kind === "focus") {
        return rowItemComps[focusIndex]?.[rowFocus[focusIndex] ?? 0];
    }
    return part?.kind === "cell" ? rowItemComps[part.row]?.[part.col] : undefined;
}

/**
 * Maps a normalized fraction (clamped to 0..1) through a Roku Animation `easeFunction` curve. Unknown
 * names are linear. `piecewise` depends on per-node percentages, so `Animation` handles it itself.
 */
export function applyEase(t: number, ease: string): number {
    const clamped = Math.min(Math.max(t, 0), 1);
    switch (ease.toLowerCase()) {
        case "linear":
            return clamped;
        case "inquad":
            return clamped * clamped;
        case "outquad":
            return clamped * (2 - clamped);
        case "inoutquad":
            return clamped < 0.5 ? 2 * clamped * clamped : -1 + (4 - 2 * clamped) * clamped;
        case "incubic":
            return Math.pow(clamped, 3);
        case "outcubic":
            return easeOutCubic(clamped);
        case "inoutcubic":
            return clamped < 0.5 ? 4 * Math.pow(clamped, 3) : Math.pow(clamped - 1, 3) * 4 + 1;
        case "inquartic":
            return Math.pow(clamped, 4);
        case "outquartic":
            return 1 - Math.pow(clamped - 1, 4);
        case "inoutquartic":
            return clamped < 0.5 ? 8 * Math.pow(clamped, 4) : 1 - 8 * Math.pow(clamped - 1, 4);
        case "inquintic":
            return Math.pow(clamped, 5);
        case "outquintic":
            return easeOutQuint(clamped);
        case "inoutquintic":
            return clamped < 0.5 ? 16 * Math.pow(clamped, 5) : 1 + 16 * Math.pow(clamped - 1, 5);
        case "inexpo":
            return clamped === 0 ? 0 : Math.pow(2, 10 * (clamped - 1));
        case "outexpo":
            return clamped === 1 ? 1 : 1 - Math.pow(2, -10 * clamped);
        case "inoutexpo":
            if (clamped === 0 || clamped === 1) {
                return clamped;
            }
            if (clamped < 0.5) {
                return 0.5 * Math.pow(2, 20 * clamped - 10);
            }
            return 1 - 0.5 * Math.pow(2, -20 * clamped + 10);
        default:
            return clamped;
    }
}

/**
 * Modulo that never goes negative: wraps `value` into `[0, count)`, for an index or a fractional position.
 * @param value Value to wrap (may be negative or fractional).
 * @param count Size of the range; must be positive.
 */
export function positiveMod(value: number, count: number): number {
    return ((value % count) + count) % count;
}

/**
 * Builds the `FieldModel.normalize` of an option string field: a value that matches an option
 * case-insensitively is stored lowercase, anything else as `""`.
 * @param options The field's options, lowercase.
 * @param stripWhitespace Removes every whitespace character before matching.
 * @returns The normalizer.
 */
export function optionNormalizer(options: readonly string[], stripWhitespace = false): (value: string) => string {
    const valid: ReadonlySet<string> = new Set(options);
    return (value) => {
        const option = (stripWhitespace ? value.replaceAll(/\s/g, "") : value).toLowerCase();
        return valid.has(option) ? option : "";
    };
}
