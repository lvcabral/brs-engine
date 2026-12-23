import {
    AAMember,
    Interpreter,
    BrsBoolean,
    BrsDevice,
    BrsInvalid,
    BrsString,
    BrsType,
    Float,
    Int32,
    isNumberComp,
    RoArray,
    IfDraw2D,
    Rect,
    RoFont,
    isBrsString,
} from "brs-engine";
import { sgRoot } from "../SGRoot";
import { ContentNode } from "./ContentNode";
import { createNode, customNodeExists } from "../factory/NodeFactory";
import { brsValueOf, jsValueOf } from "../factory/Serializer";
import { Font } from "./Font";
import { Field } from "./Field";
import { Group } from "./Group";
import { ChangeOperation } from "./Node";
import { ArrayGrid, FocusMotion, FocusStyle, GridHoldDelayMs, GridStepMs, MotionAxis } from "./ArrayGrid";
import { FieldKind, FieldModel, isFont } from "../SGTypes";
import { parseRowSubpart, positiveMod, resolveRowItemSubpart } from "../SGUtil";
import { SGNodeType } from ".";

interface RowMetrics {
    rowHeight: number;
    itemHeight: number;
    itemWidth: number;
    spacingX: number;
    spacingY: number;
    itemYOffset: number;
    /** How zoomed the row is (`rowZoomWeight`). */
    zoom: number;
}

const ValidFocusStyles = new Set(Object.values(FocusStyle).map((style) => style.toLowerCase()));

/** DEVICE-MEASURED: `animateToRow` moves ~265 ms per row (key steps take ~330 ms). */
const ZoomAnimateRowMs = 265;
export class ZoomRowList extends ArrayGrid {
    readonly defaultFields: FieldModel[] = [
        { name: "itemComponentName", type: "string", value: "" },
        { name: "numRows", type: "integer", value: "12" },
        { name: "numColumns", type: "integer", value: "1" },
        { name: "rowWidth", type: "float", value: "0.0" },
        { name: "rowHeight", type: "floatarray", value: "[]" },
        { name: "rowZoomHeight", type: "floatarray", value: "[]" },
        { name: "spacingAfterRow", type: "float", value: "0.0" },
        { name: "rowItemYOffset", type: "floatarray", value: "[]" },
        { name: "rowItemZoomYOffset", type: "floatarray", value: "[]" },
        { name: "rowItemHeight", type: "floatarray", value: "[]" },
        { name: "rowItemZoomHeight", type: "floatarray", value: "[]" },
        { name: "rowItemAspectRatio", type: "floatarray", value: "[]" },
        { name: "spacingAfterRowItem", type: "floatarray", value: "[]" },
        { name: "useDefaultAspectRatio", type: "boolarray", value: "[]" },
        { name: "showRowTitle", type: "boolarray", value: "[]" },
        { name: "rowTitleOffset", type: "vector2darray", value: "[]" },
        { name: "rowTitleFont", type: "font", value: "font:SmallestSystemFont" },
        { name: "rowTitleColor", type: "colorarray", value: "[]" },
        { name: "showRowCounter", type: "boolarray", value: "[]" },
        { name: "rowCounterOffset", type: "vector2darray", value: "[]" },
        { name: "rowCounterFont", type: "font", value: "font:SmallestSystemFont" },
        { name: "rowCounterColor", type: "colorarray", value: "[]" },
        { name: "showRowCounterForShortRows", type: "bool", value: "true" },
        { name: "rowDecorationComponentName", type: "stringarray", value: "[]" },
        { name: "rowFocusAnimationStyle", type: "string", value: FocusStyle.FixedFocusWrap },
        { name: "wrap", type: "boolean", value: "true" },
        { name: "drawFocusFeedbackOnTop", type: "boolean", value: "true" },
        { name: "rowSelected", type: "integer", value: "-1", alwaysNotify: true },
        { name: "rowFocused", type: "integer", value: "-1", alwaysNotify: true },
        { name: "rowUnfocused", type: "integer", value: "-1", alwaysNotify: true },
        { name: "rowItemSelected", type: "intarray", value: "[]", alwaysNotify: true },
        { name: "rowItemFocused", type: "intarray", value: "[]", alwaysNotify: true },
        { name: "rowsRendered", type: "intarray", value: "[]", alwaysNotify: true },
        { name: "rowItemsRendered", type: "intarray", value: "[]", alwaysNotify: true },
        { name: "currFocusRow", type: "float", value: "-1.0", alwaysNotify: true },
        { name: "jumpToRow", type: "integer", value: "-1", alwaysNotify: true },
        { name: "jumpToRowItem", type: "intarray", value: "[]", alwaysNotify: true },
        { name: "animateToRow", type: "integer", value: "-1", alwaysNotify: true },
        { name: "remainZoomedAboveFocus", type: "string", value: "focusIsAtTop" },
        { name: "fadeOutAboveFocus", type: "string", value: "focusIsAtTop" },
    ];

