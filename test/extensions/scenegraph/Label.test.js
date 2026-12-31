const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot, brsValueOf } = scenegraph;
const { BrsDevice, BrsString, BrsBoolean, Float, Int32, RoArray } = core;

/** Minimal interpreter accepted by renderNode → renderChildren (never dereferenced when draw2D is absent). */
const fakeInterpreter = {};

/** Minimal fake interpreter accepted by getBoundingRect (mirrors SimpleLabel.test.js). */
const fakeObserverInterpreter = { environment: {}, inSubEnv: () => {} };

/** A float vector for translation-style fields. */
function vector(values) {
    return new RoArray(values.map((v) => new Float(v)));
}

/** Renders the label with a stub draw surface, capturing the y of each non-blank drawn line. */
function captureLineYs(label) {
    const ys = [];
    const draw2D = {
        doDrawRotatedText(text, x, y) {
            if (text.trim() !== "") ys.push(y);
        },
    };
    label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
    return ys;
}

/** Renders the label with a stub draw surface, capturing the text of each drawn line, in order. */
function captureLineTexts(label) {
    const texts = [];
    const draw2D = {
        doDrawRotatedText(text) {
            texts.push(text);
        },
    };
    label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
    return texts;
}

/** A long string that wraps to multiple lines at a narrow width. */
const LONG_TEXT =
    "The quick brown fox jumps over the lazy dog while the lazy dog sleeps soundly in the warm afternoon sun.";

beforeAll(() => {
    // Label resolves its font from the common: volume; mount it once.
    const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
    BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
});

