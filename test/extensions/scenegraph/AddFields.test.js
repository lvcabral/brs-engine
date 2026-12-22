const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsBoolean, BrsString, Int32, Interpreter, RoArray, RoAssociativeArray, RoMessagePort } = core;

const str = (text) => new BrsString(text);
const aa = (fields) =>
    new RoAssociativeArray(Object.entries(fields).map(([name, value]) => ({ name: str(name), value })));

/**
 * `addFields` and `append` only add the fields a node doesn't have. The expected values are the device's
 * (test/simulator/probes/field-append-probe, Roku Express 4K+, OS 16.1.4).
 */
describe.each(["addFields", "append"])("node.%s", (method) => {
    let interpreter;

    beforeAll(() => {
        interpreter = new Interpreter();
    });

    function call(node, name, ...args) {
        return interpreter.call(node.getMethod(name), args, node.m, interpreter.location);
    }

    test("keeps the fields the node has and doesn't notify them", () => {
        const node = SGNodeFactory.createNode("Node");
        node.addNodeField("f", "integer", false);
        node.set(str("f"), new Int32(5));
        const port = new RoMessagePort();
        const events = [];
        port.pushMessage = (event) => events.push(event);
        node.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", str("f"), port);
        call(node, method, aa({ F: new Int32(7), id: str("changed"), added: str("x") }));
        expect(node.getValueJS("f")).toBe(5);
        expect(node.getValueJS("id")).toBe("");
        expect(node.getValueJS("added")).toBe("x");
        expect(events).toEqual([]);
    });

    test("keeps a built-in field nothing has written", () => {
        const timer = SGNodeFactory.createNode("Timer");
        call(timer, method, aa({ duration: new Int32(5) }));
        expect(timer.getValueJS("duration")).toBe(1);
        const group = SGNodeFactory.createNode("Group");
        call(group, method, aa({ visible: BrsBoolean.False }));
        expect(group.getValueJS("visible")).toBe(true);
    });

    test("doesn't store a value of a type a ContentNode's metadata rejects", () => {
        const content = SGNodeFactory.createNode("ContentNode");
        call(content, method, aa({ title: new RoArray([str("a")]), length: str("7") }));
        expect(content.getValueJS("title")).toBe("");
        expect(content.getValueJS("length")).toBe(7);
    });

    test("notifies a field holding the ContentNode once for each field added", () => {
        const holder = SGNodeFactory.createNode("Node");
        const content = SGNodeFactory.createNode("ContentNode");
        holder.addNodeField("content", "node", false);
        holder.set(str("content"), content);
        const port = new RoMessagePort();
        const events = [];
        port.pushMessage = (event) => events.push(event);
        holder.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", str("content"), port);
        call(content, method, aa({ title: str("new"), added: new Int32(1) }));
        expect(events).toHaveLength(2);
    });

    test("a node argument adds nothing", () => {
        const source = SGNodeFactory.createNode("Node");
        source.addNodeField("added", "string", false);
        const node = SGNodeFactory.createNode("Node");
        call(node, method, source);
        expect(node.hasNodeField("added")).toBe(false);
    });

    /** What `title` holds after the method writes "new" to a ContentNode the app did `access` on. */
    function titleAfter(access) {
        const content = SGNodeFactory.createNode("ContentNode");
        access(content);
        call(content, method, aa({ title: str("new") }));
        return content.getValueJS("title");
    }

    test.each([
        ["nothing", () => {}],
        ["hasField of another field", (node) => call(node, "hasField", str("url"))],
        ["keys", (node) => call(node, "keys")],
        ["items", (node) => call(node, "items")],
        ["getFields", (node) => call(node, "getFields")],
        ["an engine read, as a list drawing it does", (node) => node.getValueJS("title")],
    ])("sets a ContentNode's metadata after %s", (_, access) => {
        expect(titleAfter(access)).toBe("new");
    });

    test.each([
        ["hasField", "", (node) => call(node, "hasField", str("title"))],
        ["doesExist", "", (node) => call(node, "doesExist", str("title"))],
        ["getField", "", (node) => call(node, "getField", str("title"))],
        ["a read", "", (node) => node.get(str("title"))],
        ["addField", "", (node) => call(node, "addField", str("title"), str("string"), BrsBoolean.False)],
        ["a write", "old", (node) => node.set(str("title"), str("old"))],
        ["the same method", "old", (node) => call(node, method, aa({ title: str("old") }))],
    ])("keeps a ContentNode's metadata after %s", (_, expected, access) => {
        expect(titleAfter(access)).toBe(expected);
    });
});

describe("removeFields", () => {
    const removeFields = (node, ...names) => {
        const interpreter = new Interpreter();
        const list = new RoArray(names);
        return interpreter.call(node.getMethod("removeFields"), [list], node.m, interpreter.location).toBoolean();
    };

    test("removes every field named, skipping the ones it can't", () => {
        const node = SGNodeFactory.createNode("Node");
        for (const name of ["a", "b", "c"]) {
            node.addNodeField(name, "integer", false);
        }
        expect(removeFields(node, str("none"), str("a"), new Int32(5), str("b"))).toBe(true);
        expect(["a", "b", "c"].map((name) => node.hasNodeField(name))).toEqual([false, false, true]);
    });

    test("returns true when it removes none", () => {
        const node = SGNodeFactory.createNode("Node");
        expect(removeFields(node)).toBe(true);
        expect(removeFields(node, str("none"))).toBe(true);
    });
});

test("setFields still writes the fields a node has", () => {
    const interpreter = new Interpreter();
    const node = SGNodeFactory.createNode("ContentNode");
    node.set(str("title"), str("old"));
    interpreter.call(node.getMethod("setFields"), [aa({ title: str("new") })], node.m, interpreter.location);
    expect(node.getValueJS("title")).toBe("new");
});

test("doesExist finds a ContentNode's unset metadata, as hasField does", () => {
    const interpreter = new Interpreter();
    const node = SGNodeFactory.createNode("ContentNode");
    const exists = (name) =>
        interpreter.call(node.getMethod("doesExist"), [str(name)], node.m, interpreter.location).toBoolean();
    expect(exists("title")).toBe(true);
    expect(exists("noSuchField")).toBe(false);
});
