const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot, getBrsValueFromFieldType } = scenegraph;
const { BrsDevice, BrsString, Int32, Float, RoArray } = core;

/**
 * Builds a root → rows → items ContentNode tree.
 * `rows` is an array of arrays of item titles, e.g. [["A"], ["B", "C"]] is two rows.
 */
function buildContent(rows) {
    const root = SGNodeFactory.createNode("ContentNode");
    for (const items of rows) {
        const rowNode = SGNodeFactory.createNode("ContentNode");
        for (const title of items) {
            const itemNode = SGNodeFactory.createNode("ContentNode");
            itemNode.setValue("title", new BrsString(title));
            rowNode.appendChildToParent(itemNode);
        }
        root.appendChildToParent(rowNode);
    }
    return root;
}

/** A draw2D that draws nothing, so a render runs its paint-only paths. */
const noopDraw2D = new Proxy({}, { get: () => () => undefined });

/** A no-op draw2D that records every `pushClip` rect into `clips`. */
function recordingDraw2D(clips) {
    return new Proxy(
        {},
        { get: (_t, name) => (name === "pushClip" ? (rect) => clips.push({ ...rect }) : () => undefined) }
    );
}

/** Records the render origin y (rounded) of each item component, keyed by its content title. */
function itemTops(list) {
    const tops = {};
    const original = list.createItemComponent.bind(list);
    list.createItemComponent = (interp, itemRect, content, position) => {
        const comp = original(interp, itemRect, content, position);
        const render = comp.renderNode.bind(comp);
        comp.renderNode = (i2, origin, angle, opacity, draw2D) => {
            tops[content.getValueJS("title")] = Math.round(origin[1]);
            return render(i2, origin, angle, opacity, draw2D);
        };
        return comp;
    };
    return tops;
}

