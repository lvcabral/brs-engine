const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { Field, SGNodeFactory, sgRoot, sgClock } = scenegraph;
const { BrsBoolean, BrsDevice, BrsString, Int32, Float, RoArray, RoMessagePort } = core;

/**
 * RowList focus motion, pinned to a device trace (Roku Express 4K+, OS 16.0,
 * test/simulator/probes/rowlist-focus-motion-probe/device-trace-os16.0.txt).
 *
 * Steps are ~330 ms cubic ease-outs on both axes. A row change opens with scrollingStatus, itemUnfocused
 * and vertFocusDirection and settles itemFocused, the rowHasFocus swap, scrollingStatus=false, then
 * rowItemFocused; a move along a row settles rowItemFocused BEFORE scrollingStatus falls and reports no
 * direction. rowFocusPercent follows the row fraction. An app's jumpToRowItem publishes no
 * itemFocused/itemUnfocused.
 */
describe("RowList focus motion", () => {
    const fakeInterpreter = { environment: {}, inSubEnv: () => {} };
    let now;
    let log;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    beforeEach(() => {
        now = 400_000;
        sgClock.setSource({ now: () => now, perfNow: () => now });
        sgRoot.uiTransitionsEnabled = true;
        log = [];
    });

    afterEach(() => {
        sgClock.setSource();
        sgRoot.uiTransitionsEnabled = false;
        sgRoot.setFocused();
    });

    function advance(ms, step = 16) {
        const end = now + ms;
        while (now < end) {
            now = Math.min(end, now + step);
            sgRoot.processTransitions();
        }
    }

    function observe(node, fields, label = "") {
        const port = new RoMessagePort();
        port.pushMessage = (event) => {
            const value = event.fieldValue?.getValue?.();
            log.push(`${label}${event.fieldName.getValue()}=${Array.isArray(value) ? "[...]" : value}`);
        };
        for (const field of fields) {
            node.addObserver(fakeInterpreter, "unscoped", new BrsString(field), port);
        }
    }

    const fields = [
        "scrollingStatus",
        "itemUnfocused",
        "itemFocused",
        "rowItemFocused",
        "vertFocusDirection",
        "horizFocusDirection",
    ];

    /** 4 rows of 8 items. */
    function makeList() {
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("itemSize", new RoArray([new Float(1120), new Float(120)]));
        list.setValue("numRows", new Int32(2));
        const root = SGNodeFactory.createNode("ContentNode");
        for (let r = 0; r < 4; r++) {
            const row = SGNodeFactory.createNode("ContentNode");
            for (let c = 0; c < 8; c++) {
                row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
            }
            root.appendChildToParent(row);
        }
        list.setValue("content", root);
        list.setNodeFocus(true);
        return list;
    }

    /** Stand-in item components (a unit test cannot build XML ones). */
    function attachItems(list, rows, cols) {
        const items = [];
        for (let r = 0; r < rows; r++) {
            list.rowItemComps[r] = [];
            items[r] = [];
            for (let c = 0; c < cols; c++) {
                const item = SGNodeFactory.createNode("Group");
                for (const [name, type] of [
                    ["focusPercent", "float"],
                    ["rowFocusPercent", "float"],
                    ["itemHasFocus", "boolean"],
                    ["rowHasFocus", "boolean"],
                ]) {
                    item.addNodeField(name, type, false);
                }
                list.rowItemComps[r][c] = item;
                items[r][c] = item;
            }
        }
        items[0][0].setValue("focusPercent", new Float(1));
        items[0][0].setValue("rowFocusPercent", new Float(1));
        return items;
    }

    const tap = (list, key) => {
        list.handleKey(key, true);
        list.handleKey(key, false);
    };

    test("a row change eases ~330 ms and settles in the device order", () => {
        const list = makeList();
        observe(list, fields);
        tap(list, "down");
        expect(log).toEqual(["scrollingStatus=true", "itemUnfocused=0", "vertFocusDirection=down"]);
        const start = now;
        // Device checkpoints: +97 ms 0.64, +181 ms 0.9.
        advance(start + 97 - now, 1);
        expect(Math.abs(list.getValueJS("currFocusRow") - 0.64)).toBeLessThan(0.05);
        advance(start + 181 - now, 1);
        expect(Math.abs(list.getValueJS("currFocusRow") - 0.9)).toBeLessThan(0.03);
        advance(start + 380 - now);
        expect(list.getValueJS("currFocusRow")).toBe(1);
        expect(log).toEqual([
            "scrollingStatus=true",
            "itemUnfocused=0",
            "vertFocusDirection=down",
            "itemFocused=1",
            "scrollingStatus=false",
            "rowItemFocused=[...]",
            "vertFocusDirection=none",
        ]);
    });

    test("a move along a row settles rowItemFocused before scrollingStatus falls, with no direction", () => {
        const list = makeList();
        observe(list, fields);
        tap(list, "right");
        expect(log).toEqual(["scrollingStatus=true"]);
        advance(97, 1);
        expect(Math.abs(list.getValueJS("currFocusColumn") - 0.64)).toBeLessThan(0.05);
        advance(300);
        expect(list.getValueJS("rowItemFocused")).toEqual([0, 1]);
        expect(log).toEqual(["scrollingStatus=true", "rowItemFocused=[...]", "scrollingStatus=false"]);
    });

    test("rowFocusPercent follows the row fraction and rowHasFocus swaps only at the settle", () => {
        const list = makeList();
        const items = attachItems(list, 2, 2);
        items[0][0].setValue("rowHasFocus", core.BrsBoolean.True);
        tap(list, "down");
        advance(97, 1);
        const fraction = list.getValueJS("currFocusRow");
        expect(items[0][0].getValueJS("rowFocusPercent")).toBeCloseTo(1 - fraction, 2);
        expect(items[1][0].getValueJS("rowFocusPercent")).toBeCloseTo(fraction, 2);
        expect(items[1][0].getValueJS("focusPercent")).toBeCloseTo(fraction, 2);
        expect(items[1][0].getValueJS("rowHasFocus")).toBe(false);
        expect(items[0][0].getValueJS("itemHasFocus")).toBe(false);
        advance(300);
        expect(items[1][0].getValueJS("rowFocusPercent")).toBe(1);
        expect(items[0][0].getValueJS("rowFocusPercent")).toBe(0);
        expect(items[1][0].getValueJS("rowHasFocus")).toBe(true);
        expect(items[0][0].getValueJS("rowHasFocus")).toBe(false);
        expect(items[1][0].getValueJS("itemHasFocus")).toBe(true);
    });

    test("an app's jumpToRowItem moves at once without itemFocused, itemUnfocused or scrollingStatus", () => {
        const list = makeList();
        observe(list, fields);
        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(3)]));
        expect(list.getValueJS("rowItemFocused")).toEqual([2, 3]);
        expect(list.getValueJS("itemFocused")).toBe(0);
        expect(log).toEqual(["rowItemFocused=[...]"]);
    });

    test("a row change pressed during a slide along a row never shifts the row it moves to", () => {
        // Right, then Down before the slide lands: the Down queues, and the focus cursor moves to row 1 at
        // once. Row 1 must draw at its own column all the way; only row 0 slides, and the indicator stays
        // on it until the row change starts.
        const list = makeList();
        list.setValue("rowFocusAnimationStyle", new BrsString("fixedFocusWrap"));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Float(300), new Float(120)])]));
        tap(list, "right");
        advance(60);
        tap(list, "down");
        expect(list.focusIndex).toBe(1);
        expect(list.slidingRow()).toBe(0);
        // The rows stay put until the row change starts: row 0 is still the top row.
        const rowTops = new Map();
        const renderSingleRow = list.renderSingleRow.bind(list);
        list.renderSingleRow = (rowIndex, slot, context) => {
            rowTops.set(rowIndex, context.itemRect.y);
            return renderSingleRow(rowIndex, slot, context);
        };
        list.setValue("itemComponentName", new BrsString("Group"));
        list.renderNode(new core.Interpreter(), [0, 0], 0, 1, new Proxy({}, { get: () => () => undefined }));
        expect(rowTops.get(0)).toBe(0);
        expect(rowTops.get(1)).toBeGreaterThan(0);
        let frames = 0;
        while (list.motion && frames < 60) {
            const next = list.rowColumnWindow(1, "wrapMode");
            expect(next.visualStart).toBe(next.startCol);
            if (list.slidingRow() === 0) {
                expect(list.rowColumnWindow(0, "wrapMode").visualStart).not.toBe(list.rowFocus[0]);
            }
            advance(16);
            frames++;
        }
        expect(list.getValueJS("rowItemFocused")).toEqual([1, list.rowFocus[1]]);
    });

    test("a jumpToRowItem an observer writes during a key move is an app jump", () => {
        // The key handler's observers run app code: what they write is not part of the key's move.
        const list = makeList();
        observe(list, fields);
        const port = new RoMessagePort();
        let jumped = false;
        port.pushMessage = () => {
            if (jumped) return;
            jumped = true;
            Field.observerDepth++;
            try {
                list.setValue("jumpToRowItem", new RoArray([new Int32(3), new Int32(2)]));
            } finally {
                Field.observerDepth--;
            }
            log.push("jumped");
        };
        list.addObserver(fakeInterpreter, "unscoped", new BrsString("itemUnfocused"), port);
        tap(list, "down");
        const afterJump = log.slice(log.indexOf("jumped") + 1);
        expect(afterJump.filter((entry) => /^item(Un)?[fF]ocused=/.test(entry))).toEqual([]);
        expect(list.getValueJS("rowItemFocused")).toEqual([3, 2]);
        advance(500);
        expect(list.getValueJS("rowItemFocused")).toEqual([3, 2]);
    });

    test("losing focus keeps the row an app's jumpToRowItem moved to", () => {
        const list = makeList();
        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(3)]));
        list.setNodeFocus(false);
        expect(list.getValueJS("rowItemFocused")).toEqual([2, 3]);
        list.setNodeFocus(true);
        expect(list.getValueJS("rowItemFocused")).toEqual([2, 3]);
    });

    test("an unfocused content reset moves rowHasFocus back to row 0", () => {
        const list = makeList();
        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(0)]));
        SGNodeFactory.createNode("Group").setNodeFocus(true);
        const root = SGNodeFactory.createNode("ContentNode");
        for (let r = 0; r < 3; r++) {
            const row = SGNodeFactory.createNode("ContentNode");
            row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
            root.appendChildToParent(row);
        }
        list.setValue("content", root);
        expect(list.flaggedRow).toBe(0);
    });

    test("a held key publishes an interim rowItemFocused while it pauses before repeating", () => {
        const list = makeList();
        observe(list, ["rowItemFocused", "itemFocused"]);
        list.handleKey("down", true);
        advance(450);
        // Paused on row 1, still held: the interim settle went out, itemFocused did not.
        expect(log).toEqual(["rowItemFocused=[...]"]);
        expect(list.getValueJS("rowItemFocused")).toEqual([1, 0]);
        advance(500);
        expect(list.getValueJS("currFocusRow")).toBeGreaterThan(1);
        list.handleKey("down", false);
        advance(500);
        expect(log.at(-2)).toMatch(/^itemFocused=/);
        expect(log.at(-1)).toBe("rowItemFocused=[...]");
    });

    test("animateToItem eases ~330 ms per row", () => {
        const list = makeList();
        observe(list, ["scrollingStatus", "itemFocused"]);
        list.setValue("animateToItem", new Int32(2));
        advance(640);
        expect(list.getValueJS("scrollingStatus")).toBe(true);
        advance(100);
        expect(log).toEqual(["scrollingStatus=true", "itemFocused=2", "scrollingStatus=false"]);
    });

    /** Records the clips one paint pass pushes (a draw target that accepts every other call). */
    function paintClips(list) {
        const clips = [];
        const draw2D = new Proxy(
            {},
            {
                get: (_target, name) => (name === "pushClip" ? (rect) => clips.push(rect) : () => undefined),
            }
        );
        list.renderNode(new core.Interpreter(), [0, 0], 0, 1, draw2D);
        return clips;
    }

    /** rowlist-clip-probe's list: 150 px rows 20 px apart, two visible. */
    function makeClipList() {
        const list = makeList();
        list.setValue("itemSize", new RoArray([new Float(1160), new Float(150)]));
        list.setValue("itemSpacing", new RoArray([new Float(0), new Float(20)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Float(160), new Float(100)])]));
        list.setValue("itemComponentName", new BrsString("Group"));
        return list;
    }

    test("a move along a row clips only the window's bottom, like the list at rest (device screenshot)", () => {
        // rowlist-clip-probe: mid-move, captions below the posters stay visible on every row; the rows are only cut
        // at the window bottom, top + 2 x (150 + 20) (rowlist-window-clip-probe).
        const list = makeClipList();
        tap(list, "right");
        advance(100);
        const clips = paintClips(list).filter((clip) => clip.width >= 200000);
        expect(clips).toHaveLength(1);
        expect(clips[0].y).toBeLessThan(0);
        expect(clips[0].y + clips[0].height).toBe(340);
    });

    test("a row change clips to the window plus the last row's spacing (device screenshot)", () => {
        // rowlist-clip-probe: mid-scroll the rows are cut at y = top + 2 x (150 + 20), not at the last row's bottom.
        const list = makeClipList();
        tap(list, "down");
        advance(100);
        const clips = paintClips(list).filter((clip) => clip.width >= 200000);
        expect(clips).toHaveLength(1);
        expect(clips[0].y).toBe(0);
        expect(clips[0].height).toBe(340);
    });

    test("a row change scrolls by the heights of the rows it passes, without overshooting", () => {
        // JellyRock's home rows: per-row rowHeights/rowSpacings, fixedFocus. Row 1 must glide from where it
        // sat (row 0's height plus its spacing below the top) to the top, never past it.
        const list = makeClipList();
        list.setValue("vertFocusAnimationStyle", new BrsString("fixedFocus"));
        list.setValue("rowHeights", new RoArray([new Float(100), new Float(300), new Float(100), new Float(300)]));
        list.setValue("rowSpacings", new RoArray([new Float(20), new Float(60), new Float(20), new Float(60)]));
        const rowTop = () => {
            let top;
            const render = list.renderSingleRow.bind(list);
            list.renderSingleRow = (rowIndex, slot, context) => {
                if (rowIndex === 1) {
                    top = context.itemRect.y;
                }
                return render(rowIndex, slot, context);
            };
            paintClips(list);
            list.renderSingleRow = render;
            return top;
        };
        expect(rowTop()).toBe(120);
        tap(list, "down");
        const tops = [];
        for (let i = 0; i < 25; i++) {
            advance(16);
            tops.push(rowTop());
        }
        expect(tops[0]).toBeLessThanOrEqual(120);
        expect(tops[0]).toBeGreaterThan(60);
        for (let i = 1; i < tops.length; i++) {
            expect(tops[i]).toBeLessThanOrEqual(tops[i - 1]);
            expect(tops[i]).toBeGreaterThanOrEqual(0);
        }
        expect(rowTop()).toBe(0);
    });

    test("an animation started from a settle observer has its first frame applied before the paint", () => {
        // JellyRock's backdrop: a rowItemFocused observer swaps the image and starts a fade-in from 0. The
        // settle runs in this pass's transitions, so animations must tick after them or the paint shows the
        // new image at its old opacity of 1 for a frame.
        const list = makeList();
        const backdrop = SGNodeFactory.createNode("Rectangle");
        backdrop.setValue("id", new BrsString("backdrop"));
        backdrop.setValue("opacity", new Float(1));
        const parent = SGNodeFactory.createNode("Group");
        parent.appendChildToParent(backdrop);
        const fade = SGNodeFactory.createNode("Animation");
        fade.setValue("duration", new Float(0.5));
        const interpolator = SGNodeFactory.createNode("FloatFieldInterpolator");
        interpolator.setValue("key", new RoArray([new Float(0), new Float(1)]));
        interpolator.setValue("keyValue", new RoArray([new Float(0), new Float(1)]));
        interpolator.setValue("fieldToInterp", new BrsString("backdrop.opacity"));
        fade.appendChildToParent(interpolator);
        parent.appendChildToParent(fade);
        const port = new RoMessagePort();
        port.pushMessage = () => fade.setValue("control", new BrsString("start"));
        list.addObserver(fakeInterpreter, "unscoped", new BrsString("rowItemFocused"), port);
        tap(list, "right");
        // Whole render passes: in the pass that publishes the settle, the fade's first frame is applied too.
        for (let pass = 0; pass < 40 && list.getValueJS("rowItemFocused")[1] !== 1; pass++) {
            expect(backdrop.getValueJS("opacity")).toBe(1);
            now += 16;
            sgRoot.processScenePass();
        }
        expect(list.getValueJS("rowItemFocused")).toEqual([0, 1]);
        expect(backdrop.getValueJS("opacity")).toBeCloseTo(0, 2);
    });

    test("the moving indicator follows drawFocusFeedbackOnTop like the settled one (device screenshot)", () => {
        // focus-opaque-layer-probe: unwritten, the RowList indicator covers the cells; written false, it
        // stays under them while moving along the row too.
        const order = (list) => {
            const steps = [];
            const renderFocus = list.renderFocus.bind(list);
            list.renderFocus = (...args) => {
                steps.push("indicator");
                return renderFocus(...args);
            };
            const renderCell = list.renderRowItemComponent.bind(list);
            list.renderRowItemComponent = (...args) => {
                steps.push("cell");
                return renderCell(...args);
            };
            paintClips(list);
            return steps;
        };
        const unwritten = makeClipList();
        tap(unwritten, "right");
        advance(100);
        const over = order(unwritten);
        expect(over.at(-1)).toBe("indicator");
        expect(over.filter((step) => step === "cell").length).toBeGreaterThan(0);

        const written = makeClipList();
        written.setValue("drawFocusFeedbackOnTop", core.BrsBoolean.False);
        tap(written, "down");
        advance(100);
        const under = order(written);
        expect(under[0]).toBe("indicator");
        expect(under.filter((step) => step === "indicator")).toHaveLength(1);
    });

    /** rowlist-short-row-probe's list: rows of 20, 2, 30 and 2 items; the 2-item rows fit on screen. */
    function makeShortRowList(style) {
        const list = makeClipList();
        list.setValue("numRows", new Int32(3));
        list.setValue("rowFocusAnimationStyle", new BrsString(style));
        const root = SGNodeFactory.createNode("ContentNode");
        for (const count of [20, 2, 30, 2]) {
            const row = SGNodeFactory.createNode("ContentNode");
            for (let c = 0; c < count; c++) {
                row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
            }
            root.appendChildToParent(row);
        }
        list.setValue("content", root);
        list.setNodeFocus(true);
        return list;
    }

    /** The x of the focus frames one paint draws. */
    function indicatorX(list) {
        const xs = [];
        const renderFocus = list.renderFocus.bind(list);
        list.renderFocus = (rect, ...args) => {
            xs.push(rect.x);
            return renderFocus(rect, ...args);
        };
        paintClips(list);
        list.renderFocus = renderFocus;
        return xs[0];
    }

    /**
     * rowlist-hero-grid-probe's RowList (Roku's hero-grid-channel sample), scaled to the HD screen a unit
     * test renders: a hero row, a landscape row and a portrait row of 15 items, then "The Grid", rows of
     * 4, 4, 4 and 3 items that all fit on screen.
     */
    function makeHeroGridList() {
        const list = SGNodeFactory.createNode("RowList");
        const arr = (...values) =>
            new RoArray(
                values.map((v) =>
                    Array.isArray(v) ? arr(...v) : typeof v === "boolean" ? BrsBoolean.from(v) : new Float(v)
                )
            );
        list.setValue("itemComponentName", new BrsString("Group"));
        list.setValue("focusXOffset", arr(100));
        list.setValue("itemSize", arr(1280, 150));
        list.setValue("numRows", new Int32(9));
        list.setValue("rowFocusAnimationStyle", new BrsString("FixedFocusWrap"));
        list.setValue("rowHeights", arr(500, 200, 400));
        list.setValue("rowItemSize", arr([800, 400], [200, 100], [200, 300], [200, 100]));
        list.setValue("rowItemSpacing", arr([20, 0]));
        list.setValue("showRowLabel", arr(false, true));
        list.setValue("showRowCounter", arr(true, true, true, false));
        const root = SGNodeFactory.createNode("ContentNode");
        for (const [r, count] of [15, 15, 15, 4, 4, 4, 3].entries()) {
            const row = SGNodeFactory.createNode("ContentNode");
            row.setValue("title", new BrsString(`Row ${r}`));
            for (let c = 0; c < count; c++) {
                row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
            }
            root.appendChildToParent(row);
        }
        list.setValue("content", root);
        list.setNodeFocus(true);
        return list;
    }

    test("fixedFocusWrap enters a row whose items all fit at the indicator's screen slot (device trace)", () => {
        // rowlist-hero-grid-probe: grid rows keep the column, a grid row entered from a long row lands on
        // its first item, and a shorter grid row clamps to its last item.
        const list = makeHeroGridList();
        const keys =
            "down right right right down down right right down down up up up down right right right down down down";
        const focused = [];
        for (const key of keys.split(" ")) {
            tap(list, key);
            advance(500);
            focused.push(list.getValueJS("rowItemFocused").join(","));
        }
        expect(focused).toEqual(
            "1,0 1,1 1,2 1,3 2,0 3,0 3,1 3,2 4,2 5,2 4,2 3,2 2,0 3,0 3,1 3,2 3,3 4,3 5,3 6,2".split(" ")
        );
    });

    test("a row change grows or shrinks the indicator to the new row's item size (device screenshot)", () => {
        // rowlist-hero-grid-probe: mid-move the ring's width and height take the same fraction between the
        // two rows' item sizes as the rows have scrolled.
        const list = makeHeroGridList();
        const sizes = [];
        list.renderFocus = (rect) => sizes.push([rect.width, rect.height]);
        tap(list, "down");
        advance(80);
        const f = list.motionPos;
        expect(f).toBeGreaterThan(0.2);
        expect(f).toBeLessThan(0.9);
        sizes.length = 0;
        paintClips(list);
        expect(sizes).toHaveLength(1);
        expect(sizes[0][0]).toBeCloseTo(800 - 600 * f, 5);
        expect(sizes[0][1]).toBeCloseTo(400 - 300 * f, 5);
        advance(500);
        tap(list, "down");
        advance(80);
        const g = list.motionPos - 1;
        sizes.length = 0;
        paintClips(list);
        expect(sizes[0][0]).toBeCloseTo(200, 5);
        expect(sizes[0][1]).toBeCloseTo(100 + 200 * g, 5);
    });

    test("no row counter is drawn while the rows scroll (device screenshot)", () => {
        const list = makeHeroGridList();
        const counters = () => {
            const texts = [];
            const draw2D = new Proxy(
                {},
                { get: (_t, name) => (name === "doDrawRotatedText" ? (text) => texts.push(text) : () => undefined) }
            );
            list.renderNode(new core.Interpreter(), [0, 0], 0, 1, draw2D);
            return texts.filter((text) => / of \d+$/.test(text));
        };
        expect(counters()).toEqual(["1 of 15"]);
        tap(list, "down");
        advance(80);
        expect(counters()).toEqual([]);
        advance(500);
        expect(counters()).toEqual(["1 of 15"]);
    });

    test.each([
        ["fixedFocusWrap", [1, 0]],
        ["fixedFocus", [1, 1]],
    ])("%s: re-entering a row whose items all fit lands on %j (device trace)", (style, expected) => {
        // rowlist-short-row-probe: a fixedFocusWrap short row floats its focus and is entered on its first item;
        // fixedFocus keeps the row's own column.
        const list = makeShortRowList(style);
        for (const key of ["down", "right", "down", "up"]) {
            tap(list, key);
            advance(500);
        }
        expect(list.getValueJS("rowItemFocused")).toEqual(expected);
        tap(list, "up");
        advance(500);
        expect(list.getValueJS("rowItemFocused")).toEqual([0, 0]);
    });

    test("a row change glides the indicator sideways to the target slot (device screenshot)", () => {
        // rowlist-short-row-probe (floatingFocus): from column 5 of a long row into a 2-item row, the ring is
        // caught mid-way over the empty slots while the rows scroll.
        const list = makeShortRowList("floatingFocus");
        for (let i = 0; i < 5; i++) {
            tap(list, "right");
            advance(500);
        }
        const from = indicatorX(list);
        tap(list, "down");
        advance(100);
        const mid = indicatorX(list);
        advance(500);
        const to = indicatorX(list);
        expect(list.getValueJS("rowItemFocused")).toEqual([1, 1]);
        expect(to).toBeLessThan(from);
        expect(mid).toBeLessThan(from);
        expect(mid).toBeGreaterThan(to);
    });

    describe("item sub-rects while moving (rowlist-motion-rect-probe, device trace)", () => {
        /** The probe's home grid: tall poster rows around a one-item banner row with no label, fixedFocus. */
        function makeHomeGrid() {
            const list = SGNodeFactory.createNode("RowList");
            const vec = (x, y) => new RoArray([new Float(x), new Float(y)]);
            const bools = (values) => new RoArray(values.map((v) => BrsBoolean.from(v)));
            list.setValue("itemSize", vec(1613, 442));
            list.setValue("numRows", new Int32(3));
            list.setValue("rowFocusAnimationStyle", new BrsString("fixedFocus"));
            list.setValue("vertFocusAnimationStyle", new BrsString("fixedFocus"));
            list.setValue("showRowLabel", bools([true, false, true, true, true]));
            list.setValue("rowItemSpacing", new RoArray([vec(16, 0)]));
            list.setValue(
                "rowItemSize",
                new RoArray([vec(310, 442), vec(1613, 120), vec(310, 442), vec(310, 442), vec(310, 442)])
            );
            list.setValue("rowHeights", new RoArray([530, 160, 530, 530, 530].map((h) => new Float(h))));
            list.setValue("focusXOffset", new RoArray([490, 0, 0, 0, 0].map((x) => new Float(x))));
            const root = SGNodeFactory.createNode("ContentNode");
            for (const count of [8, 1, 8, 8, 8]) {
                const row = SGNodeFactory.createNode("ContentNode");
                for (let c = 0; c < count; c++) {
                    row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
                }
                root.appendChildToParent(row);
            }
            list.setValue("content", root);
            list.setNodeFocus(true);
            return list;
        }

        const rectOf = (list, id) => list.getSubBoundingRect("toParent", id);

        test("rows report the focused row's label band, blended while the focus changes rows", () => {
            const list = makeHomeGrid();
            const band = rectOf(list, "item0_0").y;
            expect(band).toBeGreaterThan(0);
            // At rest on row 0 the label-less banner still reports row 0's band (device: 566 = 530 + 36).
            expect(rectOf(list, "item1_0").y).toBe(530 + band);

            tap(list, "down");
            advance(60);
            const p = list.getValueJS("currFocusRow");
            expect(p).toBeGreaterThan(0);
            expect(p).toBeLessThan(1);
            // The rows scroll up by p rows and the band blends from row 0's to the banner's (none).
            expect(rectOf(list, "item0_0").y).toBeCloseTo(band - (530 + band) * p, 3);
            expect(rectOf(list, "item1_0").y).toBeCloseTo(530 - 530 * p + band * (1 - p), 3);

            advance(500);
            expect(list.getValueJS("rowItemFocused")).toEqual([1, 0]);
            expect(rectOf(list, "item0_0").y).toBe(-530);
            expect(rectOf(list, "item1_0").y).toBe(0);
            // Row 2 has a label, but the focused banner's band (none) is the one reported.
            expect(rectOf(list, "item2_0").y).toBe(160);
        });

        test("cells slide along the row with a move along it", () => {
            const list = makeHomeGrid();
            expect(rectOf(list, "item0_0").x).toBe(490);

            tap(list, "right");
            advance(60);
            const c = list.getValueJS("currFocusColumn");
            expect(c).toBeGreaterThan(0);
            expect(c).toBeLessThan(1);
            expect(rectOf(list, "item0_0").x).toBeCloseTo(490 - 326 * c, 3);
            expect(rectOf(list, "item0_1").x).toBeCloseTo(816 - 326 * c, 3);
            // Other rows don't move.
            expect(rectOf(list, "item2_0").x).toBe(0);

            advance(500);
            expect(list.getValueJS("rowItemFocused")).toEqual([0, 1]);
            expect(rectOf(list, "item0_0").x).toBe(164);
            expect(rectOf(list, "item0_1").x).toBe(490);
        });

        test("skipFocusAnimations lands a row change at once, but a move along a row still slides", () => {
            const list = makeHomeGrid();
            list.setValue("skipFocusAnimations", BrsBoolean.True);
            observe(list, ["currFocusRow", "currFocusColumn", "rowItemFocused"]);

            tap(list, "down");
            expect(list.getValueJS("rowItemFocused")).toEqual([1, 0]);
            expect(log.filter((entry) => entry.startsWith("currFocusRow"))).toEqual(["currFocusRow=1"]);

            tap(list, "up");
            log.length = 0;
            tap(list, "right");
            advance(60);
            const c = list.getValueJS("currFocusColumn");
            expect(c).toBeGreaterThan(0);
            expect(c).toBeLessThan(1);
            expect(list.getValueJS("rowItemFocused")).toEqual([0, 0]);
            advance(500);
            expect(list.getValueJS("rowItemFocused")).toEqual([0, 1]);
        });
    });

    describe("ZoomRowList", () => {
        function makeZoom() {
            const list = SGNodeFactory.createNode("ZoomRowList");
            list.setValue("itemComponentName", new BrsString("X"));
            const root = SGNodeFactory.createNode("ContentNode");
            for (let r = 0; r < 4; r++) {
                const row = SGNodeFactory.createNode("ContentNode");
                for (let c = 0; c < 8; c++) {
                    row.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
                }
                root.appendChildToParent(row);
            }
            list.setValue("content", root);
            list.setNodeFocus(true);
            return list;
        }

        test("a row change drops scrollingStatus ahead of rowFocused (device order)", () => {
            const list = makeZoom();
            observe(list, ["scrollingStatus", "rowUnfocused", "rowFocused", "rowItemFocused"]);
            tap(list, "down");
            expect(log).toEqual(["scrollingStatus=true", "rowUnfocused=0"]);
            advance(380);
            expect(log).toEqual([
                "scrollingStatus=true",
                "rowUnfocused=0",
                "scrollingStatus=false",
                "rowFocused=1",
                "rowItemFocused=[...]",
            ]);
        });

        test("jumpToRowItem mid-motion lands the motion first and publishes nothing after the jump", () => {
            const list = makeZoom();
            observe(list, ["scrollingStatus", "rowFocused", "rowItemFocused"]);
            tap(list, "down");
            advance(100);
            list.setValue("jumpToRowItem", new RoArray([new Int32(0), new Int32(0)]));
            const settled = log.length;
            expect(log.slice(0, settled).filter((entry) => entry.startsWith("rowFocused"))).toEqual([
                "rowFocused=1",
                "rowFocused=0",
            ]);
            advance(500);
            expect(log.length).toBe(settled);
            expect(list.getValueJS("currFocusRow")).toBe(0);
        });

        test("the zoom percents ramp between the rows while moving", () => {
            const list = makeZoom();
            const items = [];
            for (let r = 0; r < 2; r++) {
                list.rowItemComps[r] = [];
                const item = SGNodeFactory.createNode("Group");
                for (const name of ["focusPercent", "rowFocusPercent", "rowHeightPercent"]) {
                    item.addNodeField(name, "float", false);
                }
                for (const name of ["itemHasFocus", "rowHasFocus"]) {
                    item.addNodeField(name, "boolean", false);
                }
                list.rowItemComps[r][0] = item;
                items.push(item);
            }
            tap(list, "down");
            advance(97, 1);
            const fraction = list.getValueJS("currFocusRow");
            expect(fraction).toBeGreaterThan(0.5);
            expect(items[1].getValueJS("rowHeightPercent")).toBeCloseTo(fraction, 2);
            expect(items[0].getValueJS("rowFocusPercent")).toBeCloseTo(1 - fraction, 2);
            advance(300);
            expect(items[1].getValueJS("rowHeightPercent")).toBe(1);
            expect(items[0].getValueJS("rowHeightPercent")).toBe(0);
            expect(items[1].getValueJS("rowHasFocus")).toBe(true);
        });

        test("a row sliding under the fixed focus is cut at the row's left edge (device screenshot)", () => {
            // zoomRowListDefaultLayoutTest sample (rowlist-clip-probe README): the item losing the focus
            // slides out of view at the row's left edge instead of being drawn to its left.
            const list = makeZoom();
            list.setValue("itemComponentName", new BrsString("Group"));
            // A built-in item type is not an XML component; render it anyway.
            list.validateRenderPrerequisites = () => true;
            list.setValue("translation", new RoArray([new Float(193), new Float(110)]));
            const leftClips = () => paintClips(list).filter((clip) => clip.x === 193 && clip.width < 100000);
            // Every row is cut there, at rest too (zoomrowlist-defaults-probe).
            const atRest = leftClips();
            expect(atRest.length).toBeGreaterThan(0);
            tap(list, "right");
            advance(100);
            expect(leftClips()).toEqual(atRest);
            advance(500);
            expect(leftClips()).toEqual(atRest);
        });

        test("an animateToRow written from a settle observer keeps its ~265 ms per row", () => {
            const list = makeZoom();
            observe(list, ["rowFocused"]);
            const port = new RoMessagePort();
            port.pushMessage = (event) => {
                if (event.fieldValue.getValue() === 1) {
                    list.setValue("animateToRow", new Int32(3));
                }
            };
            list.addObserver(fakeInterpreter, "unscoped", new BrsString("rowFocused"), port);
            tap(list, "down");
            advance(380);
            expect(log).toEqual(["rowFocused=1"]);
            advance(500);
            expect(log).toEqual(["rowFocused=1"]);
            advance(80);
            expect(log).toEqual(["rowFocused=1", "rowFocused=3"]);
        });

        test("animateToRow moves ~265 ms per row", () => {
            const list = makeZoom();
            observe(list, ["rowFocused"]);
            list.setValue("animateToRow", new Int32(2));
            advance(500);
            expect(log).toEqual([]);
            advance(80);
            expect(log).toEqual(["rowFocused=2"]);
        });
    });
});
