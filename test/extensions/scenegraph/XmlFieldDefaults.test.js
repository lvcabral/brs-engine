const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { sgRoot, createNode, getComponentDefinitionMap, setupInterpreterWithSubEnvs, readFieldLiteral, SGNodeFactory } =
    scenegraph;
const { BrsDevice, BrsInvalid, BrsString, Interpreter, RoArray, RoAssociativeArray } = core;

const COMPONENTS = {
    "DefaultsComponent.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="DefaultsComponent" extends="Node">
    <interface>
        <field id="config" type="assocarray" value="{
            enabled: true,
            retries: 3,
            ratio: 1.5,
            mask: 0x10,
            title: 'sample'
            missing: invalid,
            nested: { flag: false, tags: ['a', &quot;b&quot;, 2] },
        }" />
        <field id="items" type="array" value="[1, 'two', true, invalid, 0x20, { k: 'v' }, [3, 4]]" />
        <field id="sentinel" type="assocarray" value="{ _node_: 'plain', _component_: 'keep' }" />
        <field id="casing" type="assocarray" value="{
            UnquotedKey: 1,
            'SingleQuoted': 2,
            &quot;DoubleQuoted&quot;: 3,
            NestedAA: { InnerUnquoted: true, 'InnerQuoted': false }
        }" />
    </interface>
</component>`,
};

describe("XML assocarray and array field default literals", () => {
    let interpreter;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        BrsDevice.fileSystem.mkdirSync("pkg:/components");
        for (const [name, text] of Object.entries(COMPONENTS)) {
            BrsDevice.fileSystem.writeFileSync(`pkg:/components/${name}`, text);
        }
    });

    beforeEach(() => {
        interpreter = new Interpreter();
        const definitions = getComponentDefinitionMap(BrsDevice.fileSystem);
        setupInterpreterWithSubEnvs(interpreter, definitions, new Map());
        sgRoot.setNodeDefMap(definitions);
    });

    afterEach(() => {
        sgRoot.setNodeDefMap(new Map());
    });

    test("parses non-empty multi-line XML assocarray defaults with unquoted keys and nested values", () => {
        const node = createNode("DefaultsComponent", interpreter);
        const config = node.getValue("config");

        expect(config).toBeInstanceOf(RoAssociativeArray);
        expect(node.getValueJS("config")).toEqual({
            enabled: true,
            retries: 3,
            ratio: 1.5,
            mask: 16,
            title: "sample",
            missing: null,
            nested: { flag: false, tags: ["a", "b", 2] },
        });
        expect(config.get(new BrsString("missing"))).toBe(BrsInvalid.Instance);
    });

    test("parses non-empty XML array defaults with mixed BrightScript literal values", () => {
        const node = createNode("DefaultsComponent", interpreter);
        const items = node.getValue("items");

        expect(items).toBeInstanceOf(RoArray);
        expect(node.getValueJS("items")).toEqual([1, "two", true, null, 32, { k: "v" }, [3, 4]]);
    });

    test("does not collide with serializer sentinel keys when building assocarrays directly", () => {
        const node = createNode("DefaultsComponent", interpreter);
        const sentinel = node.getValue("sentinel");

        expect(sentinel).toBeInstanceOf(RoAssociativeArray);
        expect(sentinel.get(new BrsString("_node_")).getValue()).toBe("plain");
        expect(sentinel.get(new BrsString("_component_")).getValue()).toBe("keep");
    });

    test("lowercases unquoted keys and preserves quoted keys in XML assocarray defaults", () => {
        const node = createNode("DefaultsComponent", interpreter);
        const casing = node.getValue("casing");

        expect(casing).toBeInstanceOf(RoAssociativeArray);
        expect(node.getValueJS("casing")).toEqual({
            unquotedkey: 1,
            SingleQuoted: 2,
            DoubleQuoted: 3,
            nestedaa: { innerunquoted: true, InnerQuoted: false },
        });
        expect(Object.keys(node.getValueJS("casing")).sort()).toEqual([
            "DoubleQuoted",
            "SingleQuoted",
            "nestedaa",
            "unquotedkey",
        ]);
        expect(Object.keys(node.getValueJS("casing").nestedaa).sort()).toEqual(["InnerQuoted", "innerunquoted"]);
    });

    test.each([
        ["array", "[abc]"],
        ["array", "[1,, [1]]"],
        ["array", "[1, 2] extra"],
        ["array", "[1, 2"],
        ["assocarray", "{a: }"],
        ["assocarray", "{a: 1"],
        ["assocarray", "{a: 1} extra"],
        ["assocarray", "[1, 2]"],
        ["assocarray", "abc"],
    ])("rejects malformed %s literal %j", (kind, literal) => {
        expect(readFieldLiteral(kind, literal)).toBeUndefined();
    });

    test("setField rejects malformed array and assocarray string literals and keeps prior value", () => {
        const node = SGNodeFactory.createNode("Node");
        node.addNodeField("arr", "array", false);
        node.addNodeField("aa", "assocarray", false);
        node.setValue("arr", new RoArray([new BrsString("keep")]));
        node.setValue("aa", new RoAssociativeArray([{ name: new BrsString("k"), value: new BrsString("v") }]));

        const setField = node.getMethod("setfield");
        expect(
            interpreter
                .call(setField, [new BrsString("arr"), new BrsString("[abc]")], node.m, interpreter.location)
                .toBoolean()
        ).toBe(false);
        expect(node.getValueJS("arr")).toEqual(["keep"]);

        expect(
            interpreter
                .call(setField, [new BrsString("aa"), new BrsString("{bad:")], node.m, interpreter.location)
                .toBoolean()
        ).toBe(false);
        expect(node.getValueJS("aa")).toEqual({ k: "v" });
    });
});
