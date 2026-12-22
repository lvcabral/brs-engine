const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot, sgClock, getBrsValueFromFieldType, ComponentDefinition } = scenegraph;
const { BrsDevice, BrsString, Int32, Interpreter, RoArray, RoMessagePort } = core;

/**
 * ZoomRowList `rowDecorationComponentName` instances, against a device trace and screenshot (Roku Express
 * 4K+, OS 16.1, test/simulator/probes/zoomrowlist-decoration-probe).
 */
describe("ZoomRowList row decorations", () => {
    let interpreter;
    let now;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    beforeEach(() => {
        interpreter = new Interpreter();
        now = 400_000;
        sgClock.setSource({ now: () => now, perfNow: () => now });
        sgRoot.uiTransitionsEnabled = true;
        const defs = new Map();
        for (const [name, base] of [
            ["Item", "Rectangle"],
            ["Deco", "Rectangle"],
            ["DecoB", "Rectangle"],
            ["NotDrawable", "Node"],
        ]) {
            const def = new ComponentDefinition(`pkg:/components/${name}.xml`);
            def.name = name;
            def.xmlNode = { attr: { name, extends: base } };
            if (name.startsWith("Deco")) {
                def.fields = {
                    rowFocused: { id: "rowFocused", type: "integer" },
                    rowCounterText: { id: "rowCounterText", type: "string" },
                    rowContent: { id: "rowContent", type: "node" },
                    rowFocusPercent: { id: "rowFocusPercent", type: "float" },
                    rowHeightPercent: { id: "rowHeightPercent", type: "float" },
                };
            }
            defs.set(name.toLowerCase(), def);
        }
        sgRoot.setNodeDefMap(defs);
        const scene = SGNodeFactory.createNode("Scene");
        sgRoot.setScene(scene);
        scene.setResolution("FHD");
    });

    afterEach(() => {
        vi.restoreAllMocks();
        sgClock.setSource();
        sgRoot.uiTransitionsEnabled = false;
        sgRoot.setFocused();
        sgRoot.setNodeDefMap(new Map());
    });

    function makeContent(cols) {
        const root = SGNodeFactory.createNode("ContentNode");
        for (let r = 0; r < 4; r++) {
            const row = SGNodeFactory.createNode("ContentNode");
            row.setValue("title", new BrsString(`Row ${r}`));
            for (let c = 0; c < cols; c++) {
                row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
            }
            root.appendChildToParent(row);
        }
        return root;
    }

    const names = (name) => new RoArray([new BrsString(name)]);

    function makeList(decoration = "Deco") {
        const list = SGNodeFactory.createNode("ZoomRowList");
        for (const [field, type, value] of [
            ["rowHeight", "floatarray", "[200]"],
            ["rowZoomHeight", "floatarray", "[320]"],
            ["rowItemHeight", "floatarray", "[140]"],
            ["rowItemZoomHeight", "floatarray", "[240]"],
            ["wrap", "boolean", "false"],
        ]) {
            list.setValue(field, getBrsValueFromFieldType(type, value));
        }
        list.setValue("itemComponentName", new BrsString("Item"));
        list.setValue("rowDecorationComponentName", names(decoration));
        list.setValue("content", makeContent(8));
        list.setNodeFocus(true);
        return list;
    }

    function paint(list, draw2D) {
        list.renderNode(interpreter, [0, 0], 0, 1, draw2D);
    }

    function press(list, key) {
        list.handleKey(key, true);
        list.handleKey(key, false);
    }

    function advance(ms) {
        now += ms;
        sgRoot.processTransitions();
    }

    /** Counts the notifications of `node.rowContent`, running `onNotify` for each one. */
    function countRowContent(node, onNotify = () => {}) {
        const seen = { count: 0 };
        const port = new RoMessagePort();
        port.pushMessage = () => {
            seen.count++;
            onNotify(seen.count);
        };
        node.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", new BrsString("rowContent"), port);
        return seen;
    }

    test("a row that scrolls off the list gets its final zoom values", () => {
        const list = makeList();
        paint(list);
        const left = list.rowDecorations[0];
        expect(left.getValueJS("rowFocusPercent")).toBe(1);

        press(list, "down");
        advance(16);
        advance(150);
        paint(list);
        expect(left.getValueJS("rowFocusPercent")).toBeGreaterThan(0);
        expect(left.getValueJS("rowFocusPercent")).toBeLessThan(1);

        advance(1000);
        paint(list);
        expect(list.renderedRowRects.has(0)).toBe(false);
        expect(left.getValueJS("rowFocusPercent")).toBe(0);
        expect(left.getValueJS("rowHeightPercent")).toBe(0);
        expect(left.getValueJS("height")).toBe(200);
    });

    test("jumping to another row also resets the row that is no longer drawn", () => {
        const list = makeList();
        paint(list);
        const left = list.rowDecorations[0];
        list.setValue("jumpToRow", new Int32(2));
        paint(list);
        expect(left.getValueJS("rowFocusPercent")).toBe(0);
        expect(left.getValueJS("height")).toBe(200);
    });

    test("the column is clamped to the row's items after a content change", () => {
        const list = makeList();
        list.setValue("jumpToRowItem", new RoArray([new Int32(1), new Int32(7)]));
        paint(list);
        expect(list.rowDecorations[1].getValueJS("rowCounterText")).toBe("8 of 8");

        list.setValue("content", makeContent(3));
        paint(list);
        expect(list.rowDecorations[1].getValueJS("rowCounterText")).toBe("3 of 3");
        expect(list.rowDecorations[1].getValueJS("rowFocused")).toBe(2);
    });

    test("a row that loses its focused item in place goes back to its first item", () => {
        const list = makeList();
        list.setValue("showRowCounter", getBrsValueFromFieldType("boolarray", "[true]"));
        list.setValue("jumpToRowItem", new RoArray([new Int32(1), new Int32(6)]));
        paint(list);
        const counter = () => {
            const drawText = vi.spyOn(list, "drawText");
            paint(list);
            const texts = drawText.mock.calls.map(([text]) => text).filter((text) => / of /.test(text));
            drawText.mockRestore();
            return texts;
        };
        const row = list.content[1];
        const removeLast = () => row.removeChildrenAtIndex(row.getNodeChildren().length - 1, 1);
        expect(counter()).toEqual(["7 of 8"]);

        removeLast();
        expect(counter()).toEqual(["7 of 7"]);

        const seen = [];
        const port = new RoMessagePort();
        port.pushMessage = (event) => seen.push(event);
        list.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", new BrsString("rowItemFocused"), port);
        removeLast();
        expect(counter()).toEqual(["1 of 6"]);
        expect(list.rowDecorations[1].getValueJS("rowCounterText")).toBe("1 of 6");
        expect(seen).toHaveLength(0);
        press(list, "OK");
        expect(list.getValueJS("rowItemSelected")).toEqual([1, 0]);

        press(list, "right");
        advance(16);
        advance(1000);
        // The motion arrives on one tick and settles on the next.
        advance(16);
        expect(list.getValueJS("rowItemFocused")).toEqual([1, 1]);
    });

    test("a row change made while the row is notifying reaches the decoration once", () => {
        const list = makeList();
        paint(list);
        const row = list.content[0];
        const seen = countRowContent(list.rowDecorations[0], (count) => {
            if (count === 1) {
                row.setValue("title", new BrsString("nested"));
            }
        });
        row.setValue("title", new BrsString("outer"));
        expect(seen.count).toBe(1);
        paint(list);
        expect(seen.count).toBe(2);
        paint(list);
        expect(seen.count).toBe(2);
    });

    test("rowContent is written once, after the other fields", () => {
        const list = makeList();
        const writes = [];
        const setField = list.setDecorationField.bind(list);
        list.setDecorationField = (decoration, field, value) => {
            setField(decoration, field, value);
            writes.push([field, decoration.getValue("rowContent") === list.content[0]]);
        };
        paint(list);
        const first = writes.slice(0, 6);
        expect(first.map(([field]) => field)).toContain("rowHeightPercent");
        expect(first.every(([, hasContent]) => !hasContent)).toBe(true);
        expect(list.rowDecorations[0].getValue("rowContent")).toBe(list.content[0]);
    });

    test.each(["rowDecorationComponentName", "content"])("writing %s releases the old decorations", (field) => {
        const list = makeList();
        paint(list);
        const old = list.rowDecorations[0];
        const row = list.content[0];
        const seen = countRowContent(old);
        list.setValue(field, field === "content" ? list.getValue("content") : names("DecoB"));
        paint(list);
        expect(list.rowDecorations[0]).not.toBe(old);
        row.setValue("title", new BrsString("changed"));
        expect(seen.count).toBe(0);
        expect(row.parentFields.has(old.resolveField("rowcontent"))).toBe(false);
    });

    test("a component that is not a Group is created and reported once", () => {
        const errors = vi.spyOn(BrsDevice.stderr, "write").mockImplementation(() => true);
        const list = makeList("NotDrawable");
        const create = vi.spyOn(list, "createRowDecoration");
        paint(list);
        paint(list);
        const failures = errors.mock.calls.filter(([text]) => String(text).includes("row decoration: NotDrawable"));
        expect(create.mock.calls.length).toBeGreaterThan(2);
        expect(failures).toHaveLength(1);
    });

    test("the focus ring is drawn over the decorations at rest and while moving", () => {
        const list = makeList();
        const decoColor = 0x112233ff | 0;
        paint(list);
        for (const decoration of list.rowDecorations) {
            decoration?.setValue("color", new Int32(decoColor));
        }
        const order = () => {
            const calls = [];
            const draw2D = new Proxy(
                {},
                {
                    get: (_target, prop) => {
                        if (prop === "drawNinePatch") {
                            return () => calls.push("ring");
                        }
                        return (...args) => {
                            if (args.includes(decoColor)) {
                                calls.push("decoration");
                            }
                            return 0;
                        };
                    },
                }
            );
            paint(list, draw2D);
            return calls;
        };
        for (const phase of ["rest", "moving"]) {
            if (phase === "moving") {
                press(list, "right");
                advance(100);
            }
            const calls = order();
            expect(calls.filter((call) => call === "ring")).toHaveLength(1);
            expect(calls).toContain("decoration");
            expect(calls.at(-1)).toBe("ring");
        }
    });
});