describe("RowList key handling", () => {
    beforeAll(() => {
        // RowList resolves fonts/focus bitmap from the common: volume; mount it once.
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    test("a single-row fixedFocusWrap list does NOT consume up/down (lets the key bubble)", () => {
        // Regression: with vertFocusAnimationStyle="fixedFocusWrap" the wrap modulo on a one-row list
        // resolves back to the same row (1 % 1 = 0), which used to make handleUpDown report the key as
        // handled — swallowing "down" so it never bubbled to a parent that moves focus to a sibling.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("vertFocusAnimationStyle", new BrsString("fixedFocusWrap"));
        list.setValue("content", buildContent([["A", "B"]]));
        // Focus the list before driving keys: on a real device a list handles up/down only while
        // focused, and itemFocused fires (index 0) on that focus-gain. Loading content into an
        // unfocused list does not move focus, so itemFocused would otherwise stay at its sentinel.
        list.setNodeFocus(true);

        expect(list.handleKey("down", true)).toBe(false);
        expect(list.handleKey("up", true)).toBe(false);
        // Focus row is unchanged because no move happened.
        expect(list.getValueJS("itemFocused")).toBe(0);
    });

    test("currFocusRow/currFocusColumn track the focused item on horizontal and vertical navigation", () => {
        // Regression: currFocusRow/currFocusColumn (inherited ArrayGrid fields) were declared but never
        // written, so they stayed pinned at their 0.0 default. Apps that observe/alias them to drive a
        // focused-item overlay (e.g. a home-screen metadata/poster panel) never left item [0, 0]. They
        // must mirror rowItemFocused as focus moves.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("content", buildContent([["A", "B", "C"], ["D", "E"], ["F"]]));

        // Fresh list: focus at [0, 0].
        expect(list.getValueJS("currFocusRow")).toBe(0);
        expect(list.getValueJS("currFocusColumn")).toBe(0);

        // Horizontal move within row 0 updates the column (row stays 0).
        list.handleKey("right", true);
        expect(list.getValueJS("currFocusRow")).toBe(0);
        expect(list.getValueJS("currFocusColumn")).toBe(1);
        expect(list.getValueJS("rowItemFocused")).toEqual([0, 1]);

        // Vertical move to row 1 updates the row.
        list.handleKey("down", true);
        expect(list.getValueJS("currFocusRow")).toBe(1);
        expect(list.getValueJS("rowItemFocused")[0]).toBe(1);

        // A programmatic jumpToRowItem also syncs both fields.
        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(0)]));
        expect(list.getValueJS("currFocusRow")).toBe(2);
        expect(list.getValueJS("currFocusColumn")).toBe(0);
    });

    test("with transitions off a key move along a row passes one in-transit currFocusColumn", () => {
        // A device always animates a move along a row, even with skipFocusAnimations
        // (rowlist-motion-rect-probe), and apps read the direction from the fractional values: a home grid
        // that only learns "right"/"left" from them kept a stale vertical direction and hid its preview.
        const { RoMessagePort } = core;
        const fakeInterpreter = { environment: {}, inSubEnv: () => {} };
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("rowFocusAnimationStyle", new BrsString("fixedFocusWrap"));
        list.setValue("itemSize", new RoArray([new Float(400), new Float(100)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Float(100), new Float(100)])]));
        list.setValue(
            "content",
            buildContent([
                ["A", "B", "C", "D", "E", "F"],
                ["G", "H"],
            ])
        );
        list.setNodeFocus(true);

        const port = new RoMessagePort();
        const log = [];
        port.pushMessage = (event) => log.push(`${event.fieldName.getValue()}=${event.fieldValue.toString()}`);
        for (const field of ["scrollingStatus", "currFocusColumn", "rowItemFocused"]) {
            list.addObserver(fakeInterpreter, "unscoped", new BrsString(field), port);
        }

        list.handleKey("right", true);
        expect(log.filter((entry) => entry.startsWith("currFocusColumn"))).toEqual([
            "currFocusColumn=0.5",
            "currFocusColumn=1",
        ]);
        expect(log[0]).toBe("scrollingStatus=true");
        expect(log.at(-1)).toBe("scrollingStatus=false");

        // Left from column 0 wraps: half way between the first and the last column.
        log.length = 0;
        list.handleKey("left", true);
        list.handleKey("left", true);
        expect(log.filter((entry) => entry.startsWith("currFocusColumn"))).toEqual([
            "currFocusColumn=0.5",
            "currFocusColumn=0",
            "currFocusColumn=5.5",
            "currFocusColumn=5",
        ]);

        // An app's jumpToRowItem stays instant.
        log.length = 0;
        list.setValue("jumpToRowItem", new RoArray([new Int32(0), new Int32(2)]));
        expect(log.filter((entry) => entry.startsWith("currFocusColumn"))).toEqual(["currFocusColumn=2"]);
    });

    test("vertical nav emits vertFocusDirection (then resets to none) and settles rowItemFocused last", () => {
        // Regression: an app that positions a per-row overlay reads the vertical scroll direction from
        // vertFocusDirection and treats the rowItemFocused observer as the authoritative "settled"
        // callback. (1) vertFocusDirection must report up/down during the move and reset to "none"
        // afterward; (2) currFocusRow must be emitted BEFORE rowItemFocused so the settle notification
        // fires last (an observer on rowItemFocused must already see the final row).
        const { RoMessagePort } = core;
        const fakeInterpreter = { environment: {}, inSubEnv: () => {} };
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("content", buildContent([["A", "B"], ["C", "D"], ["E"]]));
        // Focus the list: itemFocused/rowItemFocused/currFocusRow notify observers only while the
        // list is in the focus chain (a real device only navigates a focused list). Without focus
        // the focus fields update silently and no observer notification is emitted.
        list.setNodeFocus(true);

        // Capture the order of focus-field notifications across one vertical move.
        const port = new RoMessagePort();
        const order = [];
        const originalPush = port.pushMessage.bind(port);
        port.pushMessage = (event) => {
            order.push(event.fieldName ? event.fieldName.getValue() : "");
            originalPush(event);
        };
        list.addObserver(fakeInterpreter, "unscoped", new BrsString("currFocusRow"), port);
        list.addObserver(fakeInterpreter, "unscoped", new BrsString("rowItemFocused"), port);

        list.handleKey("down", true);

        // Down moved to row 1 and the direction settled back to none.
        expect(list.getValueJS("rowItemFocused")[0]).toBe(1);
        expect(list.getValueJS("vertFocusDirection")).toBe("none");

        // currFocusRow was notified before rowItemFocused (settle fires last).
        const rowIdx = order.indexOf("currFocusRow");
        const itemIdx = order.lastIndexOf("rowItemFocused");
        expect(rowIdx).toBeGreaterThanOrEqual(0);
        expect(itemIdx).toBeGreaterThan(rowIdx);

        // Up reports the opposite direction, then resets.
        list.handleKey("up", true);
        expect(list.getValueJS("rowItemFocused")[0]).toBe(0);
        expect(list.getValueJS("vertFocusDirection")).toBe("none");
    });

    test("a multi-row fixedFocusWrap list still wraps (down/up stay handled)", () => {
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("vertFocusAnimationStyle", new BrsString("fixedFocusWrap"));
        list.setValue("content", buildContent([["A"], ["B"], ["C"]]));

        // Row 0 → down moves to row 1 (a real move).
        expect(list.handleKey("down", true)).toBe(true);
        expect(list.getValueJS("itemFocused")).toBe(1);

        // Row 0 → up wraps to the last row (wrap behavior preserved).
        list.setValue("jumpToItem", new core.Int32(0));
        expect(list.getValueJS("itemFocused")).toBe(0);
        expect(list.handleKey("up", true)).toBe(true);
        expect(list.getValueJS("itemFocused")).toBe(2);
    });

    test("a content re-parse preserves per-row column focus (regression: horizontal navigation)", () => {
        // Regression: ContentNode.makeDirty now marks the content root "changed" on any mutation, so
        // ArrayGrid.renderNode re-parses via refreshContent far more often. RowList.refreshContent used
        // to unconditionally zero rowFocus/rowScrollOffset for every row, wiping the just-set column
        // back to 0 every frame — breaking horizontal navigation while vertical (row) focus survived.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("content", buildContent([["A", "B", "C", "D"]]));

        // Move column focus within row 0 to item 2 (render-geometry-independent path).
        list.setValue("jumpToRowItem", new RoArray([new Int32(0), new Int32(2)]));
        expect(list.rowFocus[0]).toBe(2);

        // A plain re-parse of the SAME content tree (what a spurious content.changed triggers) must
        // preserve the focused column.
        list.refreshContent();
        expect(list.rowFocus[0]).toBe(2);

        // Assigning a genuinely NEW content tree does reset column focus to 0.
        list.setValue("content", buildContent([["X", "Y", "Z"]]));
        expect(list.rowFocus[0]).toBe(0);
    });

    test("fixedFocusWrap renders the preceding wrapped item in the left margin", () => {
        // Regression: in fixedFocusWrap the row wraps in BOTH directions, so the tail end of the
        // preceding (wrapped) item must be partially visible in the margin to the LEFT of the focused
        // item. The renderer used to draw nothing left of the focus offset, leaving a blank margin.
        const list = SGNodeFactory.createNode("RowList");
        const items = [];
        for (let i = 0; i < 15; i++) {
            items.push("A" + i);
        }
        list.setValue("content", buildContent([items]));
        list.setValue("itemSize", new RoArray([new Int32(375), new Int32(197)]));
        list.setValue("numRows", new Int32(1));
        list.setValue("focusXOffset", new RoArray([new Int32(165)]));
        list.setValue("rowFocusAnimationStyle", new BrsString("FixedFocusWrap"));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(375), new Int32(197)])]));
        list.setValue("rowItemSpacing", new RoArray([new RoArray([new Int32(30), new Int32(0)])]));

        // Capture the x-origin each item component is rendered at.
        const positions = [];
        const original = list.createItemComponent.bind(list);
        list.createItemComponent = (interp, itemRect, content) => {
            const comp = original(interp, itemRect, content);
            const render = comp.renderNode.bind(comp);
            comp.renderNode = (i2, origin, angle, opacity, draw2D) => {
                positions.push({ title: content.getValueJS("title"), x: Math.round(origin[0]) });
                return render(i2, origin, angle, opacity, draw2D);
            };
            return comp;
        };
        list.renderNode({}, [0, 0], 0, 1);

        // Focused item (A0) sits exactly at the focus offset...
        const focused = positions.find((p) => p.title === "A0");
        expect(focused.x).toBe(165);
        // ...and the previous (wrapped) item A14 is drawn partly into the left margin: its origin is
        // left of the focus offset (negative here) but its right edge is still on screen (x + width > 0).
        const wrapped = positions.find((p) => p.title === "A14");
        expect(wrapped).toBeDefined();
        expect(wrapped.x).toBeLessThan(165);
        expect(wrapped.x + 375).toBeGreaterThan(0);
    });

    test("fixedFocusWrap draws no preceding item when focusXOffset is 0 (item at the list's left edge)", () => {
        // Regression (SceneGraphTutorial rowlist): with the default focusXOffset (0) the focused item
        // sits at the RowList's OWN left edge, so there is no room for a partial preceding item. The
        // wrapped tail must be clipped to the list's left edge (translation.x), not the scene's (0) —
        // otherwise a partial item bleeds into the margin to the left of the list.
        const list = SGNodeFactory.createNode("RowList");
        const items = [];
        for (let i = 0; i < 15; i++) {
            items.push("A" + i);
        }
        list.setValue("content", buildContent([items]));
        list.setValue("itemSize", new RoArray([new Int32(536 * 3), new Int32(308)]));
        list.setValue("numRows", new Int32(1));
        // The list is translated right; its left edge (and the focused item) is at x = 130.
        list.setValue("translation", new RoArray([new Int32(130), new Int32(0)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(536), new Int32(308)])]));
        list.setValue("rowFocusAnimationStyle", new BrsString("FixedFocusWrap"));
        // focusXOffset left at its default of 0.

        const positions = [];
        const original = list.createItemComponent.bind(list);
        list.createItemComponent = (interp, itemRect, content) => {
            const comp = original(interp, itemRect, content);
            const render = comp.renderNode.bind(comp);
            comp.renderNode = (i2, origin, angle, opacity, draw2D) => {
                positions.push({ title: content.getValueJS("title"), x: Math.round(origin[0]) });
                return render(i2, origin, angle, opacity, draw2D);
            };
            return comp;
        };
        list.renderNode({}, [0, 0], 0, 1);

        // The focused item A0 sits at the list's left edge, and nothing is drawn to its left.
        expect(positions.find((p) => p.title === "A0").x).toBe(130);
        expect(Math.min(...positions.map((p) => p.x))).toBe(130);
    });

    test("clips row items to the list's own bounds when the content overflows the row width", () => {
        // Regression (jellyfin Home): items whose row is narrower than the screen (itemSize width set to
        // cut off at the safe zone) must be clipped at the LIST's right edge — aligned with the row
        // counter — not bleed to the screen border. The clip is widened by the focus-feedback margin so
        // the focused item's indicator is not cut, and is only applied when the content overflows.
        function makeList(itemCount) {
            const list = SGNodeFactory.createNode("RowList");
            const items = [];
            for (let i = 0; i < itemCount; i++) {
                items.push("A" + i);
            }
            list.setValue("content", buildContent([items]));
            list.setValue("itemSize", new RoArray([new Int32(1703), new Int32(300)]));
            list.setValue("numRows", new Int32(1));
            list.setValue("translation", new RoArray([new Int32(100), new Int32(0)]));
            list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(300), new Int32(300)])]));
            return list;
        }
        // Only the row clips: the window's bottom clip (unbounded sideways) is covered by its own test.
        const capture = (list) => {
            const clips = [];
            const draw2D = new Proxy(
                {},
                { get: (_t, prop) => (prop === "pushClip" ? (rect) => clips.push({ ...rect }) : () => 0) }
            );
            list.renderNode({}, [0, 0], 0, 1, draw2D);
            return clips.filter((clip) => clip.width < 200000);
        };

        // 10 items of 300 (3000+) overflow the 1703 row → clipped to the list's bounds, widened by the
        // focus margin so the focused item's indicator (which outsets the poster) is not cut.
        const wide = makeList(10);
        const wideClips = capture(wide);
        expect(wideClips.length).toBeGreaterThan(0);
        expect(wideClips[0].x).toBe(100 - wide.marginX);
        expect(wideClips[0].width).toBe(1703 + wide.marginX * 2);

        // 3 items of 300 (900) fit within the 1703 row → no clip is pushed (optimization).
        expect(capture(makeList(3))).toEqual([]);
    });

    test("renders the 'N of M' row counter for the focused row without clobbering the row label", () => {
        const list = SGNodeFactory.createNode("RowList");
        const items = [];
        for (let i = 0; i < 15; i++) {
            items.push("A" + i);
        }
        // A titled row with BOTH a visible label and a counter: the counter must not overwrite the
        // label's cached text (regression: the left label rendered the counter's "N of M" string).
        const content = buildContent([items]);
        content.getNodeChildren()[0].setValue("title", new BrsString("My Row"));
        list.setValue("content", content);
        list.setValue("itemSize", new RoArray([new Int32(1280), new Int32(197)]));
        list.setValue("numRows", new Int32(1));
        list.setValue("rowFocusAnimationStyle", new BrsString("FixedFocusWrap"));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(375), new Int32(197)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));
        list.setValue("showRowCounter", new RoArray([core.BrsBoolean.True]));

        // Record every string drawn to the screen (labels via drawText, counter drawn directly — both
        // funnel through draw2D.doDrawRotatedText).
        const drawn = [];
        const draw2D = new Proxy(
            {},
            {
                get: (_t, prop) => (prop === "doDrawRotatedText" ? (text) => drawn.push(text) : () => 0),
            }
        );

        const render = () => {
            drawn.length = 0;
            list.renderNode({}, [0, 0], 0, 1, draw2D);
        };

        // First render, then a SECOND render (the cache-collision bug only surfaced once isDirty cleared).
        render();
        render();
        expect(drawn).toContain("My Row"); // label survives...
        expect(drawn).toContain("1 of 15"); // ...alongside the counter.

        // After moving right, the counter reflects the new focused column (and the label is intact).
        list.handleKey("right", true);
        render();
        expect(drawn).toContain("My Row");
        expect(drawn).toContain("2 of 15");
        expect(drawn).not.toContain("1 of 15");

        // With showRowCounter empty (the default), no counter is drawn but the label remains.
        list.setValue("showRowCounter", new RoArray([]));
        render();
        expect(drawn).toContain("My Row");
        expect(drawn.some((t) => /of 15/.test(t))).toBe(false);
    });

    test("a row label updated after the first render is redrawn (not served stale from the cache)", () => {
        // Regression: the row label was drawn via the drawText line cache keyed by row index, which is
        // only refreshed when the RowList node itself is marked dirty. A title updated later on the
        // row's ContentNode (e.g. after a Task loads) did not dirty the RowList, so the label kept
        // rendering the stale cached text (or never appeared). The label is now drawn directly.
        const list = SGNodeFactory.createNode("RowList");
        const content = buildContent([["A", "B"]]);
        const rowNode = content.getNodeChildren()[0];
        rowNode.setValue("title", new BrsString("Old"));
        list.setValue("content", content);
        list.setValue("itemSize", new RoArray([new Int32(1280), new Int32(220)]));
        list.setValue("numRows", new Int32(1));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(375), new Int32(197)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));

        const drawn = [];
        const draw2D = new Proxy(
            {},
            { get: (_t, prop) => (prop === "doDrawRotatedText" ? (text) => drawn.push(text) : () => 0) }
        );
        const render = () => {
            drawn.length = 0;
            list.renderNode({}, [0, 0], 0, 1, draw2D);
        };

        render();
        expect(drawn).toContain("Old");

        // Update the title on the row's ContentNode only (the RowList's own fields are untouched).
        rowNode.setValue("title", new BrsString("New"));
        render();
        expect(drawn).toContain("New");
        expect(drawn).not.toContain("Old");
    });

    test("showRowLabel scalar shorthand ('true') shows row labels (regression: Home screen titles)", () => {
        // Regression (jellyfin-roku Home): showRowLabel="true" is Roku shorthand for "all rows show
        // labels". The XML loader must parse the scalar to [true], not [] — an empty array reads as
        // unset (no labels), so the row titles never rendered.
        expect(
            getBrsValueFromFieldType("boolarray", "true")
                .getValue()
                .map((b) => b.toBoolean())
        ).toEqual([true]);
        expect(
            getBrsValueFromFieldType("boolarray", "false")
                .getValue()
                .map((b) => b.toBoolean())
        ).toEqual([false]);
        // An array literal is still parsed as-is, and an unset value stays empty (no labels).
        expect(
            getBrsValueFromFieldType("boolarray", "[false,true]")
                .getValue()
                .map((b) => b.toBoolean())
        ).toEqual([false, true]);
        expect(getBrsValueFromFieldType("boolarray", undefined).getValue()).toEqual([]);

        const list = SGNodeFactory.createNode("RowList");
        const content = buildContent([["A", "B"]]);
        content.getNodeChildren()[0].setValue("title", new BrsString("Continue Watching"));
        list.setValue("content", content);
        list.setValue("itemSize", new RoArray([new Int32(1280), new Int32(220)]));
        list.setValue("numRows", new Int32(1));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(375), new Int32(197)])]));
        // Apply showRowLabel exactly as the XML loader does for showRowLabel="true".
        list.setValue("showRowLabel", getBrsValueFromFieldType("boolarray", "true"));
        expect(list.getValueJS("showRowLabel")).toEqual([true]);

        const drawn = [];
        const draw2D = new Proxy(
            {},
            { get: (_t, prop) => (prop === "doDrawRotatedText" ? (text) => drawn.push(text) : () => 0) }
        );
        list.renderNode({}, [0, 0], 0, 1, draw2D);
        expect(drawn).toContain("Continue Watching");
    });

    test("item uses rowItemSize (not rowHeights) and sits below the counter band on a label-less row", () => {
        // Regression: the hero row of a RowList (showRowLabel=false, showRowCounter=true) rendered its
        // items at rowHeights (the ROW height) instead of rowItemSize (the poster height), and drew the
        // "N of M" counter on top of the items instead of in a band above them.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("content", buildContent([["A", "B", "C"]]));
        list.setValue("numRows", new Int32(1));
        // itemSize.y (220) and rowHeights (800) both differ from the poster height (700).
        list.setValue("itemSize", new RoArray([new Int32(1920), new Int32(220)]));
        list.setValue("rowHeights", new RoArray([new Int32(800)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(1600), new Int32(700)])]));
        list.setValue("rowLabelOffset", new RoArray([new RoArray([new Int32(165), new Int32(8)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.False]));
        list.setValue("showRowCounter", new RoArray([core.BrsBoolean.True]));

        const items = [];
        const original = list.createItemComponent.bind(list);
        list.createItemComponent = (interp, itemRect, content) => {
            const comp = original(interp, itemRect, content);
            const render = comp.renderNode.bind(comp);
            comp.renderNode = (i2, origin, angle, opacity, draw2D) => {
                items.push({
                    height: comp.getValueJS("height"),
                    width: comp.getValueJS("width"),
                    y: Math.round(origin[1]),
                });
                return render(i2, origin, angle, opacity, draw2D);
            };
            return comp;
        };
        list.renderNode({}, [0, 0], 0, 1);

        // The item takes the poster size, not the row height...
        expect(items[0].height).toBe(700);
        expect(items[0].width).toBe(1600);
        // ...and is pushed below the counter/label band (titleHeight + rowLabelOffset.y) even though
        // this row has no visible label, so the counter (drawn at the row top) does not overlap it.
        expect(items[0].y).toBe(Math.round(list.titleHeight + 8));
    });

    test("an untitled row still reserves its label band, so a short labeled row does not overlap it — grid rows", () => {
        // "The Grid" section of hero-grid-channel: rows beyond the rowHeights array take itemSize.y as their
        // height, too short for the label band above the poster. Rows keep that fixed pitch, and the next
        // row's poster clears this one only because a shown label keeps its band even with an empty title
        // (DEVICE-MEASURED, rowlist-hero-grid-probe and rowlist-internals-probe).
        const list = SGNodeFactory.createNode("RowList");
        // Row 0 has a title (label shown), row 1 does not — mirroring the first "The Grid" row.
        const content = buildContent([
            ["A", "B"],
            ["C", "D"],
        ]);
        content.getNodeChildren()[0].setValue("title", new BrsString("The Grid"));
        list.setValue("content", content);
        list.setValue("numRows", new Int32(2));
        // itemSize.y (220) is the row-height fallback; no rowHeights set. Poster is 375x197.
        list.setValue("itemSize", new RoArray([new Int32(1920), new Int32(220)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(375), new Int32(197)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));

        const rows = [];
        const original = list.createItemComponent.bind(list);
        list.createItemComponent = (interp, itemRect, content) => {
            const comp = original(interp, itemRect, content);
            const render = comp.renderNode.bind(comp);
            comp.renderNode = (i2, origin, angle, opacity, draw2D) => {
                rows.push({
                    title: content.getValueJS("title"),
                    y: Math.round(origin[1]),
                    h: comp.getValueJS("height"),
                });
                return render(i2, origin, angle, opacity, draw2D);
            };
            return comp;
        };
        list.renderNode({}, [0, 0], 0, 1);

        const row0 = rows.find((r) => r.title === "A");
        const row1 = rows.find((r) => r.title === "C");
        const band = Math.round(list.titleHeight); // rowLabelOffset.y defaults to 0
        // The band (titleHeight) is taller than the 23px slack above the poster: the poster is pushed down
        // below the label...
        expect(row0.h).toBe(197);
        expect(list.titleHeight).toBeGreaterThan(220 - 197);
        expect(row0.y).toBe(band);
        // ...and the untitled next row starts one row height (220) down, its poster below its own band,
        // leaving the natural 23px gap (rowHeight 220 - poster 197) below the first row's poster.
        expect(row1.y).toBe(220 + band);
        expect(row1.y - (row0.y + row0.h)).toBe(220 - 197);
    });

    test("a cached item is resized when rowItemSize is applied after its first render (regression: stretched first item)", () => {
        // Regression: a RowList that declares a near-full-width `itemSize` fallback and only assigns
        // the real per-item `rowItemSize` later at runtime. Item [0] is created on an early render
        // pass while the width is still the full-row fallback; its width/height used to be set only
        // at creation time and never re-applied, so the first item stayed frozen at full row width
        // while later items sized correctly.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("numRows", new Int32(1));
        // itemSize is the (wide) fallback width used until the app assigns rowItemSize; no
        // rowItemSize yet, so getRowItemSize falls back to itemSize and item [0] is created wide.
        list.setValue("itemSize", new RoArray([new Float(600), new Float(350)]));
        list.setValue("content", buildContent([["A", "B"]]));

        // First render creates item [0] with the fallback (full-width) size.
        list.renderNode({}, [0, 0], 0, 1);
        const item0 = list.rowItemComps[0][0];
        expect(item0.getValueJS("width")).toBe(600);

        // The app now assigns the real per-item size and re-renders. The SAME cached item must be
        // resized to the per-item width, not stay frozen at the full-row fallback.
        list.setValue("rowItemSize", new RoArray([new RoArray([new Float(310), new Float(442)])]));
        list.renderNode({}, [0, 0], 0, 1);
        expect(list.rowItemComps[0][0]).toBe(item0);
        expect(item0.getValueJS("width")).toBe(310);
        expect(item0.getValueJS("height")).toBe(442);
    });

    test("itemHasFocus is false until the list itself has focus (focused column alone is not enough)", () => {
        // Regression: a button focused on the first render did not show its focused
        // state once the list gained focus afterwards. itemHasFocus was set from the focused COLUMN
        // only, so it stayed true and never transitioned when the list's focus changed — the item's
        // itemHasFocus observer (which drives the focused background) therefore never re-fired. Per the
        // RowList reference, itemHasFocus must be false while the list is unfocused, and become true
        // (a real change → observers fire) when the list gains focus.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue("numRows", new Int32(1));
        list.setValue("itemSize", new RoArray([new Float(1280), new Float(72)]));
        list.setValue("rowHeights", new RoArray([new Float(72)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Float(200), new Float(72)])]));
        list.setValue("content", buildContent([["A", "B"]]));

        // Unfocused list: the focused column's item still reports itemHasFocus=false.
        list.renderNode({}, [0, 0], 0, 1);
        const item0 = list.rowItemComps[0][0];
        expect(item0.getValueJS("itemHasFocus")).toBe(false);

        // Give the list focus and render again: the same item now has focus (a false→true change).
        sgRoot.setFocused(list);
        list.renderNode({}, [0, 0], 0, 1);
        expect(item0.getValueJS("itemHasFocus")).toBe(true);
        expect(item0.getValueJS("rowListHasFocus")).toBe(true);
    });

    test("a focused list with no content does not consume (or crash on) directional keys", () => {
        // Regression: pressing left/right on a focused RowList whose content is empty threw
        // "Cannot read properties of undefined (reading 'getNodeChildren')" — handleLeftRight looked up
        // this.content[focusIndex] (undefined, because the content view is empty while the focus cursor
        // still reads 0) and passed it straight to getContentChildren. The exception escaped to the
        // message loop and killed the app. A real device just leaves the key unhandled so it bubbles to
        // the parent (which is how an empty screen still navigates back to its menu).
        // Both empty shapes: content never assigned, and an assigned-but-empty tree (the app loaded an
        // empty result set — e.g. a favorites screen with no entries).
        const unassigned = SGNodeFactory.createNode("RowList");
        const emptyTree = SGNodeFactory.createNode("RowList");
        emptyTree.setValue("content", buildContent([]));

        for (const list of [unassigned, emptyTree]) {
            list.setNodeFocus(true);
            for (const key of ["left", "right", "up", "down", "rewind", "fastforward", "OK"]) {
                expect(list.handleKey(key, true)).toBe(false);
                expect(list.handleKey(key, false)).toBe(false);
            }
            list.setNodeFocus(false);
        }
    });
});

