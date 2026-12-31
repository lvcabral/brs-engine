const fs = require("fs");
const path = require("path");
const { createCanvas } = require("canvas");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsDevice, BrsString, Int32, Interpreter } = core;
const { RoBitmap, RoAssociativeArray, BoundedTextCache } = core.types;

/** Mounts the common: volume (fonts) that Label measures its text with. */
function mountCommonVolume() {
    const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
    BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
}

/** A Label's default draw font (the bundled system font, 24 px in HD). */
function labelFont() {
    return SGNodeFactory.createNode("Label").getValue("font").createDrawFont();
}

/** The canvas's own advance of each character and kerning of each pair, measured outside the engine. */
function canvasOf(font) {
    const ctx = createCanvas(10, 10).getContext("2d");
    ctx.font = font.toFontString();
    const advance = (text) => ctx.measureText(text).width;
    return { advance, kerning: (left, right) => advance(left + right) - advance(left) - advance(right) };
}

/** The device rule: each character moves the pen by floor(advance + kerning with the next character). */
function deviceWidth(font, text) {
    const { advance, kerning } = canvasOf(font);
    const chars = Array.from(text);
    let width = 0;
    for (let i = 0; i < chars.length; i++) {
        const kern = i + 1 < chars.length ? kerning(chars[i], chars[i + 1]) : 0;
        width += Math.floor(advance(chars[i]) + (Math.abs(kern) < 1e-3 ? 0 : kern) + 1e-6);
    }
    return width;
}

describe("text glyph layout", () => {
    beforeAll(mountCommonVolume);

    test("measures each character's advance with its kerning to the next, rounded down", () => {
        const font = labelFont();
        const { advance, kerning } = canvasOf(font);
        expect(kerning("A", "V")).toBeLessThan(-0.5);
        for (const text of ["AVAWAY To Ta Wo LT", "iiiiiiiiiiiiiiiiiiii", "The quick brown fox", "One  Two   Three"]) {
            expect(font.measureTextWidth(text).width).toBe(deviceWidth(font, text));
        }
        // 20 narrow letters lose a fraction of a pixel each, which the canvas's own layout keeps.
        expect(deviceWidth(font, "i".repeat(20))).toBe(20 * Math.floor(advance("i")));
        expect(Math.round(advance("i".repeat(20)))).toBeGreaterThan(deviceWidth(font, "i".repeat(20)));
    });

    test("GetOneLineWidth reports the same widths", () => {
        const font = labelFont();
        const getOneLineWidth = font.getMethod("getOneLineWidth");
        const text = "AVAWAY To Ta Wo LT";
        expect(getOneLineWidth.call(new Interpreter(), new BrsString(text), new Int32(10000))).toEqual(
            new Int32(deviceWidth(font, text))
        );
    });

    test("keeps combining marks with their letter", () => {
        const font = labelFont();
        const clusters = [];
        font.layoutGlyphs("а\u0483б\u0484в e\u0301", undefined, (cluster) => clusters.push(cluster));
        expect(clusters).toEqual(["а\u0483", "б\u0484", "в", " ", "e\u0301"]);
        // A combining mark adds no advance of its own, as on a device (text-metrics-probe, `cyrMark`).
        expect(font.measureTextWidth("а\u0483б\u0484в").width).toBe(font.measureTextWidth("абв").width);
        expect(font.measureTextWidth("ae\u0301b").width).toBe(font.measureTextWidth("aeb").width);
    });

    test("keeps the canvas layout for text that needs shaping or right-to-left order", () => {
        const font = labelFont();
        expect(font.layoutGlyphs("שלום")).toBeNull();
        expect(font.layoutGlyphs("سلام")).toBeNull();
        expect(font.layoutGlyphs("abc\u200f")).toBeNull();
        expect(font.layoutGlyphs("abc")).toBe(deviceWidth(font, "abc"));
    });

    test("draws each character where it measures it", () => {
        const font = labelFont();
        const text = "i".repeat(40);
        const width = font.measureTextWidth(text).width;
        const bitmap = new RoBitmap(
            new RoAssociativeArray([
                { name: new BrsString("width"), value: new Int32(400) },
                { name: new BrsString("height"), value: new Int32(40) },
            ])
        );
        bitmap
            .getMethod("drawText")
            .call(new Interpreter(), new BrsString(text), new Int32(10), new Int32(0), new Int32(-1), font);
        const data = bitmap.getContext().getImageData(0, 0, 400, 40).data;
        let right = -1;
        for (let x = 0; x < 400; x++) {
            for (let y = 0; y < 40; y++) {
                if (data[(y * 400 + x) * 4 + 3] > 0) {
                    right = x;
                }
            }
        }
        // The last "i" starts one advance before the measured end; its ink ends within that advance.
        const advance = Math.floor(canvasOf(font).advance("i"));
        expect(right).toBeLessThan(10 + width);
        expect(right).toBeGreaterThanOrEqual(10 + width - advance);
    });

    test("a glyph cache forgets everything when it would hold too many entries or characters", () => {
        const cache = new BoundedTextCache(3, 10);
        cache.set("a", 1);
        cache.set("b", 2);
        cache.set("c", 3);
        expect(cache.size).toBe(3);
        cache.set("d", 4); // a 4th entry clears the first three
        expect(cache.size).toBe(1);
        expect(cache.get("a")).toBeUndefined();
        cache.set("long text", 5, 9); // 1 + 9 characters still fit
        expect(cache.size).toBe(2);
        cache.set("x", 6); // an 11th character clears the cache
        expect(cache.size).toBe(1);
        expect(cache.heldChars).toBe(1);
    });

    test("measuring many long texts keeps the font's caches bounded", () => {
        // The scenario of #1405's review: thousands of distinct 2,000-character texts.
        const font = labelFont();
        const words = "lorem ipsum dolor sit amet consectetur adipiscing elit".split(" ");
        for (let i = 0; i < 600; i++) {
            let text = `${i} `;
            for (let k = i; text.length < 2000; k += i + 1) {
                text += words[k % words.length] + " ";
            }
            font.measureTextWidth(text.slice(0, 2000));
        }
        expect(font.measureCache.heldChars).toBeLessThanOrEqual(1 << 20);
        expect(font.measureCache.size).toBeLessThan(600);
        expect(font.advanceCache.size).toBeLessThan(100);
        expect(font.kerningCache.size).toBeLessThan(1000);
    });
});