describe("Label node wrap/vertAlign", () => {
    afterEach(() => {
        sgRoot.setFocused();
    });

    function wrappingLabel({ vertAlign = "top", height, translation = [0, 0], lineSpacing }) {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:MediumSystemFont"));
        label.setValue("width", new Float(400));
        label.setValue("wrap", BrsBoolean.True);
        label.setValue("vertAlign", new BrsString(vertAlign));
        label.setValue("translation", vector(translation));
        if (height !== undefined) label.setValue("height", new Float(height));
        if (lineSpacing !== undefined) label.setValue("lineSpacing", new Float(lineSpacing));
        label.setValue("text", new BrsString(LONG_TEXT));
        return label;
    }

    /**
     * Regression: a wrapping Label with no explicit height (height=0) and vertAlign="bottom"
     * must NOT shift its text up by the rendered text height. Roku's LabelBase spec: when
     * height, numLines and maxLines are all zero the computed height equals the rendered text
     * height, so every vertAlign value renders identically. The bug shifted the text up by the
     * full text height, drawing it above its own origin and overlapping the node above it.
     */
    test("wrap + height=0 ignores vertAlign (bottom draws at the same y as top)", () => {
        const topYs = captureLineYs(wrappingLabel({ vertAlign: "top", translation: [0, 100] }));
        const bottomYs = captureLineYs(wrappingLabel({ vertAlign: "bottom", translation: [0, 100] }));

        expect(topYs.length).toBeGreaterThan(1); // actually wrapped
        expect(bottomYs.length).toBe(topYs.length);
        // First line starts at the translation y, not shifted up by the text height.
        expect(topYs[0]).toBeCloseTo(100, 5);
        expect(bottomYs[0]).toBeCloseTo(topYs[0], 5);
    });

    /**
     * When height is explicitly larger than the rendered text, vertAlign still applies:
     * "bottom" pushes the text down within the taller box.
     */
    test("wrap + explicit height honors vertAlign=bottom", () => {
        const topYs = captureLineYs(wrappingLabel({ vertAlign: "top", height: 600 }));
        const bottomYs = captureLineYs(wrappingLabel({ vertAlign: "bottom", height: 600 }));

        expect(topYs[0]).toBeCloseTo(0, 5);
        expect(bottomYs[0]).toBeGreaterThan(topYs[0]);
    });

    test("without wrap only the text before the first newline is drawn and ellipsized", () => {
        const draw = (text) => {
            const label = SGNodeFactory.createNode("Label");
            label.setValue("width", new Float(200));
            label.setValue("text", new BrsString(text));
            return { texts: captureLineTexts(label), ellipsized: label.getValueJS("isTextEllipsized") };
        };
        const long = "A line that is far too long to fit the width";
        expect(draw("One\nTwo")).toEqual({ texts: ["One"], ellipsized: false });
        expect(draw(`One\n${long}`)).toEqual({ texts: ["One"], ellipsized: false });
        expect(draw(`${long}\nTwo`).ellipsized).toBe(true);
    });

    /**
     * Regression: wrap="true" must break on an embedded chr(10) even when the whole string
     * (newlines and all) measures narrower than the label's width. The reference is explicit:
     * "Each newline character in the text results in a new line of text." `breakTextIntoLines`
     * had a single-line fast path (skip word-splitting when the full text already fits the box)
     * that measured the newline characters as ordinary — near-zero-width — glyphs instead of
     * treating them as forced breaks, so short multi-line text (e.g. a handful of short chat/log
     * lines appended with chr(10), each individually much narrower than the box) rendered as one
     * run-together line. It only "worked" once accumulated text grew wide enough to overflow the
     * box and fall through to the real word-wrap loop below, which already handled "\n" correctly
     * — matching the reported symptom exactly (fine once wrapping kicks in, broken before that).
     */
    test("wrap + short text still breaks on embedded newlines", () => {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:MediumSystemFont"));
        label.setValue("width", new Float(400));
        label.setValue("wrap", BrsBoolean.True);
        label.setValue("text", new BrsString("line one\nline two\nline three"));

        const texts = captureLineTexts(label);
        expect(texts).toEqual(["line one", "line two", "line three"]);

        const ys = captureLineYs(label);
        expect(new Set(ys).size).toBe(3); // three distinct line positions, not stacked on one y
    });

    /**
     * The measured multi-line height must include inter-line lineSpacing, matching the draw
     * loop (which advances by lineHeight + lineSpacing between lines). Otherwise a LayoutGroup
     * stacking children below a wrapped Label uses an under-measured height and overlaps them.
     */
    test("measured wrap height includes (N-1) * lineSpacing", () => {
        const label = wrappingLabel({ lineSpacing: 20 });

        // Count the wrapped lines via the draw pass.
        const lineCount = captureLineYs(label).length;
        expect(lineCount).toBeGreaterThan(1);

        const font = label.getValue("font").createDrawFont();
        const lineHeight = font.measureTextHeight();
        const expected = lineCount * lineHeight + (lineCount - 1) * 20;

        const measured = label.getMeasured();
        expect(measured.height).toBeCloseTo(expected, 5);
    });

    /**
     * Regression: a detached Label given explicit width/height (text not yet set) must report
     * that size from boundingRect() even when queried during an active render pass. Apps center
     * an overlay label over an icon by reading boundingRect() right after setting width/height
     * and before appendChild; when that code runs inside a render (e.g. an item component
     * created mid-frame), getBoundingRect skips the layout refresh and its measuring fallback
     * (rectLocal is already populated by getMeasured), so getMeasured itself must keep
     * rectToParent/rectToScene in sync with rectLocal rather than leaving them at zero —
     * otherwise the app's centering math places the label's top-left at the icon's center.
     */
    test("detached sized Label reports its explicit size from boundingRect() mid-render", () => {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:SmallestSystemFont"));
        label.setValue("horizAlign", new BrsString("center"));
        label.setValue("vertAlign", new BrsString("center"));
        label.setValue("width", new Float(56));
        label.setValue("height", new Float(56));
        // NOT appended to any parent; text not set — exactly the eager-measure scenario.

        sgRoot.rendering = true;
        try {
            const rect = label.getBoundingRect("toParent", fakeObserverInterpreter);
            expect(rect.width).toBe(56);
            expect(rect.height).toBe(56);
            const scene = label.getBoundingRect("toScene", fakeObserverInterpreter);
            expect(scene.width).toBe(56);
            expect(scene.height).toBe(56);
        } finally {
            sgRoot.rendering = false;
        }

        // Outside a render pass the same query must also return the explicit size.
        const rect = label.getBoundingRect("toParent", fakeObserverInterpreter);
        expect(rect.width).toBe(56);
        expect(rect.height).toBe(56);
    });

    test("detached sized Label boundingRect() carries its translation into parent space", () => {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:SmallestSystemFont"));
        label.setValue("translation", vector([10, 20]));
        label.setValue("width", new Float(56));
        label.setValue("height", new Float(56));

        sgRoot.rendering = true;
        try {
            expect(label.getBoundingRect("toParent", fakeObserverInterpreter)).toEqual({
                x: 10,
                y: 20,
                width: 56,
                height: 56,
            });
        } finally {
            sgRoot.rendering = false;
        }
    });
});

