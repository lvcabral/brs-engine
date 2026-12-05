import {
    AAMember,
    Interpreter,
    BrsBoolean,
    BrsString,
    BrsType,
    RoArray,
    IfDraw2D,
    Rect,
    isBrsString,
} from "brs-engine";
import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import { jsValueOf } from "../factory/Serializer";
import { sgRoot } from "../SGRoot";
import { scaledExtent } from "../SGUtil";
import { Group } from "./Group";
import { ChangeOperation, Node } from "./Node";

type LayoutDirection = "horiz" | "vert";
type HorizontalAlignment = "left" | "center" | "right" | "custom";
type VerticalAlignment = "top" | "center" | "bottom" | "custom";
type HorizontalPrimaryAlignment = "left" | "center" | "right";
type VerticalPrimaryAlignment = "top" | "center" | "bottom";

interface LayoutMetrics {
    primary: number;
    cross: number;
    crossStart: number;
    primaryStart: number;
}

interface NodeSize {
    width: number;
    height: number;
}

export class LayoutGroup extends Group {
    readonly defaultFields: FieldModel[] = [
        { name: "layoutDirection", type: "string", value: "vert" },
        { name: "horizAlignment", type: "string", value: "left" },
        { name: "vertAlignment", type: "string", value: "top" },
        { name: "itemSpacings", type: "floatarray" },
        { name: "addItemSpacingAfterChild", type: "boolean", value: "true" },
    ];

