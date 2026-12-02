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

describe("Label ellipsis", () => {
    beforeAll(mountCommonVolume);

    it("cuts an ordinary text at the longest prefix that fits next to the ellipsis", () => {
        const text = "The quick brown fox jumps over the lazy dog ".repeat(40);
        const cut = narrowLabel(text).getMeasured();
        expect(cut.ellipsized).toBe(true);
        expect(cut.text.endsWith("...")).toBe(true);
        const prefix = cut.text.slice(0, -3);
        expect(text.startsWith(prefix)).toBe(true);
        expect(widthOf(prefix + "...")).toBeLessThanOrEqual(100);
        expect(widthOf(text.slice(0, prefix.length + 1) + "...")).toBeGreaterThan(100);
    });

    // Regression pin: passes both with the old one-character loop and with the binary search.
    it("keeps the cut the one-character-at-a-time scan gave for ordinary text", () => {
        const text = "Ellipsis keeps the start of a sentence that is far too long for this box";
        const cuts = [40, 100, 150, 233].map((width) => narrowLabel(text, width).getMeasured().text);
        expect(cuts).toEqual(["El...", "Ellipsis ...", "Ellipsis keep...", "Ellipsis keeps the st..."]);
    });

    it("does not ellipsize a text that fits", () => {
        const measured = narrowLabel("Hi").getMeasured();
        expect(measured.ellipsized).toBe(false);
        expect(measured.text).toBe("Hi");
    });

    // Passes with the old loop too: it only checks that the kept prefix plus the ellipsis fits.
    it("keeps a prefix that fits next to the ellipsis for emoji sequences", () => {
        const text = "Flags \u{1F1E7}\u{1F1F7} \u{1F468}‍\u{1F469}‍\u{1F467} family and more words ".repeat(4);
        const cut = narrowLabel(text).getMeasured();
        expect(cut.ellipsized).toBe(true);
        expect(widthOf(cut.text)).toBeLessThanOrEqual(100);
    });

    it("ellipsizes a 32,000 character text in a bounded time", () => {
        const start = Date.now();
        const measured = narrowLabel("a".repeat(32000)).getMeasured();
        const elapsed = Date.now() - start;
        expect(measured.ellipsized).toBe(true);
        expect(measured.width).toBeLessThanOrEqual(100);
        // only this test fails without the fix: the one-character-at-a-time scan needs about 25 s here; the bound is generous for slow machines
        expect(elapsed).toBeLessThan(5000);
    });
});
