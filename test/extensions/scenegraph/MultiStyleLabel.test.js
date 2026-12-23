const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot, brsValueOf } = scenegraph;
const { BrsDevice, BrsString, BrsBoolean, Int32, Float, RoArray, RoAssociativeArray } = core;

/** A float vector for translation/scale-style fields. */
function vector(values) {
    return new RoArray(values.map((v) => new Float(v)));
}

/** Minimal interpreter accepted by renderNode → renderChildren (never dereferenced when draw2D is absent). */
const fakeInterpreter = {};

/** Minimal fake interpreter accepted by getBoundingRect (mirrors SimpleLabel.test.js). */
const fakeObserverInterpreter = { environment: {}, inSubEnv: () => {} };

/**
 * Builds a `drawingStyles` AA: { styleName: { fontUri, fontSize, color } }.
 * Uses the RoAssociativeArray constructor (not .set) so keys keep their original
 * case — exactly how the interpreter builds AA literals. Reading these properties
 * must be case-insensitive (e.g. "fontUri", not "fonturi").
 */
function drawingStyles(styles) {
    const outerMembers = [];
    for (const [name, def] of Object.entries(styles)) {
        const innerMembers = [];
        if (def.fontUri !== undefined)
            innerMembers.push({ name: new BrsString("fontUri"), value: new BrsString(def.fontUri) });
        if (def.fontSize !== undefined)
            innerMembers.push({ name: new BrsString("fontSize"), value: new Int32(def.fontSize) });
        if (def.color !== undefined)
            innerMembers.push({ name: new BrsString("color"), value: new BrsString(def.color) });
        outerMembers.push({ name: new BrsString(name), value: new RoAssociativeArray(innerMembers) });
    }
    return new RoAssociativeArray(outerMembers);
}

/** Renders the label with a stub draw surface, capturing the font/color used per drawn span. */
function captureSpans(label) {
    const spans = [];
    const draw2D = {
        doDrawRotatedText(text, x, y, color, opacity, font, rotation) {
            if (text.trim() !== "") spans.push({ text, family: font.family, size: font.size, color });
        },
    };
    label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
    return spans;
}

beforeAll(() => {
    // MultiStyleLabel resolves its fonts from the common: volume; mount it once.
    const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
    BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
});

afterEach(() => {
    sgRoot.setFocused();
});

