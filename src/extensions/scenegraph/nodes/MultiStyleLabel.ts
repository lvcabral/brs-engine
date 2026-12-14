import { AAMember, Interpreter, BrsBoolean, BrsType, IfDraw2D, MeasuredText, Rect, RoFont } from "brs-engine";
import { Group } from "./Group";
import { type Font, createLabelFont, isSystemFontFileName } from "./Font";
import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import { SGNodeFactory } from "../factory/NodeFactory";
import { convertHexColor, drawTranslationOf } from "../SGUtil";

/** A resolved drawing style: a configured Font node (none when it draws no text) plus its text color. */
interface DrawStyle {
    font?: Font;
    color: number;
}

/** A measured, style-resolved piece of text to be drawn on a single line. */
interface Token {
    text: string;
    font: RoFont;
    color: number;
    width: number;
    height: number;
    /** True for a `\n` break marker (zero-width, forces a new line). */
    newline: boolean;
}

/** A laid-out line: an ordered list of tokens sharing a baseline `ascent` below the line's top. */
interface Line {
    tokens: Token[];
    width: number;
    height: number;
    ascent: number;
    ellipsized: boolean;
    /** Whether the text continues on the next line because it was wrapped, not because of a newline. */
    wrapped: boolean;
}

/**
 * Reads a property case-insensitively. BrightScript associative-array literals keep their
 * keys in the original case (the `RoAssociativeArray` constructor stores them case-sensitively),
 * so a `drawingStyles` entry exposes `fontUri`/`fontSize` — not the lowercased forms.
 */
function ciGet(obj: Record<string, unknown>, key: string): unknown {
    if (key in obj) {
        return obj[key];
    }
    const lower = key.toLowerCase();
    for (const k of Object.keys(obj)) {
        if (k.toLowerCase() === lower) {
            return obj[k];
        }
    }
    return undefined;
}

/**
 * MultiStyleLabel renders a single string of text using mixed styles (different
 * fonts, sizes, and colors) within one label. Styles are defined in the
 * `drawingStyles` field (an associative array of `{ fontSize, fontUri, color }`
 * associative arrays) and the `text` field uses simple markup tags
 * (`<styleName>...</styleName>`) to select which style draws each span. Text
 * outside any tag uses the `"default"` style if defined, otherwise the system
 * default font and the node's `color` field.
 *
 * Roku documents MultiStyleLabel as extending LabelBase; this codebase has no
 * standalone LabelBase class, so (like Label) it extends Group and inlines the
 * LabelBase fields.
 */
