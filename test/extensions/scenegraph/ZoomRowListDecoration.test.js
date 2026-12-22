const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot, sgClock, getBrsValueFromFieldType, ComponentDefinition } = scenegraph;
const { BrsDevice, BrsInvalid, BrsString, Int32, Interpreter, RoArray, RoMessagePort } = core;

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

    function makeContent(cols, rows = 4) {
        const root = SGNodeFactory.createNode("ContentNode");
        for (let r = 0; r < rows; r++) {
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
        list.setValue("remainZoomedAboveFocus", new BrsString("never"));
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
        list.setValue("remainZoomedAboveFocus", new BrsString("never"));
        paint(list);
        const left = list.rowDecorations[0];
        list.setValue("jumpToRow", new Int32(2));
        paint(list);
        expect(left.getValueJS("rowFocusPercent")).toBe(0);
        expect(left.getValueJS("height")).toBe(200);
    });

    describe("rows above the focus (zoomrowlist-row-layout-probe)", () => {
        const rect = (y) => getBrsValueFromFieldType("rect2d", `[0,${y},1620,900]`);

        /** Moves to row 1, stopping mid-motion, then lands. Returns row 0's decoration at both points. */
        function leaveRow(fields = {}) {
            const list = makeList();
            for (const [name, value] of Object.entries(fields)) {
                list.setValue(name, value);
            }
            paint(list);
            const node = list.rowDecorations[0];
            const item = list.rowItemComps[0][0];
            const read = () => ({
                focus: node.getValueJS("rowFocusPercent"),
                zoom: node.getValueJS("rowHeightPercent"),
                height: node.getValueJS("height"),
                itemZoom: item.getValueJS("rowHeightPercent"),
            });
            press(list, "down");
            advance(100);
            paint(list);
            const moving = read();
            advance(1000);
            advance(16);
            paint(list);
            return { list, moving, rest: read() };
        }

        test.each([
            ["by default", {}],
            ["with always", { remainZoomedAboveFocus: new BrsString("always"), itemClippingRect: rect(-300) }],
        ])("keep their zoom %s", (_name, fields) => {
            const { moving, rest } = leaveRow(fields);
            expect(moving.focus).toBeGreaterThan(0);
            expect(moving.focus).toBeLessThan(1);
            expect(moving).toMatchObject({ zoom: 1, height: 320, itemZoom: 1 });
            expect(rest).toEqual({ focus: 0, zoom: 1, height: 320, itemZoom: 1 });
        });

        test.each([
            ["with never", { remainZoomedAboveFocus: new BrsString("never") }],
            ["when the clipping rect leaves room above", { itemClippingRect: rect(-300) }],
        ])("lose their zoom %s", (_name, fields) => {
            const { moving, rest } = leaveRow(fields);
            expect(moving.zoom).toBe(moving.focus);
            expect(rest).toEqual({ focus: 0, zoom: 0, height: 200, itemZoom: 0 });
        });

        test("keep it only while moving on a wrapping list", () => {
            const { moving, rest } = leaveRow({ wrap: getBrsValueFromFieldType("boolean", "true") });
            expect(moving.zoom).toBe(1);
            expect(rest).toEqual({ focus: 0, zoom: 0, height: 200, itemZoom: 0 });
        });

        test("follow the focus when the row does not zoom", () => {
            const same = getBrsValueFromFieldType("floatarray", "[200]");
            const { moving, rest } = leaveRow({ rowZoomHeight: same });
            expect(moving.zoom).toBe(moving.focus);
            expect(rest.zoom).toBe(0);
        });

        test.each([
            ["focusIsAtTop", true],
            ["never", false],
        ])("fade with their focus weight while leaving (fadeOutAboveFocus=%s: %s)", (mode, fades) => {
            const list = makeList();
            list.setValue("fadeOutAboveFocus", new BrsString(mode));
            paint(list);
            const render = vi.spyOn(list.rowDecorations[0], "renderNode");
            const next = vi.spyOn(list.rowDecorations[1], "renderNode");
            press(list, "down");
            advance(100);
            render.mockClear();
            next.mockClear();
            paint(list);
            const opacity = render.mock.calls[0][3];
            expect(opacity).toBe(fades ? list.motionRowWeight(0) : 1);
            expect(next.mock.calls[0][3]).toBe(1);
        });
    });

    describe("new content (zoomrowlist-row-layout-probe)", () => {
        const at = (row, col) => new RoArray([new Int32(row), new Int32(col)]);

        function observeFocus(list) {
            const log = [];
            const port = new RoMessagePort();
            port.pushMessage = (event) => {
                const name = event.fieldName.getValue();
                log.push(`${name}=${JSON.stringify(list.getValueJS(name))}`);
            };
            for (const field of ["rowUnfocused", "rowFocused", "rowItemFocused"]) {
                list.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", new BrsString(field), port);
            }
            return log;
        }

        test("keeps the focused row and column, moved to the last ones left", () => {
            const list = makeList();
            list.setValue("jumpToRowItem", at(2, 5));
            const log = observeFocus(list);
            list.setValue("content", makeContent(8));
            expect(log).toEqual(["rowFocused=2", "rowItemFocused=[2,5]"]);

            log.length = 0;
            list.setValue("content", makeContent(3, 5));
            expect(log).toEqual(["rowFocused=2", "rowItemFocused=[2,2]"]);

            log.length = 0;
            list.setValue("content", makeContent(8, 2));
            expect(log).toEqual(["rowFocused=1", "rowItemFocused=[1,0]"]);
        });

        test("goes back to the first item once the content was cleared", () => {
            const list = makeList();
            list.setValue("jumpToRowItem", at(2, 5));
            const log = observeFocus(list);
            list.setValue("content", BrsInvalid.Instance);
            expect(list.getValueJS("currFocusRow")).toBe(-1);
            list.setValue("content", makeContent(8));
            expect(log).toEqual(["rowFocused=0", "rowItemFocused=[0,0]", "rowFocused=0", "rowItemFocused=[0,0]"]);
        });

        test("publishes rowItemFocused of an unfocused list when it gains the focus", () => {
            const list = makeList();
            list.setValue("jumpToRowItem", at(2, 5));
            list.setNodeFocus(false);
            sgRoot.setFocused();
            const log = observeFocus(list);
            list.setValue("content", makeContent(3));
            expect(log).toEqual(["rowFocused=2"]);
            log.length = 0;
            list.setNodeFocus(true);
            expect(log).toEqual(["rowItemFocused=[2,2]"]);
        });
    });

    describe("rows edited in place (zoomrowlist-row-layout-probe)", () => {
        const at = (row, col) => new RoArray([new Int32(row), new Int32(col)]);
        const newRow = () => {
            const row = makeContent(8, 1).getNodeChildren()[0];
            row.removeParent();
            return row;
        };
        const content = (list) => list.getValue("content");
        const insert = (list, index) => content(list).insertChildAtIndex(newRow(), index);
        const remove = (list, index, count = 1) => content(list).removeChildrenAtIndex(index, count);

        /** A list focused on [row, col], with every later change of its focus fields logged. */
        function watch(row, col) {
            const list = makeList();
            list.setValue("jumpToRowItem", at(row, col));
            const log = [];
            const port = new RoMessagePort();
            port.pushMessage = (event) => {
                const name = event.fieldName.getValue();
                log.push(`${name}=${JSON.stringify(list.getValueJS(name))}`);
            };
            for (const field of ["rowUnfocused", "rowFocused", "rowItemFocused"]) {
                list.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", new BrsString(field), port);
            }
            return { list, take: () => log.splice(0) };
        }

        test("an insert or removal above the focus moves it with its row; columns stay with the row index", () => {
            const { list, take } = watch(2, 5);
            insert(list, 0);
            expect(take()).toEqual(["rowUnfocused=2", "rowFocused=3", "rowItemFocused=[3,0]"]);
            expect(list.getValueJS("currFocusRow")).toBe(3);
            insert(list, 3);
            expect(take()).toEqual(["rowUnfocused=3", "rowFocused=4", "rowItemFocused=[4,0]"]);
            remove(list, 0, 2);
            expect(take()).toEqual(["rowUnfocused=4", "rowFocused=2", "rowItemFocused=[2,5]"]);
        });

        test("an edit below the focus or a replaced row leaves it alone", () => {
            const { list, take } = watch(1, 5);
            insert(list, 2);
            remove(list, 3);
            content(list).replaceChildAtIndex(newRow(), 1);
            content(list).appendChildToParent(newRow());
            expect(take()).toEqual([]);
            expect(list.focusIndex).toBe(1);
        });

        test("removing the focused row moves the focus to row 0", () => {
            const { list, take } = watch(2, 5);
            remove(list, 2);
            expect(take()).toEqual(["rowUnfocused=2", "rowFocused=0", "rowItemFocused=[0,0]"]);
            remove(list, 0);
            expect(take()).toEqual(["rowItemFocused=[0,0]"]);
        });

        test("moving the focused row is a removal and an insertion", () => {
            const { list, take } = watch(2, 5);
            content(list).insertChildAtIndex(content(list).getNodeChildren()[2], 0);
            expect(take()).toEqual([
                "rowUnfocused=2",
                "rowFocused=0",
                "rowItemFocused=[0,0]",
                "rowUnfocused=0",
                "rowFocused=1",
                "rowItemFocused=[1,0]",
            ]);
        });

        test("clearing the rows and adding the first one back are silent", () => {
            const { list, take } = watch(2, 5);
            remove(list, 0, 4);
            expect(list.getValueJS("currFocusRow")).toBe(2);
            insert(list, 0);
            expect(list.getValueJS("currFocusRow")).toBe(0);
            expect(take()).toEqual([]);
            insert(list, 0);
            expect(take()).toEqual(["rowUnfocused=2", "rowFocused=1", "rowItemFocused=[1,0]"]);
        });

        test("a list left with one row publishes only rowItemFocused", () => {
            const { list, take } = watch(3, 2);
            remove(list, 1, 3);
            expect(take()).toEqual(["rowItemFocused=[0,0]"]);
            expect(list.getValueJS("currFocusRow")).toBe(0);
        });

        test("an unfocused list publishes rowItemFocused when it gains the focus", () => {
            const { list, take } = watch(2, 5);
            list.setNodeFocus(false);
            sgRoot.setFocused();
            take();
            insert(list, 0);
            expect(take()).toEqual(["rowUnfocused=2", "rowFocused=3"]);
            list.setNodeFocus(true);
            expect(take()).toEqual(["rowItemFocused=[3,0]"]);
        });

        test("during a row change, a shifted top row lands the motion and takes the focus", () => {
            const { list, take } = watch(0, 0);
            list.setValue("animateToRow", new Int32(3));
            while (list.getValueJS("currFocusRow") < 1.2) {
                advance(16);
            }
            expect(list.getValueJS("currFocusRow")).toBeLessThan(2);
            take();
            insert(list, 0);
            expect(take()).toEqual([
                "rowUnfocused=-1",
                "rowFocused=3",
                "rowItemFocused=[3,0]",
                "rowFocused=2",
                "rowItemFocused=[2,0]",
            ]);
            expect(list.getValueJS("scrollingStatus")).toBe(false);
        });

        test("during a row change, an edit below the top row lets the motion run on", () => {
            const { list, take } = watch(0, 0);
            list.setValue("animateToRow", new Int32(1));
            advance(100);
            take();
            insert(list, 1);
            expect(take()).toEqual([]);
            advance(1000);
            advance(16);
            expect(take()).toEqual(["rowFocused=1", "rowItemFocused=[1,0]"]);
        });

        test("a motion whose target row is removed lands on the last row", () => {
            const { list, take } = watch(0, 0);
            list.setValue("animateToRow", new Int32(3));
            advance(100);
            take();
            remove(list, 3);
            expect(take()).toEqual(["rowFocused=2", "rowItemFocused=[2,0]"]);
            expect(list.getValueJS("currFocusRow")).toBe(2);
        });
    });

    describe("moves made by an observer of the focus fields (zoomrowlist-row-layout-probe)", () => {
        /** Logs the focus fields; the next event of `field` runs `act` on the list, once. */
        function hook(list, field, act) {
            const log = [];
            let pending = act;
            const port = new RoMessagePort();
            port.pushMessage = (event) => {
                const name = event.fieldName.getValue();
                log.push(`${name}=${JSON.stringify(list.getValueJS(name))}`);
                if (name === field && pending) {
                    const run = pending;
                    pending = undefined;
                    run();
                }
            };
            for (const name of ["rowUnfocused", "rowFocused", "rowItemFocused"]) {
                list.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", new BrsString(name), port);
            }
            return log;
        }
        const newRow = () => {
            const row = makeContent(8, 1).getNodeChildren()[0];
            row.removeParent();
            return row;
        };
        const insertFirst = (list) => list.getValue("content").insertChildAtIndex(newRow(), 0);
        const focusOf = (list) => [list.getValueJS("rowFocused"), ...list.getValueJS("rowItemFocused")];
        const settle = () => {
            for (let i = 0; i < 5; i++) {
                advance(1000);
            }
        };

        function unfocusedList() {
            const list = makeList();
            list.setNodeFocus(false);
            sgRoot.setFocused();
            return list;
        }

        test("animateToRow during a focus gain scrolls", () => {
            const list = unfocusedList();
            const log = hook(list, "rowItemFocused", () => list.setValue("animateToRow", new Int32(3)));
            list.setNodeFocus(true);
            expect(log).toEqual(["rowItemFocused=[0,0]", "rowUnfocused=0"]);
            advance(100);
            expect(list.getValueJS("currFocusRow")).toBeGreaterThan(0);
            expect(list.getValueJS("currFocusRow")).toBeLessThan(3);
            settle();
            expect(focusOf(list)).toEqual([3, 3, 0]);
        });

        test("jumpToRow during a focus gain publishes the row left", () => {
            const list = unfocusedList();
            const log = hook(list, "rowItemFocused", () => list.setValue("jumpToRow", new Int32(3)));
            list.setNodeFocus(true);
            expect(log).toEqual(["rowItemFocused=[0,0]", "rowUnfocused=0", "rowFocused=3"]);
            expect(focusOf(list)).toEqual([3, 3, 0]);
        });

        test.each(["animateToRow", "jumpToRow"])("%s on the landing of an edited scroll is dropped", (field) => {
            const list = makeList();
            list.setValue("animateToRow", new Int32(3));
            while (list.getValueJS("currFocusRow") < 1.2) {
                advance(16);
            }
            hook(list, "rowFocused", () => list.setValue(field, new Int32(1)));
            insertFirst(list);
            expect(focusOf(list)).toEqual([2, 2, 0]);
            // No motion is left running.
            advance(100);
            expect(list.getValueJS("currFocusRow")).toBe(2);
            expect(list.getValueJS("scrollingStatus")).toBe(false);
            settle();
            expect(focusOf(list)).toEqual([2, 2, 0]);
            expect(list.focusIndex).toBe(2);
            expect(list.getValueJS("currFocusRow")).toBe(2);
            expect(list.getValueJS("scrollingStatus")).toBe(false);
        });

        test.each(["animateToRow", "jumpToRow"])("%s on the rowFocused of an edit at rest stands", (field) => {
            const list = makeList();
            const log = hook(list, "rowFocused", () => list.setValue(field, new Int32(4)));
            insertFirst(list);
            expect(log.slice(0, 2)).toEqual(["rowUnfocused=0", "rowFocused=1"]);
            expect(list.getValueJS("rowItemFocused")).toEqual([4, 0]);
            settle();
            expect(focusOf(list)).toEqual([4, 4, 0]);
        });

        test("jumpToRow on the rowUnfocused of an edit is dropped", () => {
            const list = makeList();
            hook(list, "rowUnfocused", () => list.setValue("jumpToRow", new Int32(3)));
            insertFirst(list);
            expect(focusOf(list)).toEqual([1, 1, 0]);
        });

        test("jumpToRow on the rowFocused of new content stands", () => {
            const list = makeList();
            hook(list, "rowFocused", () => list.setValue("jumpToRow", new Int32(3)));
            list.setValue("content", makeContent(8));
            expect(focusOf(list)).toEqual([3, 3, 0]);
        });
    });

    test("removing the row a queued press was going to keeps the focus on the row being slid along", () => {
        const list = makeList();
        list.setValue("wrap", getBrsValueFromFieldType("boolean", "true"));
        paint(list);
        press(list, "right");
        advance(50);
        press(list, "up");
        expect(list.focusIndex).toBe(3);
        list.getValue("content").removeChildrenAtIndex(3, 1);
        advance(1000);
        advance(16);
        paint(list);
        expect(list.focusIndex).toBe(0);
        expect(list.getValueJS("rowFocused")).toBe(0);
        expect(list.getValueJS("rowItemFocused")).toEqual([0, 1]);
        expect(list.rowItemComps[0][1].getValueJS("rowHasFocus")).toBe(true);
    });

    test("animateToRow goes straight to its row on a wrapping list", () => {
        const list = makeList();
        list.setValue("wrap", getBrsValueFromFieldType("boolean", "true"));
        list.setValue("jumpToRow", new Int32(2));
        list.setValue("animateToRow", new Int32(0));
        advance(100);
        expect(list.getValueJS("currFocusRow")).toBeGreaterThan(0);
        expect(list.getValueJS("currFocusRow")).toBeLessThan(2);
    });

    test("the focused row shows its counter unless showRowCounter is false", () => {
        const list = makeList();
        const counters = () => {
            const drawText = vi.spyOn(list, "drawText");
            paint(list);
            const texts = drawText.mock.calls.map(([text]) => text).filter((text) => / of /.test(text));
            drawText.mockRestore();
            return texts;
        };
        expect(counters()).toEqual(["1 of 8"]);
        list.setValue("showRowCounter", getBrsValueFromFieldType("boolarray", "[false]"));
        expect(counters()).toEqual([]);
    });

    test("items sit at the bottom of the row while the row offsets are unset", () => {
        const list = makeList();
        const tops = () => {
            const spies = [0, 1].map((row) => vi.spyOn(list.rowItemComps[row][0], "renderNode"));
            paint(list);
            return spies.map((spy, row) => spy.mock.calls.at(-1)[1][1] - list.renderedRowRects.get(row).y);
        };
        paint(list);
        // Row 320 with 240 items, row 200 with 140 items.
        expect(tops()).toEqual([80, 60]);
        list.setValue("rowItemYOffset", getBrsValueFromFieldType("floatarray", "[0]"));
        list.setValue("rowItemZoomYOffset", getBrsValueFromFieldType("floatarray", "[30]"));
        // Row 1's title overlaps its items: it reserves no space.
        expect(tops()).toEqual([30, 0]);
    });

    test("a decoration's parent is its row's Group, inside the list", () => {
        const list = makeList();
        paint(list);
        const parent = list.rowDecorations[0].getNodeParent();
        expect(parent.nodeSubtype).toBe("Group");
        expect(parent.getNodeParent()).toBe(list);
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
