const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const {
    BrsDevice,
    BrsString,
    BrsBoolean,
    Int32,
    Int64,
    Float,
    Double,
    Interpreter,
    RoArray,
    RoAssociativeArray,
    RoMessagePort,
} = core;

/**
 * A value of another type written to a SceneGraph field. The expected values are the device's
 * (test/simulator/probes/field-coercion-probe, Roku Express 4K+, OS 16.1.4).
 */
const str = (text) => new BrsString(text);
const array = (...items) => new RoArray(items);
const ints = (...v) => array(...v.map((n) => new Int32(n)));
const aa = () => new RoAssociativeArray([]);

/** Created once: an Interpreter replaces `BrsDevice.stderr`, which the tests spy on. */
let interpreter;

/** Calls one of the node's methods, as an app does. */
function call(node, method, ...args) {
    interpreter ??= new Interpreter();
    return interpreter.call(node.getMethod(method), args, node.m, interpreter.location);
}

/** A plain Node with a field `f` of `type` holding `initial`. */
function nodeWith(type, initial) {
    const node = SGNodeFactory.createNode("Node");
    node.addNodeField("f", type, false);
    if (initial !== undefined) {
        node.set(str("f"), initial);
    }
    return node;
}

describe("a value of another type written to a SceneGraph field", () => {
    let errors;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        interpreter ??= new Interpreter();
    });

    beforeEach(() => {
        errors = [];
        vi.spyOn(BrsDevice.stderr, "write").mockImplementation((msg) => errors.push(msg));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    /** `setField("f", value)` on a field of `type` holding `initial`: what it returns and what the field holds. */
    function setField(type, initial, value) {
        const node = nodeWith(type, initial);
        errors = [];
        const result = call(node, "setfield", str("f"), value).toBoolean();
        return [result, node.getValueJS("f")];
    }

    describe("a string is read by the number it starts with", () => {
        test.each([
            ["integer", "1", 1],
            ["integer", "-2", -2],
            ["integer", "1.5", 1],
            ["integer", "1 ", 1],
            ["integer", "+5", 5],
            ["integer", "12abc", 12],
            ["integer", "1e2", 100],
            ["integer", "1.5e1x", 15],
            ["integer", "0x10", 16],
            ["integer", "&h10", 16],
            ["integer", "#FF0000", 16711680],
            ["integer", "0xFFFFFFFF", -1],
            ["integer", "4294967295", 2147483647],
            ["integer", "true", 1],
            ["integer", "TRUE", 1],
            ["integer", "trueabc", 1],
            ["integer", "false", 0],
            ["float", "1.5", 1.5],
            ["float", "0x10", 16],
            ["double", "1.5", 1.5],
            ["time", "1.5", 1.5],
            ["time", "-2", 0],
            ["time", "", 0],
            ["boolean", "0", false],
            ["boolean", "0.0", false],
            ["boolean", "false", false],
            ["color", "1", 1],
            ["color", "1.5", 1],
            ["color", "0x10", 0x10ff],
            ["color", "#FF0000", 0xff0000ff | 0],
            ["color", "#FF000080", 0xff000080 | 0],
            ["color", "0x80FF0000", 0x80ff0000 | 0],
            ["color", "0x", 255],
        ])("%s takes %j as %j", (type, text, expected) => {
            const initial = type === "boolean" ? BrsBoolean.True : new Int32(5);
            expect(setField(type, initial, str(text))).toEqual([true, expected]);
            expect(errors).toEqual([]);
        });

        test("a longinteger keeps 64 bits", () => {
            const node = nodeWith("longinteger", new Int64(5));
            expect(call(node, "setfield", str("f"), str("12abc")).toBoolean()).toBe(true);
            expect(node.getValue("f").getValue().toNumber()).toBe(12);
        });

        test.each([
            ["integer", " 1"],
            ["integer", ""],
            ["integer", "abc"],
            ["float", "abc"],
            ["boolean", "abc"],
            ["boolean", "yes"],
            ["time", "abc"],
            ["color", "FF0000FF"],
            ["color", "true"],
            ["color", "#"],
            ["color", ""],
        ])("%s rejects %j: setField returns false, logs and keeps the value", (type, text) => {
            const initial = type === "boolean" ? BrsBoolean.True : new Int32(5);
            const before = nodeWith(type, initial).getValueJS("f");
            expect(setField(type, initial, str(text))).toEqual([false, before]);
            expect(errors.length).toBe(1);
            expect(errors[0]).toContain("Type mismatch");
        });

        test.each([
            ["intarray", "1.5", [1]],
            ["floatarray", "true", [1]],
            ["boolarray", "0", [false]],
            ["boolarray", "12abc", [true]],
            ["stringarray", "0x10", ["16"]],
            ["stringarray", "true", ["1"]],
            ["array", "1", [1]],
            ["array", "1.5", [1.5]],
            ["array", "true", [true]],
            ["intarray", "[1,2]", [1, 2]],
            ["stringarray", "[1,2]", ["1", "2"]],
            ["array", "[]", []],
        ])("%s takes %j as %j", (type, text, expected) => {
            expect(setField(type, ints(9), str(text))).toEqual([true, expected]);
        });

        test.each([
            ["intarray", "abc"],
            ["floatarray", ""],
            ["stringarray", " 1"],
            ["intarray", "{}"],
        ])("%s rejects %j", (type, text) => {
            const before = nodeWith(type, ints(9)).getValueJS("f");
            expect(setField(type, ints(9), str(text))).toEqual([false, before]);
        });

        test.each([
            ["vector2d", "[1,2]", true, [1, 2]],
            ["vector2d", "[1, 2, 3, 4]", false, [3, 4]],
            ["vector2d", "abc", false, [3, 4]],
            ["vector2d", "1", false, [3, 4]],
        ])("setField reads a %s literal: %j", (type, text, accepted, expected) => {
            expect(setField(type, ints(3, 4), str(text))).toEqual([accepted, expected]);
        });

        test.each([
            ["{}", true, {}],
            ["[1,2]", false, { a: 1 }],
            ["abc", false, { a: 1 }],
        ])("setField reads an assocarray literal: %j", (text, accepted, expected) => {
            const initial = new RoAssociativeArray([{ name: str("a"), value: new Int32(1) }]);
            expect(setField("assocarray", initial, str(text))).toEqual([accepted, expected]);
        });
    });

    describe("a uri takes a string that doesn't start with a number", () => {
        test.each(["abc", "", " 1", "-", "pkg:/1.png", "http://x/1.png"])("takes %j", (text) => {
            expect(setField("uri", str("pkg:/a.png"), str(text))).toEqual([true, text]);
        });

        test.each([str("1.png"), str("0"), str("12abc"), str("true"), str("#FF0000"), new Int32(7), BrsBoolean.True])(
            "rejects %s",
            (value) => {
                expect(setField("uri", str("pkg:/a.png"), value)).toEqual([false, "pkg:/a.png"]);
            }
        );
    });

    describe("numbers and booleans convert to the field's type", () => {
        test.each([
            ["integer", BrsBoolean.True, 1],
            ["integer", new Float(7.5), 7],
            ["float", BrsBoolean.False, 0],
            ["boolean", new Int32(0), false],
            ["string", new Int32(7), "7"],
            ["string", BrsBoolean.True, "1"],
            ["color", new Float(7.5), 7],
            ["time", new Int32(7), 7],
            ["time", new Float(-2.5), 0],
            ["intarray", BrsBoolean.True, [1]],
            ["boolarray", new Int32(7), [true]],
            ["boolarray", ints(1, 0), [true, false]],
            ["stringarray", new Float(7.5), ["7.5"]],
            ["stringarray", array(new Int32(1), BrsBoolean.False), ["1", "0"]],
        ])("%s takes %s", (type, value, expected) => {
            const initial = type === "boolean" ? BrsBoolean.True : undefined;
            expect(setField(type, initial, value)).toEqual([true, expected]);
        });

        test("a boolean field holding true takes 7 without a change", () => {
            const node = nodeWith("boolean", BrsBoolean.True);
            expect(call(node, "setfield", str("f"), new Int32(7)).toBoolean()).toBe(true);
            expect(node.getValueJS("f")).toBe(true);
        });

        test("a time field stores a Double", () => {
            const node = nodeWith("time");
            node.set(str("f"), new Int32(7));
            expect(node.getValue("f").unbox()).toBeInstanceOf(Double);
        });

        test.each([
            ["time", new Int64(7)],
            ["time", BrsBoolean.True],
            ["color", new Int64(7)],
            ["color", BrsBoolean.False],
            ["array", new Int32(7)],
            ["integer", aa()],
            ["string", ints(1)],
        ])("%s rejects %s", (type, value) => {
            const node = nodeWith(type);
            const before = node.getValueJS("f");
            errors = [];
            expect(call(node, "setfield", str("f"), value).toBoolean()).toBe(false);
            expect(node.getValueJS("f")).toEqual(before);
        });
    });

    describe("built-in fields", () => {
        test.each([
            ["Rectangle", "1", true, 1],
            ["Rectangle", "0xFF0000FF", true, 0xff0000ff | 0],
            ["Rectangle", "FF0000FF", false, -1],
            ["Rectangle", "", false, -1],
            ["Label", "abc", false, undefined],
        ])("%s.color takes %j: %s", (type, text, accepted, expected) => {
            const node = SGNodeFactory.createNode(type);
            const before = node.getValueJS("color");
            node.set(str("color"), str(text));
            expect(node.getValueJS("color")).toBe(accepted ? expected : before);
            expect(errors.length).toBe(accepted ? 0 : 1);
        });

        test("Group.translation reads a vector2d literal through setField", () => {
            const group = SGNodeFactory.createNode("Group");
            expect(call(group, "setfield", str("translation"), str("[10,20]")).toBoolean()).toBe(true);
            expect(group.getValueJS("translation")).toEqual([10, 20]);
            expect(call(group, "setfield", str("translation"), str("abc")).toBoolean()).toBe(false);
            expect(group.getValueJS("translation")).toEqual([10, 20]);
        });
    });

    describe("all 64 bits of a longinteger string", () => {
        test.each([
            ["9007199254740993", "9007199254740993"],
            ["-9223372036854775808", "-9223372036854775808"],
            ["0xFFFFFFFFFFFFFFFF", "-1"],
            ["-12abc", "-12"],
            ["1.5", "1"],
            ["true", "1"],
        ])("reads %j as %s", (text, expected) => {
            const node = nodeWith("longinteger", new Int64(0));
            expect(call(node, "setfield", str("f"), str(text)).toBoolean()).toBe(true);
            expect(node.getValue("f").unbox().getValue().toString()).toBe(expected);
        });
    });

    test.each(["[abc]", "[1,", "[1]]"])("a field holding invalid rejects the malformed literal %j", (text) => {
        const node = nodeWith("array", core.BrsInvalid.Instance);
        expect(core.isInvalid(node.getValue("f"))).toBe(true);
        expect(call(node, "setfield", str("f"), str(text)).toBoolean()).toBe(false);
        expect(core.isInvalid(node.getValue("f"))).toBe(true);
    });

    test("a write that skips validation keeps the value for a string the field can't read", () => {
        const node = nodeWith("boolean", BrsBoolean.True);
        node.setValueSilent("f", str("no"));
        expect(node.getValueJS("f")).toBe(true);
        node.setValueSilent("f", str("false"));
        expect(node.getValueJS("f")).toBe(false);
    });

    test("append only adds the fields a node doesn't have (field-append-probe)", () => {
        const node = nodeWith("integer", new Int32(5));
        const fields = [
            { name: str("F"), value: new Int32(7) },
            { name: str("added"), value: str("x") },
        ];
        call(node, "append", new RoAssociativeArray(fields));
        expect(node.getValueJS("f")).toBe(5);
        expect(node.getValueJS("added")).toBe("x");
        call(node, "append", nodeWith("integer", new Int32(9)));
        expect(node.getValueJS("f")).toBe(5);
    });

    test.each([
        [new Int32(-2), -2],
        [new Double(-2.5), 0],
        [str("-2"), 0],
    ])("a time field stores a negative %s as %s on every write path", (value, expected) => {
        const fields = new RoAssociativeArray([{ name: str("f"), value }]);
        const writes = [
            (node) => node.set(str("f"), value),
            (node) => call(node, "setfield", str("f"), value),
            (node) => call(node, "setfields", fields),
            (node) => call(node, "update", fields, BrsBoolean.False),
        ];
        for (const write of writes) {
            const node = nodeWith("time", new Double(5));
            write(node);
            expect(node.getValueJS("f")).toBe(expected);
        }
    });

    describe("type mismatch reporting by write path", () => {
        test("node.f = x and setField log it; setFields and update don't, and setFields returns true", () => {
            const node = nodeWith("integer", new Int32(5));
            errors = [];
            node.set(str("f"), str("abc"));
            expect(errors.length).toBe(1);
            expect(call(node, "setfield", str("f"), aa()).toBoolean()).toBe(false);
            expect(errors.length).toBe(2);
            const fields = new RoAssociativeArray([{ name: str("f"), value: str("abc") }]);
            expect(call(node, "setfields", fields).toBoolean()).toBe(true);
            call(node, "update", fields, BrsBoolean.False);
            expect(errors.length).toBe(2);
            expect(node.getValueJS("f")).toBe(5);
        });

        test("setFields and update convert the same strings", () => {
            const node = nodeWith("integer", new Int32(5));
            call(node, "setfields", new RoAssociativeArray([{ name: str("f"), value: str("0x10") }]));
            expect(node.getValueJS("f")).toBe(16);
            call(node, "update", new RoAssociativeArray([{ name: str("f"), value: str("12abc") }]), BrsBoolean.False);
            expect(node.getValueJS("f")).toBe(12);
        });

        test("setFields still logs a rejected invalid", () => {
            const node = nodeWith("uri", str("pkg:/a.png"));
            errors = [];
            call(node, "setfields", new RoAssociativeArray([{ name: str("f"), value: core.BrsInvalid.Instance }]));
            expect(errors.length).toBe(1);
        });
    });
});

