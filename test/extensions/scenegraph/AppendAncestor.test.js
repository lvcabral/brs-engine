const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory } = scenegraph;
const { BrsBoolean, Int32, Interpreter, RoArray } = core;

/**
 * A node can't become a child of itself or of a node below it: the tree would loop, and every walk up or down
 * it would never end (DEVICE-MEASURED, OS 16.1, test/simulator/probes/append-ancestor-probe).
 */
describe.each(["Group", "ContentNode"])("attaching a %s inside itself", (type) => {
    let a, b, c, x;

    beforeEach(() => {
        [a, b, c, x] = [0, 1, 2, 3].map(() => SGNodeFactory.createNode(type));
        a.appendChildToParent(b);
        b.appendChildToParent(c);
    });

    function call(node, method, ...args) {
        const interpreter = new Interpreter();
        return interpreter.call(node.getMethod(method), args, node.m, interpreter.location).toBoolean();
    }

    function expectTree(childrenOfB) {
        expect(a.getNodeParent() === b).toBe(false);
        expect(b.getNodeParent() === a).toBe(true);
        expect(a.getNodeChildren().map((node) => node === b)).toEqual([true]);
        expect(b.getNodeChildren().map((node) => node.getAddress())).toEqual(
            childrenOfB.map((node) => node.getAddress())
        );
    }

    test.each([
        ["appendChild of the parent", () => call(b, "appendchild", a)],
        ["appendChild of the grandparent", () => call(c, "appendchild", a)],
        ["appendChild of itself", () => call(a, "appendchild", a)],
        ["insertChild", () => call(b, "insertchild", a, new Int32(0))],
        ["insertChild of itself", () => call(a, "insertchild", a, new Int32(0))],
        ["replaceChild", () => call(b, "replacechild", a, new Int32(0))],
        ["reparent", () => call(a, "reparent", b, BrsBoolean.False)],
    ])("%s is refused and leaves the tree alone", (_name, attach) => {
        expect(attach()).toBe(false);
        expectTree([c]);
    });

    // A device builds the loop in these and returns true. The engine skips the node that would cause it.
    test("appendChildren, insertChildren and replaceChildren skip the node", () => {
        expect(call(b, "appendchildren", new RoArray([x, a]))).toBe(true);
        expectTree([c, x]);
        b.removeChildByReference(x);
        expect(call(b, "insertchildren", new RoArray([x, a]), new Int32(0))).toBe(true);
        expectTree([x, c]);
        expect(call(b, "replacechildren", new RoArray([a]), new Int32(0))).toBe(true);
        expectTree([x, c]);
    });
});

test("a grid's focusFeedbackPoster ignores a Poster that holds the grid", () => {
    // Lists need the common: fonts.
    const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
    core.BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    const poster = SGNodeFactory.createNode("Poster");
    const list = SGNodeFactory.createNode("LabelList");
    poster.appendChildToParent(list);
    const own = list.getValue("focusFeedbackPoster");

    list.setValue("focusFeedbackPoster", poster);
    expect(list.getValue("focusFeedbackPoster") === own).toBe(true);
    expect(poster.getNodeParent() === list).toBe(false);
});