describe("MultiStyleLabel node", () => {
    test("is wired into the factory as a MultiStyleLabel subtype", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        expect(label).toBeDefined();
        expect(label.constructor.name).toBe("MultiStyleLabel");
        expect(label.nodeSubtype).toBe("MultiStyleLabel");
    });

    test("exposes the documented default fields, types and values", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        const fields = label.getNodeFields();

        const expected = [
            ["text", "string", ""],
            ["color", "color", 0xddddddff | 0], // stored as a signed 32-bit int
            ["horizAlign", "string", "left"],
            ["vertAlign", "string", "top"],
            ["width", "float", 0],
            ["height", "float", 0],
            ["numLines", "integer", 0],
            ["maxLines", "integer", 0],
            ["wrap", "boolean", false],
            ["ellipsizeOnBoundary", "boolean", false],
            ["isTextEllipsized", "boolean", false],
        ];
        for (const [name, type, value] of expected) {
            const field = fields.get(name.toLowerCase()); // the field map is keyed lowercase
            expect(field).toBeDefined();
            expect(field.getType()).toBe(type);
            expect(label.getValueJS(name)).toBe(value);
        }
        expect(fields.get("drawingstyles")).toBeDefined();
        expect(fields.get("drawingstyles").getType()).toBe("assocarray");
    });

    test("extends Group (inherits Group fields)", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        const fields = label.getNodeFields();
        for (const groupField of ["translation", "opacity", "visible", "rotation"]) {
            expect(fields.get(groupField.toLowerCase())).toBeDefined();
        }
    });

    test("round-trips drawingStyles as an associative array (keys keep their case)", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("drawingStyles", drawingStyles({ red: { fontSize: 36, color: "#FF0000FF" } }));
        const styles = label.getValueJS("drawingStyles");
        // AA literals from the interpreter preserve original key case.
        expect(styles.red.fontSize).toBe(36);
        expect(styles.red.color).toBe("#FF0000FF");
    });

    test("resolves each markup span to its style's font and color (case-insensitive keys)", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue(
            "drawingStyles",
            drawingStyles({
                default: { fontUri: "font:MediumSystemFont", color: "#FFFFFFFF" },
                title: { fontUri: "font:LargeSystemFont", color: "#00FF00FF" },
            })
        );
        label.setValue("text", new BrsString("body <title>BIG</title>"));
        const spans = captureSpans(label);

        const body = spans.find((s) => s.text === "body");
        const big = spans.find((s) => s.text === "BIG");
        expect(body).toBeDefined();
        expect(big).toBeDefined();
        // The styled span must pick up its own font (here a larger system font) and color.
        // A regression in key casing (reading `fonturi` instead of `fontUri`) collapses both
        // spans to the same default font/size, so these would be equal.
        expect(big.size).toBeGreaterThan(body.size);
        expect(big.color).toBe(0x00ff00ff | 0);
        expect(body.color).toBe(0xffffffff | 0);
    });

    test("measures markup text after a measure pass", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue(
            "drawingStyles",
            drawingStyles({
                default: { fontUri: "font:MediumSystemFont", color: "#FFFFFFFF" },
                red: { fontUri: "font:MediumSystemFont", color: "#FF0000FF" },
            })
        );
        label.setValue("text", new BrsString("Plain <red>Red text</red> tail"));
        const measured = label.getMeasured();
        expect(measured.width).toBeGreaterThan(0);
        expect(measured.height).toBeGreaterThan(0);
    });

    test("renders mixed styles without a draw surface for every alignment", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue(
            "drawingStyles",
            drawingStyles({ default: { fontUri: "font:SmallSystemFont" }, big: { fontUri: "font:LargeSystemFont" } })
        );
        label.setValue("text", new BrsString("small <big>BIG</big> small"));
        for (const h of ["left", "center", "right"]) {
            for (const v of ["top", "center", "bottom"]) {
                label.setValue("horizAlign", new BrsString(h));
                label.setValue("vertAlign", new BrsString(v));
                expect(() => label.renderNode(fakeInterpreter, [0, 0], 0, 1)).not.toThrow();
            }
        }
    });

    test("grows a line's height to make room for a larger inline span (baseline stacking)", () => {
        const small = SGNodeFactory.createNode("MultiStyleLabel");
        small.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:SmallSystemFont" } }));
        small.setValue("text", new BrsString("small text only"));
        const smallHeight = small.getMeasured().height;

        const big = SGNodeFactory.createNode("MultiStyleLabel");
        big.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:LargeSystemFont" } }));
        big.setValue("text", new BrsString("big text only"));
        const bigHeight = big.getMeasured().height;

        const mixed = SGNodeFactory.createNode("MultiStyleLabel");
        mixed.setValue(
            "drawingStyles",
            drawingStyles({ default: { fontUri: "font:SmallSystemFont" }, big: { fontUri: "font:LargeSystemFont" } })
        );
        mixed.setValue("text", new BrsString("small <big>BIG</big> small"));
        // A single line containing a larger span grows to that span's line height (so it has
        // room), rather than staying at the small base height.
        expect(bigHeight).toBeGreaterThan(smallHeight);
        expect(mixed.getMeasured().height).toBe(bigHeight);
    });

    test("ellipsizes a single line that overflows a fixed width", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:MediumSystemFont" } }));
        label.setValue("width", new Int32(60));
        label.setValue("text", new BrsString("This text is far too long to ever fit in sixty pixels"));
        label.getMeasured();
        expect(label.getValueJS("isTextEllipsized")).toBe(true);
    });

    test("wraps text across multiple lines when wrap is true", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:MediumSystemFont" } }));
        label.setValue("width", new Int32(120));
        label.setValue("wrap", BrsBoolean.True);
        label.setValue("text", new BrsString("one two three four five six seven eight nine ten"));
        const measured = label.getMeasured();
        // More than one line tall: total height exceeds a single line's height.
        const oneLine = SGNodeFactory.createNode("MultiStyleLabel");
        oneLine.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:MediumSystemFont" } }));
        oneLine.setValue("text", new BrsString("one"));
        expect(measured.height).toBeGreaterThan(oneLine.getMeasured().height);
    });

    /**
     * Regression (see Label.test.js): a detached, explicitly sized label queried with
     * boundingRect() during an active render pass must report its explicit size — getMeasured
     * keeps rectToParent/rectToScene in sync with rectLocal instead of leaving them at zero.
     */
    test("detached sized MultiStyleLabel reports its explicit size from boundingRect() mid-render", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:MediumSystemFont" } }));
        label.setValue("width", new Int32(56));
        label.setValue("height", new Int32(56));

        sgRoot.rendering = true;
        try {
            const rect = label.getBoundingRect("toParent", fakeObserverInterpreter);
            expect(rect.width).toBe(56);
            expect(rect.height).toBe(56);
        } finally {
            sgRoot.rendering = false;
        }
    });
});

