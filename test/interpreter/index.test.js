const fs = require("fs");
const path = require("path");
const scenegraph = require("../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../packages/node/bin/brs.node.js");

const { sgRoot, createNode, getComponentDefinitionMap, setupInterpreterWithSubEnvs } = scenegraph;
const { BrsDevice, BrsString, Double, Float, Interpreter, ValueKind } = core;

const COMPONENTS = {
    "ReturnCoercion.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="ReturnCoercion" extends="Node">
    <interface>
        <function name="intAsFloat" />
        <function name="intAsDouble" />
    </interface>
    <script type="text/brightscript" uri="pkg:/components/ReturnCoercion.brs" />
</component>`,
    "ReturnCoercion.brs": `function intAsFloat() as float
    return 5
end function

function intAsDouble() as double
    return 5
end function`,
};

describe("interpreter resolveReturn with callFunc", () => {
    let interpreter;
    let node;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../packages/scenegraph/assets/common.zip"));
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
        sgRoot.setInterpreter(interpreter);
        sgRoot.setCurrentThread(0);
        node = createNode("ReturnCoercion", interpreter);
    });

    afterEach(() => {
        sgRoot.setNodeDefMap(new Map());
        sgRoot.setCurrentThread(0);
    });

    function callFunc(name) {
        return interpreter.call(node.getMethod("callfunc"), [new BrsString(name)], node.m, interpreter.location);
    }

    test("coerces Integer literal 5 to Float when declared as Float", () => {
        const result = callFunc("intAsFloat");
        expect(result).toBeInstanceOf(Float);
        expect(result.kind).toBe(ValueKind.Float);
        expect(result.getValue()).toBe(5);
    });

    test("coerces Integer literal 5 to Double when declared as Double", () => {
        const result = callFunc("intAsDouble");
        expect(result).toBeInstanceOf(Double);
        expect(result.kind).toBe(ValueKind.Double);
        expect(result.getValue()).toBe(5);
    });
});