export class MultiStyleLabel extends Group {
    readonly defaultFields: FieldModel[] = [
        { name: "text", type: "string", value: "" },
        { name: "color", type: "color", value: "0xddddddff" },
        { name: "horizAlign", type: "string", value: "left" },
        { name: "vertAlign", type: "string", value: "top" },
        { name: "width", type: "float", value: "0" },
        { name: "height", type: "float", value: "0" },
        { name: "numLines", type: "integer", value: "0" },
        { name: "maxLines", type: "integer", value: "0" },
        { name: "wrap", type: "boolean", value: "false" },
        { name: "displayPartialLines", type: "boolean", value: "false" },
        { name: "ellipsizeOnBoundary", type: "boolean", value: "false" },
        { name: "wordBreakChars", type: "string" },
        { name: "ellipsisText", type: "string" },
        { name: "isTextEllipsized", type: "boolean", value: "false" },
        { name: "monospacedDigits", type: "boolean", value: "false" },
        { name: "drawingStyles", type: "assocarray" },
    ];
    protected measured?: MeasuredText;
    /** Resolved styles keyed by lowercased style name. */
    private styles: Map<string, DrawStyle> = new Map();
    private appliedStyles?: string;
    private defaultStyle?: DrawStyle;

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.MultiStyleLabel) {
        super([], name);
        this.setExtendsType(SGNodeType.MultiStyleLabel, SGNodeType.Group);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        const resetFields = [
            "text",
            "drawingstyles",
            "color",
            "width",
            "height",
            "numlines",
            "maxlines",
            "wrap",
            "horizalign",
            "vertalign",
            "ellipsizeonboundary",
            "ellipsistext",
            "displaypartiallines",
        ];
        super.setValue(index, value, alwaysNotify, kind);
        if (fieldName === "drawingstyles" || fieldName === "color") {
            this.buildStyles();
        }
        if (resetFields.includes(fieldName)) {
            this.setEllipsized(false);
            this.measured = undefined;
            this.getMeasured(); // force re-measure
        }
    }

    getMeasured() {
        if (this.measured === undefined) {
            const size = this.getDimensions();
            const rect: Rect = { x: 0, y: 0, ...size };
            this.measured = this.renderLabel(rect, 0, 1);
            this.setMeasuredBoundingRects(
                Math.max(this.measured.width, size.width),
                Math.max(this.measured.height, size.height)
            );
        }
        return this.measured;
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
        const rect = { x: drawTrans[0], y: drawTrans[1], width: size.width, height: size.height };
        const rotation = angle + this.getRotation();
        opacity = opacity * this.getOpacity();
        this.measured = this.renderLabel(rect, rotation, opacity, draw2D, scale);
        rect.width = Math.max(this.measured.width, size.width);
        rect.height = Math.max(this.measured.height, size.height);
        this.updateBoundingRects(rect, origin, rotation, scale);
        this.renderChildren(interpreter, drawTrans, rotation, opacity, draw2D, scale);
        this.nodeRenderingDone(origin, angle, opacity, draw2D);
    }

    /**
     * Lays out and draws the styled text. `rect.width`/`rect.height` carry the
     * `width`/`height` field values (the computed bounding box); the returned
     * MeasuredText carries the rendered block size for bounding-rect tracking.
     */
    protected renderLabel(
        rect: Rect,
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D,
        scale?: number[]
    ): MeasuredText {
        this.buildStyles();
        const fullText = (this.getValueJS("text") as string) ?? "";
        const horizAlign = (this.getValueJS("horizAlign") as string) || "left";
        const vertAlign = (this.getValueJS("vertAlign") as string) || "top";
        const ellipsis = (this.getValueJS("ellipsisText") as string) || "...";
        const onBoundary = this.getValueJS("ellipsizeOnBoundary") as boolean;
        const wrap = this.getValueJS("wrap") as boolean;
        const numLines = this.getValueJS("numLines") as number;
        const maxLines = this.getValueJS("maxLines") as number;
        const displayPartialLines = this.getValueJS("displayPartialLines") as boolean;

        const tokens = this.tokenize(this.parseRuns(fullText));
        if (tokens.length === 0) {
            this.setEllipsized(false);
            return { text: fullText, width: 0, height: 0, ellipsized: false };
        }

        const allLines = this.breakLines(tokens, rect.width, wrap, ellipsis, onBoundary);
        const limit = numLines > 0 ? numLines : maxLines;
        let lines = allLines;
        if (rect.height <= 0) {
            lines = limit > 0 ? allLines.slice(0, limit) : allLines;
        } else if (!displayPartialLines) {
            lines = this.cutParagraphs(allLines, rect.width, rect.height, ellipsis, onBoundary);
        }

        const textHeight = this.stackHeight(lines);
        // A newline at the end of the text adds a line without height, after the line gap.
        const cut = rect.height <= 0 && limit > 0 && limit <= lines.length;
        const endsInNewline = tokens.at(-1)!.newline && !cut;
        const blockHeight = endsInNewline ? textHeight + this.lineGap() : textHeight;
        let boxHeight = rect.height;
        if (boxHeight <= 0) {
            // numLines reserves its missing lines, each as tall as the last one.
            const missing = Math.max(0, numLines - lines.length - (endsInNewline ? 1 : 0));
            const lastHeight = endsInNewline ? 0 : lines.at(-1)!.height;
            boxHeight = blockHeight + missing * (lastHeight + this.lineGap());
        }
        const textWidth = lines.reduce((max, line) => Math.max(max, line.width), 0);
        const box: Rect = { ...rect, width: rect.width > 0 ? rect.width : textWidth, height: boxHeight };
        let top = 0;
        if (vertAlign === "center") {
            top = (boxHeight - blockHeight) / 2;
        } else if (vertAlign === "bottom") {
            top = boxHeight - blockHeight;
        }
        if (draw2D) {
            scale ??= this.getValueJS("scale") as number[];
            this.withTextBox(draw2D, rect, rotation, scale, displayPartialLines, () => {
                this.drawLines(draw2D, lines, box, top, horizAlign, rotation, opacity, displayPartialLines);
            });
        }
        const ellipsized = lines.some((line) => line.ellipsized);
        this.setEllipsized(ellipsized);
        return { text: fullText, width: Math.min(textWidth, box.width), height: boxHeight, ellipsized };
    }

    /**
     * Draws the lines stacked from `top`, with every span of a line on the line's baseline. Positions are
     * relative to the corner of `box`, and the block is rotated around it as a whole. Lines that end below
     * the box are not drawn, except `partialLines`, which are clipped.
     */
    private drawLines(
        draw2D: IfDraw2D,
        lines: Line[],
        box: Rect,
        top: number,
        horizAlign: string,
        rotation: number,
        opacity: number,
        partialLines: boolean
    ) {
        const origin = [box.x, box.y];
        const gap = this.lineGap();
        for (const line of lines) {
            const bottom = top + line.height;
            let visible = bottom <= box.height + 0.01;
            if (partialLines) {
                // Lines clipped away are skipped, with the gap as slack for glyphs taller than their line.
                // The clip of a rotated label is larger than its box, so there every line is drawn.
                visible = rotation !== 0 || (top < box.height + gap && bottom > -gap);
            }
            if (visible) {
                const baseline = top + line.ascent;
                // Spaces at the end can make the line wider than the box, and then it starts left of it.
                let x = 0;
                if (horizAlign === "center") {
                    x = (box.width - line.width) / 2;
                } else if (horizAlign === "right") {
                    x = box.width - line.width;
                }
                for (const { text, font, color, width } of line.tokens) {
                    if (text.length > 0) {
                        const local = [x, font.getBaselineDrawY(baseline)];
                        const [drawX, drawY] = drawTranslationOf(local, origin, rotation);
                        draw2D.doDrawRotatedText(text, drawX, drawY, color, opacity, font, rotation);
                    }
                    x += width;
                }
            }
            top += line.height + gap;
        }
    }

    /** The space between lines, the same as a Label's default `lineSpacing`. */
    private lineGap() {
        return this.resolution === "FHD" ? 12 : 8;
    }

    /** The height of the lines stacked with the gap between them. */
    private stackHeight(lines: Line[]) {
        const gaps = Math.max(0, lines.length - 1) * this.lineGap();
        return lines.reduce((total, line) => total + line.height, gaps);
    }

    /**
     * Cuts each wrapped paragraph, with an ellipsis, at the line whose next one would end below `height`.
     * The paragraphs after it are kept: they count for the alignment, and are drawn when they fit.
     */
    private cutParagraphs(lines: Line[], width: number, height: number, ellipsis: string, onBoundary: boolean) {
        const gap = this.lineGap();
        const kept: Line[] = [];
        let top = 0;
        let cutting = false;
        for (const [index, line] of lines.entries()) {
            if (cutting) {
                cutting = line.wrapped;
                continue;
            }
            cutting = line.wrapped && top + line.height + gap + lines[index + 1].height > height;
            // A line left empty by the spaces that didn't fit is dropped without an ellipsis.
            const cutsText = cutting && this.inkWidth(lines[index + 1]) > 0;
            const keptLine = cutsText ? this.ellipsizeTokenLine(line, width, ellipsis, onBoundary) : line;
            kept.push(keptLine);
            top += keptLine.height + gap;
        }
        return kept;
    }

    protected setEllipsized(ellipsized: boolean) {
        this.fields.get("istextellipsized")?.setValue(BrsBoolean.from(ellipsized));
    }

    /** (Re)builds the resolved styles map when `drawingStyles`/`color` change. */
    private buildStyles() {
        const raw = (this.getValueJS("drawingStyles") as Record<string, unknown>) ?? {};
        const nodeColor = this.getValueJS("color") as number;
        const signature = JSON.stringify(raw) + "|" + nodeColor;
        if (this.appliedStyles === signature) {
            return;
        }
        this.styles = new Map();
        for (const [styleName, def] of Object.entries(raw)) {
            if (def === null || typeof def !== "object") {
                continue;
            }
            const style = def as Record<string, unknown>;
            const fontUri = ciGet(style, "fontUri");
            if (typeof fontUri !== "string") {
                // A style without a fontUri is no style: its tags are drawn as text.
                continue;
            }
            const font = this.styleFont(fontUri, this.resolveFontSize(ciGet(style, "fontSize")));
            const colorValue = ciGet(style, "color");
            const color = typeof colorValue === "string" && colorValue.length ? convertHexColor(colorValue) : nodeColor;
            // Markup tag matching is case-insensitive, so key the styles map by lowercase name.
            this.styles.set(styleName.toLowerCase(), { font, color });
        }
        this.appliedStyles = signature;
    }

    /**
     * The Font node of a drawing style. An empty fontUri draws the system font family at the style's
     * fontSize. A `font:` name that is not a system font falls back to the label's default font, unless
     * it ends with `SystemFontFile`, which draws no text.
     */
    private styleFont(fontUri: string, size: number): Font | undefined {
        if (fontUri === "") {
            // Without a fontSize this is size 1, like a Font node without a size: no visible text.
            return createLabelFont("font:SystemFontFile", size > 0 ? size : 1);
        }
        const font = createLabelFont(fontUri, size);
        if (font === undefined && !isSystemFontFileName(fontUri)) {
            return this.getDefaultStyle().font;
        }
        return font;
    }

    /** A drawing style's fontSize may be a number or an `{ fhd, hd }` map. */
    private resolveFontSize(fontSize: unknown): number {
        if (typeof fontSize === "number") {
            return fontSize;
        }
        if (fontSize !== null && typeof fontSize === "object") {
            const value = ciGet(fontSize as Record<string, unknown>, this.resolution === "HD" ? "hd" : "fhd");
            if (typeof value === "number") {
                return value;
            }
        }
        return 0;
    }

    /** The implicit default style: a system-default font plus the node's `color`. */
    private getDefaultStyle(): DrawStyle {
        const color = this.getValueJS("color") as number;
        if (this.defaultStyle) {
            this.defaultStyle.color = color;
        } else {
            // Without a usable default style the label draws in SmallSystemFont.
            const font = SGNodeFactory.createNode(SGNodeType.Font) as Font;
            font.setSystemFont("SmallSystemFont");
            this.defaultStyle = { font, color };
        }
        return this.defaultStyle;
    }

    /** Resolves a style name to a draw font + color, falling back to default. */
    private resolveStyle(styleName: string): { drawFont: RoFont; color: number } | undefined {
        const entry = this.styles.get(styleName.toLowerCase()) ?? this.styles.get("default") ?? this.getDefaultStyle();
        const drawFont = entry.font?.createDrawFont();
        if (!(drawFont instanceof RoFont)) {
            return undefined;
        }
        return { drawFont, color: entry.color };
    }

    /** Parses the markup `text` into runs of `{ text, style }`. */
    private parseRuns(text: string): { text: string; style: string }[] {
        const runs: { text: string; style: string }[] = [];
        const tagRe = /<(\/?)([A-Za-z0-9_]+)>/g;
        const stack: string[] = ["default"];
        let last = 0;
        let match: RegExpExecArray | null;
        while ((match = tagRe.exec(text)) !== null) {
            const name = match[2].toLowerCase();
            if (!this.styles.has(name)) {
                // A tag that names no style is drawn as text.
                continue;
            }
            if (match.index > last) {
                runs.push({ text: text.slice(last, match.index), style: stack.at(-1)! });
            }
            if (match[1] === "/") {
                // Closing tag: pop the matching style (tolerant of mismatches).
                const idx = stack.lastIndexOf(name);
                if (idx > 0) {
                    stack.splice(idx, 1);
                }
            } else {
                stack.push(name);
            }
            last = tagRe.lastIndex;
        }
        if (last < text.length) {
            runs.push({ text: text.slice(last), style: stack.at(-1)! });
        }
        return runs;
    }

    /** Resolves runs to measured, style-aware tokens (words, spaces, newlines). */
    private tokenize(runs: { text: string; style: string }[]): Token[] {
        const tokens: Token[] = [];
        for (const run of runs) {
            if (run.text.length === 0) {
                continue;
            }
            const resolved = this.resolveStyle(run.style);
            if (!resolved) {
                continue;
            }
            const { drawFont, color } = resolved;
            const parts = run.text.split(/(\n|\s|-)/);
            for (const part of parts) {
                if (part === "") {
                    continue;
                }
                if (part === "\n") {
                    tokens.push({
                        text: "",
                        font: drawFont,
                        color,
                        width: 0,
                        height: drawFont.measureTextHeight(),
                        newline: true,
                    });
                } else {
                    const measured = drawFont.measureText(part);
                    tokens.push({
                        text: part,
                        font: drawFont,
                        color,
                        width: measured.width,
                        height: measured.height,
                        newline: false,
                    });
                }
            }
        }
        return tokens;
    }

    /** Builds a line as tall as its tallest span above the baseline plus its deepest one below it. */
    private makeLine(tokens: Token[]): Line {
        let width = 0;
        let ascent = 0;
        let descent = 0;
        for (const token of tokens) {
            const baseline = token.font.getBaselineOffset();
            width += token.width;
            ascent = Math.max(ascent, baseline);
            descent = Math.max(descent, token.height - baseline);
        }
        return { tokens, width, height: Math.round(ascent + descent), ascent, ellipsized: false, wrapped: false };
    }

    /**
     * Breaks the text into lines. Every newline starts a line, whatever `wrap` is (unlike a Label). With
     * `wrap` and a width, text wider than the label continues on more lines; otherwise each line that is
     * too wide is ellipsized.
     */
    private breakLines(tokens: Token[], width: number, wrap: boolean, ellipsis: string, onBoundary: boolean): Line[] {
        const lines: Line[] = [];
        const addParagraph = (paragraph: Token[]) => {
            if (wrap && width > 0) {
                lines.push(...this.wrapTokens(paragraph, width));
                return;
            }
            const line = this.makeLine(paragraph);
            const overflows = width > 0 && line.width > width && this.inkWidth(line) > width;
            lines.push(overflows ? this.ellipsizeTokenLine(line, width, ellipsis, onBoundary) : line);
        };
        let paragraph: Token[] = [];
        for (const token of tokens) {
            if (token.newline) {
                // An empty line keeps the newline token, which gives it the height of its font.
                addParagraph(paragraph.length > 0 ? paragraph : [token]);
                paragraph = [];
            } else {
                paragraph.push(token);
            }
        }
        if (paragraph.length > 0) {
            addParagraph(paragraph);
        }
        return lines;
    }

    /** The width of the line without the whitespace at its end. */
    private inkWidth(line: Line) {
        const { tokens } = line;
        let { width } = line;
        for (let i = tokens.length - 1; i >= 0 && tokens[i].text.trim() === ""; i--) {
            width -= tokens[i].width;
        }
        return width;
    }

    /**
     * Greedily wraps the tokens of one paragraph into lines no wider than `width`. A line that breaks at
     * whitespace drops the one space it breaks at. Spaces that don't fit on it are not carried to the next
     * line, but leave an empty line at the end of the paragraph.
     */
    private wrapTokens(tokens: Token[], width: number): Line[] {
        const lines: Line[] = [];
        let current: Token[] = [];
        let currentWidth = 0;
        let dropped: Token | undefined;
        const isBlank = (token?: Token) => token?.text.trim() === "";
        const breakLine = () => {
            if (current.length > 1 && isBlank(current.at(-1))) {
                current.pop();
            }
            if (current.length > 0) {
                lines.push(this.makeLine(current));
            }
            current = [];
            currentWidth = 0;
        };
        for (const token of tokens) {
            if (isBlank(token) && (dropped || currentWidth + token.width > width)) {
                if (!dropped) {
                    breakLine();
                }
                dropped = token;
                continue;
            }
            dropped = undefined;
            if (currentWidth + token.width > width) {
                breakLine();
            }
            // A single token wider than the line is broken by characters.
            for (const piece of token.width > width ? this.breakToken(token, width) : [token]) {
                if (currentWidth + piece.width > width) {
                    breakLine();
                }
                current.push(piece);
                currentWidth += piece.width;
            }
        }
        if (dropped) {
            current = [{ ...dropped, text: "", width: 0 }];
        }
        lines.push(this.makeLine(current));
        for (const line of lines.slice(0, -1)) {
            line.wrapped = true;
        }
        return lines;
    }

    /** Splits a token wider than `width` into pieces cut between characters. */
    private breakToken(token: Token, width: number): Token[] {
        return token.font.breakText(token.text, width).map((piece) => {
            const measured = token.font.measureText(piece);
            return { ...token, text: piece, width: measured.width, height: measured.height };
        });
    }

    /**
     * Trims a line to fit `maxWidth` and appends the ellipsis. Used both for
     * width overflow and for wrapped text cut by the height, so it always ends with the
     * ellipsis. `onBoundary` ellipsizes by whole words; otherwise by characters.
     */
    private ellipsizeTokenLine(line: Line, maxWidth: number, ellipsis: string, onBoundary: boolean): Line {
        const lastToken = line.tokens.at(-1)!;
        const budget = maxWidth - lastToken.font.measureTextWidth(ellipsis).width;
        const result: Token[] = [];
        let used = 0;
        for (const token of line.tokens) {
            if (used + token.width <= budget) {
                result.push(token);
                used += token.width;
                continue;
            }
            if (!onBoundary) {
                // Character-level truncation within the overflowing token.
                const truncated = token.font.fitPrefix(token.text, budget - used);
                if (truncated.length > 0) {
                    const measured = token.font.measureText(truncated);
                    result.push({ ...token, text: truncated, width: measured.width, height: measured.height });
                }
            }
            break;
        }
        // Spaces before the ellipsis are dropped.
        while (result.length > 0 && result.at(-1)!.text.trim() === "") {
            result.pop();
        }
        const ellipsisFont = result.length > 0 ? result.at(-1)!.font : lastToken.font;
        const ellipsisColor = result.length > 0 ? result.at(-1)!.color : lastToken.color;
        result.push({
            text: ellipsis,
            font: ellipsisFont,
            color: ellipsisColor,
            width: ellipsisFont.measureTextWidth(ellipsis).width,
            height: ellipsisFont.measureTextHeight(),
            newline: false,
        });
        return { ...this.makeLine(result), ellipsized: true };
    }
}
