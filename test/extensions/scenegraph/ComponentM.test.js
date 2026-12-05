const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { sgRoot, createNode, initializeTask, getComponentDefinitionMap, setupInterpreterWithSubEnvs } = scenegraph;
const { SGNodeFactory, RoRenderThreadQueue } = scenegraph;
const { BrsDevice, BrsString, Interpreter, Lexer, Parser, RoAssociativeArray } = core;

const COMPONENTS = {
    "Item.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="Item" extends="Group">
    <script type="text/brightscript" uri="pkg:/components/Item.brs" />
</component>`,
    "Item.brs": `sub init()
    m.ready = true
end sub`,
    "Job.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="Job" extends="Task" />`,
};

const HANDLER = `
sub onMsg()
    if m.bmp = invalid
        m.bmp = CreateObject("roBitmap", {width: 16, height: 16, AlphaEnable: false})
        m.sizes = []
    end if
    m.sizes.push(m.bmp.GetPng(0, 0, 16, 16).Count())
end sub
`;

describe("references on a component's m", () => {
    let interpreter;
    let definitions;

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
        definitions = getComponentDefinitionMap(BrsDevice.fileSystem);
        setupInterpreterWithSubEnvs(interpreter, definitions, new Map());
        sgRoot.setNodeDefMap(definitions);
    });

    afterEach(() => {
        BrsDevice.setDeviceInfo({ ...BrsDevice.deviceInfo, debugOnCrash: false });
        sgRoot.setNodeDefMap(new Map());
    });

    /** How many more associative arrays `bscs` counts after `func`. */
    function countedArrays(func) {
        const count = () => BrsDevice.bscs.get("roAssociativeArray") ?? 0;
        BrsDevice.setDeviceInfo({ ...BrsDevice.deviceInfo, debugOnCrash: true });
        const before = count();
        func();
        return count() - before;
    }

    test("a node without a component keeps what a handler stored in its m", () => {
        const { tokens } = new Lexer().scan(HANDLER, "pkg:/source/main.brs");
        interpreter.exec(new Parser().parse(tokens).statements);
        const scene = SGNodeFactory.createNode("Scene");
        sgRoot.setScene(scene);
        const queue = new RoRenderThreadQueue();
        queue.getMethod("AddMessageHandler").call(interpreter, new BrsString("evt"), new BrsString("onMsg"));
        for (let i = 0; i < 3; i++) {
            queue.enqueue("evt", {});
            queue.drain(interpreter);
        }
        const sizes = scene.m.get(new BrsString("sizes")).getElements();
        expect(sizes).toHaveLength(3);
        expect(new Set(sizes.map((size) => size.getValue())).size).toBe(1);
    });

    test("a replaced m is released", () => {
        const node = SGNodeFactory.createNode("Group");
        const [first, second] = [new RoAssociativeArray([]), new RoAssociativeArray([])];
        node.m = first;
        node.m = first;
        expect(first.getReferenceCount()).toBe(1);
        node.m = second;
        expect(first.getReferenceCount()).toBe(0);
        expect(second.getReferenceCount()).toBe(1);
    });

    test("creating a component counts only its own m", () => {
        expect(countedArrays(() => createNode("Item", interpreter))).toBe(1);
        expect(countedArrays(() => createNode("Group", interpreter))).toBe(0);
    });

    test("creating a Task on its thread counts only its own m", () => {
        const inThread = sgRoot.threadId;
        const created = countedArrays(() => {
            initializeTask(interpreter, { id: 1, name: "Job", render: "render", m: {}, scene: {} });
        });
        sgRoot.setCurrentThread(inThread);
        expect(created).toBe(1);
    });

    test("a component type's environment has its own m and root m, not Main's", () => {
        const { environment } = definitions.get("item");
        const own = environment.createSubEnvironment();
        expect(own.getRootM()).not.toBe(interpreter.environment.getRootM());
        expect(own.get({ text: "m" })).toBe(own.getRootM());
    });
});
