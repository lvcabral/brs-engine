const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsDevice, BrsString, BrsInvalid, BrsBoolean, Int32, Int64, Float, Double, RoArray, isInvalid } = core;

/**
 * On a device, assigning `invalid` to a number, boolean, time or app-declared string field resets
 * the field to the type's default instead of leaving the previous value in place. Built-in string
 * fields (enums, uris), vector2d, color and node/assocarray/array fields keep their value.
 */
describe("invalid assigned to a scalar field resets it to the type default", () => {
    function nodeWith(name, type, initial) {
        const node = SGNodeFactory.createNode("Node");
        node.addNodeField(name, type, false);
        node.setValue(name, initial);
        return node;
    }

    test("string -> empty string", () => {
        const node = nodeWith("s", "string", new BrsString("abc"));
        node.setValue("s", BrsInvalid.Instance);
        expect(node.getValueJS("s")).toBe("");
    });

    test("integer -> 0", () => {
        const node = nodeWith("i", "integer", new Int32(5));
        node.setValue("i", BrsInvalid.Instance);
        expect(node.getValueJS("i")).toBe(0);
    });

    test("float -> 0", () => {
        const node = nodeWith("f", "float", new Float(2.5));
        node.setValue("f", BrsInvalid.Instance);
        expect(node.getValueJS("f")).toBe(0);
    });

    test("double -> 0", () => {
        const node = nodeWith("d", "double", new Double(2.5));
        node.setValue("d", BrsInvalid.Instance);
        expect(node.getValueJS("d")).toBe(0);
    });

    test("boolean -> false", () => {
        const node = nodeWith("b", "boolean", BrsBoolean.True);
        node.setValue("b", BrsInvalid.Instance);
        expect(node.getValueJS("b")).toBe(false);
    });

    test("fields that hold objects still accept invalid", () => {
        const node = SGNodeFactory.createNode("Node");
        node.addNodeField("n", "node", false);
        node.setValue("n", SGNodeFactory.createNode("Group"));
        node.setValue("n", BrsInvalid.Instance);
        expect(isInvalid(node.getValue("n"))).toBe(true);
    });

    test("assigning a value of another scalar type is still coerced as before", () => {
        const node = nodeWith("s", "string", new BrsString("abc"));
        node.setValue("s", new Int32(7));
        expect(node.getValueJS("s")).toBe("7");
    });

    test("longinteger -> 0 and time -> 0", () => {
        const long = nodeWith("l", "longinteger", new Int64(5000000000));
        long.setValue("l", BrsInvalid.Instance);
        expect(long.getValueJS("l")).toBe(0);
        const time = nodeWith("t", "time", new Double(12345));
        time.setValue("t", BrsInvalid.Instance);
        expect(time.getValueJS("t")).toBe(0);
    });

    test("floatarray -> empty array", () => {
        const node = nodeWith("fa", "floatarray", new RoArray([new Float(1.5), new Float(2.5)]));
        node.setValue("fa", BrsInvalid.Instance);
        expect(node.getValueJS("fa")).toEqual([]);
    });

    describe("built-in fields", () => {
        beforeAll(() => {
            // Label has font-typed defaults; mount the common: volume once.
            const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
            BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        });

        function setThenInvalid(type, name, value) {
            const node = SGNodeFactory.createNode(type);
            node.setValue(name, value);
            node.setValue(name, BrsInvalid.Instance);
            return node.getValueJS(name);
        }

        test("number and boolean fields reset to the type default", () => {
            expect(setThenInvalid("Group", "visible", BrsBoolean.False)).toBe(false);
            expect(setThenInvalid("Group", "opacity", new Float(0.5))).toBe(0);
            expect(setThenInvalid("Group", "rotation", new Float(1.5))).toBe(0);
            expect(setThenInvalid("Label", "numLines", new Int32(3))).toBe(0);
            expect(setThenInvalid("Label", "wrap", BrsBoolean.True)).toBe(false);
            expect(setThenInvalid("Poster", "width", new Float(100))).toBe(0);
        });

        test("a Group that was never assigned resets visible and opacity too", () => {
            const group = SGNodeFactory.createNode("Group");
            group.setValue("visible", BrsInvalid.Instance);
            group.setValue("opacity", BrsInvalid.Instance);
            expect(group.getValueJS("visible")).toBe(false);
            expect(group.getValueJS("opacity")).toBe(0);
        });

        test("built-in string fields keep their value (enums, uris, text)", () => {
            expect(setThenInvalid("Label", "horizAlign", new BrsString("center"))).toBe("center");
            expect(setThenInvalid("Poster", "loadDisplayMode", new BrsString("limitSize"))).toBe("limitSize");
            expect(setThenInvalid("Poster", "uri", new BrsString("pkg:/images/a.png"))).toBe("pkg:/images/a.png");
            expect(setThenInvalid("Label", "text", new BrsString("abc"))).toBe("abc");
        });

        test("vector2d fields keep their value", () => {
            const ints = (...v) => new RoArray(v.map((n) => new Float(n).box()));
            expect(setThenInvalid("Group", "translation", ints(10, 20))).toEqual([10, 20]);
            expect(setThenInvalid("Group", "scale", ints(2, 3))).toEqual([2, 3]);
        });

        test("a vector2darray field keeps its value", () => {
            const pair = (...v) => new RoArray(v.map((n) => new Float(n).box()));
            const node = SGNodeFactory.createNode("Node");
            node.addNodeField("v2a", "vector2darray", false);
            node.setValue("v2a", new RoArray([pair(1, 2), pair(3, 4)]));
            node.setValue("v2a", BrsInvalid.Instance);
            expect(node.getValueJS("v2a")).toEqual([
                [1, 2],
                [3, 4],
            ]);
        });

        test("color fields are left as they were", () => {
            expect(setThenInvalid("Label", "color", new Int32(-16776961))).toBe(-16776961);
        });
    });
});
