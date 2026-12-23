const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot } = scenegraph;
const { BrsDevice, BrsString, BrsBoolean, Float, Interpreter, RoArray } = core;

/** Builds root → rows → items so a ZoomRowList has the given row/column shape. */
function buildContent(rows) {
    const root = SGNodeFactory.createNode("ContentNode");
    for (const row of rows) {
        const rowNode = SGNodeFactory.createNode("ContentNode");
        for (const title of row) {
            const item = SGNodeFactory.createNode("ContentNode");
            item.setValue("title", new BrsString(title));
            rowNode.appendChildToParent(item);
        }
        root.appendChildToParent(rowNode);
    }
    return root;
}

/**
 * ZoomRowList zoom sizing: the focused row uses `rowZoomHeight` and must render LARGER than the
 * unfocused rows (which use `rowHeight`). When an app does not set these fields (as in the
 * living_room_devices sample), the node falls back to resolution-specific defaults. A regression
 * had the HD defaults swapped (base 214 / zoom 136), which made the focused row shrink instead of
 * grow. These defaults are the item heights; a row adds its title band to them.
 */
describe("ZoomRowList zoom defaults", () => {
    beforeAll(() => {
        // ZoomRowList resolves fonts/focus bitmap from the common: volume; mount it once.
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    test("HD zoom-height default is larger than the base row-height default", () => {
        // A bare node defaults to HD resolution (Group falls back to "HD").
        const node = SGNodeFactory.createNode("ZoomRowList");
        expect(node.defaultItemZoomHeight).toBeGreaterThan(node.defaultItemHeight);
    });

    const floats = (...values) => new RoArray(values.map((value) => new Float(value)));
    const flags = (...values) => new RoArray(values.map((value) => BrsBoolean.from(value)));

    /** Row height and item offset of the focused row, then of an unfocused one. */
    function layout(fields = {}) {
        const list = SGNodeFactory.createNode("ZoomRowList");
        for (const [name, value] of Object.entries(fields)) {
            list.setValue(name, value);
        }
        list.setValue("content", buildContent([["A", "B"], ["C"], ["D"]]));
        const line = list.fontLineHeight(list.getValue("rowTitleFont"));
        const pick = ({ rowHeight, itemYOffset }) => [rowHeight, itemYOffset];
        return { line, zoomed: pick(list.getRowMetrics(0)), base: pick(list.getRowMetrics(1)), list };
    }

    // Device values: zoomrowlist-defaults-probe, trace-hd.
    test("a row without a height keeps a band above its items for the title and counter", () => {
        const { line, zoomed, base } = layout();
        expect(line).toBeGreaterThan(0);
        expect(zoomed).toEqual([214 + line + 14, line + 14]);
        expect(base).toEqual([136 + line + 6, line + 6]);

        const titleOnly = layout({ showRowCounter: flags(false) });
        expect(titleOnly.zoomed).toEqual(zoomed);
        const neither = layout({ showRowCounter: flags(false), showRowTitle: flags(false) });
        expect(neither.zoomed).toEqual([214, 0]);
        expect(neither.base).toEqual([136, 0]);
    });

    test("the band follows the tallest font shown and the item heights", () => {
        const small = layout().line;
        const big = new BrsString("font:LargeBoldSystemFont");
        const title = layout({ rowTitleFont: big });
        expect(title.line).toBeGreaterThan(small);
        expect(title.base).toEqual([136 + title.line + 6, title.line + 6]);
        expect(layout({ rowTitleFont: big, showRowTitle: flags(false) }).base).toEqual([136 + small + 6, small + 6]);
        expect(layout({ rowItemHeight: floats(100) }).base).toEqual([100 + small + 6, small + 6]);
    });

    test("explicit row heights are used as they are, even when the items are taller", () => {
        const { zoomed, base } = layout({ rowHeight: floats(100), rowZoomHeight: floats(500) });
        expect(zoomed).toEqual([500, 286]);
        expect(base).toEqual([100, -36]);
    });

    test("the space between items grows with their height", () => {
        const spacing = (fields) => {
            const { list } = layout(fields);
            return [list.getRowMetrics(0).spacingX, list.getRowMetrics(1).spacingX];
        };
        const heights = { rowItemHeight: floats(50), rowItemZoomHeight: floats(100) };
        expect(spacing(heights)).toEqual([28, 14]);
        expect(spacing({ ...heights, spacingAfterRowItem: floats(20) })).toEqual([40, 20]);
        expect(spacing({ ...heights, spacingAfterRowItem: floats(0) })).toEqual([0, 0]);
        expect(spacing({ ...heights, spacingAfterRowItem: floats(-10) })).toEqual([-20, -10]);
    });

    /** Paints the list at y=200 and returns each clip, text, item and focus ring in drawing order. */
    function paintEvents(fields) {
        const { list } = layout({ itemComponentName: new BrsString("Group"), ...fields });
        // A built-in item type is not an XML component; render it anyway.
        list.validateRenderPrerequisites = () => true;
        const events = [];
        const depth = () =>
            events.filter(([kind]) => kind === "push").length - events.filter(([kind]) => kind === "pop").length;
        const draw2D = new Proxy(
            {},
            {
                get: (_t, name) => {
                    if (name === "pushClip") {
                        return (rect) => events.push(["push", { ...rect }]);
                    }
                    return name === "popClip" ? () => events.push(["pop"]) : () => undefined;
                },
            }
        );
        vi.spyOn(list, "renderFocus").mockImplementation((rect) => events.push(["ring", { ...rect }, depth()]));
        list.setNodeFocus(true);
        list.renderNode(interpreter, [100, 200], 0, 1, draw2D);
        const rendered = list.getValueJS("rowItemsRendered");
        sgRoot.setFocused();
        return { events, rendered, list };
    }
    const interpreter = new Interpreter();
    const tall = { rowHeight: floats(100), rowZoomHeight: floats(150) };

    test("a settled list is cut at its top and left edge, but not its focus ring (device screenshot)", () => {
        for (const onTop of [false, true]) {
            const { events } = paintEvents({ ...tall, drawFocusFeedbackOnTop: BrsBoolean.from(onTop) });
            const clips = events.filter(([kind]) => kind === "push").map(([, rect]) => rect);
            expect(clips.length).toBeGreaterThan(0);
            expect(clips.every(({ y }) => y === 200)).toBe(true);
            expect(clips.some(({ x }) => x === 100)).toBe(true);
            // Items of 214 px in a row of 150 px start 64 px above the list.
            const rings = events.filter(([kind]) => kind === "ring");
            expect(rings).toEqual([["ring", expect.objectContaining({ x: 100, y: 136 }), 0]]);
            expect(events.filter(([kind]) => kind === "pop")).toHaveLength(clips.length);
        }
    });

    test("items spaced closer than their width are all drawn", () => {
        // Row 0 has two items; a pitch of 0 or less used to give no items or a NaN row width.
        for (const spacing of [-136, -300]) {
            const { rendered, list } = paintEvents({
                rowItemAspectRatio: floats(1),
                rowItemZoomHeight: floats(136),
                spacingAfterRowItem: floats(spacing),
            });
            expect(rendered.slice(0, 3)).toEqual([0, 0, 1]);
            expect(list.rowWidth).toBeGreaterThan(0);
        }
    });
});

/**
 * Key propagation: on a real device up/down only consume the key when focus actually moves to
 * another row. A single-row grid (the SGDEX GridView shape — one row per content type) has nowhere
 * to move vertically, so up/down must stay unhandled and bubble up the node tree to a sibling above
 * (e.g. a ButtonBar). The default wrap=true used to wrap the single row onto itself and report the
 * key as handled, swallowing it.
 */
describe("ZoomRowList up/down propagation", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    test("a single-row grid does NOT consume up/down (lets the key bubble), even with wrap=true", () => {
        const list = SGNodeFactory.createNode("ZoomRowList");
        list.setValue("itemComponentName", new BrsString("X"));
        list.setValue("content", buildContent([["A", "B", "C"]])); // one row
        list.setNodeFocus(true);
        expect(list.getValueJS("wrap")).toBe(true); // default
        expect(list.handleKey("up", true)).toBe(false);
        expect(list.handleKey("down", true)).toBe(false);
        expect(list.focusIndex).toBe(0);
    });

    test("a multi-row grid still wraps (wrap=true) and moves (wrap=false) on up/down", () => {
        const wrapped = SGNodeFactory.createNode("ZoomRowList");
        wrapped.setValue("itemComponentName", new BrsString("X"));
        wrapped.setValue("content", buildContent([["A"], ["B"], ["C"]]));
        wrapped.setNodeFocus(true);
        // wrap=true: up from row 0 wraps to the last row and is handled.
        expect(wrapped.handleKey("up", true)).toBe(true);
        expect(wrapped.focusIndex).toBe(2);
        sgRoot.setFocused();

        const clamped = SGNodeFactory.createNode("ZoomRowList");
        clamped.setValue("itemComponentName", new BrsString("X"));
        clamped.setValue("wrap", BrsBoolean.False);
        clamped.setValue("content", buildContent([["A"], ["B"], ["C"]]));
        clamped.setNodeFocus(true);
        // wrap=false: up from row 0 has nowhere to go → bubbles; down moves to row 1.
        expect(clamped.handleKey("up", true)).toBe(false);
        expect(clamped.focusIndex).toBe(0);
        expect(clamped.handleKey("down", true)).toBe(true);
        expect(clamped.focusIndex).toBe(1);
    });

    // Vertical wrap must be read live from the `wrap` field, not a cached mirror. Some field
    // population paths (config append, factory setup) set the field without going through the
    // overridden setValue, so a mirror seeded from the constructor default would stay stale and the
    // grid would keep wrapping despite wrap=false. Regression for that silent-populate path.
    test("wrap=false set via a silent path (bypassing setValue) still disables wrapping", () => {
        const list = SGNodeFactory.createNode("ZoomRowList");
        list.setValue("itemComponentName", new BrsString("X"));
        list.setValueSilent("wrap", BrsBoolean.False);
        list.setValue("content", buildContent([["A"], ["B"], ["C"]]));
        list.setNodeFocus(true);
        // up from row 0 has nowhere to go → unhandled (bubbles), focus stays.
        expect(list.handleKey("up", true)).toBe(false);
        expect(list.focusIndex).toBe(0);
    });
});

describe("ZoomRowList empty rows (zoomrowlist-empty-row-probe)", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    test("are kept as rows: they take the focus with column 0 and jumps use content row indexes", () => {
        const { Int32, RoArray } = core;
        const list = SGNodeFactory.createNode("ZoomRowList");
        // Content rows: 0 empty, 1 with 3 items, 2 empty, 3 with 2 items.
        list.setValue("content", buildContent([[], ["A", "B", "C"], [], ["D", "E"]]));
        list.setNodeFocus(true);
        expect(list.getValueJS("rowItemFocused")).toEqual([0, 0]);
        // No item to select on an empty row.
        expect(list.handleKey("OK", true)).toBe(false);

        list.setValue("jumpToRowItem", new RoArray([new Int32(3), new Int32(1)]));
        expect(list.getValueJS("rowItemFocused")).toEqual([3, 1]);
        expect(list.handleKey("OK", true)).toBe(true);
        expect(list.getValueJS("rowItemSelected")).toEqual([3, 1]);

        list.setValue("jumpToRowItem", new RoArray([new Int32(2), new Int32(0)]));
        expect(list.getValueJS("rowItemFocused")).toEqual([2, 0]);
    });
});