/** Line layout measured on a device with test/simulator/probes/label-newline-probe (#1398). */
describe("MultiStyleLabel lines", () => {
    // ceil(ascent) + ceil(descent) + 1 of the bundled font (RoFont.measureTextHeight): the FHD
    // SmallSystemFont gives the device's 35 / 82 / 129 for 1 / 2 / 3 lines in the probe.
    const LINE = 24; // SmallSystemFont in HD
    const BIG = 32; // LargeSystemFont in HD
    const GAP = 8;
    const LONG = "A line that is far too long to fit the width";

    /** Renders the text in SmallSystemFont and returns the drawn lines, top to bottom. */
    function layout(text, fields = {}) {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue(
            "drawingStyles",
            drawingStyles({ default: { fontUri: "font:SmallSystemFont" }, big: { fontUri: "font:LargeSystemFont" } })
        );
        for (const [name, value] of Object.entries(fields)) {
            label.setValue(name, brsValueOf(value));
        }
        label.setValue("text", new BrsString(text));
        const lines = new Map();
        const clips = [];
        const draw2D = {
            doDrawRotatedText(token, x, y, color, opacity, font) {
                const top = Math.round(y + font.getBaselineOffset());
                const line = lines.get(top) ?? { text: "", x, y };
                line.text += token;
                lines.set(top, line);
            },
            pushClip: (rect) => clips.push(rect),
            popClip: () => clips.push("pop"),
        };
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
        const { width, height } = label.getMeasured();
        const drawn = [...lines.values()];
        return {
            texts: drawn.map((line) => line.text),
            tops: drawn.map((line) => Math.round(line.y)),
            lefts: drawn.map((line) => line.x),
            ellipsized: label.getValueJS("isTextEllipsized"),
            width,
            height,
            clips,
        };
    }

    test.each([{}, { width: 300 }, { width: 300, wrap: true }, { wrap: true }])(
        "draws a line per newline with %j",
        (fields) => {
            const { texts, tops, height, ellipsized } = layout("One\nTwo\nThree", fields);
            expect(texts).toEqual(["One", "Two", "Three"]);
            expect(tops).toEqual([0, LINE + GAP, 2 * (LINE + GAP)]);
            expect(height).toBe(3 * LINE + 2 * GAP);
            expect(ellipsized).toBe(false);
        }
    );

    test("draws text at the same height as a Label", () => {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:SmallSystemFont"));
        label.setValue("text", new BrsString("One"));
        let labelY;
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, {
            doDrawRotatedText: (_text, _x, y) => {
                labelY = y;
            },
        });
        expect(layout("One").tops[0]).toBe(Math.round(labelY));
    });

    test("without wrap each line is ellipsized on its own", () => {
        const { texts, ellipsized, height } = layout(`${LONG}\nTwo\n${LONG}`, { width: 200 });
        expect(texts).toHaveLength(3);
        expect(texts[0]).toMatch(/^A line.*\.\.\.$/);
        expect(texts[1]).toBe("Two");
        expect(texts[2]).toBe(texts[0]);
        expect(ellipsized).toBe(true);
        expect(height).toBe(3 * LINE + 2 * GAP);
    });

    test("keeps empty lines, and a trailing newline adds only the gap", () => {
        expect(layout("One\n\nThree").tops).toEqual([0, 2 * (LINE + GAP)]);
        expect(layout("\nTwo").tops).toEqual([LINE + GAP]);
        expect(layout("One\n").height).toBe(LINE + GAP);
        expect(layout("One\n\n").height).toBe(2 * (LINE + GAP));
        expect(layout("\n").height).toBe(LINE + GAP);
    });

    test("the gap of a trailing newline moves aligned text up without clipping it", () => {
        const { tops, clips } = layout("One\n", { height: LINE + 2, vertAlign: "bottom" });
        expect(tops).toEqual([2 - GAP]);
        expect(clips).toEqual([]);
    });

    test("each line is as tall as its own tallest span", () => {
        expect(layout("One\n<big>Two</big>").height).toBe(LINE + GAP + BIG);
        expect(layout("<big>One</big>\nTwo").height).toBe(BIG + GAP + LINE);
    });

    test("numLines and maxLines cut lines without an ellipsis", () => {
        for (const fields of [{ numLines: 2 }, { maxLines: 2 }, { maxLines: 2, width: 300, wrap: true }]) {
            const { texts, ellipsized } = layout("One\nTwo\nThree", fields);
            expect(texts).toEqual(["One", "Two"]);
            expect(ellipsized).toBe(false);
        }
        const wrapped = layout(LONG, { width: 200, wrap: true, maxLines: 1 });
        expect(wrapped.texts).toHaveLength(1);
        expect(wrapped.texts[0]).not.toContain("...");
        expect(wrapped.ellipsized).toBe(false);
    });

    test("numLines reserves the height of its missing lines, and the text aligns within it", () => {
        const full = 3 * LINE + 2 * GAP;
        expect(layout("One\nTwo", { numLines: 3 }).height).toBe(full);
        expect(layout("One\nTwo", { numLines: 3, vertAlign: "bottom" }).tops).toEqual([LINE + GAP, 2 * (LINE + GAP)]);
        expect(layout("One\n<big>Two</big>", { numLines: 3 }).height).toBe(LINE + 2 * (GAP + BIG));
    });

    test("height draws only the lines that fit whole", () => {
        const two = 2 * LINE + GAP;
        expect(layout("One\nTwo\nThree", { height: two }).texts).toEqual(["One", "Two"]);
        expect(layout("One\nTwo\nThree", { height: two - 1 }).texts).toEqual(["One"]);
        expect(layout("One\n<big>Two</big>", { height: two }).texts).toEqual(["One"]);
        const none = layout("One", { height: LINE - 1 });
        expect(none.texts).toEqual([]);
        expect(none.height).toBe(LINE - 1);
    });

    test("height ellipsizes only text cut in the middle of a wrapped paragraph", () => {
        const fields = { width: 200, wrap: true, height: LINE };
        expect(layout(LONG, fields).texts[0]).toMatch(/\.\.\.$/);
        expect(layout(LONG, fields).ellipsized).toBe(true);
        expect(layout("One\nTwo", fields).texts).toEqual(["One"]);
        expect(layout("One\nTwo", fields).ellipsized).toBe(false);
    });

    test("lines are aligned as one block, and the ones that end below the height are not drawn", () => {
        const text = "One\nTwo\nThree";
        const height = 2 * LINE + GAP;
        const bottom = layout(text, { height, vertAlign: "bottom" });
        expect(bottom.texts).toEqual(["One", "Two", "Three"]);
        expect(bottom.tops).toEqual([-LINE - GAP, 0, LINE + GAP]);
        expect(bottom.clips).toEqual([]);
        expect(layout(text, { height, vertAlign: "center" }).texts).toEqual(["One", "Two"]);
        expect(layout("One", { height: 10, vertAlign: "bottom" }).tops).toEqual([10 - LINE]);
        expect(layout("One", { height: 10, vertAlign: "center" }).texts).toEqual([]);
    });

    test("a wrapped paragraph cut by the height keeps the paragraphs after it", () => {
        const fields = { width: 200, wrap: true, vertAlign: "bottom" };
        const { texts, tops, ellipsized } = layout(`${LONG}\nTwo\nThree`, { ...fields, height: LINE + GAP });
        expect(texts).toEqual([expect.stringMatching(/^A line.*\S\.\.\.$/), "Two", "Three"]);
        expect(tops.at(-1)).toBe(GAP);
        expect(ellipsized).toBe(true);
        expect(layout(`One\n${LONG}`, { ...fields, height: LINE }).texts[1]).toMatch(/\.\.\.$/);
    });

    test("a wrapped line is not ellipsized when only spaces don't fit in the height", () => {
        const fields = { width: layout("One").width + 1, height: LINE + 2, wrap: true };
        expect(layout("One ", fields)).toMatchObject({ texts: ["One"], ellipsized: false });
        expect(layout("One \nTwo", fields)).toMatchObject({ texts: ["One"], ellipsized: false });
        expect(layout("One ", { ...fields, vertAlign: "bottom" }).tops).toEqual([2]);
    });

    test("spaces before the ellipsis are dropped", () => {
        for (const ellipsizeOnBoundary of [false, true]) {
            const fields = { width: layout("One      ...").width, ellipsizeOnBoundary };
            expect(layout("One          Two", fields).texts).toEqual(["One..."]);
        }
    });

    test("displayPartialLines draws the lines that touch the height, clipped and aligned as a whole", () => {
        const fields = { width: 300, height: 50, displayPartialLines: true };
        const top = layout("One\nTwo\nThree", fields);
        expect(top.texts).toEqual(["One", "Two"]);
        expect(top.height).toBe(50);
        expect(top.clips).toEqual([{ x: 0, y: 0, width: 300, height: 50 }, "pop"]);
        const bottom = layout("One\nTwo\nThree", { ...fields, vertAlign: "bottom" });
        expect(bottom.texts).toEqual(["Two", "Three"]);
        expect(bottom.tops.at(-1)).toBe(50 - LINE);
    });

    test("a rotated label turns its lines and spans around its origin as one block", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:SmallSystemFont" } }));
        label.setValue("rotation", new Float(-Math.PI / 2)); // clockwise: the next line goes to the left
        label.setValue("translation", vector([100, 50]));
        label.setValue("text", new BrsString("One two\nThree"));
        const drawn = {};
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, {
            doDrawRotatedText: (text, x, y) => {
                drawn[text] = [x, y];
            },
        });
        expect(drawn.One[0]).toBeCloseTo(100);
        expect(drawn.One[1]).toBeCloseTo(50);
        expect(drawn.two[0]).toBeCloseTo(100);
        expect(drawn.two[1]).toBeCloseTo(50 + layout("One ").width);
        expect(drawn.Three[0]).toBeCloseTo(100 - LINE - GAP);
        expect(drawn.Three[1]).toBeCloseTo(50);
    });

    test("displayPartialLines clips a rotated label to its upright bounding box", () => {
        const fields = { width: 300, height: 50, displayPartialLines: true, rotation: -Math.PI / 2 };
        const { texts, clips } = layout("One\nTwo\nThree", fields);
        const [clip, pop] = clips;
        expect(texts.join("")).toBe("OneTwoThree");
        expect(clip.x).toBeCloseTo(-50);
        expect(clip.y).toBeCloseTo(0);
        expect(clip.width).toBeCloseTo(50);
        expect(clip.height).toBeCloseTo(300);
        expect(pop).toBe("pop");
    });

    test("displayPartialLines without a width or a height draws nothing, but measures the text", () => {
        for (const fields of [{ width: 300 }, { height: 50 }, {}]) {
            const { texts, height } = layout("One", { ...fields, displayPartialLines: true });
            expect(texts).toEqual([]);
            expect(height).toBe(fields.height ?? LINE);
        }
    });

    test("a trailing newline counts as a line without height", () => {
        expect(layout("One\n", { numLines: 1 }).height).toBe(LINE);
        expect(layout("One\n", { maxLines: 1 }).height).toBe(LINE);
        expect(layout("One\n", { numLines: 2 }).height).toBe(LINE + GAP);
        expect(layout("One\n", { numLines: 3 }).height).toBe(LINE + 2 * GAP);
    });

    test("spaces at the end don't make a line overflow", () => {
        const { width } = layout("One Two");
        const spaced = layout("One Two    ");
        const fields = { width: width + 1, horizAlign: "right" };
        const { texts, lefts, ellipsized, width: measured } = layout("One Two    ", fields);
        expect(texts[0].trimEnd()).toBe("One Two");
        expect(ellipsized).toBe(false);
        // They still count for the alignment, so the text starts left of the box.
        expect(measured).toBe(fields.width);
        expect(lefts[0]).toBeCloseTo(fields.width - spaced.width);
    });

    test("a wrapped line drops the one space it breaks at", () => {
        const space = layout("a b").width - layout("ab").width;
        const one = layout("One").width;
        const fields = { width: one + 5 * space, wrap: true, horizAlign: "right" };
        expect(layout("One Two", fields).lefts[0]).toBeCloseTo(5 * space, 0);
        expect(layout("One    Two", fields).lefts[0]).toBeCloseTo(2 * space, 0);
    });

    test("spaces that don't fit on a wrapped line only leave an empty line at the end of a paragraph", () => {
        const fields = { width: layout("Two").width + 1, wrap: true };
        expect(layout("One    Two", fields).tops).toEqual([0, LINE + GAP]);
        expect(layout("One    \nTwo", fields).tops).toEqual([0, 2 * (LINE + GAP)]);
        expect(layout("One    ", fields).height).toBe(2 * LINE + GAP);
    });

    test("without a width, lines align to the widest one", () => {
        const { lefts, width } = layout("One\nTwo longer", { horizAlign: "right" });
        expect(lefts[1]).toBe(0);
        expect(lefts[0]).toBeCloseTo(width - layout("One").width);
    });
});

