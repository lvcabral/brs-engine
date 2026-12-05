const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");
const { expectWholeCharacterSlices, expectLongestEllipsis } = require("../../testUtils/textFitting");

const { SGNodeFactory, sgRoot } = scenegraph;
const { BrsDevice, BrsString, BrsBoolean, Int32 } = core;

/** Minimal interpreter accepted by renderNode → renderChildren (never dereferenced when draw2D is absent). */
const fakeInterpreter = {};

const FONT = "font:MediumSystemFont";
const WIDTHS = [60, 100, 170];

/** One long word mixing a ZWJ family, a flag, a non-BMP emoji and a base with a combining mark. */
const EMOJI_WORD = "\u{1F468}‍\u{1F469}‍\u{1F467}\u{1F1E7}\u{1F1F7}\u{1F600}éx".repeat(30);

function createNode(type, fields) {
    const node = SGNodeFactory.createNode(type);
    for (const [name, value] of Object.entries(fields)) {
        node.setValue(name, value);
    }
    return node;
}

/** Renders the node with a stub draw surface, returning the drawn texts in order. */
function drawnTexts(node) {
    const texts = [];
    const draw2D = {
        pushClip() {},
        popClip() {},
        doDrawRotatedText(text) {
            texts.push(text);
        },
    };
    node.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
    return texts;
}

/** The width of a text in FONT with no width limit. */
function widthOf(text) {
    return createNode("Label", { font: new BrsString(FONT), text: new BrsString(text) }).getMeasured().width;
}

describe("text fitting cuts between whole characters", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    function wrappedLabel(width, numLines = 0) {
        return createNode("Label", {
            font: new BrsString(FONT),
            wrap: BrsBoolean.True,
            width: new Int32(width),
            numLines: new Int32(numLines),
            text: new BrsString(EMOJI_WORD),
        });
    }

    it("breaks a long word on a wrapped Label into lines that fit, between whole characters", () => {
        for (const width of WIDTHS) {
            const lines = drawnTexts(wrappedLabel(width));
            expect(lines.length).toBeGreaterThan(1);
            expect(lines.join("")).toBe(EMOJI_WORD);
            expectWholeCharacterSlices(EMOJI_WORD, lines);
            for (const line of lines) {
                expect(widthOf(line)).toBeLessThanOrEqual(width);
            }
        }
    });

    it("ellipsizes the last line of a wrapped Label at the longest whole-character prefix", () => {
        for (const width of WIDTHS) {
            const lines = drawnTexts(wrappedLabel(width, 2));
            expect(lines).toHaveLength(2);
            expectWholeCharacterSlices(EMOJI_WORD, [lines[0]]);
            expectLongestEllipsis(EMOJI_WORD.slice(lines[0].length), lines[1], width, widthOf);
        }
    });

    it("aligns an ellipsized last line by its width with the ellipsis", () => {
        const label = createNode("Label", {
            font: new BrsString(FONT),
            wrap: BrsBoolean.True,
            width: new Int32(200),
            numLines: new Int32(2),
            horizAlign: new BrsString("right"),
            text: new BrsString("Wrapped text that runs well past two lines of this narrow box"),
        });
        const lines = [];
        const draw2D = {
            doDrawRotatedText(text, x) {
                lines.push({ text, x });
            },
        };
        label.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
        const last = lines.at(-1);
        expect(last.text.endsWith("...")).toBe(true);
        expect(last.x + widthOf(last.text)).toBeCloseTo(200, 0);
    });

    it("truncates a ScrollingLabel at rest the same way a Label ellipsizes", () => {
        for (const width of WIDTHS) {
            const scrolling = createNode("ScrollingLabel", {
                font: new BrsString(FONT),
                maxWidth: new Int32(width),
                text: new BrsString(EMOJI_WORD),
            });
            const [drawn] = drawnTexts(scrolling);
            expectLongestEllipsis(EMOJI_WORD, drawn, width, widthOf);
            const label = createNode("Label", {
                font: new BrsString(FONT),
                width: new Int32(width),
                text: new BrsString(EMOJI_WORD),
            });
            expect(drawn).toBe(label.getMeasured().text);
        }
    });

    function multiStyleLabel(width, wrap) {
        return createNode("MultiStyleLabel", {
            width: new Int32(width),
            wrap: BrsBoolean.from(wrap),
            text: new BrsString(EMOJI_WORD),
        });
    }

    it("breaks a long MultiStyleLabel token into pieces that fit, between whole characters", () => {
        for (const width of WIDTHS) {
            const pieces = drawnTexts(multiStyleLabel(width, true));
            expect(pieces.length).toBeGreaterThan(1);
            expect(pieces.join("")).toBe(EMOJI_WORD);
            expectWholeCharacterSlices(EMOJI_WORD, pieces);
        }
    });

    it("ellipsizes a MultiStyleLabel token between whole characters", () => {
        for (const width of WIDTHS) {
            const spans = drawnTexts(multiStyleLabel(width, false)).filter((text) => text !== "");
            expect(spans.at(-1)).toBe("...");
            expectWholeCharacterSlices(EMOJI_WORD, spans.slice(0, -1));
        }
    });
});
