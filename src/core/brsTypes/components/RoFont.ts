import { BrsValue, ValueKind, BrsString, BrsBoolean } from "../BrsType";
import { BrsComponent } from "./BrsComponent";
import { BrsType } from "..";
import { Callable, StdlibArgument } from "../Callable";
import { Interpreter } from "../../interpreter";
import { Int32 } from "../Int32";
import { FontMetrics, getFontRegistry } from "./RoFontRegistry";
import { BrsCanvas, BrsCanvasContext2D, MeasuredText } from "../interfaces/IfDraw2D";

/**
 * Cap on memoized measurements per font. Text is measured per *rendered string*, so an app with a
 * clock, a counter or a scrolling label would otherwise grow this without bound. Clearing wholesale
 * on overflow keeps the bookkeeping free — the entries a screen actually uses are re-measured once
 * and the steady state is small.
 */
const MeasureCacheLimit = 4096;

/**
 * Cap on the characters held by the memoized measurements of one font. Each entry keys on its full
 * text, so a few thousand long texts (descriptions, scrolling paragraphs) would hold that much text
 * in memory on top of the entry count limit.
 */
const MeasureCacheCharLimit = 1 << 20;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Text in which every UTF-16 unit is a user-perceived character of its own: below U+0300 (where the
 * combining marks start) and without CR, which joins a following LF into one character.
 */
const SingleUnitCharacters = /^[\0-\f\u000e-\u02ff]*$/;

/**
 * The offsets in a text where it can be cut without splitting a user-perceived character (a
 * surrogate pair, a flag, a joined emoji sequence or a base with its combining marks), segmented
 * lazily: `at(i)` is the i-th offset, `at(0)` is 0, and any index past the last one is `text.length`.
 */
class GraphemeCuts {
    private readonly offsets: number[] = [];
    private readonly segments?: Iterator<Intl.SegmentData>;

    constructor(private readonly text: string) {
        if (!SingleUnitCharacters.test(text)) {
            this.segments = graphemes.segment(text)[Symbol.iterator]();
        }
    }

    at(i: number): number {
        if (!this.segments) {
            return Math.min(i, this.text.length);
        }
        while (this.offsets.length <= i) {
            const next = this.segments.next();
            if (next.done) {
                return this.text.length;
            }
            this.offsets.push(next.value.index);
        }
        return this.offsets[i];
    }

    /**
     * Starting at cut `first`, finds the furthest cut whose slice from `first` has a `measure` of at
     * most `maxWidth`, assuming a slice that does not fit has no longer slice that does. The search
     * widens from `first`, then halves, so it segments and measures text in proportion to the kept
     * slice, not to the whole text. Returns the cut index and the slice's measured width (the
     * empty slice's when none fits).
     */
    fit(first: number, maxWidth: number, measure: (slice: string) => number) {
        const start = this.at(first);
        let width = measure("");
        // fit only grows on success, so `width` ends as the width of the final fit
        const fitsAt = (i: number) => {
            if (this.at(i - 1) >= this.text.length) {
                return false; // past the end of the text
            }
            const sliceWidth = measure(this.text.slice(start, this.at(i)));
            if (sliceWidth > maxWidth) {
                return false;
            }
            width = sliceWidth;
            return true;
        };
        let fit = first;
        let over = first + 1;
        if (width <= maxWidth) {
            while (fitsAt(over)) {
                fit = over;
                over = first + 2 * (over - first);
            }
            while (fit + 1 < over) {
                const mid = (fit + over) >> 1;
                if (fitsAt(mid)) {
                    fit = mid;
                } else {
                    over = mid;
                }
            }
        }
        return { fit, width };
    }
}

/** The longest prefix of `text`, cut between user-perceived characters, whose `measure` fits `maxWidth`. */
function longestPrefix(text: string, maxWidth: number, measure: (prefix: string) => number) {
    const cuts = new GraphemeCuts(text);
    const { fit, width } = cuts.fit(0, maxWidth, measure);
    return { prefix: text.slice(0, cuts.at(fit)), width };
}

export class RoFont extends BrsComponent implements BrsValue {
    readonly kind = ValueKind.Object;
    private readonly family: string;
    private readonly size: number;
    private readonly bold: boolean;
    private readonly italic: boolean;
    private readonly metrics: FontMetrics;
    private readonly canvas: BrsCanvas;
    /**
     * Memoized `measureTextWidth` results, keyed by the text and the constraints (this font's
     * family/size/bold/italic are immutable, so they need no part in the key).
     *
     * Measuring is the single most expensive thing the text path does — a canvas `font` assignment
     * plus `measureText`, and for an ellipsized string a binary search of `measureText` calls — and
     * it is asked the same question over and over: a `LayoutGroup` lays out by running its children
     * as *measurement* passes (`renderNode` with no draw target), and `Group.isDirty` is only cleared
     * on a real frame draw, so every such pass re-measured every label underneath it. Appending one
     * child re-measured the whole subtree, which made the cost of creating a node grow with the size
     * of the tree (72 custom components: 178 ms each at the start, 386 ms each by the end; a device
     * is flat at ~10 ms).
     *
     * Entries are returned as-is rather than copied, so callers must treat them as read-only.
     */
    private readonly measureCache = new Map<string, { width: number; text: string; ellipsized: boolean }>();
    /** Characters of text held by `measureCache` entries, bounded by `MeasureCacheCharLimit`. */
    private measureCacheChars = 0;