/**
 * Regression: `scale` used to be a no-op on drawn text (it was only ever applied to Poster-style
 * bitmap drawing), so a component hiding a Label via `scale=[0,0]` when unfocused — the idiomatic
 * Roku show/hide pattern used by many apps' focus-driven buttons — rendered the label at full size
 * regardless of scale. Fixed by wrapping the (unmodified) draw call in a division-free
 * translate/scale/translate-back bracket (IfDraw2D.pushScale/popScale).
 */
describe("Label node scale", () => {
    afterEach(() => {
        sgRoot.setFocused();
    });

    function textLabel({ scale, translation = [0, 0], text = "hello", horizAlign = "left" } = {}) {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:MediumSystemFont"));
        label.setValue("translation", vector(translation));
        label.setValue("horizAlign", new BrsString(horizAlign));
        if (scale !== undefined) label.setValue("scale", vector(scale));
        label.setValue("text", new BrsString(text));
        return label;
    }

    test("scale=[0,0] pushes a scale bracket (around the node's translated origin) before drawing, then pops it", () => {
        const label = textLabel({ scale: [0, 0], translation: [10, 20] });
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
                calls.push(["draw", text]);
            },
        };
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);

        expect(calls[0]).toEqual(["push", 10, 20, 0, 0]);
        expect(calls[1][0]).toBe("draw");
        expect(calls[2]).toEqual(["pop"]);
    });

    test("scale=[1,1] (default) never calls pushScale/popScale", () => {
        const label = textLabel();
        // Deliberately omits pushScale/popScale, mirroring existing minimal draw2D stubs
        // elsewhere in this file (e.g. captureLineYs) — a default-scale node must not call them.
        const draw2D = { doDrawRotatedText() {} };
        expect(() => label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D)).not.toThrow();
    });

    test("a wrapping multi-line Label pushes the scale bracket once for the whole block, not per line", () => {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:MediumSystemFont"));
        label.setValue("width", new Float(400));
        label.setValue("wrap", BrsBoolean.True);
        label.setValue("scale", vector([2, 2]));
        label.setValue("text", new BrsString(LONG_TEXT));

        let pushCount = 0;
        let popCount = 0;
        let drawCount = 0;
        const draw2D = {
            pushScale() {
                pushCount++;
                return true;
            },
            popScale() {
                popCount++;
            },
            doDrawRotatedText(text) {
                if (text.trim() !== "") drawCount++;
            },
        };
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);

        expect(drawCount).toBeGreaterThan(1); // actually wrapped into multiple lines
        expect(pushCount).toBe(1);
        expect(popCount).toBe(1);
    });

    test("scale does not affect measured size (getMeasured)", () => {
        const unscaled = textLabel().getMeasured();
        const shrunk = textLabel({ scale: [0, 0] }).getMeasured();
        const grown = textLabel({ scale: [2, 2] }).getMeasured();

        expect(shrunk.width).toBeCloseTo(unscaled.width, 5);
        expect(shrunk.height).toBeCloseTo(unscaled.height, 5);
        expect(grown.width).toBeCloseTo(unscaled.width, 5);
        expect(grown.height).toBeCloseTo(unscaled.height, 5);
    });
});