describe("Poster.uri cleared", () => {
    const fakeInterpreter = { environment: {}, inSubEnv: () => {} };
    const image = "common:/images/icon_options.png";
    const failed = "common:/images/icon_options_off.png";

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    /** Records each loadStatus the poster notifies. */
    function watch(poster) {
        const port = new RoMessagePort();
        const statuses = [];
        port.pushMessage = (event) => statuses.push(event.fieldValue.toString());
        poster.addObserver(fakeInterpreter, "unscoped", str("loadStatus"), port);
        return statuses;
    }

    test("a loaded Poster goes through loading to failed and shows failedBitmapUri", () => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.set(str("failedBitmapUri"), str(failed));
        poster.set(str("uri"), str(image));
        expect(poster.getValueJS("loadStatus")).toBe("ready");
        const statuses = watch(poster);
        poster.set(str("uri"), str(""));
        expect(statuses).toEqual(["loading", "failed"]);
        expect(poster.getValueJS("uri")).toBe("");
        expect(poster.getValueJS("bitmapWidth")).toBe(0);
        expect(poster.getValueJS("bitmapHeight")).toBe(0);
        expect(poster.bitmap?.isValid()).toBe(true);
        // Writing "" again changes nothing.
        poster.set(str("uri"), str(""));
        expect(statuses).toEqual(["loading", "failed"]);
    });

    test("without failedBitmapUri nothing is drawn", () => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.set(str("uri"), str(image));
        poster.set(str("uri"), str(""));
        expect(poster.getValueJS("loadStatus")).toBe("failed");
        expect(poster.bitmap).toBeUndefined();
    });

    test("a Poster that never had an image stays at none", () => {
        const poster = SGNodeFactory.createNode("Poster");
        const statuses = watch(poster);
        poster.set(str("uri"), str(""));
        expect(statuses).toEqual([]);
        expect(poster.getValueJS("loadStatus")).toBe("none");
    });

    test("a failed load doesn't report the size of failedBitmapUri", () => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.set(str("failedBitmapUri"), str(failed));
        poster.set(str("uri"), str("common:/images/missing.png"));
        expect(poster.getValueJS("loadStatus")).toBe("failed");
        expect(poster.getValueJS("bitmapWidth")).toBe(0);
        expect(poster.bitmap?.isValid()).toBe(true);
    });

    test("a uri that starts with a number is rejected and the image stays", () => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.set(str("uri"), str(image));
        const width = poster.getValueJS("bitmapWidth");
        poster.set(str("uri"), str("1.png"));
        expect(poster.getValueJS("uri")).toBe(image);
        expect(poster.getValueJS("loadStatus")).toBe("ready");
        expect(poster.getValueJS("bitmapWidth")).toBe(width);
    });
});

