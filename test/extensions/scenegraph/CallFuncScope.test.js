const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { sgRoot, createNode, getComponentDefinitionMap, setupInterpreterWithSubEnvs } = scenegraph;
const { BrsDevice, BrsInvalid, BrsString, Int32, Interpreter } = core;

const COMPONENTS = {
    "StubComponent.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="StubComponent" extends="Node">
    <interface>
        <function name="log" />
        <function name="abs" />
    </interface>
</component>`,
    "CustomComponent.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="CustomComponent" extends="Node">
    <interface>
        <function name="log" />
    </interface>
    <script type="text/brightscript" uri="pkg:/components/CustomComponent.brs" />
</component>`,
    "CustomComponent.brs": `function log(message as string) as string
    return "custom:" + message
end function`,
};

describe("callFunc module-scope resolution", () => {
    let interpreter;
    let definitions;
    let errors;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        BrsDevice.fileSystem.mkdirSync("pkg:/components");
        for (const [name, text] of Object.entries(COMPONENTS)) {
            BrsDevice.fileSystem.writeFileSync(`pkg:/components/${name}`, text);
        }
    });

    beforeEach(() => {
        errors = [];
        interpreter = new Interpreter();
        vi.spyOn(BrsDevice.stderr, "write").mockImplementation((msg) => errors.push(msg));
        definitions = getComponentDefinitionMap(BrsDevice.fileSystem);
        setupInterpreterWithSubEnvs(interpreter, definitions, new Map());
        sgRoot.setNodeDefMap(definitions);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        sgRoot.setNodeDefMap(new Map());
    });

    function callFunc(node, name, ...args) {
        return interpreter.call(
            node.getMethod("callfunc"),
            [new BrsString(name), ...args],
            node.m,
            interpreter.location
        );
    }

    test("returns invalid instead of falling through to global stdlib when interface function is unimplemented", () => {
        const node = createNode("StubComponent", interpreter);
        const logResult = callFunc(node, "log", new BrsString("hello"));
        const absResult = callFunc(node, "abs", new Int32(-5));

        expect(logResult).toBe(BrsInvalid.Instance);
        expect(absResult).toBe(BrsInvalid.Instance);
        expect(errors.some((msg) => msg.includes("non-implemented function log"))).toBe(true);
        expect(errors.some((msg) => msg.includes("non-implemented function abs"))).toBe(true);
    });

    test("invokes component's own module-scope function when implemented with a stdlib name", () => {
        const node = createNode("CustomComponent", interpreter);
        const result = callFunc(node, "log", new BrsString("hello"));

        expect(result.getValue()).toBe("custom:hello");
        expect(errors).toEqual([]);
    });

    test("returns invalid safely when componentDef.environment is missing", () => {
        const stubDef = definitions.get("stubcomponent");
        stubDef.environment = undefined;
        const node = createNode("StubComponent", interpreter);

        const result = callFunc(node, "log", new Int32(10));
        expect(result).toBe(BrsInvalid.Instance);
        expect(errors.some((msg) => msg.includes("non-implemented function log"))).toBe(true);
    });
});