/**
 * Integration regression, reproducing the reported shape: a custom "button" component (a Group
 * wrapping a fixed-width Rectangle background that stays present, plus a Label collapsed via
 * `scale=[0,0]` — TextIconButton's exact pattern, with a Rectangle standing in for its Poster
 * background) placed inside an outer horizontal LayoutGroup (TransportButtons). Before this fix,
 * the collapsed Label still contributed its full unscaled text width to the button's own reported
 * footprint, so the outer LayoutGroup spaced buttons as if every label were shown even when none
 * had focus.
 */
describe("LayoutGroup spacing reflects a button whose label is collapsed via scale", () => {
    afterEach(() => {
        sgRoot.setFocused();
    });

    function button({ bgWidth, labelScale, text = "Feedback" }) {
        const group = SGNodeFactory.createNode("Group");
        const bg = SGNodeFactory.createNode("Rectangle");
        bg.setValue("width", new Float(bgWidth));
        bg.setValue("height", new Float(60));
        group.appendChildToParent(bg);

        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:MediumSystemFont"));
        label.setValue("translation", vector([10, 20]));
        label.setValue("scale", vector(labelScale));
        label.setValue("text", new BrsString(text));
        group.appendChildToParent(label);

        return group;
    }

    test("a button with its label collapsed reports a footprint close to its background, not its label text", () => {
        const focusedButton = button({ bgWidth: 160, labelScale: [1, 1] });
        const collapsedButton = button({ bgWidth: 40, labelScale: [0, 0] });

        const row = SGNodeFactory.createNode("LayoutGroup");
        row.setValue("layoutDirection", new BrsString("horiz"));
        row.setValue("itemSpacings", vector([20]));
        row.appendChildToParent(focusedButton);
        row.appendChildToParent(collapsedButton);

        const draw2D = {
            doDrawRotatedText() {},
            doDrawRotatedRect() {},
            pushScale() {
                return true;
            },
            popScale() {},
        };
        row.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);

        // The collapsed button must be packed right after the focused one's background width
        // (160) plus the item spacing (20) — NOT pushed out by "Feedback"'s full text width,
        // which is comfortably wider than the 40px background alone.
        expect(collapsedButton.getValueJS("translation")[0]).toBeCloseTo(180, 5);
    });
});