    /** Divergence backstop for the layout-pass convergence loop; never reached by settling layouts. */
    private static readonly MAX_LAYOUT_PASSES = 8;
    /** @internal Passes the last layout call ran; exposed for convergence tests. */
    lastPassCount = 0;
    private layoutDirty = true;
    /** Metrics the last `applyLayout` placed each child with; persists across (re-entrant) passes. */
    private appliedMetrics?: WeakMap<Node, LayoutMetrics>;
    private readonly childSizes = new WeakMap<Node, NodeSize>();
    // Translation applyLayout last assigned to each child. The LayoutGroup owns its children's
    // managed-axis positions, so if a child's translation drifts from this (e.g. an app writes a
    // child's translation directly after layout, as SGDEX ButtonBar does to its label), re-layout
    // must run to re-impose the aligned position — a translation change alone does not dirty layout.
    private readonly assignedTranslations = new WeakMap<Node, number[]>();
    // Translation a child's cached rect was computed at, kept from the moment applyLayout moves the
    // child (or measures it alone) until the children next render. A pass that re-enters applyLayout
    // from a child's observer measures children the interrupted pass moved but that haven't rendered
    // since. Without an entry, the rect reflects the assigned translation.
    private readonly rectTranslations = new Map<Node, number[]>();
    private lastSpacingSignature = "";
    private lastChildCount = 0;
    private readonly epsilon = 0.25;

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.LayoutGroup) {
        super([], name);
        this.setExtendsType(SGNodeType.LayoutGroup, SGNodeType.Group);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);
        this.setValueSilent("focusable", BrsBoolean.True);
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        super.setValue(index, this.canonicalizeEnumField(fieldName, value), alwaysNotify, kind);
        if (this.isLayoutField(fieldName)) {
            this.layoutDirty = true;
        }
    }

    setValueSilent(fieldName: string, value: BrsType, hidden?: boolean, kind?: FieldKind) {
        super.setValueSilent(fieldName, this.canonicalizeEnumField(fieldName.toLowerCase(), value), hidden, kind);
        if (this.isLayoutField(fieldName)) {
            this.layoutDirty = true;
        }
    }

    /**
     * XML attributes are written straight into the field map by `registerInitializedFields`, never
     * through `setValue`, so canonicalize once more after they land. The device applies the same
     * enum normalization to both paths — `<LayoutGroup layoutDirection="Horiz" />` reads back
     * `"horiz"` exactly as a runtime write does.
     */
    protected registerInitializedFields(fields: AAMember[]) {
        super.registerInitializedFields(fields);
        for (const [mapKey, fieldName] of LayoutGroup.enumFieldNames) {
            // Read the primitive: getValue hands back a boxed RoString for string fields.
            const current = this.getValueJS(fieldName);
            if (typeof current !== "string") {
                continue;
            }
            const canonical = LayoutGroup.canonicalEnumValue(mapKey, current);
            if (canonical !== current) {
                this.setValueSilent(fieldName, new BrsString(canonical));
            }
        }
    }

    /**
     * `layoutDirection`, `horizAlignment` and `vertAlignment` are ENUM fields on Roku, not free
     * text. Device-measured (probe channels `Samples/layoutgroup-probe` and
     * `Samples/layoutalign-probe`; every spelling tried on XML-attribute and runtime-write paths,
     * three passes, all agreeing):
     *
     * - A documented value matches **case-insensitively** and is stored in **canonical lowercase**,
     *   so writing `"HORIZ"` or `"LEFT"` reads back `"horiz"` / `"left"`.
     * - Anything else is **REJECTED** rather than stored-and-ignored: the field reads back `""`.
     *   Near-misses get no leniency — `horz`, `horizontal`, `centre`, `middle` and `bogus` all land
     *   here, as does a value belonging to the *sibling* field (`horizAlignment = "top"`), so the
     *   two alignment fields do not share one value table.
     * - A rejected write **clobbers** a previously valid one (`center` then `bogus` reads back `""`).
     *
     * The layout consequences of the rejected state differ per field and live in
     * `getLayoutDirection` (horizontal) and `applyLayout` (cross-axis collapse).
     */
    private static readonly enumFieldValues = new Map<string, ReadonlySet<string>>([
        ["layoutdirection", new Set(["horiz", "vert"])],
        ["horizalignment", new Set(["left", "center", "right", "custom"])],
        ["vertalignment", new Set(["top", "center", "bottom", "custom"])],
    ]);

    /** Lowercase map key → the field's declared (camelCase) name. */
    private static readonly enumFieldNames = new Map<string, string>([
        ["layoutdirection", "layoutDirection"],
        ["horizalignment", "horizAlignment"],
        ["vertalignment", "vertAlignment"],
    ]);

    private canonicalizeEnumField(fieldName: string, value: BrsType): BrsType {
        // isBrsString (not instanceof) so a boxed roString assignment normalizes like a literal.
        if (!LayoutGroup.enumFieldValues.has(fieldName) || !isBrsString(value)) {
            return value;
        }
        const raw = jsValueOf(value);
        if (typeof raw !== "string") {
            return value;
        }
        const canonical = LayoutGroup.canonicalEnumValue(fieldName, raw);
        return canonical === raw ? value : new BrsString(canonical);
    }

    /** Documented values match case-insensitively; everything else becomes the rejected state. */
    private static canonicalEnumValue(fieldName: string, value: string): string {
        const normalized = value.toLowerCase();
        return LayoutGroup.enumFieldValues.get(fieldName)?.has(normalized) ? normalized : "";
    }

    /** @override Every child-list mutation re-lays out, including a replace or reorder (same count). */
    protected recordChildChange(operation: ChangeOperation, index1: number, index2?: number) {
        this.layoutDirty = true;
        super.recordChildChange(operation, index1, index2);
    }

    protected renderNodeContent(
        interpreter: Interpreter,
        origin: number[],
        angle: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        if (this.skipRender(draw2D)) {
            return;
        }

        const direction = this.getLayoutDirection();
        const layoutChildren = this.getLayoutChildren();
        const spacings = this.getItemSpacingValues();
        const spacingSignature = this.createSpacingSignature(spacings);

        if (spacingSignature !== this.lastSpacingSignature) {
            this.lastSpacingSignature = spacingSignature;
            this.layoutDirty = true;
        }

        if (layoutChildren.length !== this.lastChildCount) {
            this.lastChildCount = layoutChildren.length;
            this.layoutDirty = true;
        }

        // Re-layout if any child's translation drifted from what applyLayout last assigned it — an
        // external write to a managed child's translation would otherwise persist, since a translation
        // change does not dirty layout on its own.
        if (!this.layoutDirty) {
            for (const child of layoutChildren) {
                const assigned = this.assignedTranslations.get(child);
                if (!assigned) {
                    continue;
                }
                const current = this.getChildTranslation(child);
                if (!this.nearlyEqual(assigned[0], current[0]) || !this.nearlyEqual(assigned[1], current[1])) {
                    this.layoutDirty = true;
                    break;
                }
            }
        }

        const addAfter = this.shouldAddSpacingAfterChild();

        // On a layout/measurement pass (no draw target — getBoundingRect's full-tree refresh and
        // its single-subtree fallback both render with draw2D undefined), converge the layout to a
        // FIXED POINT in this one call instead of deferring to the next frame. When a child's
        // settled size differs from what applyLayout used (a wrapped Label laid out at a shorter
        // height then rendered taller shifts its siblings), synchronizeChildMetrics re-dirties the
        // layout and the loop runs another pass; it exits only once a pass leaves the layout clean,
        // so a one-shot boundingRect() query never reads a pre-convergence size. The former cap of
        // 2 could exit while still dirty, returning rects that kept creeping on later refreshes.
        // MAX_LAYOUT_PASSES is a divergence backstop, not the terminator — hitting it means child
        // metrics oscillate (a bug to fix, not a state to paper over). A real frame draw keeps a single
        // pass, preserving its next-frame correction. That is `isLayoutPass`, not `draw2D === undefined`:
        // a fully transparent subtree has its draw target dropped on a PAINT frame, and a raw check would
        // give it fixed-point convergence semantics — up to 8 passes per painted frame — for the whole
        // duration of every fade transition.
        const maxPasses = this.isLayoutPass(draw2D) && layoutChildren.length ? LayoutGroup.MAX_LAYOUT_PASSES : 1;
        // Each inner pass ends with nodeRenderingDone → updateParentRects, unioning this group's
        // rect into its PARENT — whose rects are reset once per ITS pass, not per inner pass here.
        // Without restoring them between passes, a converging layout leaves the union of every
        // intermediate position in the parent (e.g. a centered child's pre-center span ∪ its
        // centered span — a 55-tall child reporting 82.5). Snapshot before the loop and restore
        // before each retry so only the final, converged pass's union survives.
        const parentGroup = this.parent instanceof Group ? this.parent : undefined;
        const savedParentRects = parentGroup?.snapshotRects();
        // Counted locally: a nested pass (a child observer's mid-render boundingRect() on this group)
        // writes lastPassCount too, and the outer call must report its own count.
        let passCount = 0;
        for (let pass = 0; pass < maxPasses; pass++) {
            if (pass > 0 && savedParentRects) {
                parentGroup?.restoreRects(savedParentRects);
            }
            passCount = pass + 1;
            const appliedThisPass = layoutChildren.length > 0 && this.layoutDirty;
            if (appliedThisPass) {
                this.measureUnsizedChildren(layoutChildren, interpreter);
                // A pass nested in an interrupted applyLayout (a child's translation observer querying a
                // bounding rect) shares its map: each child's metrics are those of its last write.
                const nested = sgRoot.pendingLayouts.has(this);
                if (!this.appliedMetrics || !nested) {
                    this.appliedMetrics = new WeakMap<Node, LayoutMetrics>();
                }
                sgRoot.pendingLayouts.add(this);
                try {
                    this.applyLayout(layoutChildren, direction, spacings, addAfter, this.appliedMetrics);
                } finally {
                    if (!nested) {
                        sgRoot.pendingLayouts.delete(this);
                    }
                }
                this.layoutDirty = false;
            }

            super.renderNodeContent(interpreter, origin, angle, opacity, draw2D);
            // The children's rects now reflect their current translations.
            if (this.rectTranslations.size) {
                this.rectTranslations.clear();
            }

            if (layoutChildren.length) {
                this.synchronizeChildMetrics(layoutChildren, direction, appliedThisPass);
            }

            // Stop once the layout settled (or on a live frame's single pass).
            if (!this.layoutDirty) {
                break;
            }
        }
        this.lastPassCount = passCount;
    }

    /**
     * A child whose size derives from ITS OWN children (e.g. an icon `Group` wrapping a `Poster`, or
     * a nested `LayoutGroup`) reports width/height 0 until it has rendered — `getDimensions()` reads
     * its unset width field and `chooseActiveRect` finds no laid-out rect, so `applyLayout` would drop
     * it from the row total (a button's background then fits only the text, not the icon). Render such
     * a child's subtree once as a measurement pass (no `draw2D`, so nothing is drawn) to populate its
     * `rectToParent` before it is measured. Children that already know their size (Labels, sized
     * Posters, already-laid-out nodes) are skipped, so this is a no-op in the common case.
     */
    private measureUnsizedChildren(children: Group[], interpreter: Interpreter) {
        // Never prune this scoped measurement: it runs at origin [0,0] regardless of the child's
        // tree position, so cached last-layout contexts do not apply — a skip here would also
        // union the child's cached rect into this group's just-reset rects at the wrong moment.
        const wasPruning = sgRoot.pruneLayout;
        sgRoot.pruneLayout = false;
        try {
            for (const child of children) {
                const dims = child.getDimensions();
                const rectKnown =
                    child.rectToParent.width > 0 || child.rectToScene.width > 0 || child.rectLocal.width > 0;
                if (!rectKnown && !(typeof dims.width === "number" && dims.width > 0)) {
                    child.layoutNode(interpreter, [0, 0], 0, 1);
                    this.rectTranslations.set(child, this.getChildTranslation(child));
                    // The [0,0] measurement clobbered the subtree's rectToScene with origin-less
                    // values; deep-mark it so the surrounding pruned refresh re-descends and
                    // re-establishes in-tree rects instead of skipping the settled subtree.
                    child.markSubtreeStaleDeep();
                }
            }
        } finally {
            sgRoot.pruneLayout = wasPruning;
        }
    }

    /**
     * Places the children. Writing a translation runs its observers inline, and one that queries a
     * bounding rect lays this group out again from inside the loop (`Node.containsPendingLayout`).
     * Device-measured (`test/simulator/probes/layoutgroup-reentry-probe`): the observer sees the
     * later siblings unplaced, its query returns the nested layout, and this loop then carries on from
     * its own running offset with the measurements it started with, reading `itemSpacings` live — an
     * observer that changed the spacing leaves the remaining gaps at the new value and the earlier
     * ones at the old. So each target is absolute (translation at measure time plus the offset),
     * never a delta on a translation the nested pass may have rewritten.
     */
    private applyLayout(
        children: Group[],
        direction: LayoutDirection,
        spacings: number[],
        addSpacingAfterChild: boolean,
        metricsMap: WeakMap<Node, LayoutMetrics>
    ) {
        // A REJECTED cross-axis alignment abandons the layout entirely on the device — see
        // collapseChildren. Checked before anything is measured, because nothing downstream runs.
        if (this.isCrossAlignmentRejected(direction)) {
            this.collapseChildren(children);
            return;
        }

        const metricsList = children.map((child) => this.measureChild(child, direction));
        const baseTranslations = children.map((child) => this.getChildTranslation(child));
        const primaryAlignment =
            direction === "horiz" ? this.getHorizontalPrimaryAlignment() : this.getVerticalPrimaryAlignment();
        const crossAlignment =
            direction === "horiz" ? this.normalizeVertAlignment(direction) : this.normalizeHorizAlignment(direction);

        const totalPrimary = this.calculateTotalPrimary(metricsList, spacings, addSpacingAfterChild);
        const startOffset = this.computeStartOffset(direction, totalPrimary, primaryAlignment);
        let currentOffset = startOffset;

        const childCount = children.length;
        let spacingField = this.getValue("itemSpacings");

        for (let i = 0; i < childCount; i++) {
            const child = children[i];
            const metrics = metricsList[i];
            const spacing = this.getSpacingValue(spacings, i);
            const translation = baseTranslations[i];
            // Until the children render, the child's cached rect reflects the translation measureChild
            // took it to have, whatever this loop or a nested pass writes in the meantime.
            if (!this.rectTranslations.has(child)) {
                this.rectTranslations.set(child, this.assignedTranslations.get(child) ?? translation.slice());
            }
            let expectedCrossStart = metrics.crossStart;

            if (!addSpacingAfterChild) {
                currentOffset += spacing;
            }

            const positionOffset = currentOffset;

            if (direction === "horiz") {
                translation[0] += positionOffset - metrics.primaryStart;
                if (crossAlignment && crossAlignment !== "custom") {
                    const targetCrossStart = this.computeCrossPosition(crossAlignment, metrics.cross);
                    const delta = targetCrossStart - metrics.crossStart;
                    translation[1] += delta;
                    expectedCrossStart = targetCrossStart;
                }
            } else {
                translation[1] += positionOffset - metrics.primaryStart;
                if (crossAlignment && crossAlignment !== "custom") {
                    const targetCrossStart = this.computeCrossPosition(crossAlignment, metrics.cross);
                    const delta = targetCrossStart - metrics.crossStart;
                    translation[0] += delta;
                    expectedCrossStart = targetCrossStart;
                }
            }

            metricsMap.set(child, {
                primary: metrics.primary,
                cross: metrics.cross,
                crossStart: expectedCrossStart,
                primaryStart: positionOffset,
            });
            // Before the write: an observer may lay the group out again and record its own.
            this.assignedTranslations.set(child, translation.slice());
            this.setChildTranslation(child, translation);
            // A write's observer may have changed the spacing; the remaining gaps use the new value.
            const field = this.getValue("itemSpacings");
            if (field !== spacingField) {
                spacingField = field;
                spacings = this.getItemSpacingValues();
            }

            currentOffset = positionOffset + metrics.primary;
            if (addSpacingAfterChild && i < childCount - 1) {
                currentOffset += this.getSpacingValue(spacings, i);
            }
        }

        // Report the group's own bounding size so parents can measure it (e.g. a StdDlgCustomItem
        // sizing the dialog around it). The primary axis is the stacked run; the cross axis is the
        // widest/tallest child.
        const runPrimary = currentOffset - startOffset;
        const maxCross = metricsList.reduce((acc, m) => Math.max(acc, m.cross), 0);
        if (direction === "horiz") {
            this.setLayoutDimensions(runPrimary, maxCross);
        } else {
            this.setLayoutDimensions(maxCross, runPrimary);
        }
    }

    /**
     * True when the alignment field governing the CROSS axis holds the rejected (`""`) state — i.e.
     * `vertAlignment` for a horizontal group, `horizAlignment` for a vertical one. Never true unless
     * an app wrote an unrecognized value: the defaults are `left`/`top`.
     */
    private isCrossAlignmentRejected(direction: LayoutDirection): boolean {
        const fieldName = direction === "horiz" ? "vertAlignment" : "horizAlignment";
        return this.getValueJS(fieldName) === "";
    }

    /**
     * Device behavior when the CROSS-axis alignment is rejected: the group abandons layout and puts
     * every child at its own origin — no stacking, no item spacing, and the children's own
     * translations are discarded too (they measure at exactly (0,0), not at their authored offsets).
     * The primary-axis alignment is ignored even when it is perfectly valid.
     *
     * Measured, not inferred: with `layoutDirection="vert"` and a junk `horizAlignment`, both probe
     * children report offset (0,0) instead of the (0,0)/(0,12) a `left` fallback would produce; same
     * for `layoutDirection="horiz"` with a junk `vertAlignment`. A rejected PRIMARY-axis alignment
     * does not do this — it simply falls back to `left`/`top`, which the normalizers handle.
     *
     * This looks like a device bug, but reproducing it matters: an app with a typo'd alignment shows
     * a pile-up at the origin on hardware, and a simulator that quietly lays the children out neatly
     * would hide the breakage until it shipped.
     */
    private collapseChildren(children: Group[]) {
        let maxWidth = 0;
        let maxHeight = 0;
        for (const child of children) {
            this.assignedTranslations.set(child, [0, 0]);
            this.setChildTranslation(child, [0, 0]);
            const { rect } = this.chooseActiveRect(child);
            maxWidth = Math.max(maxWidth, rect.width);
            maxHeight = Math.max(maxHeight, rect.height);
        }
        // No metricsMap entries: synchronizeChildMetrics must not compare these against a laid-out
        // expectation, or a collapsed group would re-dirty every pass and burn the whole budget.
        this.setLayoutDimensions(maxWidth, maxHeight);
    }

    /**
     * The measured size of the laid-out run.
     *
     * A Roku LayoutGroup exposes **no** `width`/`height` fields — device-measured:
     * `hasField("width")` returns false and `lg.width` reads `invalid`, while
     * `localBoundingRect()` reports the real size. The engine used to publish its measurement as
     * real node fields, which meant an app reading `lg.width` got a number here and `invalid` on
     * hardware — a silent divergence that never surfaces as a crash.
     *
     * So the measurement lives here instead, surfaced through `getDimensions()`, which is what every
     * internal measurement path actually reads (`chooseActiveRect`, `measureUnsizedChildren`, and a
     * parent LayoutGroup measuring this one as a child).
     */
    private layoutWidth = 0;
    private layoutHeight = 0;

    getDimensions() {
        return { width: this.layoutWidth, height: this.layoutHeight };
    }

    private setLayoutDimensions(width: number, height: number) {
        this.layoutWidth = width;
        this.layoutHeight = height;
    }

    /**
     * Re-dirties the layout when a child no longer matches what `applyLayout` placed: size and
     * position on the applying pass, size only afterwards, so a child that moves its own content (a
     * sliding highlight) is not pulled back every frame.
     */
    private synchronizeChildMetrics(children: Group[], direction: LayoutDirection, appliedThisPass: boolean) {
        let needsRelayout = false;
        for (const child of children) {
            const actualMetrics = this.measureChild(child, direction);
            const actualSize =
                direction === "horiz"
                    ? { width: actualMetrics.primary, height: actualMetrics.cross }
                    : { width: actualMetrics.cross, height: actualMetrics.primary };
            const previousSize = this.childSizes.get(child);
            const expected = this.appliedMetrics?.get(child);

            this.childSizes.set(child, actualSize);

            if (previousSize && !this.sizesClose(previousSize, actualSize)) {
                needsRelayout = true;
            }

            if (expected && !this.metricsClose(expected, actualMetrics, appliedThisPass)) {
                needsRelayout = true;
            }
        }

        if (needsRelayout) {
            this.layoutDirty = true;
            this.isDirty = true;
        }
    }

    private measureChild(child: Group, direction: LayoutDirection): LayoutMetrics {
        if (!child.isVisible()) {
            // Mirrors Group.nodeRenderingDone's own rule ("an invisible node must not contribute to
            // the parent's bounds"), which LayoutGroup's custom measurement otherwise bypasses. A
            // hidden child's rect can be stale (Label.renderNodeContent hard-skips when invisible,
            // so its rectToParent/rectToScene/rectLocal are never recomputed) and would otherwise
            // still pass chooseActiveRect's width/height>0 gate, inflating the stack with a child
            // that draws nothing — position is irrelevant since it never renders, so the current
            // translation is reused as-is rather than a stale measured origin.
            const translation = this.getChildTranslation(child);
            return {
                primary: 0,
                cross: 0,
                crossStart: direction === "horiz" ? translation[1] : translation[0],
                primaryStart: direction === "horiz" ? translation[0] : translation[1],
            };
        }
        const { rect, cached } = this.chooseActiveRect(child);
        let originX = rect.x;
        let originY = rect.y;
        // A cached rect's origin reflects the translation the child had when the rect was computed
        // (it rendered there), NOT the child's current translation. If the app or an interrupted layout
        // pass has since moved the child, shift the measured origin by that drift so applyLayout
        // positions from the CURRENT translation plus the child's intrinsic offset — otherwise the
        // child is left at the app's translation on the managed axes (e.g. a ButtonBar label stuck
        // low), or a nested pass counts the interrupted pass's move twice. The fallback rect already
        // uses the current translation, so it needs no shift.
        if (cached) {
            const reference = this.rectTranslations.get(child) ?? this.assignedTranslations.get(child);
            if (reference) {
                const current = this.getChildTranslation(child);
                originX += current[0] - reference[0];
                originY += current[1] - reference[1];
            }
        }
        return {
            primary: direction === "horiz" ? rect.width : rect.height,
            cross: direction === "horiz" ? rect.height : rect.width,
            crossStart: direction === "horiz" ? originY : originX,
            primaryStart: direction === "horiz" ? originX : originY,
        };
    }

    private chooseActiveRect(child: Group): { rect: Rect; cached: boolean } {
        const candidates = [child.rectToParent, child.rectToScene, child.rectLocal];
        for (const rect of candidates) {
            if (
                Number.isFinite(rect.x) &&
                Number.isFinite(rect.y) &&
                Number.isFinite(rect.width) &&
                Number.isFinite(rect.height) &&
                rect.width > 0 &&
                rect.height > 0
            ) {
                return { rect, cached: true };
            }
        }

        const translation = this.getChildTranslation(child);
        const dims = child.getDimensions();
        const cached = this.childSizes.get(child);

        // A child scaled all the way to [0,0] legitimately reports a zero-size boundingRect
        // (Group.updateBoundingRects), which fails the cached-rect gate above and lands here.
        // getDimensions() reads the child's raw, scale-unaware width/height field, so fold the child's
        // own scale in before using it (scaledExtent keeps it non-negative under a mirroring scale) —
        // otherwise a fully collapsed child
        // (e.g. hidden via scale rather than the visible field) is measured at its pre-collapse size
        // and the LayoutGroup spaces siblings as if it were still full size.
        const scale = child.getValueJS("scale") as number[] | undefined;

        const rect = {
            x: translation[0],
            y: translation[1],
            width:
                typeof dims.width === "number" && dims.width > 0
                    ? scaledExtent(dims.width, scale?.[0] ?? 1)
                    : cached?.width ?? 0,
            height:
                typeof dims.height === "number" && dims.height > 0
                    ? scaledExtent(dims.height, scale?.[1] ?? 1)
                    : cached?.height ?? 0,
        };
        return { rect, cached: false };
    }

    private calculateTotalPrimary(metricsList: LayoutMetrics[], spacings: number[], addAfter: boolean) {
        let total = 0;
        const count = metricsList.length;
        for (let i = 0; i < count; i++) {
            const spacing = this.getSpacingValue(spacings, i);
            if (!addAfter) {
                total += spacing;
            }
            total += metricsList[i].primary;
            if (addAfter && i < count - 1) {
                total += spacing;
            }
        }
        return total;
    }

    private computeCrossPosition(alignment: "top" | "center" | "bottom" | "left" | "right", crossSize: number): number {
        // According to Roku spec, alignment sets the LayoutGroup's local coordinate origin
        // For center: origin is at the center, so children are positioned at -size/2
        // For left/top: origin is at the edge, so children start at 0
        // For right/bottom: origin is at the far edge, so children end at 0
        switch (alignment) {
            case "center":
                return -crossSize / 2;
            case "bottom":
            case "right":
                return -crossSize;
            default: // left or top
                return 0;
        }
    }

    private computeStartOffset(
        direction: LayoutDirection,
        totalPrimary: number,
        alignment: HorizontalPrimaryAlignment | VerticalPrimaryAlignment
    ) {
        if (direction === "horiz") {
            switch (alignment as HorizontalPrimaryAlignment) {
                case "center":
                    return -totalPrimary / 2;
                case "right":
                    return -totalPrimary;
                default:
                    return 0;
            }
        }
        switch (alignment as VerticalPrimaryAlignment) {
            case "center":
                return -totalPrimary / 2;
            case "bottom":
                return -totalPrimary;
            default:
                return 0;
        }
    }

    private getChildTranslation(child: Group) {
        const existing = child.getValueJS("translation");
        if (Array.isArray(existing) && existing.length === 2) {
            return [Number(existing[0]) || 0, Number(existing[1]) || 0];
        }
        return [0, 0];
    }

    private setChildTranslation(child: Group, translation: number[]) {
        const current = child.getValueJS("translation");
        if (Array.isArray(current) && current.length === 2) {
            if (this.nearlyEqual(current[0], translation[0]) && this.nearlyEqual(current[1], translation[1])) {
                return;
            }
        }
        child.setTranslation(translation);
    }

    private getLayoutChildren() {
        const children: Group[] = [];
        for (const child of this.children) {
            if (child instanceof Group) {
                children.push(child);
            }
        }
        return children;
    }

    /**
     * Only a stored `"vert"` lays out vertically. Every other state — `"horiz"`, or the `""` that
     * `canonicalizeDirection` leaves after a rejected write — lays out HORIZONTALLY on the device.
     *
     * That asymmetry is the counter-intuitive part, so spell it out: an untouched field keeps its
     * `"vert"` default and stacks vertically, but a field written with an unrecognized value ends
     * up empty and rows out horizontally. `<LayoutGroup layoutDirection="horz" />` is therefore a
     * horizontal row on hardware, even though `horz` is not a documented value.
     */
    private getLayoutDirection(): LayoutDirection {
        return this.getValueJS("layoutDirection") === "vert" ? "vert" : "horiz";
    }

    /**
     * The stored value is already canonical (`canonicalizeEnumField`), so this only resolves the two
     * documented context rules, both device-confirmed:
     *
     * - `custom` is a CROSS-axis-only setting. On the primary axis it falls back to `left`/`top`,
     *   exactly as Roku documents ("If the layoutDirection is horiz, custom is not a valid setting").
     * - The rejected (`""`) state falls back to `left`/`top`. Only reachable for the PRIMARY axis —
     *   a rejected cross alignment never gets here, because `applyLayout` collapses first.
     */
    private normalizeHorizAlignment(direction: LayoutDirection): HorizontalAlignment {
        const value = this.getValueJS("horizAlignment");
        if (value === "left" || value === "center" || value === "right") {
            return value;
        }
        if (value === "custom") {
            return direction === "horiz" ? "left" : "custom";
        }
        return "left";
    }

    private normalizeVertAlignment(direction: LayoutDirection): VerticalAlignment {
        const value = this.getValueJS("vertAlignment");
        if (value === "top" || value === "center" || value === "bottom") {
            return value;
        }
        if (value === "custom") {
            return direction === "vert" ? "top" : "custom";
        }
        return "top";
    }

    private getHorizontalPrimaryAlignment(): HorizontalPrimaryAlignment {
        const alignment = this.normalizeHorizAlignment("horiz");
        return alignment === "custom" ? "left" : alignment;
    }

    private getVerticalPrimaryAlignment(): VerticalPrimaryAlignment {
        const alignment = this.normalizeVertAlignment("vert");
        return alignment === "custom" ? "top" : alignment;
    }

    private shouldAddSpacingAfterChild() {
        const value = this.getValueJS("addItemSpacingAfterChild");
        return value !== false;
    }

    private getItemSpacingValues() {
        const field = this.getValue("itemSpacings");
        if (!(field instanceof RoArray)) {
            return [] as number[];
        }
        return field.getElements().map((element) => {
            const result = jsValueOf(element);
            return typeof result === "number" && Number.isFinite(result) ? result : 0;
        });
    }

    private getSpacingValue(spacings: number[], index: number) {
        if (!spacings.length) {
            return 0;
        }
        const resolved = spacings[Math.min(index, spacings.length - 1)];
        if (typeof resolved === "number" && Number.isFinite(resolved)) {
            return resolved;
        }
        return 0;
    }

    private createSpacingSignature(spacings: number[]) {
        if (spacings.length === 0) {
            return "";
        }
        const signatureValues = spacings.map((value) =>
            typeof value === "number" && Number.isFinite(value) ? value.toFixed(4) : "nan"
        );
        return `${spacings.length}:${signatureValues.join("|")}`;
    }

    private isLayoutField(fieldName: string) {
        const key = fieldName.toLowerCase();
        return (
            key === "layoutdirection" ||
            key === "horizalignment" ||
            key === "vertalignment" ||
            key === "itemspacings" ||
            key === "additemspacingafterchild"
        );
    }

    private nearlyEqual(a: number, b: number) {
        return Math.abs((a || 0) - (b || 0)) <= this.epsilon;
    }

    private metricsClose(a: LayoutMetrics, b: LayoutMetrics, comparePositions: boolean) {
        return (
            this.nearlyEqual(a.primary, b.primary) &&
            this.nearlyEqual(a.cross, b.cross) &&
            (!comparePositions ||
                (this.nearlyEqual(a.crossStart, b.crossStart) && this.nearlyEqual(a.primaryStart, b.primaryStart)))
        );
    }

    private sizesClose(a: NodeSize, b: NodeSize) {
        return this.nearlyEqual(a.width, b.width) && this.nearlyEqual(a.height, b.height);
    }
}
