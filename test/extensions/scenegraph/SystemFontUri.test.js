const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot } = scenegraph;
const { BrsDevice, BrsString, Int32, RoAssociativeArray, RoFont, isInvalid } = core;

/** Minimal interpreter accepted by renderNode → renderChildren. */
const fakeInterpreter = {};

/** A Font node with the given uri, and size when one is given. */
function fontNode(uri, size) {
    const font = SGNodeFactory.createNode("Font");
    font.setValue("uri", new BrsString(uri));
    if (size !== undefined) {
        font.setValue("size", new Int32(size));
    }
    return font;
}

/** The family and size a Font node draws with, or undefined when it draws no text. */
function face(font) {
    const drawFont = font.createDrawFont();
    return drawFont instanceof RoFont ? { family: drawFont.family, size: drawFont.size } : undefined;
}

/** The family and size of a fixed system font (`font:<name>`), as a font field resolves it. */
function systemFace(name) {
    const font = SGNodeFactory.createNode("Font");
    font.setSystemFont(name);
    return face(font);
}

/** A `drawingStyles` AA whose keys keep their case, like an AA literal. */
function drawingStyles(styles) {
    const members = [];
    for (const [name, def] of Object.entries(styles)) {
        const style = [];
        if (def.fontUri !== undefined)
            style.push({ name: new BrsString("fontUri"), value: new BrsString(def.fontUri) });
        if (def.fontSize !== undefined) style.push({ name: new BrsString("fontSize"), value: new Int32(def.fontSize) });
        if (def.color !== undefined) style.push({ name: new BrsString("color"), value: new BrsString(def.color) });
        members.push({ name: new BrsString(name), value: new RoAssociativeArray(style) });
    }
    return new RoAssociativeArray(members);
}

/** Renders the node on a stub draw surface and returns the font of each drawn text span. */
function drawnFonts(node) {
    const fonts = [];
    const draw2D = new Proxy(
        {
            doDrawRotatedText(text, x, y, color, opacity, font) {
                if (text.trim() !== "") fonts.push({ text, family: font.family, size: font.size });
            },
        },
        { get: (target, prop) => target[prop] ?? (() => {}) }
    );
    node.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
    return fonts;
}

