import { AAMember, Interpreter, BrsBoolean, BrsType, Float, IfDraw2D, MeasuredText, Rect, RoFont } from "brs-engine";
import { Font } from "./Font";
import { Group } from "./Group";
import { FieldKind, FieldModel } from "../SGTypes";
import { drawTranslationOf } from "../SGUtil";
import { SGNodeType } from ".";

/** Everything the layout of a label's text depends on. */
interface TextSpec {
    text: string;
    font: RoFont;
    width: number;
    height: number;
    wrap: boolean;
    numLines: number;
    maxLines: number;
    lineSpacing: number;
    displayPartialLines: boolean;
    ellipsis: string;
}

/** The lines to draw and the size of the label. `textHeight` is the height of the lines alone. */
interface TextLayout {
    spec: TextSpec;
    lines: MeasuredText[];
    textHeight: number;
    width: number;
    height: number;
    ellipsized: boolean;
}

export class Label extends Group {
    readonly defaultFields: FieldModel[] = [
        { name: "text", type: "string", value: "" },
        { name: "color", type: "color", value: "0xddddddff" },
        { name: "font", type: "font" },
        { name: "horizAlign", type: "string", value: "left" },
        { name: "vertAlign", type: "string", value: "top" },
        { name: "width", type: "float", value: "0" },
        { name: "height", type: "float", value: "0" },
        { name: "numLines", type: "integer", value: "0" },
        { name: "maxLines", type: "integer", value: "0" },
        { name: "wrap", type: "boolean", value: "false" },
        { name: "lineSpacing", type: "float", value: "0" },
        { name: "displayPartialLines", type: "boolean", value: "false" },
        { name: "ellipsizeOnBoundary", type: "boolean", value: "false" },
        { name: "truncateOnDelimiter", type: "string" },
        { name: "wordBreakChars", type: "string" },
        { name: "ellipsisText", type: "string" },
        { name: "isTextEllipsized", type: "boolean", value: "false" },
    ];
    protected measured?: MeasuredText;
    private textLayout?: TextLayout;

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.Label) {
        super([], name);
        this.setExtendsType(SGNodeType.Label, SGNodeType.Group);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);
        if (this.resolution === "FHD") {
            this.setValueSilent("lineSpacing", new Float(12));
        } else {
            this.setValueSilent("lineSpacing", new Float(8));
        }
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        const resetFields = ["text", "font", "width", "height", "numlines", "maxlines", "wrap", "linespacing"];
        let setDirty = true;
        if (!this.isDirty && fieldName === "text" && this.getValueJS("text") === value.toString()) {
            setDirty = false;
        }
        super.setValue(index, value, alwaysNotify, kind);
        if (resetFields.includes(fieldName)) {
            // Reset the flag if any relevant field changed and the label is not re-measured yet
            this.setEllipsized(false);
            this.measured = undefined;
            this.getMeasured(); // force re-measure
        }
        this.isDirty = setDirty;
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

    protected renderLabel(
        rect: Rect,
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D,
        scale?: number[]
    ): MeasuredText {
        const text = this.getValueJS("text") as string;
        const font = Font.drawFontOf(this.getValue("font"));
        if (!(font instanceof RoFont)) {
            this.setEllipsized(false);
            return { text, width: 0, height: 0, ellipsized: false };
        }
        const layout = this.layoutText({
            text,
            font,
            width: rect.width,
            height: rect.height,
            wrap: this.getValueJS("wrap") as boolean,
            numLines: this.getValueJS("numLines") as number,
            maxLines: this.getValueJS("maxLines") as number,
            lineSpacing: this.getValueJS("lineSpacing") as number,
            displayPartialLines: this.getValueJS("displayPartialLines") as boolean,
            ellipsis: (this.getValueJS("ellipsisText") as string) || "...",
        });
        if (draw2D) {
            scale ??= this.getValueJS("scale") as number[];
            this.withTextBox(draw2D, rect, rotation, scale, layout.spec.displayPartialLines, () => {
                this.drawLines(draw2D, layout, rect, rotation, opacity);
            });
        }
        this.setEllipsized(layout.ellipsized);
        const { wrap } = layout.spec;
        return {
            text: wrap ? text : layout.lines[0].text,
            width: layout.width,
            height: layout.height,
            ellipsized: layout.ellipsized,
        };
    }

    /** Draws the lines of the layout, aligned in its box and rotated around the corner of `rect` as one block. */
    private drawLines(draw2D: IfDraw2D, layout: TextLayout, rect: Rect, rotation: number, opacity: number) {
        const { font, lineSpacing } = layout.spec;
        const color = this.getValueJS("color") as number;
        const horizAlign = this.getValueJS("horizAlign") as string;
        const vertAlign = this.getValueJS("vertAlign") as string;
        const origin = [rect.x, rect.y];
        // Text taller than the box is aligned too, and starts above it.
        let top = 0;
        if (vertAlign === "center") {
            top = (layout.height - layout.textHeight) / 2;
        } else if (vertAlign === "bottom") {
            top = layout.height - layout.textHeight;
        }
        for (const line of layout.lines) {
            let left = 0;
            if (horizAlign === "center") {
                left = Math.max(0, (rect.width - line.width) / 2);
            } else if (horizAlign === "right") {
                left = Math.max(0, rect.width - line.width);
            }
            const [x, y] = drawTranslationOf([left, top], origin, rotation);
            draw2D.doDrawRotatedText(line.text, x, y, color, opacity, font, rotation);
            top += font.measureTextHeight() + lineSpacing;
        }
    }

    /** Lays out the text, or returns the last layout when nothing it depends on changed. */
    private layoutText(spec: TextSpec): TextLayout {
        const last = this.textLayout?.spec;
        if (last && (Object.keys(spec) as (keyof TextSpec)[]).every((key) => spec[key] === last[key])) {
            return this.textLayout!;
        }
        const { text, font, width, height, wrap, numLines, lineSpacing } = spec;
        const { lines, ellipsized } = wrap ? this.wrapLines(spec) : this.singleLine(spec);
        const stackHeight = (count: number) => count * (font.measureTextHeight() + lineSpacing) - lineSpacing;
        let boxWidth = width;
        if (width <= 0) {
            // Without a width a label is as wide as its whole text, with the parts that are not drawn.
            boxWidth = text.split("\n").reduce((total, part) => total + font.measureTextWidth(part).width, 0);
        } else if (!wrap) {
            boxWidth = lines[0].width;
        }
        this.textLayout = {
            spec,
            lines,
            textHeight: stackHeight(lines.length),
            width: boxWidth,
            // numLines reserves the height of its missing lines, and a label is at least one line tall.
            height: height > 0 ? height : stackHeight(Math.max(1, numLines, lines.length)),
            ellipsized,
        };
        return this.textLayout;
    }

    /** Without wrap only the text before the first newline is drawn. */
    private singleLine({ text, font, width, ellipsis }: TextSpec) {
        const line = font.measureText(text.split("\n", 1)[0].trimEnd(), Math.max(0, width), ellipsis);
        return { lines: [line], ellipsized: line.ellipsized };
    }

    /** Wraps the text and cuts the lines that `height`, or else `numLines` or `maxLines`, leaves out. */
    private wrapLines(spec: TextSpec) {
        const { font, width, height, numLines, maxLines, lineSpacing, displayPartialLines, ellipsis } = spec;
        const allLines = this.breakTextIntoLines(spec.text.trimEnd(), font, width);
        const advance = font.measureTextHeight() + lineSpacing;
        let limit = Number.POSITIVE_INFINITY;
        if (height > 0) {
            limit = displayPartialLines ? Math.ceil(height / advance) : Math.floor((height + lineSpacing) / advance);
        } else if (numLines > 0 || maxLines > 0) {
            limit = numLines > 0 ? numLines : maxLines;
        }
        if (advance <= 0 || allLines.length <= limit) {
            return { lines: allLines, ellipsized: false };
        }
        const lines = allLines.slice(0, limit);
        // Partial lines are clipped instead, and a single line that doesn't fit is not an ellipsized text.
        const ellipsized = !displayPartialLines && allLines.length > 1;
        const last = lines.at(-1);
        if (ellipsized && last) {
            const cut = font.fitPrefix(last.text, width, ellipsis).trimEnd() + ellipsis;
            lines[lines.length - 1] = { ...font.measureText(cut), ellipsized };
        }
        return { lines, ellipsized };
    }

    protected setEllipsized(ellipsized: boolean) {
        this.fields.get("istextellipsized")?.setValue(BrsBoolean.from(ellipsized));
    }
}