/**
 * Vertical scrolling must follow `vertFocusAnimationStyle`. Per Roku, fixedFocus/fixedFocusWrap pin the
 * focused row at the list top and scroll the rows above it off screen; floatingFocus keeps rows at fixed
 * positions and only scrolls "if there are rows that were not visible" — so a list whose `numRows` covers
 * the whole content never scrolls internally at all. RowList used to apply the fixedFocus rule to every
 * style, shifting the whole grid up a full row pitch per Up/Down even when every row already fit. Apps
 * that do their own scrolling by translating the RowList node (with numRows == rowCount precisely to
 * disable internal scrolling) got double the intended travel, pushing the focused row off the top.
 */
describe("RowList vertical scrolling honors vertFocusAnimationStyle", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    // Rows small enough that all of them fit inside the default scene height, so a row that is missing
    // from a render was genuinely scrolled away rather than merely off the bottom edge.
    const ROW_HEIGHT = 80;
    const ROW_SPACING = 20;
    const PITCH = ROW_HEIGHT + ROW_SPACING;

    /**
     * A list of `rowCount` single-item rows (one item per row, so a row index maps to one title),
     * instrumented to record the y-origin each row's item component is drawn at. Item components are
     * cached across renders, so the recording wrapper is installed at creation time — before the list
     * is focused, which itself builds the focused row's component.
     */
    function makeList(rowCount, style, numRows) {
        const list = SGNodeFactory.createNode("RowList");
        const rows = [];
        for (let i = 0; i < rowCount; i++) {
            rows.push(["R" + i]);
        }
        const drawn = {};
        const original = list.createItemComponent.bind(list);
        list.createItemComponent = (interp, itemRect, content) => {
            const comp = original(interp, itemRect, content);
            const render = comp.renderNode.bind(comp);
            comp.renderNode = (i2, origin, angle, opacity, draw2D) => {
                drawn[content.getValueJS("title")] = Math.round(origin[1]);
                return render(i2, origin, angle, opacity, draw2D);
            };
            return comp;
        };

        list.setValue("vertFocusAnimationStyle", new BrsString(style));
        list.setValue("content", buildContent(rows));
        list.setValue("itemSize", new RoArray([new Int32(1280), new Int32(ROW_HEIGHT)]));
        // Items narrower than the row (and the scene) so every row's single item fits without the
        // horizontal scroll path kicking in — this suite is only about VERTICAL positioning.
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(300), new Int32(ROW_HEIGHT)])]));
        list.setValue("itemSpacing", new RoArray([new Int32(0), new Int32(ROW_SPACING)]));
        list.setValue("numRows", new Int32(numRows));
        list.setNodeFocus(true);

        list.renderRows = () => {
            for (const key of Object.keys(drawn)) {
                delete drawn[key];
            }
            list.renderNode({}, [0, 0], 0, 1);
            return { ...drawn };
        };
        return list;
    }

    test("floatingFocus with numRows == rowCount never scrolls internally", () => {
        // The shape an app uses when it scrolls by translating the RowList itself: every row is
        // "visible", so the list must keep each row pinned at its own fixed position no matter which
        // row holds focus. Row N stays at N * (rowHeight + itemSpacing.y).
        const list = makeList(5, "floatingFocus", 5);
        for (let row = 0; row < 5; row++) {
            if (row > 0) {
                expect(list.handleKey("down", true)).toBe(true);
            }
            expect(list.getValueJS("itemFocused")).toBe(row);

            const drawn = list.renderRows();
            // Every row is still drawn, each at its own unchanging position.
            for (let i = 0; i < 5; i++) {
                expect(drawn["R" + i]).toBe(i * PITCH);
            }
            expect(list.topRow).toBe(0);
        }
    });

    test("floatingFocus with numRows < rowCount scrolls only once focus leaves the window", () => {
        // 5 rows, a 3-row window: rows 0-2 need no scroll, then the window follows focus down and
        // clamps at the bottom (topRow max = rowCount - numRows).
        const list = makeList(5, "floatingFocus", 3);

        expect(list.topRow).toBe(0);
        list.renderRows();
        expect(list.topRow).toBe(0);

        // Down to rows 1 and 2 — still inside the window, so the top row does not move.
        for (const expected of [1, 2]) {
            list.handleKey("down", true);
            list.renderRows();
            expect(list.getValueJS("itemFocused")).toBe(expected);
            expect(list.topRow).toBe(0);
        }

        // Row 3 falls past the last visible slot, so the window advances by exactly one row.
        list.handleKey("down", true);
        const drawn = list.renderRows();
        expect(list.topRow).toBe(1);
        expect(drawn["R0"]).toBeUndefined(); // row 0 scrolled off the top
        expect(drawn["R1"]).toBe(0);

        // Row 4 advances it once more, and there it clamps (5 rows - 3 visible).
        list.handleKey("down", true);
        list.renderRows();
        expect(list.topRow).toBe(2);

        // Coming back up, the window only moves once focus leaves it at the top.
        list.handleKey("up", true);
        list.renderRows();
        expect(list.topRow).toBe(2);
        list.handleKey("up", true);
        list.renderRows();
        expect(list.topRow).toBe(2);
        list.handleKey("up", true);
        list.renderRows();
        expect(list.getValueJS("itemFocused")).toBe(1);
        expect(list.topRow).toBe(1);
    });

    test("fixedFocus (the RowList default) still pins the focused row at the list top", () => {
        // Pins the pre-existing behavior for every app that does not ask for floatingFocus.
        const list = makeList(5, "fixedFocus", 5);

        let drawn = list.renderRows();
        expect(drawn["R0"]).toBe(0);

        list.handleKey("down", true);
        drawn = list.renderRows();
        // The focused row is drawn at the list's top and the row above it is gone.
        expect(drawn["R1"]).toBe(0);
        expect(drawn["R0"]).toBeUndefined();
    });

    test("rows scrolled entirely above the viewport do not abort the pass", () => {
        // An app that scrolls by translating the list itself parks the earlier rows off the TOP of the
        // screen. The render loop used to stop at the first row that did not intersect the scene — safe
        // only while the pass always began at the focused (on-screen) row. Starting at the window's top
        // row instead, a full row of clearance above the viewport aborted the pass before reaching the
        // focused row, blanking it and everything below it (the last row of a detail panel vanished
        // while it still navigated normally).
        const list = makeList(4, "floatingFocus", 4);
        const bottomRow = 3;
        list.setValue("jumpToRowItem", new RoArray([new Int32(bottomRow), new Int32(0)]));

        // Translate so row 1 clears the top of the screen entirely, leaving the focused row on screen.
        const listY = -(2 * PITCH + 10);
        list.setValue("translation", new RoArray([new Int32(0), new Int32(listY)]));
        expect(listY + PITCH + ROW_HEIGHT).toBeLessThan(0); // row 1 is fully above the viewport

        const drawn = list.renderRows();
        // Every row is still laid out at its own fixed position, focused row included.
        for (let i = 0; i < 4; i++) {
            expect(drawn["R" + i]).toBe(listY + i * PITCH);
        }
        expect(drawn["R" + bottomRow]).toBeGreaterThanOrEqual(0); // and it is genuinely on screen
    });

    test("the pass still stops at the first row below the viewport", () => {
        // The early-out that keeps a long list from rendering rows nobody can see must survive: with the
        // list at the top of the screen, only the rows that fit are drawn.
        const list = makeList(40, "floatingFocus", 40);
        list.setValue("translation", new RoArray([new Int32(0), new Int32(0)]));

        const drawn = list.renderRows();
        const sceneBottom = list.sceneRect.y + list.sceneRect.height;
        const rendered = Object.keys(drawn).length;
        expect(rendered).toBeGreaterThan(0);
        expect(rendered).toBeLessThan(40);
        // Nothing was drawn starting past the bottom edge.
        for (const y of Object.values(drawn)) {
            expect(y).toBeLessThan(sceneBottom);
        }
    });

    test("a fresh RowList's cached vertical focus style matches its fixedFocus field default", () => {
        // ArrayGrid's constructor caches the style while the field still holds ArrayGrid's own
        // floatingFocus default; RowList's fixedFocus default is installed afterwards via
        // registerDefaultFields, which bypasses setValue. The two used to disagree, so a RowList that
        // never touched the field reported floatingFocus internally while reading fixedFocus back.
        const list = SGNodeFactory.createNode("RowList");
        expect(list.getValueJS("vertFocusAnimationStyle")).toBe("fixedFocus");
        expect(list.isFixedFocusMode()).toBe(true);
        expect(list.wrap).toBe(false);
    });
});