describe("system font names in a font uri (device: system-font-file-probe)", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    describe("Font node uri", () => {
        test("font:SystemFontFile draws the regular system family at the node's size", () => {
            const regular = systemFace("MediumSystemFont").family;
            expect(face(fontNode("font:SystemFontFile", 40))).toEqual({ family: regular, size: 40 });
            expect(face(fontNode("font:SystemFontFile", 20))).toEqual({ family: regular, size: 20 });
        });

        test("font:BoldSystemFontFile draws the bold system family at the node's size", () => {
            const bold = systemFace("MediumBoldSystemFont").family;
            expect(bold).not.toBe(systemFace("MediumSystemFont").family);
            expect(face(fontNode("font:BoldSystemFontFile", 40))).toEqual({ family: bold, size: 40 });
        });

        test("matches the name case-insensitively but the font: prefix only in lowercase", () => {
            const regular = systemFace("MediumSystemFont").family;
            const bold = systemFace("MediumBoldSystemFont").family;
            expect(face(fontNode("font:systemfontfile", 40))).toEqual({ family: regular, size: 40 });
            expect(face(fontNode("font:SYSTEMFONTFILE", 40))).toEqual({ family: regular, size: 40 });
            expect(face(fontNode("font:boldsystemfontfile", 40))).toEqual({ family: bold, size: 40 });
            expect(isInvalid(fontNode("Font:SystemFontFile", 40).createDrawFont())).toBe(true);
            expect(isInvalid(fontNode("FONT:SYSTEMFONTFILE", 40).createDrawFont())).toBe(true);
        });

        test("a fixed system font name draws that font at its own size and ignores size", () => {
            const font = fontNode("font:LargeBoldSystemFont", 20);
            expect(face(font)).toEqual(systemFace("LargeBoldSystemFont"));
            expect(font.getValueJS("size")).toBe(20);
            expect(face(fontNode("font:SMALLESTSYSTEMFONT", 60))).toEqual(systemFace("SmallestSystemFont"));
        });

        test("an unknown system font name draws no text", () => {
            expect(isInvalid(fontNode("font:NoSuchFontFile", 40).createDrawFont())).toBe(true);
        });

        test("keeps the uri it was given", () => {
            expect(fontNode("font:SystemFontFile", 40).getValueJS("uri")).toBe("font:SystemFontFile");
        });

        test("a Label with a font:SystemFontFile Font child draws its text", () => {
            const label = SGNodeFactory.createNode("Label");
            label.setValue("text", new BrsString("Probe"));
            label.setValue("font", fontNode("font:BoldSystemFontFile", 40));
            const fonts = drawnFonts(label);
            expect(fonts).toEqual([{ text: "Probe", ...face(fontNode("font:BoldSystemFontFile", 40)) }]);
            expect(label.getMeasured().height).toBeGreaterThan(0);
        });
    });

    describe("SimpleLabel", () => {
        function simpleLabel(fontUri, fontSize) {
            const label = SGNodeFactory.createNode("SimpleLabel");
            label.setValue("text", new BrsString("Probe"));
            if (fontUri !== undefined) label.setValue("fontUri", new BrsString(fontUri));
            if (fontSize !== undefined) label.setValue("fontSize", new Int32(fontSize));
            return label;
        }

        test("fontSize defaults to 24", () => {
            expect(SGNodeFactory.createNode("SimpleLabel").getValueJS("fontSize")).toBe(24);
        });

        test("font:SystemFontFile and font:BoldSystemFontFile honor fontSize", () => {
            const regular = systemFace("MediumSystemFont").family;
            const bold = systemFace("MediumBoldSystemFont").family;
            expect(drawnFonts(simpleLabel("font:SystemFontFile", 40))[0]).toMatchObject({ family: regular, size: 40 });
            expect(drawnFonts(simpleLabel("font:SystemFontFile", 20))[0]).toMatchObject({ family: regular, size: 20 });
            expect(drawnFonts(simpleLabel("font:SystemFontFile"))[0]).toMatchObject({ family: regular, size: 24 });
            expect(drawnFonts(simpleLabel("font:BoldSystemFontFile", 40))[0]).toMatchObject({ family: bold, size: 40 });
        });

        test("a fixed system font ignores fontSize", () => {
            const medium = systemFace("MediumSystemFont");
            expect(drawnFonts(simpleLabel("font:MediumSystemFont", 40))[0]).toMatchObject(medium);
            expect(drawnFonts(simpleLabel("font:MediumSystemFont", 20))[0]).toMatchObject(medium);
        });

        test("without a fontUri it draws the system default and ignores fontSize", () => {
            const systemDefault = face(SGNodeFactory.createNode("Font"));
            expect(drawnFonts(simpleLabel(undefined, 40))[0]).toMatchObject(systemDefault);
        });

        test("matches the font: prefix in any case and the name only in its exact case", () => {
            const regular = systemFace("MediumSystemFont").family;
            expect(drawnFonts(simpleLabel("Font:SystemFontFile", 40))[0]).toMatchObject({ family: regular, size: 40 });
            expect(drawnFonts(simpleLabel("FONT:LargeSystemFont", 40))[0]).toMatchObject(systemFace("LargeSystemFont"));
            expect(drawnFonts(simpleLabel("font:SYSTEMFONTFILE", 40))).toEqual([]);
            expect(drawnFonts(simpleLabel("font:largesystemfont", 40))).toEqual([]);
            expect(drawnFonts(simpleLabel("font:NoSuchFont", 40))).toEqual([]);
        });

        test("keeps its Font node when fontSize changes without a fontUri", () => {
            const label = simpleLabel(undefined, 40);
            const font = label.font;
            label.setValue("fontSize", new Int32(60));
            expect(label.font).toBe(font);
        });

        test("going back to no fontUri drops the earlier font", () => {
            const label = simpleLabel("font:SystemFontFile", 40);
            drawnFonts(label);
            label.setValue("fontUri", new BrsString(""));
            expect(drawnFonts(label)[0]).toMatchObject(face(SGNodeFactory.createNode("Font")));
        });
    });

    describe("MultiStyleLabel", () => {
        function multiStyleLabel(styles, text) {
            const label = SGNodeFactory.createNode("MultiStyleLabel");
            label.setValue("drawingStyles", drawingStyles(styles));
            label.setValue("text", new BrsString(text));
            return label;
        }
        const small = () => systemFace("SmallSystemFont");

        test("draws a tag that names no style, or a style without a fontUri, as text", () => {
            for (const x of [undefined, { color: "#FFFF00FF" }, { fontSize: 60 }]) {
                const styles = { default: { fontUri: "font:SmallSystemFont" } };
                if (x) styles.x = x;
                const texts = drawnFonts(multiStyleLabel(styles, "<x>Probe</x> B")).map((f) => f.text);
                expect(texts).toEqual(["<x>Probe</x>", "B"]);
            }
        });

        test("draws in SmallSystemFont without a usable default style", () => {
            expect(drawnFonts(multiStyleLabel({}, "Probe"))[0]).toMatchObject(small());
            expect(drawnFonts(multiStyleLabel({ default: { fontSize: 50 } }, "Probe"))[0]).toMatchObject(small());
            expect(drawnFonts(multiStyleLabel({ default: { fontUri: "font:NoSuchFont" } }, "Probe"))[0]).toMatchObject(
                small()
            );
        });

        test("falls back to SmallSystemFont for a font: name that is not a system font", () => {
            const styles = { default: { fontUri: "font:LargeSystemFont" } };
            for (const fontUri of ["font:NoSuchFont", "font:LARGESYSTEMFONT", "font:NoSuchFontFile", "font:"]) {
                styles.x = { fontUri, fontSize: 50 };
                expect(drawnFonts(multiStyleLabel(styles, "<x>Probe</x>"))[0]).toMatchObject(small());
            }
        });

        test("draws no text for a name ending with SystemFontFile in another case", () => {
            for (const fontUri of ["font:SYSTEMFONTFILE", "font:BoldSystemFontFILE", "font:SmallSystemFontFile"]) {
                const styles = { default: { fontUri: "font:SmallSystemFont" }, x: { fontUri, fontSize: 50 } };
                expect(drawnFonts(multiStyleLabel(styles, "<x>Probe</x> B")).map((f) => f.text)).toEqual(["B"]);
            }
        });

        test("matches the font: prefix in any case", () => {
            const regular = systemFace("MediumSystemFont").family;
            const styles = { x: { fontUri: "Font:SystemFontFile", fontSize: 50 } };
            expect(drawnFonts(multiStyleLabel(styles, "<x>Probe</x>"))[0]).toMatchObject({ family: regular, size: 50 });
        });

        test("an empty fontUri draws the system font family at fontSize", () => {
            const regular = systemFace("MediumSystemFont").family;
            const styles = { x: { fontUri: "", fontSize: 50 } };
            expect(drawnFonts(multiStyleLabel(styles, "<x>Probe</x>"))[0]).toMatchObject({ family: regular, size: 50 });
        });
    });

    test("MultiStyleLabel styles honor fontSize for the system font files", () => {
        const label = SGNodeFactory.createNode("MultiStyleLabel");
        label.setValue("width", new Int32(1000));
        label.setValue(
            "drawingStyles",
            drawingStyles({
                default: { fontUri: "font:SystemFontFile", fontSize: 30 },
                big: { fontUri: "font:SystemFontFile", fontSize: 50 },
                bold: { fontUri: "font:BoldSystemFontFile", fontSize: 30 },
            })
        );
        label.setValue("text", new BrsString("Probe <big>Text</big> <bold>123</bold>"));
        const fonts = drawnFonts(label);
        const regular = systemFace("MediumSystemFont").family;
        const bold = systemFace("MediumBoldSystemFont").family;
        expect(fonts.find((f) => f.text === "Probe")).toMatchObject({ family: regular, size: 30 });
        expect(fonts.find((f) => f.text === "Text")).toMatchObject({ family: regular, size: 50 });
        expect(fonts.find((f) => f.text === "123")).toMatchObject({ family: bold, size: 30 });
    });
});
