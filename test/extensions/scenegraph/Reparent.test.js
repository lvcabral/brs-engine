const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { Node, ContentNode } = scenegraph;
const { BrsInvalid } = core;

describe("attaching a node that already has a parent reparents it (single-parent invariant)", () => {
    test("appendChildToParent detaches the child from its previous parent", () => {
        // Mirrors moving an XML-declared child into another container via appendChild in init():
        // on Roku a node has exactly one parent, so the old parent must not keep (and render) it.
        const oldParent = new Node([], "Group");
        const newParent = new Node([], "Group");
        const child = new Node([], "Group");

        oldParent.appendChildToParent(child);
        expect(oldParent.getNodeChildren()).toContain(child);

        newParent.appendChildToParent(child);
        expect(oldParent.getNodeChildren()).not.toContain(child);
        expect(oldParent.getNodeChildren()).toHaveLength(0);
        expect(newParent.getNodeChildren()).toEqual([child]);
        expect(child.getNodeParent()).toBe(newParent);
    });

    test("insertChildAtIndex detaches the child from its previous parent", () => {
        const oldParent = new Node([], "Group");
        const newParent = new Node([], "Group");
        const sibling = new Node([], "Group");
        const child = new Node([], "Group");

        oldParent.appendChildToParent(child);
        newParent.appendChildToParent(sibling);

        newParent.insertChildAtIndex(child, 0);
        expect(oldParent.getNodeChildren()).toHaveLength(0);
        expect(newParent.getNodeChildren()).toEqual([child, sibling]);
        expect(child.getNodeParent()).toBe(newParent);
    });

    test("replaceChildAtIndex detaches the new child from its previous parent", () => {
        const oldParent = new Node([], "Group");
        const newParent = new Node([], "Group");
        const placeholder = new Node([], "Group");
        const child = new Node([], "Group");

        oldParent.appendChildToParent(child);
        newParent.appendChildToParent(placeholder);

        newParent.replaceChildAtIndex(child, 0);
        expect(oldParent.getNodeChildren()).toHaveLength(0);
        expect(newParent.getNodeChildren()).toEqual([child]);
        expect(child.getNodeParent()).toBe(newParent);
        expect(placeholder.getNodeParent()).toBe(BrsInvalid.Instance);
    });

    test("same-parent append moves the child to the end without duplication", () => {
        // Device behavior: re-appending an existing child reorders it to the end — apps rely on
        // this to move a menu entry after a newly appended one (see AppendChildReorder.test.js).
        const parent = new Node([], "Group");
        const first = new Node([], "Group");
        const second = new Node([], "Group");

        parent.appendChildToParent(first);
        parent.appendChildToParent(second);
        parent.appendChildToParent(first);
        expect(parent.getNodeChildren()).toEqual([second, first]);
        expect(parent.getNodeChildren()).toHaveLength(2);
        expect(first.getNodeParent()).toBe(parent);
    });

    test("same-parent insert still reorders without duplication", () => {
        const parent = new Node([], "Group");
        const first = new Node([], "Group");
        const second = new Node([], "Group");

        parent.appendChildToParent(first);
        parent.appendChildToParent(second);
        parent.insertChildAtIndex(second, 0);
        expect(parent.getNodeChildren()).toEqual([second, first]);
        expect(second.getNodeParent()).toBe(parent);
    });

    describe.each(["Group", "ContentNode"])("moving a child of the same %s (move-child-probe)", (type) => {
        /** A parent of A..E, and how its children read afterwards. */
        function family() {
            const make = () => (type === "ContentNode" ? new ContentNode() : new Node([], type));
            const parent = make();
            const nodes = {};
            for (const id of "ABCDEX") {
                nodes[id] = make();
                if (id !== "X") {
                    parent.appendChildToParent(nodes[id]);
                }
            }
            const order = () =>
                parent
                    .getNodeChildren()
                    .map((child) => Object.keys(nodes).find((id) => nodes[id] === child))
                    .join("");
            return { parent, nodes, order };
        }

        test.each([
            ["A", 0, "ABCDE"],
            ["A", 1, "BACDE"],
            ["A", 3, "BCDAE"],
            ["A", 4, "BCDEA"],
            ["A", 9, "BCDEA"],
            ["A", -1, "BCDEA"],
            ["C", 3, "ABDCE"],
            ["E", 1, "AEBCD"],
            ["X", 2, "ABXCDE"],
        ])("insertChild(%s, %i) gives %s", (id, index, expected) => {
            const { parent, nodes, order } = family();
            expect(parent.insertChildAtIndex(nodes[id], index)).toBe(true);
            expect(order()).toBe(expected);
            expect(nodes[id].getNodeParent()).toBe(parent);
        });

        test.each([
            ["A", 0, "ACDE"],
            ["A", 1, "BADE"],
            ["A", 3, "BCDA"],
            ["A", 4, "BCDEA"],
            ["C", 1, "ACDE"],
            ["D", 0, "DBCE"],
            ["X", 4, "ABCDX"],
        ])("replaceChild(%s, %i) gives %s", (id, index, expected) => {
            const { parent, nodes, order } = family();
            expect(parent.replaceChildAtIndex(nodes[id], index)).toBe(true);
            expect(order()).toBe(expected);
            expect(nodes[id].getNodeParent()).toBe(parent);
        });

        const moves = [
            ["insertChild", (parent, child) => parent.insertChildAtIndex(child, 3), "BCDAE"],
            ["replaceChild", (parent, child) => parent.replaceChildAtIndex(child, 2), "BCAE"],
            ["appendChild", (parent, child) => parent.appendChildToParent(child), "BCDEA"],
        ];

        /** Runs `action` at each record written to `parent`'s change field. */
        function onChange(parent, action) {
            const record = parent.recordChildChange;
            parent.recordChildChange = function (...args) {
                record.apply(this, args);
                action(...args);
            };
        }

        test.each(moves)("%s has no parent while it is out of the list", (_name, move, expected) => {
            const { parent, nodes, order } = family();
            const log = [];
            onChange(parent, (operation) => log.push([operation, nodes.A.getNodeParent() === parent]));
            expect(move(parent, nodes.A)).toBe(true);
            expect(order()).toBe(expected);
            expect(log[0]).toEqual(["remove", false]);
            expect(log).toHaveLength(2);
            expect(log[1][1]).toBe(true);
        });

        test.each(moves)("%s wins over an observer that attaches the child elsewhere", (_name, move, expected) => {
            const { parent, nodes, order } = family();
            const other = type === "ContentNode" ? new ContentNode() : new Node([], type);
            onChange(parent, (operation) => {
                if (operation === "remove") {
                    other.appendChildToParent(nodes.A);
                }
            });
            expect(move(parent, nodes.A)).toBe(true);
            expect(order()).toBe(expected);
            expect(nodes.A.getNodeParent()).toBe(parent);
            // As on the device, the observer's parent keeps listing it.
            expect(other.getNodeChildren()).toEqual([nodes.A]);
        });

        test("appendChild of the last child removes and adds it", () => {
            const { parent, nodes, order } = family();
            const log = [];
            onChange(parent, (operation, index) => log.push([operation, index]));
            expect(parent.appendChildToParent(nodes.E)).toBe(true);
            expect(order()).toBe("ABCDE");
            expect(log).toEqual([
                ["remove", 4],
                ["add", 4],
            ]);
        });
    });

    test("ContentNode append detaches from the previous ContentNode parent", () => {
        const oldParent = new ContentNode();
        const newParent = new ContentNode();
        const child = new ContentNode();

        oldParent.appendChildToParent(child);
        expect(oldParent.getNodeChildren()).toContain(child);

        newParent.appendChildToParent(child);
        expect(oldParent.getNodeChildren()).not.toContain(child);
        expect(newParent.getNodeChildren()).toEqual([child]);
        expect(child.getNodeParent()).toBe(newParent);
    });
});