/** Label layout measured on a device with test/simulator/probes/label-newline-probe (#1400). */
describe("Label layout", () => {
    // SmallSystemFont in HD: the bundled 22 px font's ceil(ascent) + ceil(descent) + 1 = 18 + 5 + 1
    // (RoFont.measureTextHeight); in FHD (33 px) it gives the device's 35 / 82 / 129 for 1 / 2 / 3 lines.
    const LINE = 24;
    const GAP = 8; // the default lineSpacing in HD
    const LONG = "A line that is far too long to fit the width";

    afterEach(() => {
        sgRoot.setFocused();
    });

    function layout(text, fields = {}) {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:SmallSystemFont"));
        for (const [name, value] of Object.entries(fields)) {
            label.setValue(name, brsValueOf(value));
        }
        label.setValue("text", new BrsString(text));
        const drawn = [];
        const clips = [];
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, {
            doDrawRotatedText: (line, x, y) => line && drawn.push({ line, x, y }),
            pushClip: (rect) => clips.push(rect),
            popClip: () => clips.push("pop"),
        });
        const { width, height } = label.rectToParent;
        return {
            texts: drawn.map(({ line }) => line),
            lefts: drawn.map(({ x }) => x),
            tops: drawn.map(({ y }) => y),
            ellipsized: label.getValueJS("isTextEllipsized"),
            width,
            height,
            clips,
        };
    }

    const stack = (lines, gap = GAP) => lines * LINE + (lines - 1) * gap;

    test.each([
        ["without wrap", "One", {}],
        ["with the text after a newline not drawn", "One\nTwo", { width: 300 }],
        ["with wrap", LONG, { width: 300, wrap: true }],
        ["with a trailing newline", "One\n", { width: 300, wrap: true }],
        ["with wrap and no width", "One", { wrap: true }],
        ["without text", "", { width: 300 }],
        ["with wrap and no text", "", { width: 300, wrap: true }],
    ])("numLines reserves the height of its lines %s", (_name, text, fields) => {
        expect(layout(text, { ...fields, numLines: 3 }).height).toBe(stack(3));
        expect(layout(text, { ...fields, numLines: 3, maxLines: 1 }).height).toBe(stack(3));
        expect(layout(text, { ...fields, numLines: 3, lineSpacing: 30 }).height).toBe(stack(3, 30));
        expect(layout(text, { ...fields, numLines: 3, height: 50 }).height).toBe(50);
    });

    test("vertAlign works within the reserved height", () => {
        expect(layout("One", { numLines: 3, vertAlign: "bottom" }).tops).toEqual([stack(3) - LINE]);
        expect(layout("One", { numLines: 3, vertAlign: "center" }).tops).toEqual([(stack(3) - LINE) / 2]);
        const wrapped = layout("One\nTwo", { width: 300, wrap: true, numLines: 3, vertAlign: "bottom" });
        expect(wrapped.tops).toEqual([LINE + GAP, 2 * (LINE + GAP)]);
    });

    test("without a width the label is as wide as its whole text", () => {
        const width = layout("One").width + layout("Two longer").width;
        const { texts, width: measured, height } = layout("One\nTwo longer");
        expect(texts).toEqual(["One"]);
        expect(measured).toBe(width);
        expect(height).toBe(LINE);
        const wrapped = layout("One\nTwo longer", { wrap: true });
        expect(wrapped).toMatchObject({ texts: [], width, height: LINE, ellipsized: false });
        expect(layout("One    ").width).toBeGreaterThan(layout("One").width);
    });

    test("wrapped text drops newlines and spaces at its end", () => {
        for (const text of ["One\n", "One\n\n", "One\n \n", "\n", ""]) {
            expect(layout(text, { width: 300, wrap: true }).height).toBe(LINE);
        }
        expect(layout("One\n", { width: 300, wrap: true, maxLines: 1 }).ellipsized).toBe(false);
        expect(layout("One\n\nThree", { width: 300, wrap: true }).height).toBe(stack(3));
        expect(layout("\nTwo", { width: 300, wrap: true }).tops).toEqual([LINE + GAP]);
    });

    test("spaces at the end are ignored by the alignment and the ellipsis", () => {
        const { width } = layout("One Two");
        expect(layout("One Two    ", { width })).toMatchObject({ texts: ["One Two"], ellipsized: false });
        const { lefts } = layout("One    \nTwo", { width: 300, horizAlign: "right" });
        expect(lefts).toEqual([300 - layout("One").width]);
    });

    test("spaces before the ellipsis are dropped", () => {
        const { width } = layout("One      ...");
        expect(layout("One          Two", { width }).texts).toEqual(["One..."]);
    });

    test("a wrapped line drops the one space it breaks at, and the spaces that don't fit", () => {
        const fields = { width: layout("Two").width + 1, wrap: true };
        expect(layout("One Two", fields).texts).toEqual(["One", "Two"]);
        expect(layout("One    Two", fields).texts).toEqual(["One", "Two"]);
        expect(layout("One    \nTwo", fields).tops).toEqual([0, 2 * (LINE + GAP)]);
        const wider = { width: layout("One    ").width + 1, wrap: true };
        expect(layout("One    Two", wider).texts).toEqual(["One   ", "Two"]);
        expect(layout("One\n    Two", { width: 300, wrap: true }).texts).toEqual(["One", "    Two"]);
    });

    test("a height smaller than a line is the height of the label, and the text is aligned in it", () => {
        expect(layout("One", { width: 300, height: 10 })).toMatchObject({ height: 10, tops: [0], clips: [] });
        expect(layout("One", { width: 300, height: 10, vertAlign: "bottom" }).tops).toEqual([10 - LINE]);
        expect(layout("One", { width: 300, height: 10, vertAlign: "center" }).tops).toEqual([(10 - LINE) / 2]);
    });

    test("wrapped text with no line that fits is ellipsized only when it has more than one line", () => {
        const fields = { width: 300, height: 10, wrap: true };
        expect(layout("One\nTwo", fields)).toMatchObject({ texts: [], height: 10, ellipsized: true });
        expect(layout("One", fields)).toMatchObject({ texts: [], height: 10, ellipsized: false });
        expect(layout("One\n", fields).ellipsized).toBe(false);
    });

    test("displayPartialLines draws the line that doesn't fit, clipped to the box", () => {
        const fields = { width: 300, height: LINE + GAP + 10, wrap: true, displayPartialLines: true };
        const clips = [{ x: 0, y: 0, width: 300, height: fields.height }, "pop"];
        const text = "One\nTwo\nThree";
        expect(layout(text, fields)).toMatchObject({ texts: ["One", "Two"], clips, ellipsized: false });
        const bottom = layout(text, { ...fields, vertAlign: "bottom" });
        expect(bottom.texts).toEqual(["One", "Two"]);
        expect(bottom.tops).toEqual([10 - LINE, 10 + GAP]);
        expect(layout(text, { ...fields, height: LINE + GAP - 1 }).texts).toEqual(["One"]);
        expect(layout("One", { ...fields, wrap: false }).clips).toEqual(clips);
    });

    test("displayPartialLines without a width or a height draws nothing, but measures the text", () => {
        for (const fields of [{ width: 300 }, { width: 300, wrap: true }, { height: 50 }, {}]) {
            const { texts, height } = layout("One", { ...fields, displayPartialLines: true });
            expect(texts).toEqual([]);
            expect(height).toBe(fields.height ?? LINE);
        }
    });

    test("a rotated label turns its lines and its alignment around its origin as one block", () => {
        const rotation = -Math.PI / 2; // clockwise: the next line goes to the left
        const { lefts, tops } = layout("One\nTwo", { width: 300, wrap: true, horizAlign: "center", rotation });
        expect(lefts[0]).toBeCloseTo(0);
        expect(lefts[1]).toBeCloseTo(-LINE - GAP);
        expect(tops[0]).toBeCloseTo((300 - layout("One").width) / 2);
        const fields = { width: 300, height: 50, rotation, displayPartialLines: true };
        const [clip] = layout("One", fields).clips;
        expect(clip.x).toBeCloseTo(-50);
        expect(clip.height).toBeCloseTo(300);
    });

    test("a layout field changed after a render applies to the next one", () => {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:SmallSystemFont"));
        label.setValue("wrap", BrsBoolean.True);
        label.setValue("width", new Float(300));
        label.setValue("text", new BrsString("One\nTwo"));
        expect(captureLineTexts(label)).toEqual(["One", "Two"]);
        label.setValueSilent("maxLines", new Int32(1));
        expect(captureLineTexts(label)).toEqual(["One..."]);
        label.setValueSilent("ellipsisText", new BrsString("!"));
        expect(captureLineTexts(label)).toEqual(["One!"]);
    });

    describe("ellipsizeOnBoundary", () => {
        const width = (text) => layout(text).width;
        const cut = (text, fields) => layout(text, { ...fields, ellipsizeOnBoundary: true });

        test("cuts at the last word boundary and keeps the space before the ellipsis", () => {
            const fields = { width: width("BIG CITY NIG...") };
            expect(layout("BIG CITY NIGHTS", fields).texts).toEqual(["BIG CITY NIG..."]);
            expect(cut("BIG CITY NIGHTS", fields)).toMatchObject({ texts: ["BIG CITY ..."], ellipsized: true });
            const sentence = { width: width("The quick bro...") };
            expect(layout("The quick brown fox jumps over", sentence).texts).toEqual(["The quick bro..."]);
            expect(cut("The quick brown fox jumps over", sentence).texts).toEqual(["The quick ..."]);
        });

        test("finds the boundary before the spaces before the ellipsis are dropped", () => {
            // The longest prefix that fits is "BIG CITY ", which the plain cut trims to "BIG CITY...".
            const fields = { width: width("BIG CITY ...") };
            expect(layout("BIG CITY NIGHTS", fields).texts).toEqual(["BIG CITY..."]);
            expect(cut("BIG CITY NIGHTS", fields).texts).toEqual(["BIG CITY ..."]);
            // A prefix that ends right before a space keeps its last word, without the space that doesn't fit.
            expect(cut("BIG CITY NIGHTS", { width: width("BIG CITY...") }).texts).toEqual(["BIG CITY..."]);
        });

        test("a first word that doesn't fit leaves only the ellipsis, after the space", () => {
            // DEVICE-MEASURED (text-metrics-probe): "Supercalifragilistic word" in 120 px gives " ...".
            const fields = { width: width("Extraord...") };
            expect(layout("Extraordinary words", fields).texts[0]).toMatch(/^Extrao\w+\.\.\.$/);
            expect(cut("Extraordinary words", fields)).toMatchObject({ texts: [" ..."], ellipsized: true });
            expect(cut("Extraordinary", fields).texts).toEqual([" ..."]);
            // A comma is not a boundary ("Hello,world,again,and,again" gives " ...").
            expect(cut("Hello,world,again,and,again", { width: width("Hello,world...") }).texts).toEqual([" ..."]);
        });

        test("a hyphen is a boundary, kept before the ellipsis", () => {
            // DEVICE-MEASURED (text-metrics-probe): "Well-known world-wide web" in 200 px gives "Well- ...".
            const fields = { width: width("Well-know...") };
            expect(layout("Well-known world-wide web", fields).texts).toEqual(["Well-know..."]);
            expect(cut("Well-known world-wide web", fields).texts).toEqual(["Well- ..."]);
        });

        test("a no-break space is not a boundary, and spaces before the cut become one", () => {
            // DEVICE-MEASURED (text-metrics-probe): "BIG CITY\u00a0NIGHTS" gives "BIG ...", and
            // "BIG CITY    NIGHTS" gives "BIG CITY ...".
            const fields = { width: width("BIG CITY NIG...") };
            expect(cut("BIG CITY\u00a0NIGHTS", fields).texts).toEqual(["BIG ..."]);
            expect(cut("BIG CITY    NIGHTS", fields).texts).toEqual(["BIG CITY ..."]);
        });

        test("text that fits is not cut", () => {
            expect(cut("BIG CITY NIGHTS", { width: 300 })).toMatchObject({
                texts: ["BIG CITY NIGHTS"],
                ellipsized: false,
            });
        });

        test("cuts the last line of wrapped text at a word boundary", () => {
            const fields = { width: width("One two three"), wrap: true };
            expect(layout("One two three four", fields).texts).toEqual(["One two three", "four"]);
            expect(layout("One two three four", { ...fields, maxLines: 1 }).texts).toEqual(["One two thre..."]);
            const onBoundary = cut("One two three four", { ...fields, maxLines: 1 });
            expect(onBoundary).toMatchObject({ texts: ["One two ..."], ellipsized: true });
            // The end of a wrapped line is a boundary too: the whole line is kept when it fits with the ellipsis.
            const wide = { width: width("One two three ..."), wrap: true, maxLines: 1 };
            expect(cut("One two three\nfour", wide).texts).toEqual(["One two three ..."]);
            expect(cut("One two three four five six seven", { ...fields, height: LINE }).texts).toEqual([
                "One two ...",
            ]);
        });

        test("a wrapped last line that is part of a word too long for a line leaves only the ellipsis", () => {
            // DEVICE-MEASURED (text-metrics-probe): "Supercalifragilisticexpialidocious word" in 120 px
            // with maxLines 2 draws "Superc" and " ...".
            const fields = { width: width("Extraordin"), wrap: true, maxLines: 2 };
            const plain = layout("Extraordinarilyextraordinary", fields).texts;
            expect(plain[1]).toMatch(/\.\.\.$/);
            expect(cut("Extraordinarilyextraordinary", fields)).toMatchObject({
                texts: [plain[0], " ..."],
                ellipsized: true,
            });
            expect(
                cut("One two\nExtraordinarilyextraordinarily", { ...fields, width: width("One two three") }).texts
            ).toEqual(["One two", " ..."]);
        });

        test("is part of the layout, so changing it after a render applies to the next one", () => {
            const label = SGNodeFactory.createNode("Label");
            label.setValue("font", new BrsString("font:SmallSystemFont"));
            label.setValue("width", new Float(width("BIG CITY NIG...")));
            label.setValue("text", new BrsString("BIG CITY NIGHTS"));
            expect(captureLineTexts(label)).toEqual(["BIG CITY NIG..."]);
            label.setValueSilent("ellipsizeOnBoundary", BrsBoolean.True);
            expect(captureLineTexts(label)).toEqual(["BIG CITY ..."]);
            label.setValue("ellipsizeOnBoundary", BrsBoolean.False);
            expect(label.getMeasured().text).toBe("BIG CITY NIG...");
        });
    });
});