    // Constructor can only be used by RoFontRegistry()
    constructor(family: BrsString, size: Int32, bold: BrsBoolean, italic: BrsBoolean, metrics: FontMetrics) {
        super("roFont");
        this.family = family.value;
        this.size = size.getValue();
        this.bold = bold.toBoolean();
        this.italic = italic.toBoolean();
        this.metrics = metrics;

        this.registerMethods({
            ifFont: [this.getOneLineHeight, this.getOneLineWidth, this.getAscent, this.getDescent, this.getMaxAdvance],
        });
        this.canvas = getFontRegistry().canvas;
    }

    /**
     * One line's height, also what `GetOneLineHeight()` returns: the ascent and the descent each
     * rounded up to whole pixels, plus one. A line gap is not counted. DEVICE-MEASURED (Label
     * `boundingRect()` on a Roku Express 4K+, Product Sans 80/26/22 px: 99/33/29, a 2-line 22 px label
     * with lineSpacing 12: 70; text-metrics-probe, Roku Express 4K, OS 16.0.4: Roboto, Metropolis,
     * DejaVu Sans Condensed and the line-gap fonts Colon W01, Komika Text and SF Cartoonist Hand at
     * 24 and 40 px, in Label and in `GetOneLineHeight()`), where `round(lineHeight * size)` was 1-2 px
     * short without a line gap and 4-7 px over with one.
     */
    measureTextHeight() {
        return this.ascentPx() + this.descentPx() + 1;
    }

    /** The font's nominal size in pixels. */
    getPointSize() {
        return this.size;
    }

    /** The ascent rounded up to whole pixels: where a device puts the baseline below the line's top. */
    private ascentPx() {
        return Math.ceil(this.metrics.ascent * this.size - 1e-6);
    }

    /** The descent rounded up to whole pixels. */
    private descentPx() {
        return Math.ceil(this.metrics.descent * this.size - 1e-6);
    }

    measureTextWidth(text: string, maxWidth?: number, ellipsis?: string) {
        if (text === "") {
            // measuring "" is always width 0
            return { width: 0, text, ellipsized: false };
        }
        // The key separates its parts with an escaped NUL, which cannot appear in a rendered
        // string, so no combination of width, ellipsis and text can collide with another.
        const cacheKey = `${maxWidth ?? -1}\u0000${ellipsis ?? ""}\u0000${text}`;
        const cached = this.measureCache.get(cacheKey);
        if (cached) {
            return cached;
        }
        const ctx = this.canvas.getContext("2d", { alpha: false }) as BrsCanvasContext2D;
        ctx.font = this.toFontString();
        ctx.textBaseline = "top";
        let width = ctx.measureText(text).width;
        let ellipsizedText = text;
        let ellipsized = false;

        if (ellipsis && maxWidth && width > maxWidth) {
            const fit = longestPrefix(text, maxWidth, (prefix) => ctx.measureText(prefix + ellipsis).width);
            // Spaces before the ellipsis are dropped.
            const prefix = fit.prefix.trimEnd();
            ellipsizedText = prefix + ellipsis;
            width = prefix === fit.prefix ? fit.width : ctx.measureText(ellipsizedText).width;
            ellipsized = true;
        }
        // Text wider than the box, an ellipsis that does not fit on its own included, reports the box width.
        const length = maxWidth ? Math.min(width, maxWidth) : width;

        const measured = { width: Math.round(length), text: ellipsizedText, ellipsized };
        if (
            this.measureCache.size >= MeasureCacheLimit ||
            this.measureCacheChars + text.length > MeasureCacheCharLimit
        ) {
            this.measureCache.clear();
            this.measureCacheChars = 0;
        }
        this.measureCache.set(cacheKey, measured);
        this.measureCacheChars += text.length;
        return measured;
    }

    /**
     * The longest prefix of `text`, cut between user-perceived characters, that fits `maxWidth` with
     * `suffix` appended. Each candidate is measured with `measureTextWidth`, so widths are rounded
     * and memoized as it reports them.
     */
    fitPrefix(text: string, maxWidth: number, suffix = ""): string {
        return longestPrefix(text, maxWidth, (prefix) => this.measureTextWidth(prefix + suffix).width).prefix;
    }