describe("RowList row titles, label bands and item indexes (rowlist-internals-probe)", () => {
    const { Group } = scenegraph;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        // An 80px tall row title component declaring a `content` field, like the probe's ProbeTallTitle.
        SGNodeFactory.addNodeTypes([
            [
                "testtalltitle",
                (name) => {
                    const title = new Group([], name);
                    const box = SGNodeFactory.createNode("Rectangle");
                    box.setValue("width", new Float(400));
                    box.setValue("height", new Float(80));
                    title.appendChildToParent(box);
                    title.addNodeField("content", "node", false);
                    return title;
                },
            ],
        ]);
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    /** A list shaped like the probe: rows on a 230px pitch, 8px below the label band. */
    function probeList(rowCount, rowItemSize) {
        const list = SGNodeFactory.createNode("RowList");
        const rows = [];
        for (let r = 0; r < rowCount; r++) {
            rows.push([`R${r}C0`, `R${r}C1`]);
        }
        const content = buildContent(rows);
        content.getNodeChildren().forEach((row, r) => row.setValue("title", new BrsString(`row${r}`)));
        list.setValue("content", content);
        list.setValue("numRows", new Int32(rowCount));
        list.setValue("itemSize", new RoArray([new Int32(1720), new Int32(230)]));
        list.setValue("rowItemSize", new RoArray([new RoArray(rowItemSize.map((v) => new Int32(v)))]));
        list.setValue("rowLabelOffset", new RoArray([new RoArray([new Int32(0), new Int32(8)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));
        list.setValue("showRowCounter", new RoArray([core.BrsBoolean.True]));
        list.setValue("rowFocusAnimationStyle", new BrsString("floatingFocus"));
        list.setValue("vertFocusAnimationStyle", new BrsString("floatingFocus"));
        return { list, content };
    }

    test("rows keep a fixed pitch when the label band does not fit the row's slack (no row growth)", () => {
        // Device (case A after Down): 225px posters in 230px rows, a 44px band; rows stay 230px apart and
        // the next row's label overlaps the poster above it.
        const { list } = probeList(3, [400, 225]);
        const tops = itemTops(list);
        list.renderNode({}, [0, 0], 0, 1);
        const band = Math.round(list.titleHeight) + 8;
        expect(tops.R0C0).toBe(band);
        expect(tops.R1C0).toBe(230 + band);
        expect(tops.R2C0).toBe(460 + band);
    });

    test("a shown label reserves its band even when the row title is empty", () => {
        const { list, content } = probeList(2, [300, 170]);
        content.getNodeChildren()[1].setValue("title", new BrsString(""));
        list.setValue("showRowCounter", new RoArray([core.BrsBoolean.False]));
        const tops = itemTops(list);
        list.renderNode({}, [0, 0], 0, 1);
        const band = Math.round(list.titleHeight) + 8;
        expect(tops.R1C0).toBe(230 + band);
    });

    test("rowTitleComponentName: one title per row with the row's content, sizing the label band", () => {
        // Device (case D): an 80px title component makes an 88px band (80 + rowLabelOffset.y 8) on every
        // row, including a row with showRowLabel=false (its title is hidden, the counter keeps the band)
        // and a row with an empty title (its title component still shows).
        const { list, content } = probeList(3, [300, 170]);
        content.getNodeChildren()[2].setValue("title", new BrsString(""));
        list.setValue("rowTitleComponentName", new BrsString("TestTallTitle"));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True, core.BrsBoolean.False, core.BrsBoolean.True]));
        const tops = itemTops(list);
        list.renderNode({}, [0, 0], 0, 1, noopDraw2D);

        const rows = content.getNodeChildren();
        const titles = list.rowTitleComps;
        expect(titles.length).toBe(3);
        titles.forEach((title, r) => {
            expect(title.nodeSubtype).toBe("TestTallTitle");
            expect(title.getValue("content")).toBe(rows[r]);
        });
        expect(tops.R0C0).toBe(88);
        expect(tops.R1C0).toBe(230 + 88);
        expect(tops.R2C0).toBe(460 + 88);
    });

    test("only rows with showRowLabel draw their title component, at the band top", () => {
        const { list } = probeList(3, [300, 170]);
        list.setValue("rowTitleComponentName", new BrsString("TestTallTitle"));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True, core.BrsBoolean.False, core.BrsBoolean.True]));
        const draws = [];
        const original = list.rowTitleComp.bind(list);
        list.rowTitleComp = (row, rowIndex, interpreter) => {
            const title = original(row, rowIndex, interpreter);
            if (title && !title.trackedRender) {
                title.trackedRender = true;
                const render = title.renderNode.bind(title);
                title.renderNode = (i2, origin, angle, opacity, draw2D) => {
                    draws.push({ rowIndex, y: Math.round(origin[1]), painted: draw2D !== undefined });
                    return render(i2, origin, angle, opacity, draw2D);
                };
            }
            return title;
        };
        list.renderNode({}, [0, 0], 0, 1, noopDraw2D);
        expect(draws).toEqual([
            { rowIndex: 0, y: 0, painted: true },
            { rowIndex: 1, y: 230, painted: false },
            { rowIndex: 2, y: 460, painted: true },
        ]);
    });

    test("an unresolvable rowTitleComponentName falls back to no title and logs once", () => {
        const { list } = probeList(2, [300, 170]);
        list.setValue("rowTitleComponentName", new BrsString("NoSuchTitleComponent"));
        const writes = [];
        const write = BrsDevice.stderr.write;
        BrsDevice.stderr.write = (text) => writes.push(text);
        try {
            const tops = itemTops(list);
            const interpreter = { formatLocation: () => "" };
            list.renderNode(interpreter, [0, 0], 0, 1);
            list.renderNode(interpreter, [0, 0], 0, 1);
            expect(tops.R0C0).toBe(Math.round(list.titleHeight) + 8);
        } finally {
            BrsDevice.stderr.write = write;
        }
        expect(writes.filter((w) => w.includes("row title component")).length).toBe(1);
    });

    test("items get their index and rowIndex before their first itemContent", () => {
        const { list } = probeList(2, [300, 170]);
        const order = [];
        const original = list.createItemComponent.bind(list);
        list.createItemComponent = (interp, itemRect, content, position) => {
            const comp = original(interp, itemRect, content, position);
            if (content.getValueJS("title") === "R1C1") {
                order.push(comp.getValueJS("rowIndex"), comp.getValueJS("index"));
            }
            return comp;
        };
        const setValue = scenegraph.ArrayGridItem.prototype.setValue;
        const sequence = [];
        scenegraph.ArrayGridItem.prototype.setValue = function (name, ...rest) {
            sequence.push(name.toLowerCase());
            return setValue.call(this, name, ...rest);
        };
        try {
            list.renderNode({}, [0, 0], 0, 1);
        } finally {
            scenegraph.ArrayGridItem.prototype.setValue = setValue;
        }
        expect(order).toEqual([1, 1]);
        expect(sequence.indexOf("rowindex")).toBeGreaterThan(-1);
        expect(sequence.indexOf("rowindex")).toBeLessThan(sequence.indexOf("itemcontent"));
        expect(sequence.indexOf("index")).toBeLessThan(sequence.indexOf("itemcontent"));
        for (const [r, row] of list.rowItemComps.entries()) {
            for (const [c, comp] of (row ?? []).entries()) {
                if (comp) {
                    expect([comp.getValueJS("rowIndex"), comp.getValueJS("index")]).toEqual([r, c]);
                }
            }
        }
    });
});

