const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsString } = core;

/**
 * A device reads the Poster `loadDisplayMode` enum back in lowercase whatever casing it was set
 * with, and reads an unknown value back as an empty string. The default is "noscale".
 * Poster.
 */
describe("Poster.loadDisplayMode", () => {
    test.each([
        ["ScaleToFit", "scaletofit"],
        ["limitSize", "limitsize"],
        ["LIMITSIZE", "limitsize"],
        ["noScale", "noscale"],
        ["NOSCALE", "noscale"],
        ["scaleToZoom", "scaletozoom"],
        ["scaletofit", "scaletofit"],
        ["Bogus", ""],
        ["", ""],
    ])("%j reads back as %j", (assigned, expected) => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.setValue("loadDisplayMode", new BrsString(assigned));
        expect(poster.getValueJS("loadDisplayMode")).toBe(expected);
    });

    test("defaults to noscale on Poster", () => {
        expect(SGNodeFactory.createNode("Poster").getValueJS("loadDisplayMode")).toBe("noscale");
    });
});