    /**
     * Splits `text` into consecutive pieces that each fit `maxWidth`, cut between user-perceived
     * characters and measured with `measureTextWidth`. A character wider than `maxWidth` on its own
     * is a piece by itself.
     */
    breakText(text: string, maxWidth: number): string[] {
        const measure = (slice: string) => this.measureTextWidth(slice).width;
        const cuts = new GraphemeCuts(text);
        const pieces: string[] = [];
        for (let first = 0; cuts.at(first) < text.length; ) {
            let { fit } = cuts.fit(first, maxWidth, measure);
            if (fit === first) {
                fit++;
            }
            pieces.push(text.slice(cuts.at(first), cuts.at(fit)));
            first = fit;
        }
        return pieces;
    }

    measureText(text: string, maxWidth?: number, ellipsis?: string): MeasuredText {
        let { width, text: ellipsizedText, ellipsized } = this.measureTextWidth(text, maxWidth, ellipsis);
        let height = this.measureTextHeight();
        return { width, height, text: ellipsizedText, ellipsized };
    }

    /**
     * The Y offset from the top of this font's line-height box (`measureTextHeight()`) to where a
     * baseline draw (`textBaseline = "alphabetic"`) should land, built from this font's own declared
     * ascent/descent — not one string's ink — so that any two strings drawn with the same font/size
     * land on the exact same visual baseline, regardless of content. That's required whenever
     * independently-drawn text needs to line up: two separate Labels, grid cells, a keyboard row, a
     * PIN pad, an EPG time bar — a per-string-ink offset would put a "0" and a "g" at different
     * heights in the same row (real ink ascent for a 20px "0"/"g" pair differs by several px), and
     * two sibling components with/without a descender would visibly drift apart.
     *
     * The ascent is not clamped to a minimum of `size`: the line is ceil(ascent) + ceil(descent) + 1
     * tall, so a clamp would push the baseline low enough to clip descenders in a tight box.
     */
    getBaselineOffset(): number {
        // DEVICE-MEASURED with `measureTextHeight()`: the baseline sits ceil(ascent) below the top
        // (80/26/22 px Product Sans labels land within 0.2 px of the device).
        return this.ascentPx();
    }

    /**
     * The Y to feed `doDrawText`/`doDrawRotatedText` (or an equivalent draw call) so that this
     * font's baseline lands exactly at `targetBaselineY`, in whatever coordinate space
     * `targetBaselineY` is expressed in — `doDrawRotatedText` adds `getBaselineOffset()` back
     * internally, so this is just that subtraction, named once instead of re-derived at each call
     * site. `targetBaselineY` itself is the caller's choice: a fixed anchor point (`SimpleLabel`'s
     * `vertOrigin="baseline"`) or an already-laid-out shared line baseline (`MultiStyleLabel`'s
     * per-token placement).
     */
    getBaselineDrawY(targetBaselineY: number): number {
        return targetBaselineY - this.getBaselineOffset();
    }

    toFontString(): string {
        let si = this.italic ? "italic" : "";
        let sb = this.bold ? "bold" : "";
        let ss = this.size;
        let sf = this.family;
        return `${si} ${sb} ${ss}px '${sf}'`;
    }

    toString(parent?: BrsType): string {
        return "<Component: roFont>";
    }

    equalTo(other: BrsType) {
        return BrsBoolean.False;
    }

    /** Returns the number of pixels from one line to the next when drawing with this font */
    private readonly getOneLineHeight = new Callable("getOneLineHeight", {
        signature: {
            args: [],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter) => {
            return new Int32(this.measureTextHeight());
        },
    });

    /** Returns the number of pixels from one line to the next when drawing with this font */
    private readonly getOneLineWidth = new Callable("getOneLineWidth", {
        signature: {
            args: [new StdlibArgument("text", ValueKind.String), new StdlibArgument("maxWidth", ValueKind.Int32)],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter, text: BrsString, maxWidth: Int32) => {
            let { width } = this.measureTextWidth(text.value, maxWidth.getValue());
            return new Int32(width);
        },
    });

    /** Returns the font ascent in pixels */
    private readonly getAscent = new Callable("getAscent", {
        signature: {
            args: [],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter) => {
            // DEVICE-MEASURED (text-metrics-probe): rounded up, like the line height.
            return new Int32(this.ascentPx());
        },
    });

    /** Returns the font descent in pixels */
    private readonly getDescent = new Callable("getDescent", {
        signature: {
            args: [],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter) => {
            return new Int32(this.descentPx());
        },
    });

    /** Returns the font maximum advance width in pixels */
    private readonly getMaxAdvance = new Callable("getMaxAdvance", {
        signature: {
            args: [],
            returns: ValueKind.Int32,
        },
        impl: (_: Interpreter) => {
            return new Int32(Math.round(this.metrics.maxAdvance * this.size));
        },
    });
}