describe("RowList window clip at rest (rowlist-window-clip-probe)", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    test("cuts the rows at the window bottom, the trailing row spacing included, but not at the list top", () => {
        // Device: a list at y=100 with 200px rows 40px apart and numRows=2 cuts row 1's content at y=580
        // (100 + 2 x (200 + 40)); the focus ring of row 0 still pokes above y=100.
        const list = SGNodeFactory.createNode("RowList");
        list.setValue(
            "content",
            buildContent([
                ["A", "B"],
                ["C", "D"],
                ["E", "F"],
                ["G", "H"],
            ])
        );
        list.setValue("numRows", new Int32(2));
        list.setValue("itemSize", new RoArray([new Int32(1720), new Int32(200)]));
        list.setValue("itemSpacing", new RoArray([new Int32(0), new Int32(40)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(300), new Int32(190)])]));
        list.setValue("vertFocusAnimationStyle", new BrsString("floatingFocus"));
        const clips = [];
        list.renderNode({}, [100, 100], 0, 1, recordingDraw2D(clips));
        const window = clips.find((c) => Math.round(c.y + c.height) === 580);
        expect(window).toBeDefined();
        expect(window.y).toBeLessThan(100);
    });

    test("a fixedFocus list on its last row keeps the empty slots below it in the window (hero-grid regression)", () => {
        // hero-grid-channel's last "The Grid" row: numRows=9, fixedFocus pins the focused last row at the top and
        // leaves 8 slots with no row. Its 44px label band + 197px posters overflow the 220px row; cutting the
        // window at that one row's height cut the posters and the focus ring at their bottom.
        const list = SGNodeFactory.createNode("RowList");
        const content = buildContent([
            ["A", "B"],
            ["C", "D"],
            ["E", "F"],
        ]);
        content.getNodeChildren().forEach((row, r) => row.setValue("title", new BrsString(`row${r}`)));
        list.setValue("content", content);
        list.setValue("numRows", new Int32(9));
        list.setValue("itemSize", new RoArray([new Int32(1920), new Int32(220)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(375), new Int32(197)])]));
        list.setValue("rowLabelOffset", new RoArray([new RoArray([new Int32(165), new Int32(8)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));
        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(0)]));
        const clips = [];
        list.renderNode({}, [0, 155], 0, 1, recordingDraw2D(clips));
        const windowClip = clips.find((c) => c.width >= 200000);
        expect(windowClip).toBeDefined();
        // The whole 9-slot viewport: 155 + 9 x 220.
        expect(Math.round(windowClip.y + windowClip.height)).toBe(155 + 9 * 220);
    });
});

