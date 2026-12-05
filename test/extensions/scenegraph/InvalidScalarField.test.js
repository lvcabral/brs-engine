const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const {
    BrsDevice,
    BrsString,
    BrsInvalid,
    BrsBoolean,
    Int32,
    Int64,
    Float,
    Double,
    RoArray,
    RoAssociativeArray,
    isInvalid,
} = core;

/**
 * Assigning `invalid` writes the type's default, or is rejected with a type mismatch when the field does not take it.
 * The expected values are the device's (test/simulator/probes/invalid-field-probe, Roku Express 4K+, OS 16.1.4).
 */
describe("invalid assigned to a SceneGraph field", () => {
    const floats = (...v) => new RoArray(v.map((n) => new Float(n).box()));
    const ints = (...v) => new RoArray(v.map((n) => new Int32(n).box()));
    /** `node.field = value`, as an app writes it. */
    const assign = (node, name, value) => node.set(new BrsString(name), value);
    let errors;
    let posted;
    let previousPost;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    beforeEach(() => {
        errors = [];
        posted = [];
        previousPost = global.postMessage;
        global.postMessage = (msg) => posted.push(msg);
        vi.spyOn(BrsDevice.stderr, "write").mockImplementation((msg) => errors.push(msg));
    });

    afterEach(() => {
        global.postMessage = previousPost;
        vi.restoreAllMocks();
    });

    function setThenInvalid(type, name, value) {
        const node = SGNodeFactory.createNode(type);
        assign(node, name, value);
        assign(node, name, BrsInvalid.Instance);
        return node.getValueJS(name);
    }

    describe("fields added by an app", () => {
        function addedThenInvalid(type, value) {
            const node = SGNodeFactory.createNode("Node");
            node.addNodeField("f", type, false);
            assign(node, "f", value);
            assign(node, "f", BrsInvalid.Instance);
            return node.getValueJS("f");
        }

        test.each([
            ["string", new BrsString("abc"), ""],
            ["integer", new Int32(5), 0],
            ["longinteger", new Int64(5000000000), 0],
            ["float", new Float(2.5), 0],
            ["double", new Double(2.5), 0],
            ["time", new Double(12345), 0],
            ["boolean", BrsBoolean.True, false],
            ["color", new Int32(0x11223344), -1],
            ["floatarray", floats(1.5, 2.5), []],
            ["intarray", ints(5, 6), []],
            ["boolarray", new RoArray([BrsBoolean.True]), []],
            ["stringarray", new RoArray([new BrsString("a")]), []],
            ["colorarray", ints(5, 6), [-1]],
            ["timearray", ints(5, 6), [0]],
        ])("%s resets to the type default", (type, value, expected) => {
            expect(addedThenInvalid(type, value)).toEqual(expected);
            expect(errors).toEqual([]);
        });

        test.each([
            ["uri", new BrsString("pkg:/images/a.png"), "pkg:/images/a.png"],
            ["vector2d", floats(1, 2), [1, 2]],
            [
                "vector2darray",
                new RoArray([floats(1, 2), floats(3, 4)]),
                [
                    [1, 2],
                    [3, 4],
                ],
            ],
            ["rect2d", floats(1, 2, 3, 4), { x: 1, y: 2, width: 3, height: 4 }],
        ])("%s keeps its value and logs a type mismatch", (type, value, expected) => {
            expect(addedThenInvalid(type, value)).toEqual(expected);
            expect(errors).toHaveLength(1);
            expect(errors[0]).toContain("Type mismatch");
        });

        test.each([
            ["node", () => SGNodeFactory.createNode("Group")],
            ["assocarray", () => new RoAssociativeArray([])],
            ["array", () => ints(1, 2)],
        ])("%s holds invalid", (type, value) => {
            const node = SGNodeFactory.createNode("Node");
            node.addNodeField("f", type, false);
            assign(node, "f", value());
            assign(node, "f", BrsInvalid.Instance);
            expect(isInvalid(node.getValue("f"))).toBe(true);
        });

        test("a copied uri field still keeps its value", () => {
            const node = SGNodeFactory.createNode("Node");
            node.addNodeField("f", "uri", false);
            const copy = node.getNodeFields().get("f").copy();
            expect(copy.canAcceptValue(BrsInvalid.Instance)).toBe(false);
        });
    });

    describe("built-in fields", () => {
        test.each([
            ["Group", "visible", BrsBoolean.True, false],
            ["Group", "opacity", new Float(0.5), 0],
            ["Label", "numLines", new Int32(3), 0],
            ["Label", "text", new BrsString("abc"), ""],
            ["Label", "color", new Int32(0x11223344), -1],
            ["Poster", "width", new Float(100), 0],
            ["ContentNode", "title", new BrsString("abc"), ""],
            ["ContentNode", "hdPosterUrl", new BrsString("pkg:/images/a.png"), ""],
            ["LabelList", "rowHeights", floats(30, 40), []],
            ["MarkupGrid", "numRows", new Int32(3), 1],
            ["MarkupGrid", "numColumns", new Int32(3), 1],
        ])("%s.%s resets", (type, name, value, expected) => {
            expect(setThenInvalid(type, name, value)).toEqual(expected);
            expect(errors).toEqual([]);
        });

        test.each([
            ["Label", "horizAlign", new BrsString("center"), "center"],
            ["Poster", "loadDisplayMode", new BrsString("limitSize"), "limitSize"],
            ["LabelList", "focusBitmapUri", new BrsString("pkg:/images/a.png"), "pkg:/images/a.png"],
            ["Group", "translation", floats(10, 20), [10, 20]],
            ["Group", "scale", floats(2, 3), [2, 3]],
            ["PinPad", "pinLength", new Int32(6), 6],
        ])("%s.%s keeps its value and logs a type mismatch", (type, name, value, expected) => {
            expect(setThenInvalid(type, name, value)).toEqual(expected);
            expect(errors.filter((msg) => msg.includes("Type mismatch"))).toHaveLength(1);
        });
    });

    describe("the node reacts to the value that is stored", () => {
        test("Video sends the player the reset mute, loop and seek", () => {
            const video = SGNodeFactory.createNode("Video");
            assign(video, "mute", BrsBoolean.True);
            assign(video, "loop", BrsBoolean.True);
            posted.length = 0;
            for (const name of ["mute", "loop", "seek"]) {
                assign(video, name, BrsInvalid.Instance);
            }
            expect(posted).toEqual(["video,mute,false", "video,loop,false", "video,seek,0"]);
        });

        test("Video.enableUI and Overhang.height update the state the node draws from", () => {
            const video = SGNodeFactory.createNode("Video");
            assign(video, "enableUI", BrsInvalid.Instance);
            expect(video.getValueJS("enableUI")).toBe(false);
            expect(video.enableUI).toBe(false);
            const overhang = SGNodeFactory.createNode("Overhang");
            assign(overhang, "height", BrsInvalid.Instance);
            expect(overhang.getValueJS("height")).toBe(0);
            expect(overhang.height).toBe(0);
        });

        test("a list jumps to its first item", () => {
            const content = SGNodeFactory.createNode("ContentNode");
            for (let i = 0; i < 8; i++) {
                content.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
            }
            const list = SGNodeFactory.createNode("LabelList");
            assign(list, "content", content);
            assign(list, "jumpToItem", new Int32(5));
            expect(list.getValueJS("itemFocused")).toBe(5);
            assign(list, "jumpToItem", BrsInvalid.Instance);
            expect(list.getValueJS("itemFocused")).toBe(0);
        });

        test("a Poster keeps its image along with its uri", () => {
            const poster = SGNodeFactory.createNode("Poster");
            assign(poster, "uri", new BrsString("common:/images/HD/spinner.png"));
            const before = ["uri", "loadStatus", "bitmapWidth"].map((name) => poster.getValueJS(name));
            expect(before[1]).toBe("ready");
            assign(poster, "uri", BrsInvalid.Instance);
            expect(["uri", "loadStatus", "bitmapWidth"].map((name) => poster.getValueJS(name))).toEqual(before);
        });
    });
});