/**
 * Regression: `scale` used to be a no-op on MultiStyleLabel (it extends Group directly with its
 * own renderNodeContent/renderLabel, bypassing Group.drawText's scale bracket and never calling
 * Group.applyScale for its bounding rect). Fixed the same way as Label: Group.withScale pushed
 * once around the whole multi-line/multi-token draw loop, and Group.applyScale folded into the
 * rect passed to updateBoundingRects.
 */
describe("MultiStyleLabel scale", () => {
    function styledLabel({ scale, translation = [0, 0] } = {}) {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("drawingStyles", drawingStyles({ default: { fontUri: "font:MediumSystemFont" } }));
        label.setValue("translation", vector(translation));
        if (scale) label.setValue("scale", vector(scale));
        label.setValue("text", new BrsString("hello <b>world</b>"));
        return label;
    }

    test("scale=[0,0] pushes a scale bracket once for the whole block, around the node's own translation", () => {
        const label = styledLabel({ scale: [0, 0], translation: [10, 20] });
        const calls = [];
        const draw2D = {
            pushScale(pivotX, pivotY, scaleX, scaleY) {
                calls.push(["push", pivotX, pivotY, scaleX, scaleY]);
                return true;
            },
            popScale() {
                calls.push(["pop"]);
            },
            doDrawRotatedText(text) {
                if (text.length > 0) calls.push(["draw", text]);
            },
        };
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);

        expect(calls[0]).toEqual(["push", 10, 20, 0, 0]);
        expect(calls.filter((c) => c[0] === "draw").length).toBeGreaterThan(1); // multiple tokens
        expect(calls.at(-1)).toEqual(["pop"]);
    });

    test("scale=[1,1] (default) never calls pushScale/popScale", () => {
        const label = styledLabel();
        const draw2D = { doDrawRotatedText() {} };
        expect(() => label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D)).not.toThrow();
    });

    test("scale=[0,0] collapses the reported boundingRect", () => {
        const label = styledLabel({ scale: [0, 0], translation: [10, 20] });
        const draw2D = {
            doDrawRotatedText() {},
            pushScale() {
                return true;
            },
            popScale() {},
        };
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);

        const rect = label.getBoundingRect("toParent", fakeObserverInterpreter);
        expect(rect.width).toBe(0);
        expect(rect.height).toBe(0);
    });
});