describe("RowList title edge cases, wrap window and empty rows", () => {
    const { Group } = scenegraph;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        SGNodeFactory.addNodeTypes([
            // A title component that draws nothing (its rect stays unmeasured).
            ["testemptytitle", (name) => new Group([], name)],
            // A 20px title shorter than the label font, aligning the counter to its center.
            [
                "testshorttitle",
                (name) => {
                    const title = new Group([], name);
                    const box = SGNodeFactory.createNode("Rectangle");
                    box.setValue("width", new Float(100));
                    box.setValue("height", new Float(20));
                    title.appendChildToParent(box);
                    title.addNodeField("rowCounterVertAlign", "string", false);
                    title.setValue("rowCounterVertAlign", new BrsString("center"));
                    return title;
                },
            ],
            // An item component that declares none of the item interface fields.
            ["testplainitem", (name) => new Group([], name)],
        ]);
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    function makeList(rows) {
        const list = SGNodeFactory.createNode("RowList");
        const content = buildContent(rows);
        content.getNodeChildren().forEach((row, r) => row.setValue("title", new BrsString(`row${r}`)));
        list.setValue("content", content);
        list.setValue("itemSize", new RoArray([new Int32(1720), new Int32(230)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(300), new Int32(170)])]));
        list.setValue("rowLabelOffset", new RoArray([new RoArray([new Int32(0), new Int32(8)])]));
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));
        return list;
    }

    test("a title component that draws nothing gives a zero-height label (no infinite band)", () => {
        const list = makeList([["A"], ["B"]]);
        list.setValue("numRows", new Int32(2));
        list.setValue("rowTitleComponentName", new BrsString("TestEmptyTitle"));
        const tops = itemTops(list);
        list.renderNode({}, [0, 0], 0, 1, recordingDraw2D([]));
        expect(tops.A).toBe(8);
        expect(tops.B).toBe(230 + 8);
    });

    test("a title component shorter than the label font never lifts the counter above the band", () => {
        const list = makeList([["A", "B"]]);
        list.setValue("rowTitleComponentName", new BrsString("TestShortTitle"));
        list.renderNode({}, [0, 0], 0, 1, recordingDraw2D([]));
        expect(list.rowTitleComps[0]).toBeTruthy();
        expect(list.counterAlignOffset(0)).toBe(0);
    });

    test("re-assigning the same rowTitleComponentName keeps the row title components", () => {
        const list = makeList([["A"], ["B"]]);
        list.setValue("numRows", new Int32(2));
        list.setValue("rowTitleComponentName", new BrsString("TestEmptyTitle"));
        list.renderNode({}, [0, 0], 0, 1);
        const first = list.rowTitleComps[0];
        list.setValue("rowTitleComponentName", new BrsString("TestEmptyTitle"));
        list.renderNode({}, [0, 0], 0, 1);
        expect(list.rowTitleComps[0]).toBe(first);
        list.setValue("rowTitleComponentName", new BrsString("TestShortTitle"));
        list.renderNode({}, [0, 0], 0, 1);
        expect(list.rowTitleComps[0]).not.toBe(first);
    });

    test("the window clip of a wrapping list includes the wrap divider on screen", () => {
        // fixedFocusWrap, 4 rows, numRows 3, focus on row 2: the window shows rows 2, 3, the divider and row 0.
        const list = makeList([["A"], ["B"], ["C"], ["D"]]);
        list.setValue("numRows", new Int32(3));
        list.setValue("vertFocusAnimationStyle", new BrsString("fixedFocusWrap"));
        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(0)]));
        const clips = [];
        list.renderNode({}, [0, 0], 0, 1, recordingDraw2D(clips));
        const window = clips.find((c) => c.width >= 200000);
        const divider = list.getValueJS("wrapDividerHeight");
        expect(divider).toBeGreaterThan(0);
        expect(Math.round(window.y + window.height)).toBe(3 * 230 + divider);
    });

    test("index and rowIndex are only set on an item component that declares them", () => {
        const list = makeList([["A", "B"]]);
        list.setValue("itemComponentName", new BrsString("TestPlainItem"));
        list.renderNode({}, [0, 0], 0, 1);
        const comp = list.rowItemComps[0][0];
        expect(comp.nodeSubtype).toBe("TestPlainItem");
        expect(comp.hasNodeField("index")).toBe(false);
        expect(comp.hasNodeField("rowIndex")).toBe(false);
    });

    describe("empty rows (rowlist-empty-row-probe)", () => {
        // Content rows: 0 empty, 1 with 3 items, 2 empty, 3 with 2 items.
        function emptyRowList() {
            const list = makeList([[], ["R1C0", "R1C1", "R1C2"], [], ["R3C0", "R3C1"]]);
            list.setValue("numRows", new Int32(4));
            return list;
        }

        test("keep their slot, and items report their content row as rowIndex", () => {
            const list = emptyRowList();
            const tops = itemTops(list);
            list.renderNode({}, [0, 0], 0, 1);
            expect(tops.R1C0).toBe(230 + Math.round(list.titleHeight) + 8);
            expect(tops.R3C0).toBe(3 * 230 + Math.round(list.titleHeight) + 8);
            expect(list.rowItemComps[1][2].getValueJS("rowIndex")).toBe(1);
            expect(list.rowItemComps[3][1].getValueJS("rowIndex")).toBe(3);
            expect(list.rowItemComps[3][1].getValueJS("index")).toBe(1);
        });

        test("take the focus with column -1, and jumpToRowItem uses content row indexes", () => {
            const list = emptyRowList();
            list.setNodeFocus(true);
            expect(list.getValueJS("rowItemFocused")).toEqual([0, -1]);
            list.setValue("jumpToRowItem", new RoArray([new Int32(3), new Int32(1)]));
            expect(list.getValueJS("rowItemFocused")).toEqual([3, 1]);
            list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(0)]));
            expect(list.getValueJS("rowItemFocused")).toEqual([2, -1]);
        });

        test("a focused empty row draws the ring in its first slot and does not select on OK", () => {
            const list = emptyRowList();
            list.setNodeFocus(true);
            const rings = [];
            const renderFocus = list.renderFocus.bind(list);
            list.renderFocus = (rect, ...rest) => {
                rings.push({ y: Math.round(rect.y), width: rect.width });
                return renderFocus(rect, ...rest);
            };
            list.renderNode({}, [0, 0], 0, 1, recordingDraw2D([]));
            expect(rings).toEqual([{ y: Math.round(list.titleHeight) + 8, width: 300 }]);
            expect(list.handleKey("OK", true)).toBe(false);
            list.setValue("jumpToRowItem", new RoArray([new Int32(1), new Int32(2)]));
            expect(list.handleKey("OK", true)).toBe(true);
            expect(list.getValueJS("rowItemSelected")).toEqual([1, 2]);
        });
    });
});