/**
 * Line height and baseline: ceil(ascent) + ceil(descent) + 1 and ceil(ascent), measured on a device
 * with fonts with and without a line gap (Product Sans, the system font and text-metrics-probe's fonts).
 */
describe("Label line height", () => {
    function drawFontOf(uri, size) {
        const font = SGNodeFactory.createNode("Font");
        font.setValue("uri", new BrsString(uri));
        font.setValue("size", new Int32(size));
        return font;
    }

    function labelHeight(font) {
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", font);
        label.setValue("text", new BrsString("Wg"));
        return label.getMeasured().height;
    }

    test("a font without a line gap rounds its ascent and descent up, plus one", () => {
        // The bundled system font: ascent 0.795, descent 0.205, no line gap. SmallSystemFont in HD
        // is 22 px: 17.49 and 4.51.
        const label = SGNodeFactory.createNode("Label");
        label.setValue("font", new BrsString("font:SmallSystemFont"));
        const drawFont = label.getValue("font").createDrawFont();
        expect(drawFont.measureTextHeight()).toBe(18 + 5 + 1);
        expect(drawFont.getBaselineOffset()).toBe(18);
        expect(drawFont.getMethod("getOneLineHeight").call(fakeInterpreter).getValue()).toBe(24);
        expect(labelHeight(label.getValue("font"))).toBe(24);
    });

    test("a font with a line gap leaves it out", () => {
        // DEVICE-MEASURED (text-metrics-probe): Colon W01 (ascent 0.75, descent 0.25, line gap 0.209)
        // is 25 px tall at 24 px and 41 at 40, in a Label and in GetOneLineHeight(). At 30 px: 23 + 8 + 1.
        const font = drawFontOf("common:/Fonts/Colon W01 Regular.ttf", 30);
        const drawFont = font.createDrawFont();
        expect(drawFont.measureTextHeight()).toBe(32);
        expect(drawFont.getBaselineOffset()).toBe(23);
        expect(drawFont.getMethod("getOneLineHeight").call(fakeInterpreter).getValue()).toBe(32);
        expect(drawFont.getMethod("getAscent").call(fakeInterpreter).getValue()).toBe(23);
        expect(drawFont.getMethod("getDescent").call(fakeInterpreter).getValue()).toBe(8);
        expect(labelHeight(font)).toBe(32);
    });
});
