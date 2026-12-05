const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsDevice, BrsString, Int32 } = core;

/** Mounts the common: volume (fonts) that Label measures its text with. */
function mountCommonVolume() {
    const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
    BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
}

function narrowLabel(text, width = 100) {
    const label = SGNodeFactory.createNode("Label");
    label.setValue("width", new Int32(width));
    label.setValue("height", new Int32(20));
    label.setValue("text", new BrsString(text));
    return label;
}

/** The width of a text on a Label with no width limit. */
function widthOf(text) {
    const wide = SGNodeFactory.createNode("Label");
    wide.setValue("text", new BrsString(text));
    return wide.getMeasured().width;
}

/** The offsets of `text` that fall between user-perceived characters. */
function graphemeBoundaries(text) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const boundaries = new Set([text.length]);
    for (const { index } of segmenter.segment(text)) {
        boundaries.add(index);
    }
    return boundaries;
}

describe("Label ellipsis", () => {
    beforeAll(mountCommonVolume);

    it("cuts an ordinary text at the longest prefix that fits next to the ellipsis", () => {
        const text = "The quick brown fox jumps over the lazy dog ".repeat(40);
        const cut = narrowLabel(text).getMeasured();
        expect(cut.ellipsized).toBe(true);
        expect(cut.text.endsWith("...")).toBe(true);
        const prefix = cut.text.slice(0, -3);
        expect(text.startsWith(prefix)).toBe(true);
        // widthOf rounds the joined width the cut is chosen on: <= 100 stays <= 100, > 100 rounds to >= 100
        expect(widthOf(prefix + "...")).toBeLessThanOrEqual(100);
        expect(widthOf(text.slice(0, prefix.length + 1) + "...")).toBeGreaterThanOrEqual(100);
    });

    it("cuts ordinary text at the same places for several widths", () => {
        const text = "Ellipsis keeps the start of a sentence that is far too long for this box";
        const cuts = [40, 100, 150, 233].map((width) => narrowLabel(text, width).getMeasured().text);
        expect(cuts).toEqual(["El...", "Ellipsis ...", "Ellipsis keep...", "Ellipsis keeps the st..."]);
    });

    it("does not ellipsize a text that fits", () => {
        const measured = narrowLabel("Hi").getMeasured();
        expect(measured.ellipsized).toBe(false);
        expect(measured.text).toBe("Hi");
    });

    it("cuts emoji sequences between whole characters at the longest prefix that fits", () => {
        const text = "Flags \u{1F1E7}\u{1F1F7} \u{1F468}\u200D\u{1F469}\u200D\u{1F467} family and more words ".repeat(
            4
        );
        const boundaries = graphemeBoundaries(text);
        for (const width of [60, 80, 100, 140, 200]) {
            const cut = narrowLabel(text, width).getMeasured();
            expect(cut.ellipsized).toBe(true);
            const prefix = cut.text.slice(0, -3);
            expect(text.startsWith(prefix)).toBe(true);
            expect(boundaries.has(prefix.length)).toBe(true);
            expect(widthOf(cut.text)).toBeLessThanOrEqual(width);
            const next = [...boundaries].filter((b) => b > prefix.length).sort((a, b) => a - b)[0];
            expect(widthOf(text.slice(0, next) + "...")).toBeGreaterThanOrEqual(width);
        }
    });

    it("never cuts inside a surrogate pair", () => {
        const text = "abc\u{1F600}def".repeat(20);
        for (let width = 20; width <= 120; width += 3) {
            const prefix = narrowLabel(text, width).getMeasured().text.slice(0, -3);
            const last = prefix.charCodeAt(prefix.length - 1);
            expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
        }
    });

    it("reports no more than the box width when the ellipsis alone does not fit", () => {
        const measured = narrowLabel("A text far too long for a tiny box", 5).getMeasured();
        expect(measured.ellipsized).toBe(true);
        expect(measured.text).toBe("...");
        expect(measured.width).toBeLessThanOrEqual(5);
    });

    it("ellipsizes a 32,000 character text in a bounded time", () => {
        const start = Date.now();
        const measured = narrowLabel("a".repeat(32000)).getMeasured();
        const elapsed = Date.now() - start;
        expect(measured.ellipsized).toBe(true);
        expect(measured.width).toBeLessThanOrEqual(100);
        // the bound is generous for slow machines
        expect(elapsed).toBeLessThan(5000);
    });
});