describe("RowList rowLabelOffset vertical positioning", () => {
    const { Group } = scenegraph;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        SGNodeFactory.addNodeTypes([
            [
                "testoffsettitle",
                (name) => {
                    const title = new Group([], name);
                    const box = SGNodeFactory.createNode("Rectangle");
                    box.setValue("width", new Float(400));
                    box.setValue("height", new Float(80));
                    title.appendChildToParent(box);
                    title.addNodeField("content", "node", false);
                    return title;
                },
            ],
        ]);
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    function offsetList(rowCount, rowLabelOffset) {
        const list = SGNodeFactory.createNode("RowList");
        const rows = [];
        for (let r = 0; r < rowCount; r++) {
            rows.push([`R${r}C0`, `R${r}C1`]);
        }
        const content = buildContent(rows);
        content.getNodeChildren().forEach((row, r) => row.setValue("title", new BrsString(`row${r}`)));
        list.setValue("content", content);
        list.setValue("numRows", new Int32(rowCount));
        list.setValue("itemSize", new RoArray([new Int32(1720), new Int32(230)]));
        list.setValue("rowItemSize", new RoArray([new RoArray([new Int32(300), new Int32(170)])]));
        list.setValue(
            "rowLabelOffset",
            new RoArray(rowLabelOffset.map(([x, y]) => new RoArray([new Int32(x), new Int32(y)])))
        );
        list.setValue("showRowLabel", new RoArray([core.BrsBoolean.True]));
        list.setValue("showRowCounter", new RoArray([core.BrsBoolean.False]));
        list.setValue("vertFocusAnimationStyle", new BrsString("floatingFocus"));
        return list;
    }

    function recordLabels(list) {
        const labels = [];
        const draw2D = new Proxy(
            {},
            {
                get: (_t, prop) =>
                    prop === "doDrawRotatedText"
                        ? (text, x, y) => labels.push({ text, x: Math.round(x), y: Math.round(y) })
                        : () => undefined,
            }
        );
        list.renderNode({}, [0, 0], 0, 1, draw2D);
        return labels;
    }

    function recordTitles(list) {
        const draws = [];
        const original = list.rowTitleComp.bind(list);
        list.rowTitleComp = (row, rowIndex, interpreter) => {
            const title = original(row, rowIndex, interpreter);
            if (title && !title.trackedOffsetRender) {
                title.trackedOffsetRender = true;
                const render = title.renderNode.bind(title);
                title.renderNode = (i2, origin, angle, opacity, draw2D) => {
                    draws.push({
                        rowIndex,
                        x: Math.round(origin[0]),
                        y: Math.round(origin[1]),
                    });
                    return render(i2, origin, angle, opacity, draw2D);
                };
            }
            return title;
        };
        const tops = itemTops(list);
        list.renderNode({}, [0, 0], 0, 1, noopDraw2D);
        return { draws, tops };
    }

    test("plain row label shifts up for negative Y and stays at the band top for zero or positive Y", () => {
        const baselineList = offsetList(2, [[0, 0]]);
        const baseline = recordLabels(baselineList);
        const y0 = baseline.find((l) => l.text === "row0").y;
        const y1 = baseline.find((l) => l.text === "row1").y;
        const x0 = baseline.find((l) => l.text === "row0").x;

        const negativeList = offsetList(2, [[10, -16]]);
        const negativeTops = itemTops(negativeList);
        const negative = recordLabels(negativeList);
        expect(negative.find((l) => l.text === "row0")).toEqual({ text: "row0", x: x0 + 10, y: y0 - 16 });
        expect(negative.find((l) => l.text === "row1")).toEqual({ text: "row1", x: x0 + 10, y: y1 - 16 });
        expect(negativeTops.R0C0).toBe(Math.round(negativeList.titleHeight) - 16);
        expect(negativeTops.R1C0).toBe(230 + Math.round(negativeList.titleHeight) - 16);

        const positiveList = offsetList(2, [[10, 8]]);
        const positiveTops = itemTops(positiveList);
        const positive = recordLabels(positiveList);
        expect(positive.find((l) => l.text === "row0")).toEqual({ text: "row0", x: x0 + 10, y: y0 });
        expect(positive.find((l) => l.text === "row1")).toEqual({ text: "row1", x: x0 + 10, y: y1 });
        expect(positiveTops.R0C0).toBe(Math.round(positiveList.titleHeight) + 8);
    });

    test("custom rowTitleComponentName shifts up for negative Y and stays at the band top for zero or positive Y", () => {
        const negativeList = offsetList(2, [[15, -24]]);
        negativeList.setValue("rowTitleComponentName", new BrsString("TestOffsetTitle"));
        const negative = recordTitles(negativeList);
        expect(negative.draws).toEqual([
            { rowIndex: 0, x: 15, y: -24 },
            { rowIndex: 1, x: 15, y: 230 - 24 },
        ]);
        expect(negative.tops.R0C0).toBe(56);
        expect(negative.tops.R1C0).toBe(230 + 56);

        const zeroList = offsetList(2, [[15, 0]]);
        zeroList.setValue("rowTitleComponentName", new BrsString("TestOffsetTitle"));
        const zero = recordTitles(zeroList);
        expect(zero.draws).toEqual([
            { rowIndex: 0, x: 15, y: 0 },
            { rowIndex: 1, x: 15, y: 230 },
        ]);
        expect(zero.tops.R0C0).toBe(80);

        const positiveList = offsetList(2, [[15, 8]]);
        positiveList.setValue("rowTitleComponentName", new BrsString("TestOffsetTitle"));
        const positive = recordTitles(positiveList);
        expect(positive.draws).toEqual([
            { rowIndex: 0, x: 15, y: 0 },
            { rowIndex: 1, x: 15, y: 230 },
        ]);
        expect(positive.tops.R0C0).toBe(88);
    });

    test("mixed per-row rowLabelOffset applies negative Y only to rows with negative Y", () => {
        const offsets = [
            [12, -20],
            [4, 8],
            [0, 0],
        ];
        const baseline = recordLabels(offsetList(3, [[0, 0]]));
        const yByRow = [0, 1, 2].map((r) => baseline.find((l) => l.text === `row${r}`).y);

        const plainList = offsetList(3, offsets);
        const plainTops = itemTops(plainList);
        const plainLabels = recordLabels(plainList);
        expect(plainLabels.find((l) => l.text === "row0")).toEqual({ text: "row0", x: 12, y: yByRow[0] - 20 });
        expect(plainLabels.find((l) => l.text === "row1")).toEqual({ text: "row1", x: 4, y: yByRow[1] });
        expect(plainLabels.find((l) => l.text === "row2")).toEqual({ text: "row2", x: 0, y: yByRow[2] });
        expect(plainTops.R0C0).toBe(Math.round(plainList.titleHeight) - 20);
        expect(plainTops.R1C0).toBe(230 + Math.round(plainList.titleHeight) + 8);
        expect(plainTops.R2C0).toBe(460 + Math.round(plainList.titleHeight));

        const titleList = offsetList(3, offsets);
        titleList.setValue("rowTitleComponentName", new BrsString("TestOffsetTitle"));
        const titles = recordTitles(titleList);
        expect(titles.draws).toEqual([
            { rowIndex: 0, x: 12, y: -20 },
            { rowIndex: 1, x: 4, y: 230 },
            { rowIndex: 2, x: 0, y: 460 },
        ]);
        expect(titles.tops.R0C0).toBe(60);
        expect(titles.tops.R1C0).toBe(230 + 88);
        expect(titles.tops.R2C0).toBe(460 + 80);
    });
});