    protected readonly focusUri = "common:/images/focus_grid.9.png";
    // Margins only applies to the focus indicator
    protected readonly marginX: number;
    protected readonly marginY: number;
    protected readonly gap: number;
    protected readonly rowItemComps: Group[][] = [[]];
    /** One `rowDecorationComponentName` instance per row, created when the row is first drawn. */
    private readonly rowDecorations: (Group | undefined)[] = [];
    /** The focus and zoom weights each row was last published for (see `publishRowZoom`). */
    private readonly publishedWeights: { focus: number; zoom: number }[] = [];
    /** Decoration components that can't be drawn, so they are neither created nor reported again. */
    private readonly failedDecorations = new Set<string>();
    /** The row whose items report `rowHasFocus`: it changes only when a motion settles (DEVICE-MEASURED). */
    private flaggedRow = 0;
    /** Each row drawn in the last frame, from the list's origin. */
    private readonly renderedRowRects = new Map<number, Rect>();
    /** The in-transit indicator for this paint, recorded while the focused row is drawn. */
    private motionIndicator?: Rect;
    private indicatorRowTop = 0;
    /** Where this paint cuts the rows at the top, or undefined when nothing is cut (see `renderContent`). */
    private topCut?: number;
    /** The focused item's slot in this paint, when the settled indicator goes over the rows. */
    private settledIndicator?: Rect;
    /** This paint draws the in-transit indicator under the focused row's items, at the list top `y`. */
    private indicatorUnder?: { listTop: number; opacity: number; draw2D?: IfDraw2D };
    protected readonly rowFocus: number[] = [];
    /** The `content` node the rows were last read from. */
    private viewedContent?: ContentNode;
    private readonly defaultAspectRatio = 16 / 9;
    private readonly defaultItemHeight: number;
    private readonly defaultItemZoomHeight: number;
    private readonly defaultItemSpacing: number;
    /** Space around the title band of a row, unzoomed and zoomed (see `titleBand`). */
    private readonly titleBandGaps: [number, number];
    private readonly defaultRowSpacing: number;
    private itemComponentErrorLogged = false;
    private nodeWidth: number;
    private rowWidth: number;
    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.ZoomRowList) {
        super([], name);
        this.setExtendsType(SGNodeType.ZoomRowList, SGNodeType.ArrayGrid);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);

        this.setValueSilent("focusBitmapUri", new BrsString(this.focusUri));
        this.setValueSilent("wrapDividerBitmapUri", new BrsString(this.dividerUri));

        if (this.resolution === "FHD") {
            this.marginX = 18;
            this.marginY = 18;
            this.defaultItemHeight = 204;
            this.defaultItemZoomHeight = 321;
            this.defaultRowSpacing = 42;
            this.defaultItemSpacing = 21;
            this.titleBandGaps = [9, 21];
            this.setValueSilent("wrapDividerHeight", new Float(54));
        } else {
            this.marginX = 12;
            this.marginY = 12;
            this.defaultItemHeight = 136;
            this.defaultItemZoomHeight = 214;
            this.defaultRowSpacing = 28;
            this.defaultItemSpacing = 14;
            this.titleBandGaps = [6, 14];
            this.setValueSilent("wrapDividerHeight", new Float(36));
        }
        this.gap = this.marginX / 2;
        this.hasNinePatch = true;
        this.focusField = "zoomRowListHasFocus";
        // Vertical (row-to-row) wrapping is controlled by the boolean `wrap` field, NOT by
        // `rowFocusAnimationStyle` (which governs horizontal item focus within a row).
        this.wrap = this.isWrapEnabled();
        this.focusIndex = 0;
        this.rowFocus[0] = 0;
        this.nodeWidth = this.sceneRect.width;
        this.rowWidth = 0;
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        if (fieldName === "rowdecorationcomponentname") {
            this.discardRowDecorations();
            this.failedDecorations.clear();
        }
        if (fieldName === "content") {
            this.discardRowDecorations();
            super.setValue(index, value, alwaysNotify, kind);
            if (!(value instanceof ContentNode)) {
                this.refreshContent();
                this.resetFocusForNewContent();
            }
            return;
        } else if (["jumptorow", "animatetorow"].includes(fieldName) && isNumberComp(value)) {
            const next = jsValueOf(value) as number;
            if (Number.isFinite(next) && next >= 0) {
                const animate = fieldName === "animatetorow";
                if (!animate) {
                    this.settleMotion();
                }
                this.animateRequested = animate;
                try {
                    this.setFocusedRow(Math.floor(next));
                } finally {
                    this.animateRequested = false;
                }
            }
        } else if (fieldName === "jumptorowitem" && value instanceof RoArray) {
            const coords = jsValueOf(value) as any[];
            if (typeof coords[0] === "number" && typeof coords[1] === "number") {
                this.settleMotion();
                this.setFocusedItem(coords[0], coords[1]);
            }
        } else if (fieldName === "rowfocusanimationstyle" && isBrsString(value)) {
            // Horizontal item focus style; validate but do NOT let it drive vertical wrap.
            const style = value.toString().toLowerCase();
            if (!ValidFocusStyles.has(style)) {
                return;
            }
        } else if (fieldName === "wrap" && value instanceof BrsBoolean) {
            this.wrap = value.toBoolean();
        } else if (fieldName === "rowwidth" && isNumberComp(value)) {
            this.rowWidth = jsValueOf(value) as number;
        }
        super.setValue(index, value, alwaysNotify, kind);
    }

    protected setFocusedRow(rowIndex: number) {
        if (rowIndex < 0 || rowIndex >= this.content.length) {
            return;
        }
        this.setFocusedItem(rowIndex, this.rowFocus[rowIndex] ?? 0);
    }

    protected setFocusedItem(rowIndex: number, colIndex: number = -1) {
        if (this.content.length === 0) {
            return;
        }
        if (rowIndex < 0 || rowIndex >= this.content.length) {
            return;
        }
        const rowContent = this.getRowContent(rowIndex);
        const numCols = rowContent.length;
        if (colIndex === -1) {
            colIndex = this.rowFocus[rowIndex] ?? 0;
        }
        if (numCols > 0) {
            colIndex = Math.max(0, Math.min(colIndex, numCols - 1));
        } else {
            colIndex = 0;
        }
        if (this.inFocusChain() && rowIndex !== this.focusIndex && this.zoomMotionWanted()) {
            this.animateZoomRow(rowIndex, colIndex);
            return;
        }
        // DEVICE-MEASURED order (rowlist-focus-motion-probe): scrollingStatus true, rowUnfocused,
        // currFocusRow, scrollingStatus false, rowFocused, rowItemFocused — the falling edge goes AHEAD
        // of rowFocused on a ZoomRowList (unlike RowList, where itemFocused precedes it).
        this.openScrollPulse();
        const previousRow = this.focusIndex;
        if (previousRow !== rowIndex) {
            super.setValue("rowUnfocused", new Int32(previousRow));
        }
        this.placeFocus(rowIndex, colIndex);
        super.setValue("currFocusRow", new Float(rowIndex));
        this.closeScrollPulse();
        super.setValue("rowFocused", new Int32(rowIndex));
        this.publishRowItemFocused();
    }

    /** `itemFocused` is never written on a ZoomRowList: a focus gain keeps the row the focus is on. */
    protected focusGainIndex(): number {
        return this.focusIndex;
    }

    /** A gain publishes `rowItemFocused` (DEVICE-MEASURED, zoomrowlist-row-layout-probe). */
    protected applyFocusGain(rowIndex: number) {
        if (rowIndex >= this.content.length) {
            return;
        }
        const lastCol = Math.max(0, this.rowItemCount(rowIndex) - 1);
        this.placeFocus(rowIndex, Math.min(this.rowFocus[rowIndex] ?? 0, lastCol));
        if (this.getValueJS("rowFocused") !== rowIndex) {
            // Rows added in place since the content was assigned.
            super.setValue("currFocusRow", new Float(rowIndex));
            super.setValue("rowFocused", new Int32(rowIndex));
        }
        this.publishRowItemFocused();
    }

    /**
     * New content keeps the focused row and column, each moved to the last one left when it is gone. It
     * publishes `rowFocused`, and `rowItemFocused` only in the focus chain: an unfocused list publishes
     * that when it gains the focus (DEVICE-MEASURED, zoomrowlist-row-layout-probe).
     */
    protected resetFocusForNewContent() {
        this.rowItemComps.length = 0;
        this.rowItemComps.push([]);
        this.publishedWeights.length = 0;
        this.landFocus(this.focusIndex, true);
    }

    /**
     * Rows added, removed or replaced in place: the focus follows its row at once (DEVICE-MEASURED,
     * zoomrowlist-row-layout-probe). Removing that row moves the focus to row 0; replacing it keeps the
     * focus. During a row change the row to follow is the one at the top of the motion.
     */
    contentChildrenChanged(field: Field, operation: ChangeOperation, index1: number, index2: number = index1) {
        const content = this.getValue("content");
        if (field !== this.fields.get("content") || !(content instanceof ContentNode) || sgRoot.inTaskThread()) {
            return;
        }
        const rows = content.getNodeChildren().length;
        if (rows === 0) {
            this.abortMotion();
            this.refreshContent();
            return;
        }
        const inserted = operation === "insert" || operation === "add";
        if (inserted && rows === 1) {
            // The first row takes the focus silently.
            this.refreshContent();
            this.placeFocus(0, 0);
            super.setValue("currFocusRow", new Float(0));
            return;
        }
        const row = this.topMotionRow();
        if (inserted && index1 <= row) {
            this.followFocusedRow(row, row + 1);
        } else if (operation === "remove" && index1 <= row) {
            this.followFocusedRow(row, index2 < row ? row - (index2 - index1 + 1) : 0);
        } else if (this.motion && this.focusIndex >= rows) {
            // The row the motion was going to is gone: it lands on the last one.
            this.refreshContent();
            this.landMotion(row);
        }
    }

    /**
     * Publishes the focus on `to`, where the edit left the focus of row `from`. A move an observer makes
     * before the focus is there is dropped; one made on `rowFocused` stands (DEVICE-MEASURED,
     * zoomrowlist-row-layout-probe).
     */
    private followFocusedRow(from: number, to: number) {
        const rowMotion = this.motion?.rowMoved === true;
        if (rowMotion) {
            // A device lands on the motion's target first.
            super.setValue("rowUnfocused", new Int32(-1));
        }
        this.landMotion(from);
        const published = this.getValueJS("rowFocused") as number;
        this.focusIndex = to;
        this.refreshContent();
        // A list left with one row publishes no row change.
        const rowChanged = this.content.length > 1 && to !== (rowMotion ? published : from);
        if (rowChanged && !rowMotion) {
            super.setValue("rowUnfocused", new Int32(published));
        }
        this.abortMotion();
        this.refreshContent();
        if (this.content.length === 0) {
            return;
        }
        const row = Math.min(to, this.content.length - 1);
        this.landFocus(row, rowChanged);
    }

    /** Puts the focus at rest on `rowIndex` and publishes it: `rowItemFocused` only in the focus chain. */
    private landFocus(rowIndex: number, publishRow: boolean) {
        this.placeFocus(rowIndex, this.rowFocus[rowIndex] ?? 0);
        super.setValue("currFocusRow", new Float(this.content.length > 0 ? rowIndex : -1));
        if (publishRow) {
            super.setValue("rowFocused", new Int32(rowIndex));
        }
        if (this.inFocusChain()) {
            this.publishRowItemFocused();
        }
    }

    private inFocusChain(): boolean {
        return sgRoot.focused === this || this.isChildrenFocused();
    }

    /** Lands the motion in flight. A slide along `row` lands there: a row press queued behind it is dropped. */
    private landMotion(row: number) {
        if (this.motion && !this.motion.rowMoved) {
            this.focusIndex = row;
            this.currRow = row;
        }
        this.settleMotion();
    }

    /** Publishes where the focus is now: an observer of `rowFocused` may have moved it on (DEVICE-MEASURED). */
    private publishRowItemFocused() {
        const row = this.focusIndex;
        super.setValue("rowItemFocused", new RoArray([new Int32(row), new Int32(this.rowFocus[row] ?? 0)]));
    }

    /** Puts the focus at rest on [row, col] without publishing the focus fields. */
    private placeFocus(rowIndex: number, colIndex: number) {
        this.focusIndex = rowIndex;
        this.rowFocus[rowIndex] = colIndex;
        this.currRow = rowIndex;
        this.flaggedRow = rowIndex;
        this.motionPos = rowIndex;
        this.motionCol = colIndex;
        this.publishRowZoom();
    }

    /**
     * Vertical (row-to-row) wrap state. Read live from the `wrap` field so it always reflects the
     * current value regardless of how the field was populated (setValue, config append, or a silent
     * factory path that bypasses the overridden setValue). See the Roku ZoomRowList `wrap` field.
     */
    private isWrapEnabled(): boolean {
        return jsValueOf(this.getValue("wrap")) === true;
    }

    // ---- Focus motion (DEVICE-MEASURED, rowlist-focus-motion-probe) ----

    protected focusMotionEnabled(): boolean {
        return true;
    }

    /** ~330 ms per step; `animateToRow` runs faster, ~265 ms per row. */
    protected motionStepMs(_axis: MotionAxis): number {
        return this.animateRequested ? ZoomAnimateRowMs : GridStepMs;
    }

    protected motionHoldDelayMs(): number {
        return GridHoldDelayMs;
    }

    protected motionRows(): number {
        return Math.max(1, this.content.length);
    }

    /** Unmeasured against the list focus model: keeps its own (see `ArrayGrid.listFocusModel`). */
    protected listFocusModel(): boolean {
        return false;
    }

    /** Focus regained mid-motion: unmeasured on a row list, so the settle alone publishes the landing. */
    protected publishMotionRegain(_motion: FocusMotion) {
        // The motion runs on; publishMotionSettle publishes the focus fields.
    }

    /** A device ZoomRowList has no vertFocusDirection/horizFocusDirection fields to report. */
    protected directionFieldFor(_axis: MotionAxis): string {
        return "";
    }

    private zoomMotionWanted(): boolean {
        return sgRoot.uiTransitionsEnabled && (this.navDirection !== 0 || this.animateRequested);
    }

    private animateZoomRow(rowIndex: number, colIndex: number) {
        const rows = this.motionRows();
        const motion = this.motion;
        const baseRow = motion ? motion.queued?.row ?? motion.row.to : this.focusIndex;
        // Only a key wraps: animateToRow scrolls straight to its row (DEVICE-MEASURED, zoomrowlist-row-layout-probe).
        const wraps = this.isWrapEnabled() && !this.animateRequested;
        const delta = this.motionDelta(rowIndex, baseRow, rows, wraps, this.rowKeyBackward());
        if (delta === 0) {
            return;
        }
        if (!motion) {
            this.motionCol = colIndex;
        }
        const target = { row: baseRow + delta, col: motion ? motion.queued?.col ?? motion.col.to : colIndex };
        this.startFocusMotion(rowIndex, { row: baseRow, col: colIndex }, target, () => {
            this.focusIndex = rowIndex;
            this.rowFocus[rowIndex] = colIndex;
            this.currRow = rowIndex;
        });
    }

    private animateZoomCol(rowIndex: number, colIndex: number, numCols: number, wraps: boolean) {
        const motion = this.motion;
        const baseCol = motion ? motion.queued?.col ?? motion.col.to : this.motionCol;
        const baseRow = motion ? motion.queued?.row ?? motion.row.to : this.focusIndex;
        const delta = this.motionDelta(colIndex, baseCol, numCols, wraps, this.navDirection < 0);
        if (delta === 0) {
            return;
        }
        const target = { row: baseRow, col: Math.round(baseCol) + delta };
        this.startFocusMotion(rowIndex, { row: baseRow, col: baseCol }, target, () => {
            // handleLeftRight already moved rowFocus.
        });
    }

    protected canStepPast(target: { row: number; col: number }): boolean {
        const colsWrap = (row: number) =>
            this.canWrapItems(this.rowColumnCount(row), this.getRowMetrics(row), this.nodeWidth);
        return this.rowListCanStepPast(target, colsWrap, this.isWrapEnabled());
    }

    /**
     * Opening (DEVICE-MEASURED): `scrollingStatus` true; a row change then drops the old row's
     * `rowHasFocus`; the old item's `itemHasFocus` goes false; a row change publishes `rowUnfocused`.
     */
    protected openMotion(target: { row: number; col: number }) {
        const oldRow = this.focusIndex;
        const oldCol = this.rowFocus[oldRow] ?? 0;
        const rowChange = target.row !== this.motionPos;
        super.setValue("scrollingStatus", BrsBoolean.True);
        this.beginRowMotionTracking(oldRow, oldCol);
        if (rowChange) {
            for (const comp of this.rowItemComps[oldRow] ?? []) {
                comp?.setValue("rowHasFocus", BrsBoolean.False, false);
            }
            this.flaggedRow = -1;
        }
        this.rowItemComps[oldRow]?.[oldCol]?.setValue("itemHasFocus", BrsBoolean.False, false);
        if (rowChange) {
            super.setValue("rowUnfocused", new Int32(oldRow));
        }
    }

    protected emitMotionFrame() {
        const motion = this.motion;
        if (!motion) {
            return;
        }
        if (motion.rowMoved) {
            const rows = this.motionRows();
            super.setValue("currFocusRow", new Float(positiveMod(this.motionPos, rows)));
        }
        this.emitRowMotionFrame(this.rowItemComps, this.rowFocus, (row) => this.rowColumnCount(row));
        this.publishRowZoom();
    }

    /**
     * Settle (DEVICE-MEASURED). A row change: `currFocusRow`, `scrollingStatus` false, the new row's
     * `rowHasFocus` and item's `itemHasFocus`, `rowFocused`, `rowItemFocused`. A move along the row:
     * `scrollingStatus` false, `rowItemFocused`, `itemHasFocus`.
     */
    protected publishMotionSettle(motion: FocusMotion) {
        const rowIndex = this.focusIndex;
        const colIndex = this.rowFocus[rowIndex] ?? 0;
        this.motionPos = rowIndex;
        this.motionCol = colIndex;
        const nodeFocus = sgRoot.focused === this;
        this.settleRowMotionPercents(this.rowItemComps, rowIndex, colIndex);
        this.publishRowZoom();
        const focusedComp = this.rowItemComps[rowIndex]?.[colIndex];
        super.setValue("currFocusRow", new Float(rowIndex));
        super.setValue("scrollingStatus", BrsBoolean.False);
        if (motion.rowMoved) {
            this.flaggedRow = rowIndex;
            for (const comp of this.rowItemComps[rowIndex] ?? []) {
                comp?.setValue("rowHasFocus", BrsBoolean.True, false);
            }
            focusedComp?.setValue("itemHasFocus", BrsBoolean.from(nodeFocus), false);
            super.setValue("rowFocused", new Int32(rowIndex));
            this.publishRowItemFocused();
        } else {
            this.publishRowItemFocused();
            focusedComp?.setValue("itemHasFocus", BrsBoolean.from(nodeFocus), false);
        }
    }

    /** The recorded indicator at its in-transit slot: a row change keeps it at the list top. */
    private motionIndicatorAt(indicator: Rect, listTop: number): Rect {
        const y = this.motion?.rowMoved ? listTop + (indicator.y - this.indicatorRowTop) : indicator.y;
        return { ...indicator, y };
    }

    /**
     * The indicator `renderRows` recorded. Read through a call because `renderContent` cleared the field
     * before drawing the rows, and TypeScript would otherwise keep it narrowed to `undefined`.
     */
    private recordedMotionIndicator() {
        return this.motionIndicator;
    }

    protected handleUpDown(key: string) {
        let handled = false;
        let offset = 0;
        if (key === "up") {
            offset = -1;
        } else if (key === "down") {
            offset = 1;
        } else if (key === "rewind") {
            offset = -Math.min(this.content.length - 1, 6);
        } else if (key === "fastforward") {
            offset = Math.min(this.content.length - 1, 6);
        } else {
            return false;
        }
        let next = this.focusIndex + offset;
        if (this.isWrapEnabled()) {
            if (this.content.length === 0) {
                return false;
            }
            next = (next + this.content.length) % this.content.length;
        }
        // Only consume the key when the focus actually moves to a different row. With a single row
        // (or any wrap that lands back on the current row) the focus does not change, so the key must
        // stay unhandled and propagate up the node tree — matching a real device, where up/down on a
        // single-row grid moves focus to a sibling above/below (e.g. a ButtonBar). RowList guards the
        // same way.
        if (next >= 0 && next < this.content.length && next !== this.focusIndex) {
            this.rowFocus[next] ??= 0;
            // Do NOT assign this.focusIndex here: setFocusedItem reads it as the OUTGOING row to emit
            // rowUnfocused (and assigns it itself). Setting it first made that emission dead, so an
            // app collapsing the outgoing row off rowUnfocused never got the callback.
            this.setFocusedItem(next, this.rowFocus[next]);
            handled = true;
        }
        return handled;
    }

    protected handlePageUpDown(key: string) {
        return this.handleUpDown(key);
    }

    protected handleLeftRight(key: string) {
        const offset = key === "left" ? -1 : 1;
        const currentRow = this.focusIndex;
        const rowContent = this.getRowContent(currentRow);
        const numCols = rowContent.length;
        if (numCols === 0) {
            return false;
        }
        this.rowFocus[currentRow] ??= 0;
        let nextCol = this.rowFocus[currentRow] + offset;
        const canWrapItems = this.canWrapItems(numCols, this.getRowMetrics(currentRow), this.nodeWidth);
        if (nextCol < 0) {
            nextCol = canWrapItems ? (numCols + nextCol) % numCols : 0;
        } else if (nextCol >= numCols) {
            nextCol = canWrapItems ? nextCol % numCols : numCols - 1;
        }
        if (nextCol !== this.rowFocus[currentRow]) {
            this.rowFocus[currentRow] = nextCol;
            if (this.inFocusChain() && this.zoomMotionWanted()) {
                this.animateZoomCol(currentRow, nextCol, numCols, canWrapItems);
                return true;
            }
            this.motionCol = nextCol;
            // DEVICE-MEASURED: a move along the row drops scrollingStatus before rowItemFocused.
            this.emitScrollPulse();
            super.setValue("rowItemFocused", new RoArray([new Int32(currentRow), new Int32(nextCol)]));
            return true;
        }
        return false;
    }

    protected handleOK(press: boolean) {
        // A row with no items has nothing to select.
        if (press && this.rowItemCount(this.focusIndex) > 0 && this.focusIndex < this.rowFocus.length) {
            const currentRow = this.focusIndex;
            const currentCol = this.rowFocus[currentRow] ?? 0;
            super.setValue("rowItemSelected", brsValueOf([currentRow, currentCol]));
            super.setValue("rowSelected", new Int32(currentRow));
            return true;
        }
        return false;
    }

    /** A cell (`item<r>_<c>`, `focusItem`, `focusIndicator`) is its rendered item component's rect. */
    protected subpartSceneRect(itemNumber: string): Rect | undefined {
        return resolveRowItemSubpart(itemNumber, this.rowItemComps, this.focusIndex, this.rowFocus)?.rectToScene;
    }

    /**
     * `item<r>` is row r, `{0, rowTop, rowWidth, rowHeight}` (DEVICE-MEASURED, OS 16.0,
     * `test/simulator/probes/grid-rect-probe` case `zr_base`), for the rows drawn in the last frame.
     */
    protected layoutSubpartRect(itemNumber: string): Rect | undefined {
        const part = parseRowSubpart(itemNumber);
        return part?.kind === "row" ? this.renderedRowRects.get(part.row) : undefined;
    }

    protected renderContent(
        interpreter: Interpreter,
        rect: Rect,
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        this.renderedRowRects.clear();
        if (!this.validateRenderPrerequisites()) {
            return;
        }
        const totalRows = this.content.length;
        const canWrap = this.canWrapRows(totalRows);
        const startRow = canWrap ? this.normalizeRowIndex(this.focusIndex) : this.clampRowIndex(this.focusIndex);

        this.currRow = startRow;
        let currentY = rect.y;
        // In transit, the rows are laid out from the motion's row (a row change scrolls them by the moving
        // fraction, clipped at the list top) and the indicator is drawn once over the cells.
        const motion = this.motion;
        let firstRow = startRow;
        this.motionIndicator = undefined;
        this.settledIndicator = undefined;
        const focusOnTop = this.focusFeedbackOnTop();
        this.indicatorUnder =
            motion && !focusOnTop && this.getValueJS("drawFocusFeedback")
                ? { listTop: rect.y, opacity, draw2D }
                : undefined;
        if (motion) {
            // From the motion's row, not focusIndex: a row change queued behind a slide along a row has
            // already moved the focus cursor, but the rows stay put until it starts moving them.
            const base = Math.floor(this.motionPos);
            const fraction = this.motionPos - base;
            firstRow = canWrap ? this.normalizeRowIndex(base) : this.clampRowIndex(base);
            const firstMetrics = this.getRowMetrics(firstRow);
            currentY = rect.y - fraction * (firstMetrics.rowHeight + firstMetrics.spacingY);
        }
        // Only a row change clips (the rows scrolling off the top); a move along a row draws like the
        // settled list (DEVICE-MEASURED on RowList, rowlist-clip-probe).
        const scrolling = motion?.rowMoved === true;
        if (scrolling) {
            this.pushMotionClip(rect, 100000, draw2D);
        }
        // Items, titles and decorations are cut at the list top at rest too, or above it by a negative
        // `itemClippingRect` top (DEVICE-MEASURED, zoomrowlist-defaults-probe). A clip can't follow a rotation.
        const clipTop = Number((this.getValueJS("itemClippingRect") as Rect | undefined)?.y ?? 0);
        this.topCut = scrolling || rotation !== 0 ? undefined : rect.y + Math.min(0, clipTop);
        let rendered: { firstRenderedRow: number; lastRenderedRow: number; rowItemsRendered: Int32[] };
        try {
            rendered = this.renderRows(interpreter, rect, { firstRow, currentY, canWrap }, rotation, opacity, draw2D);
        } finally {
            if (scrolling) {
                draw2D?.popClip();
            }
        }
        const { firstRenderedRow, lastRenderedRow, rowItemsRendered } = rendered;
        const indicator = this.recordedMotionIndicator();
        this.indicatorUnder = undefined;
        if (motion && indicator && focusOnTop && this.getValueJS("drawFocusFeedback")) {
            this.renderFocus(this.motionIndicatorAt(indicator, rect.y), opacity, sgRoot.focused === this, draw2D);
        }
        this.renderSettledIndicator(opacity, draw2D);

        if (firstRenderedRow !== -1) {
            const rowsRendered = new RoArray([new Int32(firstRenderedRow), new Int32(lastRenderedRow)]);
            this.setValueSilent("rowsRendered", rowsRendered);
        }
        if (rowItemsRendered.length) {
            this.setValueSilent("rowItemsRendered", new RoArray(rowItemsRendered));
        }
    }

    /** Draws the settled indicator over every row and decoration (DEVICE-MEASURED, zoomrowlist-decoration-probe). */
    private renderSettledIndicator(opacity: number, draw2D?: IfDraw2D) {
        if (this.settledIndicator) {
            this.renderFocus(this.settledIndicator, opacity, sgRoot.focused === this, draw2D);
        }
    }

    /** Draws the rows from `firstRow` down, starting at `currentY`, until they pass the screen bottom. */
    private renderRows(
        interpreter: Interpreter,
        rect: Rect,
        start: { firstRow: number; currentY: number; canWrap: boolean },
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        const totalRows = this.content.length;
        const { firstRow, canWrap } = start;
        let currentY = start.currentY;
        let firstRenderedRow = -1;
        let lastRenderedRow = -1;
        const rowItemsRendered: Int32[] = [];
        // Culling bound for the loop below; the scene map does not change inside it.
        const screen = this.visibleSceneRect();
        for (let displayIndex = 0; displayIndex < totalRows; displayIndex++) {
            let rowIndex = canWrap ? this.normalizeRowIndex(firstRow + displayIndex) : firstRow + displayIndex;

            if (!canWrap && rowIndex >= totalRows) {
                break;
            }
            const metrics = this.getRowMetrics(rowIndex);
            const screenRight = this.sceneRect.x + this.sceneRect.width;
            this.nodeWidth = screenRight - rect.x;
            if (this.rowWidth <= 0) {
                this.refreshRowWidth(this.nodeWidth);
            }
            let rowTop = currentY;
            if (canWrap && rowIndex === 0 && displayIndex > 0) {
                rowTop -= metrics.spacingY * 0.3;
                const dividerRect = {
                    x: rect.x,
                    y: rowTop,
                    width: this.rowWidth,
                    height: Math.max(metrics.spacingY, 1),
                };
                const dividerHeight = this.renderWrapDivider(dividerRect, opacity, draw2D);
                rowTop += dividerHeight + metrics.spacingY * 0.3;
            }

            const rowRect = {
                x: rect.x,
                y: rowTop,
                width: this.rowWidth,
                height: metrics.rowHeight,
            };

            this.renderedRowRects.set(rowIndex, { ...rowRect, x: 0, y: rowTop - rect.y });
            const rowOpacity = opacity * this.leavingRowOpacity(rowIndex);
            const decoration = this.updateRowDecoration(interpreter, rowIndex, metrics);
            const decorationFirst = decoration?.getValueJS("drawBeforeItems") === true;
            const renderDecoration = () =>
                this.withTopCut(displayIndex === 0, draw2D, () =>
                    decoration?.renderNode(interpreter, [rowRect.x, rowRect.y], rotation, rowOpacity, draw2D)
                );
            if (decoration && decorationFirst) {
                renderDecoration();
            }
            const triple = this.renderRow(interpreter, rowIndex, rowRect, metrics, rotation, rowOpacity, draw2D);
            if (decoration && !decorationFirst) {
                renderDecoration();
            }

            if (triple) {
                rowItemsRendered.push(new Int32(triple[0]), new Int32(triple[1]), new Int32(triple[2]));
            }

            firstRenderedRow = firstRenderedRow === -1 ? rowIndex : firstRenderedRow;
            lastRenderedRow = rowIndex;

            currentY = rowTop + metrics.rowHeight + metrics.spacingY;
            if (screen.height > 0 && currentY > screen.y + screen.height) {
                break;
            }
        }
        return { firstRenderedRow, lastRenderedRow, rowItemsRendered };
    }

    /** Runs `draw` cut at `topCut` when `cut` is set: only the first row can reach above the list. */
    private withTopCut(cut: boolean, draw2D: IfDraw2D | undefined, draw: () => void) {
        if (!cut || this.topCut === undefined) {
            draw();
            return;
        }
        const screen = this.visibleSceneRect();
        draw2D?.pushClip({ x: screen.x, y: this.topCut, width: screen.width, height: 100000 });
        try {
            draw();
        } finally {
            draw2D?.popClip();
        }
    }

    private validateRenderPrerequisites(): boolean {
        if (this.content.length === 0) {
            return false;
        }
        if (this.focusIndex < 0) {
            this.focusIndex = 0;
        }
        const itemCompName = this.getValueJS("itemComponentName") as string;
        if (!customNodeExists(itemCompName)) {
            if (!this.itemComponentErrorLogged) {
                const name = itemCompName.trim() || "missing 'itemComponentName'";
                BrsDevice.stderr.write(`error,[sg.zoomrowlist.create.fail] Failed to create item: ${name}`);
                this.itemComponentErrorLogged = true;
            }
            return false;
        }
        return true;
    }

    protected refreshContent() {
        this.content.length = 0;
        const content = this.getValue("content");
        if (!(content instanceof ContentNode)) {
            this.viewedContent = undefined;
            this.resetRowFocus();
            return;
        }
        // A row with no items is still a row: it takes its slot, shows its title and can hold the focus
        // (DEVICE-MEASURED, zoomrowlist-empty-row-probe), so row indexes are the content's own.
        const rows = this.getContentChildren(content);
        const freshContent = content !== this.viewedContent;
        this.viewedContent = content;
        for (const [index, row] of rows.entries()) {
            this.content.push(row);
            this.rowFocus[index] = this.columnAfterRefresh(index, freshContent);
        }

        this.rowFocus.length = this.content.length;
        if (this.content.length === 0) {
            this.resetRowFocus();
            return;
        }

        if (this.focusIndex >= this.content.length) {
            this.focusIndex = this.content.length - 1;
        }

        if (!this.motion) {
            this.motionCol = this.rowFocus[this.focusIndex];
        }

        const canWrap = this.canWrapRows(this.content.length);
        this.currRow = canWrap ? this.normalizeRowIndex(this.focusIndex) : this.clampRowIndex(this.focusIndex);
    }

    private resetRowFocus() {
        this.focusIndex = 0;
        this.currRow = 0;
        this.rowFocus.length = 0;
    }

    /**
     * The column a row keeps when its items change (DEVICE-MEASURED, zoomrowlist-decoration-probe). If its
     * column is gone, new content lands on the last item and an in-place removal goes back to the first,
     * without publishing `rowItemFocused`.
     */
    private columnAfterRefresh(rowIndex: number, freshContent: boolean): number {
        const column = this.rowFocus[rowIndex] ?? 0;
        const items = this.rowItemCount(rowIndex);
        if (column < items) {
            return column;
        }
        return freshContent ? Math.max(0, items - 1) : 0;
    }

    private renderRow(
        interpreter: Interpreter,
        rowIndex: number,
        rect: Rect,
        metrics: RowMetrics,
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D
    ): [number, number, number] | undefined {
        const rowContent = this.getRowContent(rowIndex);
        this.withTopCut(rowIndex === this.focusIndex, draw2D, () => {
            this.renderRowTitle(rowIndex, rect, this.nodeWidth, opacity, draw2D);
            this.renderRowCounter(rowIndex, rect, metrics, this.nodeWidth, opacity, draw2D);
        });
        // The title and counter draw at their own offsets and never move the items, even when they overlap
        // (DEVICE-MEASURED, zoomrowlist-row-layout-probe).
        const rowY = rect.y + metrics.itemYOffset;

        const itemRect: Rect = {
            x: rect.x,
            y: rowY,
            width: metrics.itemWidth,
            height: metrics.itemHeight,
        };

        if (rowContent.length === 0) {
            if (rowIndex === this.focusIndex) {
                this.placeSettledIndicator(itemRect, opacity, draw2D);
            }
            return undefined;
        }

        const canWrapItems = this.canWrapItems(rowContent.length, metrics, this.nodeWidth);
        let startCol = canWrapItems ? this.rowFocus[rowIndex] ?? 0 : 0;
        if (this.motion && rowIndex === this.stepRow()) {
            const wrapCount = canWrapItems ? rowContent.length : 0;
            startCol = this.placeMotionRow(rect, itemRect, metrics, rowIndex, wrapCount, startCol);
        }
        if (rowIndex === this.focusIndex) {
            // Before the clip below, which never cuts the focus ring.
            const x = rect.x + ((this.rowFocus[rowIndex] ?? 0) - startCol) * (metrics.itemWidth + metrics.spacingX);
            if (x <= rect.x + this.nodeWidth) {
                this.placeSettledIndicator({ ...itemRect, x }, opacity, draw2D);
            }
        }

        let firstCol = -1;
        let lastCol = -1;

        // The items are cut at the row's left edge, both while sliding under the fixed focus and when they
        // draw outside their own rect (DEVICE-MEASURED, rowlist-clip-probe and zoomrowlist-defaults-probe).
        const clipLeft = rotation === 0 || itemRect.x < rect.x;
        if (clipLeft) {
            const screen = this.visibleSceneRect();
            const right = Math.max(screen.x + screen.width, rect.x + this.nodeWidth);
            const top = this.topCut ?? screen.y;
            const height = Math.max(0, screen.y + screen.height - top);
            draw2D?.pushClip({ x: rect.x, y: top, width: right - rect.x, height });
        }
        try {
            for (let c = 0; c < rowContent.length; c++) {
                let colIndex = startCol + c;
                if (canWrapItems && colIndex >= rowContent.length) {
                    colIndex = colIndex % rowContent.length;
                }
                if (colIndex >= rowContent.length) {
                    break;
                }

                this.renderRowItemComponent(
                    interpreter,
                    [rowIndex, colIndex],
                    rowContent,
                    itemRect,
                    metrics.zoom,
                    rotation,
                    opacity,
                    draw2D
                );

                firstCol = firstCol === -1 ? colIndex : firstCol;
                lastCol = colIndex;

                itemRect.x += itemRect.width + metrics.spacingX;
                if (itemRect.x > rect.x + this.nodeWidth) {
                    break;
                }
            }
        } finally {
            if (clipLeft) {
                draw2D?.popClip();
            }
        }

        if (firstCol !== -1) {
            return [rowIndex, firstCol, lastCol] as [number, number, number];
        }
        return undefined;
    }

    /**
     * Lays out the row the motion is on: while it slides, a wrapping row (`wrapCount` items, 0 when it
     * doesn't wrap) moves under the fixed focus, otherwise the indicator glides. Records the in-transit
     * indicator, draws it now when it goes under the cells, and returns the first column to draw.
     */
    private placeMotionRow(
        rect: Rect,
        itemRect: Rect,
        metrics: RowMetrics,
        rowIndex: number,
        wrapCount: number,
        startCol: number
    ) {
        const pitchX = metrics.itemWidth + metrics.spacingX;
        const focusCol = this.motionIndicatorCol(rowIndex, this.rowFocus[rowIndex] ?? 0, wrapCount > 0);
        let visualStart = startCol;
        if (wrapCount > 0 && rowIndex === this.slidingRow()) {
            visualStart = this.motionCol;
            const whole = Math.floor(visualStart);
            itemRect.x -= (visualStart - whole) * pitchX;
            startCol = positiveMod(whole, wrapCount);
        }
        this.indicatorRowTop = rect.y;
        // A row change keeps the ring at the focused size while the row grows into it.
        const ring = this.motion?.rowMoved ? this.getRowMetrics(rowIndex, 1) : metrics;
        this.motionIndicator = {
            x: rect.x + (focusCol - visualStart) * (ring.itemWidth + ring.spacingX),
            y: itemRect.y + ring.itemYOffset - metrics.itemYOffset,
            width: ring.itemWidth,
            height: ring.itemHeight,
        };
        const under = this.indicatorUnder;
        if (under) {
            // Under the cells: drawn now, before this row's items (see focusFeedbackOnTop).
            const focusRect = this.motionIndicatorAt(this.motionIndicator, under.listTop);
            this.renderFocus(focusRect, under.opacity, sgRoot.focused === this, under.draw2D);
        }
        return startCol;
    }

    private getRowContent(rowIndex: number) {
        const rowNode = this.content[rowIndex];
        if (!rowNode) {
            return [];
        }
        return this.getContentChildren(rowNode);
    }

    private canWrapRows(displayRows: number): boolean {
        return this.isWrapEnabled() && displayRows > 0 && this.content.length >= displayRows;
    }

    private canWrapItems(numCols: number, metrics: RowMetrics, availableWidth: number) {
        const maxWidth = availableWidth > 0 ? availableWidth : this.sceneRect.width;
        const totalWidth = numCols * metrics.itemWidth + (numCols - 1) * metrics.spacingX;
        if (maxWidth > 0 && totalWidth <= maxWidth) {
            return false;
        }
        return true;
    }

    private normalizeRowIndex(index: number): number {
        const totalRows = this.content.length;
        if (totalRows === 0) {
            return 0;
        }
        let normalized = index % totalRows;
        if (normalized < 0) {
            normalized += totalRows;
        }
        return normalized;
    }

    private clampRowIndex(index: number): number {
        if (this.content.length === 0) {
            return 0;
        }
        return Math.max(0, Math.min(index, this.content.length - 1));
    }

    private getRowItemSpacing(rowIndex: number): number {
        const fallback: number = this.defaultItemSpacing;
        const spacingAfterRowItem = this.getValueJS("spacingAfterRowItem");
        if (Array.isArray(spacingAfterRowItem) && spacingAfterRowItem.length > 0) {
            const index = Math.min(rowIndex, spacingAfterRowItem.length - 1);
            const candidate = Number(spacingAfterRowItem[index]);
            if (Number.isFinite(candidate)) {
                return candidate;
            }
        }
        return fallback;
    }

    private refreshRowWidth(interiorWidth: number) {
        const configured = this.getValueJS("rowWidth");
        if (typeof configured === "number" && configured > 0) {
            this.rowWidth = configured;
            return configured;
        }
        const itemHeight = this.resolveNumber(this.getValueJS("rowItemHeight"), 0, this.defaultItemHeight);
        const aspectRatio = this.resolveNumber(this.getValueJS("rowItemAspectRatio"), 0, this.defaultAspectRatio);
        const itemWidth = itemHeight * aspectRatio;
        // Spacing can be negative: keep the items at least a pixel apart, or the count is not finite.
        const spacingX = Math.max(this.getRowItemSpacing(0), 1 - itemWidth);
        const maxVisibleItems = this.itemsInWidth(interiorWidth, itemWidth, spacingX);
        this.rowWidth = (itemWidth + spacingX) * maxVisibleItems;
        return this.rowWidth;
    }

    private getRowMetrics(rowIndex: number, zoom = this.rowZoomWeight(rowIndex)): RowMetrics {
        const [baseRowHeight, zoomRowHeight] = this.rowHeights(rowIndex);
        const rowHeight = this.lerp(baseRowHeight, zoomRowHeight, zoom);
        const baseItemHeight = this.resolveNumber(this.getValueJS("rowItemHeight"), rowIndex, this.defaultItemHeight);
        const zoomItemHeight = this.resolveNumber(
            this.getValueJS("rowItemZoomHeight"),
            rowIndex,
            this.defaultItemZoomHeight
        );
        const itemHeight = this.lerp(baseItemHeight, zoomItemHeight, zoom);
        const safeItemHeight = itemHeight > 0 ? itemHeight : Math.max(baseItemHeight, 1);
        const aspectRatio = this.resolveNumber(
            this.getValueJS("rowItemAspectRatio"),
            rowIndex,
            this.defaultAspectRatio
        );
        // The space between items grows with their height.
        const spacingX = this.getRowItemSpacing(rowIndex) * (safeItemHeight / baseItemHeight);
        const rawSpacingAfterRow = this.getValueJS("spacingAfterRow") as number;
        const spacingY = rawSpacingAfterRow || this.defaultRowSpacing;
        const offsetBase = this.resolveItemOffset("rowItemYOffset", rowIndex, baseRowHeight - baseItemHeight);
        const offsetZoom = this.resolveItemOffset("rowItemZoomYOffset", rowIndex, zoomRowHeight - zoomItemHeight);
        const itemYOffset = this.lerp(offsetBase, offsetZoom, zoom);
        let effectiveAspect = aspectRatio > 0 ? aspectRatio : this.defaultAspectRatio;
        const useDefaultAspect = this.resolveBoolean(this.getValueJS("useDefaultAspectRatio"), rowIndex, true);
        if (!useDefaultAspect) {
            const rowChildren = this.getRowContent(rowIndex);
            if (rowChildren.length) {
                const firstAspect = rowChildren[0].getValueJS("aspectRatio");
                if (typeof firstAspect === "number" && firstAspect > 0) {
                    effectiveAspect = firstAspect;
                }
            }
        }
        const itemWidth = safeItemHeight * effectiveAspect;

        return {
            rowHeight,
            itemHeight: safeItemHeight,
            itemWidth,
            spacingX,
            spacingY,
            itemYOffset,
            zoom,
        };
    }

    /**
     * The row's unzoomed and zoomed heights. Unset, a row is as tall as its items plus the title band
     * (DEVICE-MEASURED, zoomrowlist-defaults-probe).
     */
    private rowHeights(rowIndex: number): [number, number] {
        const itemHeight = this.resolveNumber(this.getValueJS("rowItemHeight"), rowIndex, this.defaultItemHeight);
        const itemZoomHeight = this.resolveNumber(
            this.getValueJS("rowItemZoomHeight"),
            rowIndex,
            this.defaultItemZoomHeight
        );
        const [band, zoomBand] = this.titleBand(rowIndex);
        return [
            this.resolveNumber(this.getValueJS("rowHeight"), rowIndex, itemHeight + band),
            this.resolveNumber(this.getValueJS("rowZoomHeight"), rowIndex, itemZoomHeight + zoomBand),
        ];
    }

    /**
     * The space a row without a height of its own keeps above its items, unzoomed and zoomed: the tallest
     * line of the title and counter it shows. Their text and offsets don't matter.
     */
    private titleBand(rowIndex: number): [number, number] {
        const lines: number[] = [];
        if (this.resolveBoolean(this.getValueJS("showRowTitle"), rowIndex, true)) {
            lines.push(this.fontLineHeight(this.getValue("rowTitleFont")));
        }
        if (this.resolveBoolean(this.getValueJS("showRowCounter"), rowIndex, true)) {
            lines.push(this.fontLineHeight(this.counterFont()));
        }
        if (lines.length === 0) {
            return [0, 0];
        }
        const line = Math.max(...lines);
        return [line + this.titleBandGaps[0], line + this.titleBandGaps[1]];
    }

    private fontLineHeight(font: BrsType): number {
        const drawFont = Font.drawFontOf(font);
        return drawFont instanceof RoFont ? drawFont.measureTextHeight() : 0;
    }

    /** The counter falls back to the row title font when it has no font of its own. */
    private counterFont(): BrsType {
        const font = this.getValue("rowCounterFont");
        return isFont(font) ? font : this.getValue("rowTitleFont");
    }

    /**
     * Unset, the items sit at the bottom of the row, starting above it when they are taller
     * (DEVICE-MEASURED, zoomrowlist-defaults-probe).
     */
    private resolveItemOffset(field: string, rowIndex: number, bottomOffset: number): number {
        const offsets = this.getValueJS(field);
        const unset = !Array.isArray(offsets) || offsets.length === 0;
        return unset ? bottomOffset : this.resolveNumber(offsets, rowIndex, 0);
    }

    // ---- Rows above the focus (DEVICE-MEASURED, zoomrowlist-row-layout-probe) ----

    /**
     * Whether `remainZoomedAboveFocus`/`fadeOutAboveFocus` applies: `always`, `never`, or by default when
     * the `itemClippingRect` leaves no room above the focus.
     */
    private appliesAboveFocus(field: string): boolean {
        const mode = String(this.getValueJS(field) ?? "").toLowerCase();
        if (mode === "always" || mode === "never") {
            return mode === "always";
        }
        return ((this.getValueJS("itemClippingRect") as Rect | undefined)?.y ?? 0) === 0;
    }

    /**
     * How zoomed a row is drawn. It follows the row's focus weight, except that a row above the focus keeps
     * its zoomed size. On a wrapping list that is only the row in motion, which comes back at the bottom.
     */
    private rowZoomWeight(rowIndex: number): number {
        const weight = this.motionRowWeight(rowIndex);
        const top = this.topMotionRow();
        const above = this.isWrapEnabled() ? this.motion && rowIndex === top : rowIndex <= top;
        if (weight === 1 || !above || !this.appliesAboveFocus("remainZoomedAboveFocus")) {
            return weight;
        }
        const [height, zoomHeight] = this.rowHeights(rowIndex);
        return height === zoomHeight ? weight : 1;
    }

    /** The row at the top of a row change fades with its focus weight. */
    private leavingRowOpacity(rowIndex: number): number {
        const fades = this.motion && rowIndex === this.topMotionRow() && this.appliesAboveFocus("fadeOutAboveFocus");
        return fades ? this.motionRowWeight(rowIndex) : 1;
    }

    protected renderRowItemComponent(
        interpreter: Interpreter,
        itemVector: number[],
        cols: ContentNode[],
        itemRect: Rect,
        zoom: number,
        rotation: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        const rowIndex = itemVector[0];
        const colIndex = itemVector[1];
        const content = cols[colIndex];
        const nodeFocus = sgRoot.focused === this;
        const focused = this.focusIndex === rowIndex && this.rowFocus[rowIndex] === colIndex;

        if (!this.rowItemComps[rowIndex]?.[colIndex]) {
            const itemComp = this.createItemComponent(interpreter, itemRect, content, { index: colIndex, rowIndex });
            this.rowItemComps[rowIndex] ??= [];
            if (itemComp instanceof Group) {
                this.rowItemComps[rowIndex][colIndex] = itemComp;
            }
        }
        const itemComp = this.rowItemComps[rowIndex][colIndex];
        if (itemComp) {
            this.refreshItemContent(itemComp, content);
            itemComp.setValue("width", brsValueOf(itemRect.width), false);
            itemComp.setValue("height", brsValueOf(itemRect.height), false);
            // rowHasFocus moves only when a motion settles; while moving no item has focus and the percents
            // follow the motion (DEVICE-MEASURED).
            itemComp.setValue("rowHasFocus", BrsBoolean.from(this.flaggedRow === rowIndex), false);
            itemComp.setValue(this.focusField, BrsBoolean.from(nodeFocus), false);
            // Only the focused item of a focused list reports itemHasFocus=true (see RowList).
            itemComp.setValue("itemHasFocus", BrsBoolean.from(focused && nodeFocus && !this.motion), false);
            const rowPercent = this.publishedPercent(this.motionRowWeight(rowIndex));
            let percent = focused ? 1 : 0;
            if (this.motion) {
                percent = this.motionCellPercentIn(rowIndex, colIndex, this.rowFocus[rowIndex] ?? 0, cols.length);
            }
            itemComp.setValue("focusPercent", new Float(percent), false);
            itemComp.setValue("rowFocusPercent", new Float(rowPercent), false);
            const zoomPercent = this.publishedPercent(zoom);
            itemComp.setValue("rowHeightPercent", new Float(zoomPercent), false);
        }

        const itemOrigin = [itemRect.x, itemRect.y];
        this.rowItemComps[rowIndex][colIndex].renderNode(interpreter, itemOrigin, rotation, opacity, draw2D);
    }

    /**
     * Draws the settled indicator now, under the focused item, or records it to go over every row. While the
     * focus moves, the indicator is drawn once at its in-transit rect instead (renderContent).
     */
    private placeSettledIndicator(slot: Rect, opacity: number, draw2D?: IfDraw2D) {
        if (this.motion || !this.getValueJS("drawFocusFeedback")) {
            return;
        }
        if (this.focusFeedbackOnTop()) {
            this.settledIndicator = { ...slot };
        } else {
            this.renderFocus(slot, opacity, sgRoot.focused === this, draw2D);
        }
    }

    /**
     * Creates (on first draw) and updates the row's `rowDecorationComponentName` instance. Its origin is the
     * row's top-left and its size is the row width and the ZoomRowItem height. Only the fields the component
     * declares are set. `rowContent` goes last, so its observers see the other fields already valid
     * (DEVICE-MEASURED, zoomrowlist-decoration-probe).
     */
    private updateRowDecoration(interpreter: Interpreter, rowIndex: number, metrics: RowMetrics) {
        this.rowDecorations[rowIndex] ??= this.createRowDecoration(interpreter, rowIndex);
        const decoration = this.rowDecorations[rowIndex];
        if (!decoration) {
            return undefined;
        }
        const row = this.content[rowIndex];
        const items = this.rowItemCount(rowIndex);
        const focused = this.rowFocus[rowIndex] ?? 0;
        this.setDecorationField(decoration, "width", new Float(this.rowWidth));
        this.setDecorationZoom(decoration, metrics.rowHeight, this.motionRowWeight(rowIndex), metrics.zoom);
        this.setDecorationField(decoration, "rowFocused", new Int32(focused));
        this.setDecorationField(decoration, "rowCounterText", new BrsString(items ? `${focused + 1} of ${items}` : ""));
        if (decoration.hasNodeField("rowContent") && this.giveContent(decoration, "rowContent", row)) {
            row.changed = false;
        }
        return decoration;
    }

    private createRowDecoration(interpreter: Interpreter, rowIndex: number): Group | undefined {
        const names = this.getValueJS("rowDecorationComponentName");
        const name =
            Array.isArray(names) && names.length ? String(names[Math.min(rowIndex, names.length - 1)] ?? "") : "";
        const key = name.toLowerCase();
        if (this.failedDecorations.has(key) || !customNodeExists(name)) {
            return undefined;
        }
        const node = createNode(name, interpreter, this);
        if (!(node instanceof Group)) {
            this.failedDecorations.add(key);
            BrsDevice.stderr.write(`error,[sg.zoomrowlist.create.fail] Failed to create row decoration: ${name}`);
            return undefined;
        }
        // A device holds it in the row's own Group, between it and the list.
        const row = new Group();
        row.setNodeParent(this);
        node.setNodeParent(row);
        return node;
    }

    private setDecorationField(decoration: Group, field: string, value: BrsType) {
        if (decoration.hasNodeField(field)) {
            decoration.setValue(field, value, false);
        }
    }

    /** Writes the fields that follow the row's focus and zoom. */
    private setDecorationZoom(decoration: Group, height: number, focus: number, zoom: number) {
        this.setDecorationField(decoration, "height", new Float(height));
        this.setDecorationField(decoration, "rowFocusPercent", new Float(this.publishedPercent(focus)));
        this.setDecorationField(decoration, "rowHeightPercent", new Float(this.publishedPercent(zoom)));
    }

    /**
     * Writes the items' `rowHeightPercent` and the decorations' zoom fields of every row whose weights
     * changed, drawn or not: a row that scrolls off the list stops being drawn before the motion lands, and
     * would keep its in-transit values.
     */
    private publishRowZoom() {
        const rows = Math.min(this.content.length, Math.max(this.rowItemComps.length, this.rowDecorations.length));
        for (let rowIndex = 0; rowIndex < rows; rowIndex++) {
            // The unrounded weights: `height` follows them below the published percent's precision.
            const focus = this.motionRowWeight(rowIndex);
            const zoom = this.rowZoomWeight(rowIndex);
            const published = this.publishedWeights[rowIndex];
            if (published?.focus === focus && published.zoom === zoom) {
                continue;
            }
            this.publishedWeights[rowIndex] = { focus, zoom };
            const zoomPercent = new Float(this.publishedPercent(zoom));
            for (const itemComp of this.rowItemComps[rowIndex] ?? []) {
                itemComp?.setValue("rowHeightPercent", zoomPercent, false);
            }
            const decoration = this.rowDecorations[rowIndex];
            if (decoration) {
                this.setDecorationZoom(decoration, this.getRowMetrics(rowIndex, zoom).rowHeight, focus, zoom);
            }
        }
    }

    /** Drops the decorations and releases their rows, which would otherwise keep notifying them. */
    private discardRowDecorations() {
        for (const decoration of this.rowDecorations) {
            if (decoration?.hasNodeField("rowContent")) {
                decoration.setValueSilent("rowContent", BrsInvalid.Instance);
            }
            decoration?.removeParent();
        }
        this.rowDecorations.length = 0;
    }

    private renderRowTitle(rowIndex: number, rect: Rect, interiorWidth: number, opacity: number, draw2D?: IfDraw2D) {
        const show = this.resolveBoolean(this.getValueJS("showRowTitle"), rowIndex, true);
        if (!show) {
            return;
        }
        const row = this.content[rowIndex];
        const title = row.getValueJS("title") ?? "";
        if (!title) {
            return;
        }
        const rawOffsets = this.getValueJS("rowTitleOffset") as number[][];
        const offset = this.resolveVector(rawOffsets, rowIndex, [0, 0]);
        const color = this.resolveColor(this.getValueJS("rowTitleColor"), rowIndex, 0xffffffff);
        const fontValue = this.getValue("rowTitleFont");
        const drawFont = Font.drawFontOf(fontValue);
        if (!(drawFont instanceof RoFont)) {
            return;
        }
        const textRect = {
            x: rect.x + offset[0],
            y: rect.y + offset[1],
            width: interiorWidth,
            height: drawFont.measureTextHeight() + this.gap,
        };
        this.drawText(title, fontValue, color, opacity, textRect, "left", "top", 0, draw2D, "", rowIndex + 1);
    }

    /** Draws the focused row's counter. While the rows scroll, each one's counter follows its focus weight. */
    private renderRowCounter(
        rowIndex: number,
        rect: Rect,
        metrics: RowMetrics,
        interiorWidth: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        const weight = this.motionRowWeight(rowIndex);
        const items = this.rowItemCount(rowIndex);
        if (weight === 0 || items === 0 || !this.resolveBoolean(this.getValueJS("showRowCounter"), rowIndex, true)) {
            return;
        }
        const showShortRows = (this.getValueJS("showRowCounterForShortRows") as boolean) ?? true;
        const totalWidth = items * metrics.itemWidth + (items - 1) * metrics.spacingX;
        if (!showShortRows && totalWidth < interiorWidth) {
            return;
        }
        const rawOffsets = this.getValueJS("rowCounterOffset");
        const offset = this.resolveVector(rawOffsets, rowIndex, [0, 0]);
        const color = this.resolveColor(this.getValueJS("rowCounterColor"), rowIndex, 0xffffffff);
        const font = this.counterFont();
        const drawFont = Font.drawFontOf(font);
        if (!(drawFont instanceof RoFont)) {
            return;
        }
        const counterText = `${this.rowFocus[rowIndex] + 1} of ${items}`;
        const textRect = {
            x: rect.x,
            y: rect.y + offset[1],
            width: offset[0] || this.rowWidth,
            height: drawFont.measureTextHeight() + this.gap,
        };
        this.drawText(counterText, font, color, opacity * weight, textRect, "right", "top", 0, draw2D, "", 0);
    }

    private lerp(a: number, b: number, t: number) {
        if (!Number.isFinite(a) && Number.isFinite(b)) {
            return b;
        }
        if (Number.isFinite(a) && !Number.isFinite(b)) {
            return a;
        }
        if (!Number.isFinite(a) && !Number.isFinite(b)) {
            return 0;
        }
        return a + (b - a) * t;
    }
}