describe("a node acts on the value its field stores", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    test.each([
        [str("2"), 2],
        [BrsBoolean.True, 1],
        [new Float(3.7), 3],
    ])("a list jumps to the item a %s write stores", (value, expected) => {
        const content = SGNodeFactory.createNode("ContentNode");
        for (let i = 0; i < 8; i++) {
            content.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
        }
        const list = SGNodeFactory.createNode("LabelList");
        list.set(str("content"), content);
        list.set(str("jumpToItem"), value);
        expect(list.getValueJS("jumpToItem")).toBe(expected);
        expect(list.getValueJS("itemFocused")).toBe(expected);
    });

    test("a TargetGroup wraps on a wrap write of a number or string", () => {
        const group = SGNodeFactory.createNode("TargetGroup");
        group.set(str("wrap"), new Int32(1));
        expect(group.wrap).toBe(true);
        group.set(str("wrap"), str("false"));
        expect(group.wrap).toBe(false);
    });

    test.each([
        ["", [0, 0]],
        ["common:/images/missing.png", [0, 0]],
        ["common:/images/icon_options_off.png", [0, 0, "width", "height"]],
    ])("a loaded Poster notifies its bitmap size as 0, then the new one: %j", (uri, expected) => {
        const poster = SGNodeFactory.createNode("Poster");
        poster.set(str("uri"), str("common:/images/icon_options.png"));
        const port = new RoMessagePort();
        const sizes = [];
        port.pushMessage = (event) => sizes.push(event.fieldValue.getValue());
        const fakeInterpreter = { environment: {}, inSubEnv: () => {} };
        poster.addObserver(fakeInterpreter, "unscoped", str("bitmapWidth"), port);
        poster.addObserver(fakeInterpreter, "unscoped", str("bitmapHeight"), port);
        poster.set(str("uri"), str(uri));
        const size = { width: poster.getValueJS("bitmapWidth"), height: poster.getValueJS("bitmapHeight") };
        expect(sizes).toEqual(expected.map((item) => size[item] ?? item));
        // Without a size before, a failed load has no change to notify.
        if (uri === "") {
            poster.set(str("uri"), str("common:/images/missing.png"));
            expect(sizes).toEqual([0, 0]);
        }
    });

    describe("a uri the field rejects changes nothing", () => {
        test("SoundEffect", () => {
            const sfx = SGNodeFactory.createNode("SoundEffect");
            const setUri = vi.spyOn(sfx, "setUri");
            sfx.set(str("uri"), str("1.wav"));
            expect(setUri).not.toHaveBeenCalled();
            sfx.set(str("uri"), str("pkg:/sounds/a.wav"));
            expect(setUri).toHaveBeenCalledTimes(1);
        });

        test("Font", () => {
            const font = SGNodeFactory.createNode("Font");
            const register = vi.spyOn(font.fontRegistry, "registerFont").mockImplementation(() => {});
            font.set(str("uri"), str("1.ttf"));
            expect(register).not.toHaveBeenCalled();
            expect(font.getValueJS("uri")).toBe("");
        });

        test("ScrollableText", () => {
            const text = SGNodeFactory.createNode("ScrollableText");
            text.set(str("scrollbarTrackBitmapUri"), str("common:/images/icon_options.png"));
            const track = text.customTrackBitmap;
            expect(track?.isValid()).toBe(true);
            text.set(str("scrollbarTrackBitmapUri"), str("1.png"));
            text.set(str("scrollbarTrackBitmapUri"), core.BrsInvalid.Instance);
            expect(text.customTrackBitmap).toBe(track);
        });
    });
});
