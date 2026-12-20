const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsString } = core;

/**
 * A device stores Poster `loadDisplayMode` lowercase with every whitespace character removed, and
 * anything that is then not an option as an empty string. The default is "noscale".
 * DEVICE-MEASURED, `test/simulator/probes/poster-displaymode-probe`.
 */
describe("Poster.loadDisplayMode", () => {
    test.each([
        ["ScaleToFit", "scaletofit"],
        ["scaleToFill", "scaletofill"],
        ["SCALETOZOOM", "scaletozoom"],
        ["limitSize", "limitsize"],
        ["NoScale", "noscale"],
        [" scaleToFit", "scaletofit"],
        ["scaleToFit ", "scaletofit"],
        ["\tscaleToFit\n", "scaletofit"],
        ["scale to fit", "scaletofit"],
        ["Bogus", ""],
        ["", ""],
        ["fill", ""],
        ["scaleToFitX", ""],
    ])("%j reads back as %j", (assigned, expected) => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.setValue("loadDisplayMode", new BrsString(assigned));
        expect(poster.getValueJS("loadDisplayMode")).toBe(expected);
    });

    test("defaults to noscale", () => {
        expect(SGNodeFactory.createNode("Poster").getValueJS("loadDisplayMode")).toBe("noscale");
    });

    test("a rejected write clobbers a valid one", () => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.setValue("loadDisplayMode", new BrsString("scaleToZoom"));
        poster.setValue("loadDisplayMode", new BrsString("Bogus"));
        expect(poster.getValueJS("loadDisplayMode")).toBe("");
    });

    test("a write that normalizes to the stored value is not a change", () => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.setValue("loadDisplayMode", new BrsString("ScaleToFit"));
        const field = poster.getNodeFields().get("loaddisplaymode");
        const stored = field.getValue();
        expect(field.setValue(new BrsString("SCALE TO FIT"))).toBe(false);
        expect(field.setValue(new BrsString("Bogus"))).toBe(true);
        expect(field.setValue(new BrsString("Other"))).toBe(false);
        expect(stored.toString()).toBe("scaletofit");
    });

    test("a copied field keeps normalizing", () => {
        const poster = SGNodeFactory.createNode("Poster");
        const copy = poster.getNodeFields().get("loaddisplaymode").copy();
        copy.setValue(new BrsString(" ScaleToFill"));
        expect(copy.getValue().toString()).toBe("scaletofill");
    });
});
