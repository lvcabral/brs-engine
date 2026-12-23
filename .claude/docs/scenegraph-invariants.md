# SceneGraph invariants (`src/extensions/scenegraph/`)

Deep detail for the SceneGraph extension. Read this **before** changing node rendering,
field/observer dispatch, focus handling, `NodeFactory`/`addFields`, `Serializer.ts`, or the
lazy-field/lazy-method memory paths. Companion: [threading-and-rendezvous.md](threading-and-rendezvous.md).

## Rendering contract (`renderNode` is a template — override `renderNodeContent`)

`Group.renderNode` is a **template method and must not be overridden**. It calls `prepareRender`, derives
the node's draw translation via `getDrawTranslation`, pushes the node's `clippingRect`, and runs
`renderNodeContent` inside a `try/finally` that pops it. **A node type implements `renderNodeContent`**,
which early-returns via `updateRenderTracking(true)` when not visible, applies translation/rotation/
opacity, draws through the passed `IfDraw2D`, updates bounding rects, then calls `renderChildren(...)`
and `nodeRenderingDone(...)`.

**Why the clip lives in the template.** `clippingRect` is declared on `Group`, so every Group-derived
node inherits it, and the reference says it limits _"all drawing by this node **and** its children"_ —
so it has to bracket the node's own geometry, not just the child traversal. It used to sit inside
`Group.renderNode` and `ArrayGrid.renderNode` around `renderChildren` only, which meant (a) the ~25 node
types that override the entry point ignored their own rect entirely, and because `Rectangle`/`Poster`/
`Label` also render children, an ignored rect leaked the whole subtree; (b) even for `Group` it never
covered self-drawn geometry. Putting it in the parent's `renderChildren` instead does **not** work: eight
call sites render a child directly (`PanelSet`'s ordered panels, the grid/list item renderers,
`TargetGroup`), and `RoSGScreen` paints the Scene and the active Dialog through `paintNode` with no
parent above them. Regression: `ClippingRect.test.js`.

**Sub-invariants, each of which broke something while this was being written:**

-   **Measurement passes stay unclipped.** `pushClippingRect` no-ops without a `draw2D`, so
    `boundingRect()` still computes under a clip. Unchanged by the template, and load-bearing.
-   **The clip pops in a `finally`.** `pushClip`/`popClip` are `ctx.save()`/`ctx.restore()`, so a leaked
    clip is _permanent canvas state_ — every later frame draws inside it. Arbitrary app BrightScript runs
    inside the bracket (an item component's `init()`, a field observer), so the pop cannot be a plain
    trailing statement. Same reasoning for the four inner clip brackets that are not the template's:
    `ArrayGrid.renderItemClipped`, `RowList.renderSingleRow`, `ScrollableText`, `ScrollingLabel`. Backstop:
    `IfDraw2D.resetClips()` in a `finally` around the per-frame paint in `RoSGScreen`, so one bad frame
    cannot poison the next.
-   **Every node positions its drawing through `getDrawTranslation`.** Nothing may compute its own
    `drawTrans` inline — if it did, the clip position could drift from the paint position. `rotateTranslation`
    now appears only in `Group.getDrawTranslation` (plus one unrelated use in `MonospaceLabel`).
-   **An inherited rotation rotates EVERY node type's own translation.** **Device-measured** (Streaming
    Stick / Roku OS 15.2, probe `test/simulator/probes/layout-measure-probe` case `R`): two identical hosts rotated 90° with
    a child translated `[100, 0]` put the child at the same rotated position whether that child is a
    `Group` or a `Rectangle`. The engine used to rotate for 18 renderable types but not for `Group` or the
    keyboard/text-entry containers — a `rotatesDrawTranslation()` hook that this measurement removed. The
    two behaviors are identical whenever the inherited angle is 0, which is why the split survived so
    long. Regression: `RotatedTranslation.test.js`.

    A _container's_ extent under rotation (a `Group` wrapping a 20×20 marker under a 90°-rotated host:
    device scene y = 200) and a rotated Group's own `boundingRect()` (issue #1260) are right since PR #1291
    re-derived container rects from `rectLocal`. Regression: the #1260 cases in
    `InheritParentTransform.test.js`.

-   **The visibility gates stay inside each `renderNodeContent`.** They differ per node type (soft skip for
    containers, hard skip for renderables, hidden-extent measurement for grids) — see the
    visibility-vs-measurement rule below. Only the cheap `isVisible()` guard on the _push_ lives in the
    template.
-   **A node that self-translates during layout must do it in `prepareRender`.** The template derives
    `drawTrans` before the content hook, so a node whose layout assigns its own `translation` would
    otherwise get a clip at its pre-layout position. `StandardDialog.layoutStandardDialog` recenters the
    dialog, so its relayout gate lives in `prepareRender` — and because the four `Standard*Dialog`
    subclasses build content that _drives_ that layout, their preambles moved into chained
    `prepareRender` overrides too. Getting this order wrong sizes a dialog from stale content
    (regressions in `StandardDialogNodes.test.js` caught exactly that).
-   **Subclass delegation calls `super.renderNodeContent`, never `super.renderNode`** — the latter would
    push the clip a second time. `LayoutGroup` matters most: it calls super inside a convergence loop, so
    the mistake shows up as N clips per pass.

External node types registered via `SGNodeFactory.addNodeTypes` may still override `renderNode`; they
simply bypass the clip, exactly as every node did before.

### Scale, rotation and the pivot (`scaleRotateCenter`)

Device rules (probe `test/simulator/probes/group-scale-probe`, both pages): `localBoundingRect` leaves out
the node's own scale and every ancestor's, **renderables included** (a 200x200 Rectangle scaled 0.5
reports local 200x200); `boundingRect` adds the node's own translation/scale/rotation; a node with no
rotation and no scale of its own is **not moved by its pivot**, even under a rotated parent; and node
types that place their own content (grids, TargetGroup, PanelSet) scale all of it around their
translation. How the engine composes that, each part of which broke something during PR #1291:

-   **Two anchors, not one.** `getDrawTranslation` is the node's unrotated local origin — where text and
    grid items are placed from. A draw that turns around `x + scale * center` (`doDrawRotatedRect`,
    `doDrawRotatedBitmap`, the Effect clip, `transformLocalRect`) must start at the pivot anchor instead
    (`SGUtil.pivotAnchor`; nodes get their draw rect from `getPivotDrawRect`), which differs only under an
    inherited rotation. Folding the pivot shift into `getDrawTranslation`
    fixed Rectangles and moved every Label/grid ~120 px under a rotated parent.
-   **`updateBoundingRects` takes the UNSCALED box at the draw translation** (plus outsets) and applies the
    node's own transform itself (`placeLocalRect`). Do not pass a pre-scaled rect: `rectLocal` would carry
    the node's own scale, and children (whose `rectToParent` is in local units) would union into it in a
    different unit.
-   **The node's own rotation is `rotation - inheritedAngle`**, with `inheritedAngle` stashed by the
    `renderNode` template. A node type that ignores its own rotation passes the inherited angle and is then
    placed unrotated — consistent with how it draws.
-   **A node's scale reaches its descendants as a scale frame** (`withScaleFrame`: canvas transform via
    `IfDraw2D.pushScaleFrame` + `sgRoot.sceneMap` for scene rects), opened by `Group.renderChildren`. A node
    type that places children itself overrides `renderChildNodes`, never `renderChildren` (PanelSet,
    PosterGridItem), and
    one that draws items outside `renderChildren` runs them inside the frame (ArrayGrid around
    `renderContent`, TargetGroup around its items) and returns `[1,1]` from `contentScale` so its own draw
    helpers don't scale a second time.
-   **The frame is on the clip stack.** Child traversals run app BrightScript and push clips; a plain
    `pushScale`'s `ctx.restore()` would pop a leaked inner clip instead of itself and leave the scale on the
    canvas for every later sibling. `pushScale` stays for synchronous, JS-only brackets (text draws).
-   **Screen-edge culling inside a frame uses `visibleSceneRect()`**, the screen mapped into the current
    drawing units — testing `sceneRect` directly dropped rows a scaled list still shows on screen.
-   **Child unions are cheap.** A container's `rectToParent`/`rectToScene` are re-derived from `rectLocal`
    after its children, and a grid's or TargetGroup's after its items (`rederivesBounds`), so those children
    only union into `rectLocal`; a renderable parent's
    transform is reused from its own `placeLocalRect` (`placedTrans`/`placedScale`/...) rather than read
    again per child. Regressions: `ScaleRotateFrame.test.js`, `Rectangle.test.js` ("Group scale…"),
    `IfDraw2D.test.js` (`pushScaleFrame`).

### `inheritParentTransform = false` — detached drawing, quirky reporting

Device rules (probe `group-scale-probe` page 3, Roku OS 16): the node draws in scene space with only its
own translation/scale/rotation/`clippingRect`; an **ancestor's clip still applies**; opacity is still
inherited. But it **reports** `boundingRect()` = `sceneBoundingRect()` = its `localBoundingRect()`
(ignoring even its own transform), its parent unions that local rect, and its **descendants** report
`sceneBoundingRect()` as if nothing were detached. `renderTracking` follows the drawn position. How the
engine does it, and what must not be "simplified":

-   **Drawing is reset in the `renderNode` template** (`renderDetached`): origin `[0,0]`, angle 0,
    `sgRoot.sceneMap` identity, and the canvas transform reset with `IfDraw2D.pushTransformReset` (a
    clip-stack frame, popped with `popScaleFrame`). That is sound because the canvas transform is
    always exactly `sceneMap` over an identity base — on the screen and on MaskGroup's offscreen bitmap —
    so no reset is pushed under the identity map, and clips survive because canvas clips are fixed in
    device space.
-   **The quirks are reporting-only.** `rectToParent`/`rectToScene` keep the rects the node is _drawn_ with:
    `renderTracking`, LayoutGroup sizing (`chooseActiveRect`) and pruning read them, and the device lays out
    and tracks a detached node by where it is. Only `Group.getBoundingRect` (the BrightScript surface) and
    the parent's union in `updateParentRects` apply the device's reporting. Swapping the stored rects
    instead breaks tracking (D5) and LayoutGroup placement (D11). A descendant's reported scene rect is
    its drawn `rectToScene` taken through the origin/angle/scene map each detached ancestor was entered
    with (`detachedFrom`) — never re-derived from ancestors' `translation` fields, which misplaces
    children a container positions itself (grid items, TargetGroup). An empty detached node reports
    `{0,0,0,0}`, not its unset `{Inf,...}` local rect. So does any Group's `localBoundingRect()` with
    nothing visible to measure (no children, or only invisible ones): a layout pass starts `rectLocal` at
    `{Inf,...}` and leaves it there, which `unionRect` reads as empty, but it must never reach
    BrightScript. An app that sizes a button row from a button whose children stay hidden until it measures
    its label otherwise computes a width of Infinity and places the row at -Infinity (`HiddenMeasure.test.js`;
    attached case not device-probed). Inside the engine, `{Inf,...}` after a pass means "measured, nothing
    visible", not "unmeasured" (that is the `{0,0,0,0}` default): don't add `isFinite` guards to the
    measured-yet checks (`LayoutGroup.measureUnsizedChildren`, `Node.getBoundingRect`'s mid-render test).
    `measureStale` already re-measures one that changed, and the guards only re-measure unchanged empty groups.
-   **The per-node read is gated by `Field.transformDetachUsed`**, raised by any `inheritParentTransform`
    field that ever holds false (both `Field` value assignments — so clones, aliases and cross-thread
    writes are covered). Until then the render path pays one static boolean read per node; reading the
    field on every node measured ~4% on a 2.5k-node pass. The template caches the flag per pass in
    `detached` for `updateParentRects`.

Regressions: `InheritParentTransform.test.js`, `IfDraw2D.test.js` (`pushTransformReset`).

**Layout passes are pure (docs/scenegraph-layout-passes.md).** `Node.layoutNode` /
`Node.paintNode` wrap `renderNode`, setting `sgRoot.renderPass`; `Node.isPaintPass(draw2D)` is the
gate. A `renderNode` call with no `draw2D` (a bounding-rect refresh, `measureUnsizedChildren`)
must be **idempotent and clock-free**: no `Date.now`/`performance.now` reads (use `sgClock`, which
tests replace via `setSource`), no field writes that aren't a pure function of layout state, no
`sgRoot.makeDirty()`, no popups/focus moves/postMessage. Time-driven nodes (BusySpinner,
ScrollingLabel, TextEditBox, TrickPlayBar, Video, DynamicKeyGrid, TimeGrid) advance state only
under `isPaintPass` and render stored state otherwise — regressions: `LayoutPurity.test.js`,
`BusySpinnerClock.test.js`, `ScrollingLabelClock.test.js`. This purity is what makes **pruned
refreshes** sound: `refreshLayoutFromRoot` skips subtrees whose `subtreeStale` is false under an
unchanged origin/angle/opacity context (`Group.skipSettledLayout`). Invariants, each learned from
a real-app divergence: a skipped child still hands its cached rect up (`updateParentRects`); the
stale mark is cleared **before** a node's pass (writes made inside it must survive) and **only by
the pruned refresh itself** — scoped `[0,0]` measurements (`measureUnsizedChildren`, the
mid-render fallback, detached-root `getMeasured()`) must not clear marks or record skip contexts,
and after clobbering a subtree's `rectToScene` with origin-less values they must
`markSubtreeStaleDeep()` so the refresh re-descends; `Group.isDirty = true` routes through a
setter that also stale-marks; `ContentNode.makeDirty` hops the field boundary to stale-mark the
consuming node (content trees aren't parented into the render tree); and LayoutGroup restores its
**parent's** rects between convergence passes (each inner pass unions into the parent — without
the restore, a re-centered child leaves both positions in every ancestor's union). Regressions:
`LayoutPruning.test.js` (including the two real-app scenarios) and the pruned-vs-`BRS_PRUNE_DISABLE=1`
CLI comparison in `test/cli/cli-scenegraph.test.js`. `BRS_PRUNE_DISABLE=1` turns pruning off (field
debugging). LayoutGroup converges to a fixed point on layout passes (`MAX_LAYOUT_PASSES` is a
divergence backstop only) — regression: `LayoutConvergence.test.js`. Its expected child metrics
(`appliedMetrics`) persist from the last `applyLayout`, never reset per pass: a child observer that calls
`boundingRect()` mid-paint re-enters the group's own render, and both that pass and the resumed one must
see a child that grew since. Only the applying pass compares positions; later passes compare sizes, so a
child animating its own content is not pulled back each frame. Every child-list mutation dirties the
layout through `recordChildChange` (a replace or reorder keeps the count) — regressions:
`LayoutGroupRelayout.test.js`, `layoutgroup-reentrant-measure-app` in `cli-scenegraph.test.js`.

**Re-entry from inside `applyLayout`** (a child's `translation` observer querying `boundingRect()` on the
group or an ancestor, issue #1349). Device-measured, OS 16.1, `test/simulator/probes/layoutgroup-reentry-probe`:
the observer runs inline mid-placement (later siblings still unplaced); its query lays the group out again
(even nested inside another watcher's query) and returns that layout; then the interrupted loop **carries on
from its own running offset**, with its start-of-pass sizes and start offset but `itemSpacings` read live, and
nothing re-lays it out. An observer that changed the spacing therefore leaves mixed gaps on the device (c9/c10),
and the engine reproduces them. Load-bearing pieces:

-   **Targets are absolute**: translation at measure time plus the offset, never a delta on the current
    translation (the nested pass may have rewritten it — that was the double shift).
-   **`rectTranslations`** records the translation a child's cached rect was computed at, from the moment
    `applyLayout` moves it (or `measureUnsizedChildren` measures it) until the children next render, when it
    is cleared (so a clean frame does no work); `measureChild` shifts by the drift from it, falling back to
    `assignedTranslations`, so a nested pass doesn't count the interrupted pass's unrendered moves twice.
-   **One `appliedMetrics` map per layout**, shared by nested passes, written just before each translation
    write: each child's expectation is its last write, so `synchronizeChildMetrics` doesn't "fix" the
    device's result. `assignedTranslations` is likewise set before the write.
-   **`sgRoot.pendingLayouts`** holds groups inside `applyLayout`. A query on one or an ancestor
    (`Node.containsPendingLayout`) always re-measures, bypassing the `sgRoot.measuring` guard (restored, not
    cleared, on exit); the walk stops at `hostsItemComponents()` nodes (ArrayGrid, TargetGroup) so a grid
    is never re-rendered from its own item creation. The queried node is mid-render, so its own rects are
    restored and the query gets a copy (`measureAroundPendingLayout`).

Not replicated: with two watchers the device also re-runs the observers a few times with the watcher
momentarily at `[0,0]`. Regression: `layoutgroup-reentry-app` in `cli-scenegraph.test.js`.

**Visibility vs. measurement:** plain containers (`Group`, `LayoutGroup`, `MaskGroup`) do their
invisible early-return through `Group.skipRender(draw2D)`, which lets a **measurement pass** (a render
with no `draw2D` — `getBoundingRect`'s refresh) traverse them when invisible: on Roku, layout/bounding
rects are independent of visibility, and apps measure UI under a hidden ancestor before revealing it. A
measured invisible container propagates opacity 0 and does not union into its parent's bounds.
Renderable/complex nodes (Poster, Label, ArrayGrid, …) keep the hard skip so hidden UI never loads
textures or creates item components. Regression:
`test/extensions/scenegraph/HiddenMeasure.test.js`.

**A fully transparent subtree is DEGRADED to a layout traversal on paint, not returned from**
(in the `renderNode` template right after `prepareRender`: it sets `draw2D = undefined` and falls
through). Apps commonly hide UI with `opacity = 0` rather than
`visible = false`, and the engine used to paint such a subtree in full — every draw call issued,
invisibility resting _entirely_ on the final `ctx.globalAlpha` write. That made any lost alpha
downstream leak a full-strength draw over the visible screen: a grid with
`focusFootprintBlendColor = 0x00000000` painted a solid black focus frame across the screen, because
`setContextAlpha`'s truthiness guard dropped the alpha of the one color whose packed value is falsy
(`IfDraw2D.setContextAlpha` now checks `!== undefined` — one of several defects in that area; see
_Blend colors_ below. Regression: `test/extensions/scenegraph/BlendColorAlpha.test.js`). Per the Group
reference, `opacity` 0 puts
`renderTracking` in the same `"none"` bucket as `visible = false`, which paint already hard-skips.
Load-bearing details, in order of how easily each is broken:

-   **Degrade, never early-return.** An early return cannot hand the parent a rect the subtree never
    computed: a node faded out _before it ever laid out_ has a `{0,0,0,0}` `rectToParent`, which
    `unionRect` treats as finite and unions in, inflating every ancestor's bounds toward that node's
    translation and leaving them wrong for every later frame (measured: paint reported a parent 100px
    wider than a layout pass over the same tree). Dropping `draw2D` instead computes exactly the rects a
    layout pass would, by construction, because **every** draw call in every node goes through
    `draw2D?.` — and each descendant still reaches its own `nodeRenderingDone`, so `renderTracking` is
    right for the whole subtree, not just its root. Any future node type that draws through a captured
    non-optional draw target would silently break this.
-   **The gate multiplies in the node's OWN `opacity`.** The accumulated value the template receives has
    only the _ancestors'_ opacity folded in — each `renderNodeContent` folds its own in later
    (`Group.ts` `opacity = this.isVisible() ? opacity * this.getOpacity() : 0`). Testing the incoming
    value alone still painted a node that is itself `opacity = 0`, which is the common case of an app
    fading one widget out.
-   **Paint only (`draw2D !== undefined`).** A layout pass has no draw target to drop, and
    `renderNodeContent` _deliberately_ propagates opacity 0 through measurement (the rule above), so UI
    under a faded-out ancestor keeps computing bounding rects.
-   **`isDirty` stays set** — `nodeRenderingDone` only clears it when `draw2D` is present, so a
    transparent subtree stays dirty and repaints on reveal.
-   **After `prepareRender`, before the clip** — `StandardDialog` self-centers there, and `prepareRender`
    still sees the real `draw2D`.
-   **Exactly `=== 0`, not `<= 0`.** A negative accumulated opacity currently draws _fully opaque_
    (`resolveBlitStyle` treats `opacity < 0` as "no opacity given") — its own unmeasured divergence, not
    to be changed silently here.

Because the traversal continues, `sgRoot.renderPass` is still `"paint"` and `isPaintPass()` stays true:
time-based state and grid item creation behave exactly as before, so nothing is deferred to the reveal
frame. Only the drawing is suppressed. Regression:
`test/extensions/scenegraph/TransparentPaintSkip.test.js`.

### A suppressed paint is not a layout pass — the two families of `draw2D` check

Dropping `draw2D` makes a suppressed paint **look like a layout pass** from inside a node, so
`sgRoot.paintSuppressed` is set around the degraded traversal (saved/restored in a `finally`, so nesting
is correct and an app exception cannot strand it). Every `draw2D`-presence check falls into one of two
families, which want _opposite_ answers here:

| family                       | the question actually asked     | ask                         |
| ---------------------------- | ------------------------------- | --------------------------- |
| **can I issue a draw call?** | is there anywhere to draw?      | `draw2D` directly           |
| **is this a layout pass?**   | may I do layout-pass-ONLY work? | `Node.isLayoutPass(draw2D)` |

The first family is already right by construction — a suppressed subtree genuinely has nowhere to draw —
and includes three sites where the raw check is **load-bearing**: `nodeRenderingDone` must leave
`isDirty` set (else a revealed subtree never repaints), `Video`'s own `isDirty` clear, and `MaskGroup`'s
fallback guard, whose offscreen path would allocate a scene-sized bitmap and build a **real** `IfDraw2D`
over it — re-injecting a live draw target into a subtree the template just decided must not paint. Do
not "modernize" those to `isLayoutPass`.

The second family is the one that broke: three sites did layout-pass work on painted frames for every
faded-out subtree, i.e. throughout every fade transition. `LayoutGroup` ran up to `MAX_LAYOUT_PASSES`
fixed-point convergence passes instead of the single pass a real frame gets (measured: 8 vs 1);
`ArrayGrid` ran `measureHiddenExtent` for a hidden grid, which is not a pure measurement — it refreshes
content — in the path whose whole purpose is suppressing work; and `StdDlgCustomItem` stopped requesting
a relayout, leaving a faded dialog item stuck mid-layout until something else dirtied it.

**`layoutNode` clears the flag as well as setting `renderPass`.** A real layout pass _started from inside_
a suppressed paint must not inherit the suppression, and that is reachable on every fade:
`getBoundingRect`'s mid-render fallback and `LayoutGroup.measureUnsizedChildren` both call `layoutNode`
from within the paint traversal, so an app observer or an item component's `init()` measuring during the
frame hits it. Without the clear, a hidden grid's mid-frame `boundingRect("toScene")` returned
`{0,0,0,0}` under a faded ancestor where the opaque tree gave the real rect, and a mid-frame
`layoutNode` on a `LayoutGroup` capped convergence at one pass, handing back a pre-convergence size.
`paintNode` needs no such clear — it always has a `draw2D`, so `isLayoutPass` is false there regardless.

`isLayoutPass` is **not** the negation of `isPaintPass` and the two must not be collapsed: `isPaintPass`
is deliberately true for a direct `renderNode(..., draw2D)` regardless of context, and stays true inside
a suppressed subtree (that is what keeps time-based state and grid item creation unchanged). A
`renderPass` enum value was rejected instead: suppression is a _subtree_ property while `renderPass` is
set once per traversal root, and mutating it mid-traversal breaks the two-valued contract
`LayoutPaintSeam.test.js` pins. A null-object `IfDraw2D` was rejected too — it inverts the whole first
family, starting with `isDirty`.

### `renderTracking` changes only on painted frames

DEVICE-MEASURED (OS 16.1, `test/simulator/probes/render-tracking-detached-probe`, cases T and A–I):
`renderTracking` reflects what the last frame drew, and changes only when a frame is painted.

-   **Gate: `sgRoot.renderPass === "paint"`.** `layoutNode` switches it to `"layout"`, so no layout pass
    tracks: not `boundingRect()` on a detached node (A–C), not one on an attached node before its first
    frame (F), not the scoped mid-render fallback or `measureUnsizedChildren`. `Group.updateRenderTracking`
    checks it (`Scene` reuses it through its `renderTrackingStatus` override). Why it matters: a button that measures its label before its
    owner appends it, then waits for `renderTracking = "full"` to report itself ready, never saw the
    change once a measurement had already written `"full"`. Consequence: whatever a layout pass used to
    settle must be settled by paint, which is why the next two rules exist.
-   **Enabling reports `"none"`, disabling `"disabled"`, immediately, on any thread, BEFORE the
    `enableRenderTracking` notification** (`Group.setValue` → `applyRenderTrackingEnabled`), so
    the field's own observers read the new status (G, T). The first painted frame then moves `"none"`
    to `"full"`/`"partial"`.
-   **A hidden node's descendants report `"none"` on the next frame (I).** Paint stops at a hidden node,
    so `Group.trackHiddenSubtree` (end of the `renderNode` template, painted frames only) clears the
    subtree once per hide (`hiddenTrackingCleared`, re-armed when painted visible). A fully transparent
    subtree needs nothing: paint degrades to a traversal at opacity 0 and each node reports `"none"`.
-   **Removal reports `"none"` on the next frame, after that frame's paint (E, H, T).** `Group.removeParent`
    and `sgRoot.removeDialog` (dialog closed or replaced) queue the subtree; `RoSGScreen` runs
    `sgRoot.flushDetachedTracking()` after painting (the device reports the frame's new `"full"` before the
    removed `"none"`), and while SceneGraph is suspended, and `setScene` runs it too. A node still
    `isOnDisplay()` at flush time is skipped: attached under the scene with no hidden or transparent
    ancestor, or the current dialog. A closed StandardDialog keeps the scene as its parent without being
    one of its children, which is why `isOnDisplay` checks membership at every step. Only Groups are
    queued and reset, so a custom field named `renderTracking` on a plain Node is never touched.
-   **`sgRoot.renderTrackingUsed`** gates the queue and the hidden-subtree walk. It is set by the
    enable hook and by `updateRenderTracking`, because a Task-built node reaches render through the
    Serializer's silent writes and never runs the hook there (T).

**Known difference:** within one frame the device fires a parent's event before its child's (H, I);
the engine fires the child's first, since tracking is written in `nodeRenderingDone` after the children.

Regression: `test/extensions/scenegraph/RenderTrackingDetached.test.js`.

## Blend colors: a tint is a MULTIPLY, and "no blend" has five spellings

Two independent defects here **cancelled for the default value only**, which is why neither showed up
until a transparent blend color forced the guard open.

**A tint is a true per-channel multiply, not a canvas `multiply` composite.**
`RoBitmap.getRgbaCanvas` used `globalCompositeOperation = "multiply"`, but canvas's `multiply` is the
W3C _blend_ formula: over a semi-transparent backdrop it is `Co = (1-ab)*Cs + ab*Cb*Cs`, which drags the
result **toward** the tint by `(1-ab)` instead of multiplying by it. It is only a true multiply where
the source is fully opaque. Measured on a source pixel `rgba(200,100,50,128)`:

|                      | raw            | WHITE tint                | GREY `0x808080`     |
| -------------------- | -------------- | ------------------------- | ------------------- |
| composite (old)      | `[198,100,50]` | `[226,178,152]`           | `[114,88,76]`       |
| per-channel multiply | `[198,100,50]` | `[198,100,50]` — identity | `[98,48,24]` — half |

So opaque white was **not** an identity (every antialiased edge and soft shadow shifted toward the
tint), and a real tint came out _lighter_ than the source it was meant to darken. Now an `ImageData`
pass, with an `r=g=b=255` short-circuit so an all-white tint is byte-identical even if a sentinel slips
through. Alpha stays untouched — the color's alpha is the blit transparency (`globalAlpha`), never the
tint strength (#935).

**"No color blending" is normalized in the extension, never in core.** The reference defines the case
by _value_ ("If set to the default, 0xFFFFFFFF, no color blending will occur"), but a `type: "color"`
field can hold five spellings of it: `undefined`, **`-1`** (what `convertHexColor`'s `| 0` actually
stores, and what reaches production), `0xffffffff`, `0x7fffffff` (`new Int32(0xFFFFFFFF)` clamping),
and `NaN`. `SGUtil.normalizeBlendColor` maps all of them to `undefined`. Note `-1` triples as opaque
white, `convertHexColor`'s parse-failure sentinel, and `NodeFactory`'s "no declared default" — all
three want the same answer here, so the collision (documented at `nodes/Node.ts` `resolvePaletteColor`)
does not need resolving for this to be correct.

It must **not** move into `IfDraw2D`: a BrightScript app calling `drawObject(x, y, bmp, -1)` means
"tint with opaque white" and must keep meaning it. The Callables already map `BrsInvalid` to
`undefined`, so core has a clean two-state world. Only two call sites are needed —
`Group.drawImage` and `Poster.renderNodeContent` — because every other node draws through
`Group.drawImage`. `Poster` needs its own because `loadDisplayMode="scaleToZoom"` goes **straight** to
`doDrawCroppedBitmap`, and that unscrubbed path tinted every poster at the default.

**The tint and the blit alpha are resolved separately** (`resolveBlitStyle` → `{rgba, alpha}`). Packing
them into one integer forced a base color to exist whenever an opacity was given, and the old
`rgba ?? 0xffffffff` **fabricated** opaque white — re-injecting the sentinel the caller had just
resolved away. Every partially transparent image drawn at `opacity < 1` therefore took the tint path and
faded toward WHITE rather than merely fading (measured drift `[+29,+77,+103]`), and paid for a
`getRgbaCanvas` allocation per fade frame. `NaN` is "no color" in both predicates now; it used to mean
"skip the tint" to `getCanvasFromDraw2d` and "alpha 0" to `setContextAlpha`, making a NaN blend color an
_invisible_ draw instead of an untinted one. Regressions:
`test/extensions/scenegraph/BlendColorAlpha.test.js`, `Poster.test.js`, `SGUtil.test.js`.

**A tinted region draw tints only a padded area of its bitmap** (`RoBitmap.getAreaTint`): the region plus
32px each side, aligned to a 32px grid, so filtering and mipmaps see the same neighbours as a draw from the
whole tinted bitmap. Output is identical to the whole tint **except** smooth draws at a fractional scale
(scaled, rotated, transformed), where sampling from the area's origin can round a channel by 1 (under 0.05%
of pixels; `test/simulator/probes/region-tint-perf-probe`). That drift is accepted. The whole bitmap is
still tinted when it already has that tint or drew with it within the last second, for wrapping regions or
ones over 1/4 of the bitmap, for smooth draws scaled below 1/32 (mipmaps would sample past the padding), and
when a new area would not fit next to the areas in use. In that last case it must **not** evict an active
area: a game cycling through more tiles than fit would then re-tint every tile every frame. Only idle areas
are released. The "drew with it lately" rule keeps a bitmap redrawn every frame from repainting each area
**and** the whole tint per frame once it falls back. All of a bitmap's area copies share one
`AREA_MAX_PIXELS` budget (`TintGroup`, half the global budget), and like a whole surface's first copy, area
first copies stay out of the global budget, so an atlas cannot take the copies other surfaces rely on. Regressions: the area-tint block in
`test/brsTypes/components/RoBitmap.test.js`.

## `LayoutGroup.layoutDirection` is an enum, and its rejected state is HORIZONTAL

**Device-measured** (probe channel: `Samples/layoutgroup-probe`, 12 spellings × XML-attribute and
runtime-write paths × 3 passes — every row agreed). Roku does **not** treat `layoutDirection` as free
text:

| Written                                         | Reads back | Lays out  |
| ----------------------------------------------- | ---------- | --------- |
| never written                                   | `"vert"`   | **vert**  |
| `horiz` / `HORIZ` / `Horiz`                     | `"horiz"`  | horiz     |
| `vert`                                          | `"vert"`   | vert      |
| `horz`, `horizontal`, `vertical`, `bogus`, `""` | `""`       | **horiz** |

Two counter-intuitive consequences, both easy to "simplify" away:

1. An unrecognized value is **rejected, not stored-and-ignored** — the field reads back as `""`, and a
   rejected write **clobbers** a previously valid one (`horiz` then `horz` → `""`).
2. That empty state lays out **horizontally**, while the untouched `"vert"` default lays out
   vertically. So `<LayoutGroup layoutDirection="horz" />` is a horizontal row on hardware. Do **not**
   "fix" `getLayoutDirection` to fall back to the documented `vert` default — that silently stacks real
   apps' menu bars (this is exactly the bug that prompted the probe).

`horizontal`/`vertical` are **not** aliases, despite reading like the obvious long forms; the engine
used to accept them and mapped `vertical` → vert, the opposite of hardware. The field canonicalizes on
every write path through `FieldModel.normalize` (see "Option string fields normalize in the `Field`"), so
`getLayoutDirection` only has to ask whether the stored value is `"vert"`. `ButtonGroup` extends
`LayoutGroup` and inherits all of this while keeping its `vert` default. Regression:
`test/extensions/scenegraph/LayoutDirection.test.js`.

## `horizAlignment`/`vertAlignment` are the same enum — and a rejected CROSS value collapses the layout

**Device-measured** (probe channel: `Samples/layoutalign-probe`, 48 cases — 12 spellings × the four
`layoutDirection`/field combinations × 3 passes; the engine now reproduces all 48 rows exactly).

Storage works exactly like `layoutDirection` (an `optionNormalizer` per field): documented values
(`left`/`center`/`right`/`custom`, `top`/`center`/`bottom`/`custom`) match case-insensitively and store
lowercase; anything else is rejected to `""`; a rejected write clobbers a valid one. A value belonging
to the **sibling** field is rejected too (`horizAlignment = "top"` → `""`), so the two fields do **not**
share one value table.

Geometry, however, splits by axis — and this is the part that is not guessable:

| Stored value     | Field governs the PRIMARY axis             | Field governs the CROSS axis        |
| ---------------- | ------------------------------------------ | ----------------------------------- |
| documented value | aligns the whole run                       | aligns each child independently     |
| `custom`         | falls back to `left`/`top` (as documented) | honors each child's own translation |
| rejected (`""`)  | falls back to `left`/`top`                 | **collapses: every child at (0,0)** |

The collapse (`collapseChildren`) is the surprise: a rejected cross-axis alignment makes the device
**abandon layout entirely** — no primary-axis stacking, no item spacing, and the children's own
translations are discarded (they land at exactly `(0,0)`, not at their authored offsets), even though
the primary-axis alignment is still perfectly valid. It is almost certainly a device bug, but the
engine reproduces it deliberately: an app with a typo'd alignment piles its children on the origin on
hardware, and a simulator that quietly laid them out neatly would hide that until it shipped.

Two implementation notes: `applyLayout` must check `isCrossAlignmentRejected` **before** measuring
anything (nothing downstream runs), and `collapseChildren` must write **no** `metricsUsedThisPass`
entries — zeroed expectations compared against real child sizes would re-dirty the layout on every
pass and burn the whole `MAX_LAYOUT_PASSES` budget. Regression:
`test/extensions/scenegraph/LayoutAlignment.test.js`.

## A LayoutGroup has NO `width`/`height` fields — read `getDimensions()`

**Device-measured** (`Samples/layoutspacing-probe`): on a real LayoutGroup `hasField("width")` and
`hasField("height")` are **false** and `lg.width` reads `invalid`, while `localBoundingRect()` reports
the correct size. Roku declares neither field on `Group` or `LayoutGroup`.

The engine used to publish its measurement by writing real `width`/`height` fields (`setValueSilent`
creates a field that does not exist), so an app reading `lg.width` got a number here and `invalid` on
hardware. The measurement now lives in the private `layoutWidth`/`layoutHeight` and is surfaced by
overriding **`getDimensions()`**.

So: **never read a LayoutGroup's size with `getValueJS("width")`** — use `getDimensions()`, which
works for every node type (`Group.getDimensions` reads the fields; `LayoutGroup` overrides). This bit
`StdDlgCustomItem.measureContentHeight`, which measured its children with the raw field and silently
sized a dialog to 0 around a LayoutGroup once the fields went away. Regressions:
`test/extensions/scenegraph/LayoutAlignment.test.js` (field absence) and the
`StdDlgCustomItem` case in `StandardDialogNodes.test.js`.

## `itemSpacings` — the last entry repeats, extra entries are dropped

**Device-measured** (`Samples/layoutspacing-probe`, three children, all rows reproduced):

-   The **last entry repeats** for every gap past the end of the array, so `itemSpacings="[4]"` spaces
    _every_ gap by 4. Apps rely on this constantly; it was an assumption in `getSpacingValue` until the
    probe confirmed it.
-   Entries **past the last gap are dropped** — `[4,9,15]` with three children lays out exactly like
    `[4,9]` and produces the same group size. No trailing space is added, which matters because the
    group's measured size is what parents lay out against.
-   Negative spacings **overlap** (not clamped); fractional spacings are used **as-is** (not rounded).
-   With `addItemSpacingAfterChild=false` the space is inserted **before** each child _including the
    first_, so the whole run shifts by `spacings[0]` and the gaps come from the _following_ entries
    (`[4,9]` → run starts at 4, both gaps 9). A third entry is then genuinely used (`[4,9,15]` → gaps
    9, 15) where the `true` case would have dropped it.

Regression: `test/extensions/scenegraph/LayoutSpacing.test.js`.

## XML `<interface>` field redeclaration — system vs. XML-defined (`addFields`)

When `addFields` builds a custom component's fields, a `<field>` whose name already exists is handled by
**who defined the existing field**:

-   Inherited from a **built-in base type** (`Group`, `Poster`, `Label`, …) → a **system** field
    (`field.isSystem()`, set by `registerDefaultFields`). DEVICE-MEASURED
    (`test/simulator/probes/poster-displaymode-probe`): a device **ignores the whole `<field>`** without an
    error. Its `value` is not applied (opacity stays 1, a redeclared `loadDisplayMode` reads `noscale`), its
    `type` doesn't change the field, and its `onChange` is never attached. The fields declared after it are
    still added, so `addFields` skips it with `continue`, not `return`.
-   Defined in an **ancestor XML component's** `<interface>` → _not_ system (added via `addNodeField`,
    `system=false`). Redeclaring it **is** a genuine duplicate: `addFields` writes
    `Attempt to add duplicate field "…"` to `BrsDevice.stderr` and **returns early**, so trailing fields in
    that component are never added (they read back `invalid`). A device goes further and fails to create
    the component at all (`CreateObject` returns `invalid`); the engine doesn't reproduce that yet.

A ContentNode's hidden metadata fields are system fields too, but `Node.declareField` swaps one an XML
interface declares for a non-system field with the XML's type, value and onChange. So redeclaring it again in a
derived component is a duplicate, as on a device (`field-append-probe`). An alias to a child's metadata un-hides
it (`addNodeFieldAlias`), so both nodes have the field. Regression: `duplicate-system-field-app` in `test/cli/cli-scenegraph.test.js`.

## Option string fields normalize in the `Field` (`FieldModel.normalize`)

A built-in option field that a device stores in a canonical spelling declares `normalize` in its
`FieldModel`, usually built by `optionNormalizer` (`SGUtil.ts`). `Field.convertValue` applies it, so every
write path stores the canonical value, including an **alias**, which shares the child's `Field`. Observers
compare normalized values: a write that normalizes to the stored value doesn't notify, and an alias write
notifies once with the canonical value. Don't canonicalize in a node's `setValue` instead: the alias would
store and notify the raw spelling first, then notify again when the child normalized it.

- `Poster.loadDisplayMode` (DEVICE-MEASURED, `test/simulator/probes/poster-displaymode-probe`) removes
  **every** whitespace character before matching (`" Scale To Fit"` → `scaletofit`). Options:
  `noscale`/`scaletofit`/`scaletofill`/`scaletozoom`/`limitsize`; `""` draws like `noscale`.
- `LayoutGroup`'s `layoutDirection`/`horizAlignment`/`vertAlignment` (sections above) match without
  stripping whitespace, which wasn't probed.

Regressions: `PosterLoadDisplayMode.test.js`, `LayoutDirection.test.js`, `poster-display-mode-app` in
`test/cli/cli-scenegraph.test.js`.

## Assigning `invalid` to a field — resolved BEFORE the node's `setValue`

DEVICE-MEASURED (`test/simulator/probes/invalid-field-probe`, full table in its README): `invalid` either stands for the
**type's** default (0, false, "", `[]`, color -1; not the declared default), or the field rejects it, keeps its value and
logs a type mismatch (`uri`, `vector2d`, `vector2darray`, `rect2d`, strings that only take some values, unsigned integers).

- `Field.valueForInvalid()` is the only place that decides. `KeptOnInvalid` lists the built-in exceptions by name. Declare
  a uri field with `type: "uri"`, not `"string"`: `FieldKind.Uri` is what makes the field reject `invalid`. Everywhere else
  the two behave the same, so test a kind with `FieldKind.holdsString()` and not `=== FieldKind.String`.
- Every app write (`node.f = x`, `addReplace`, `setField`, `setFields`, `addFields`, `update`) goes through
  `Node.assignValue`, which resolves `invalid` and only then calls the virtual `setValue`. **Don't call `setValue` directly
  from a new app-facing method.** The `setValue` overrides test the raw value (`isNumberComp`, `isBrsBoolean`), so a raw
  `invalid` changes the field without its side effect: `Video.mute` reads false and the player stays muted.

Regression: `test/extensions/scenegraph/InvalidScalarField.test.js`.

## A value of another type — the field converts it by its DECLARED type, or rejects it

DEVICE-MEASURED (`test/simulator/probes/field-coercion-probe`, full rules in its README). Every write path stores the
same value; what differs is the report:

| Path | Mismatch returns | Mismatch logs |
| --- | --- | --- |
| `node.f = x` | — | yes (`AddReplace`) |
| `setField` | **false** | yes |
| `setFields` | true | no |
| `update` | — | no |

(`invalid` keeps its own rule above: it logs on every path.)

- A **string** written to a numeric, boolean, `color`, `uri` or array field is read by `parseFieldString` (`SGUtil.ts`):
  the number at its start, C-style (`"12abc"` 12, `"1 "` 1, `"1e2"` 100), hex after `0x`/`&h`/`#`, or a leading
  `true`/`false`. No number (`""`, `" 1"`, `"abc"`) is a mismatch. `Field.fromString` then applies the type's quirks: a
  `uri` takes only a string that does NOT start with a number (`"1.png"` is rejected), `color` hex is RGB(A) and
  `"FF0000"` without a prefix is rejected, array types also read a `"[...]"` literal. These types are
  `StringReadingKinds`; a `Group` must not parse color strings itself.
- Other types with a literal form (`vector2d` `"[1,2]"`, `assocarray` `"{}"`, `font`) go through `Node.fromLiteral`, used
  by both `setValue` and `canAcceptValue`. A literal that doesn't parse stays a string so it is rejected; never fall back
  to the current value, which hides the mismatch.
- Numbers and booleans convert by the field's **declared type** (`Field.acceptsScalar`), not by the type of the value
  it holds: `time` and `color` reject longinteger and boolean, `uri` rejects both.
- A node that reacts to a field before `super.setValue` validates it (`Poster.uri`, `SoundEffect.uri`, `Font.uri`,
  `ScrollableText`'s scrollbar uris) must check `canAcceptValue` first, or a rejected write still changes the node.
- `Node.assignValue`, the funnel of every app write, hands a number or boolean field's `setValue` the converted value
  (`Field.scalarValueFor`), as it does for `invalid`. An override (`Video.mute`, `ArrayGrid.jumpToItem`, …) can then
  test the value's type; don't convert again in the override.
- `node.addFields(aa)` and `node.append(aa)` only add the fields the node lacks (`Node.hasExposedField`,
  `field-append-probe`): they never write an existing one, not even a built-in nothing has written, and ignore a node
  argument. A ContentNode's `hidden` metadata is lacking until the app names it (reads, writes, observes, `hasField`,
  `doesExist`, `addField`, an XML declaration or alias), so `addFields({ title: ... })` on a new ContentNode does set it. Never test this with
  `hasNodeField`, which counts hidden defaults. A Task mirrors the added fields (`addField` too)
  on its copy (`mirrorField`) but never marks them fresh: the owner may have kept another value. Regression: `AddFields.test.js`.
- Every new `Poster.uri` first notifies `bitmapWidth`, `bitmapHeight` and `bitmapMargins` as 0, whether the load then
  works or not (`field-append-probe`).
- A string that reaches `convertValue` without validation (`setValueSilent`) and doesn't parse keeps the field's value; it
  must never be stored as a string in a typed field. A `longinteger` string is built with `Int64.fromString` (all 64
  bits): an `Int64` made from this bundle's `Long` fails the engine's `instanceof Long` and loses precision.
- Parse a literal with `readFieldLiteral` (`NodeFactory.ts`), never by comparing `getBrsValueFromFieldType`'s result
  with the current value: a field holding `invalid` gets back `[]`, which looks like a parse.

Regression: `test/extensions/scenegraph/FieldCoercion.test.js`.

## A channel component named after a built-in shadows it everywhere

A channel's `components/ButtonGroup.xml` replaces the built-in `ButtonGroup` (device trace:
`test/simulator/probes/shadow-builtin-probe`). Every lookup must try the channel definition **before**
the built-in: `createNode`/`createFlatNode`, `ComponentScopeResolver.getStatements` (a subclass inherits
the shadow's scripts and `onKeyEvent`), and `getNodeType` (`nodeType` is the shadow's real root, so a
Node-rooted shadow bare-clones). The channel's `extends` also owns the `subtypeHierarchy` entry, so the
firmware's own instances (`Dialog.buttonGroup`) answer `isSubtype` along the channel's chain, as on a
device. A component that extends its own name is a compile error on a device.

## Copying a container NEVER clones a SceneGraph node inside it

Reading a node field whose value is an `assocarray` or `array` hands the app a copy, so it cannot
mutate the stored value in place (`Node.get` → `value.deepCopy(true)`). The copy is of the
**container only**: any `roSGNode` inside is carried over as-is. Same for `roUtils.DeepCopy` — its
"copies nested objects" contract stops at nodes.

Cloning them instead is silently destructive. A clone is built by `createFlatNode`
(`factory/NodeFactory.ts`), which never runs `init()`, so its `m` holds only `top`/`global` — every
value the component cached in its own script scope reads back as `invalid` on the next `callFunc`.
The pattern that trips over it is ordinary: an app stashes a component handle (an analytics agent, a
service/manager object) in an AA field, reads the field back, and `callFunc`s through it. The failure
surfaces _inside the component_, far from the field read:

```
pkg:/components/<Agent>.brs(NNN): Invalid value for left-side of expression.
```

**Device-confirmed** (`test/simulator/probes/node-container-copy-probe`): a component read back out of
an `assocarray` field, an `array` field, or `roUtils.DeepCopy` still answers with its cached script
scope on all three paths. Regression: "Keeps a component's script scope intact when it is read back
out of an assocarray/array field or roUtils.DeepCopy" in `test/cli/cli-scenegraph.test.js`
(`aa-field-node-ref-app`); wider end-to-end shape in `test/simulator/probes/detached-agent-probe`.

Two identity traps when debugging this area:

-   `roUtils.IsSameObject` compares the **BrightScript handle, not the node**. A device mints a fresh
    handle on _every_ retrieval that crosses the SceneGraph boundary — a `node`-field read, `getField`,
    `findNode`, `getChild`, `getParent`, even a node returned from `roUtils.DeepCopy` — so for two node
    values it answers `false` in essentially every real shape, and `true` only when the same node is
    aliased through a plain variable / plain AA / plain array (probe S1 vs S2). The engine answers `true`
    whenever both values are the same node: a **known deviation**, since matching it needs a
    per-retrieval handle object and one JS instance per node is load-bearing here for `isSameNode`, the
    focus chain and the address-keyed cross-thread registry. Use `isSameNode` for node identity — it
    matches the device on every probe line. The affected expectations are marked inline in the
    `components/roUtils.brs` block of `test/e2e/BrsComponents.test.js`.

The copy runs on **both** directions of an `assocarray`/`array` field: reading returns a copy of the
container, and **assigning copies the source** (`Field.setValue`, guarded by `!byRef` — device-confirmed,
probe S3.1), so mutating the caller's container afterwards cannot rewrite the field. `setRef` opts out
by construction, which is what it is for. Two consequences worth knowing:

-   The copy sits in **`Node.setValue`**, the app-facing funnel — `node.f = x`, `setField`, `setFields`,
    `addFields`, `update` all reach it, including its new-field branch. Deliberately NOT in
    `Field.setValue`: that is the storage primitive, and keeping it clean leaves engine-internal writes
    (`setValueSilent`, cross-thread mirrors) and `moveIntoField` (the documented no-copy path) uncharged.
    Cost measured at ~4.2 µs per container write and 0 on `layout-perf-app`; an animation writing 30
    interpolated containers per frame pays ~0.75% of a frame.
-   `moveIntoField` does its own copy of nested containers, because `ifSGNodeField` says a nested object
    holding external references is "preserved by copying it instead" of moved — pinned by the
    device-derived `node.aa.bar` expectation in `test/e2e/resources/components/roUtils.brs`.
-   **The container copy DROPS what it cannot copy, and must guard cycles.** A member that is neither a
    container, a node, boxable nor unboxable — a function reference, `roDateTime`, `roByteArray`,
    `roMessagePort`, … — is **dropped**. Device-confirmed for a field assignment/read _and_ for
    `roUtils.DeepCopy` (probe S11: 8 members in, 3 out, and the two paths are byte-identical — so there is
    one policy and no flag; an earlier pass added a `dropUncopyable` flag on the guess that the field path
    should carry them, which the device disproved). An **associative array drops the key**; an **array keeps
    the slot and stores `invalid`**, so `Count()` is unchanged (S11.10). A **node is the one non-copyable
    that is carried**, on every path (S11.4/S11.16/S7.2), so its branch sits ahead of the drop. Both
    `deepCopy`s also take a `visited` map that registers the empty copy before recursing: a back-pointer
    (`parent.child.parent`) used to overflow the JS stack on assignment, and a device copies it with the
    cycle intact (S12). Regression: "Copies a container into/out of a field without dropping uncopyable
    members or looping on cycles" in `test/cli/cli-scenegraph.test.js`.
-   Because the stored value is now always a distinct object and `RoAssociativeArray.equalTo` is always
    false, assigning the _same_ AA twice notifies observers both times, where it previously suppressed the
    second. That matches a device, where the field likewise holds a fresh copy each time.

**No path duplicates a node** — device-confirmed across all of them, so there is no longer a
node-duplication primitive at all (`Node.deepCopy` was deleted once its last caller went away):

-   container copies and `roUtils.DeepCopy` carry the node over (probe S4-S7);
-   `moveIntoField` carries it over (S9);
-   `clone()` duplicates the node's own field storage and its **children**, but a **node-valued field
    points at the same node** (S10.2/S10.4/S10.5) — so `clone` is not a deep copy of the whole graph.

When building a `Field` for a copy, use **`Field.copyWith(value)`** rather than the constructor: the 7
positional arguments include `valueRef`, which defaults to `false`, so passing them by hand silently
stripped `setRef`/`getRef` from the copy.

Two measured deviations remain here, both recorded in `docs/limitations.md` and
`test/simulator/probes/clone-and-setref-probe`:

-   **`clone()` of a custom component** drops the component layer **only when the built-in base is exactly
    `Node`** — device-measured, `test/simulator/probes/clone-basetype-probe` D0 vs D1-D4. The bare clone is
    a plain `Node` with just `id`/`focusable`/`focusedChild`/`change`, carrying the instance's values;
    `subtype()` reports `Node`, declared and `addField` fields are gone, `callFunc` returns `invalid`. Over
    any other base (`Group`, `Label`, `ContentNode`, or another custom component) everything is preserved
    and `callFunc` resolves against an **empty** `m` (`init()` is never re-run), which is what the engine
    always did. No reason for the asymmetry is documented; `Node.cloneNode`'s `bareClone` condition encodes
    it as the quirk it is. Do not generalise it into "collapse to the base type" — that was an early wrong
    guess from one data point, and `clone-callfunc-app` (a `ContentNode`-based component) is correct as
    written.
-   **`setRef`/`getRef`/`canGetRef` are render-thread-only on a device** and fail from `Main` (returning
    false, field unassigned). Their render-thread semantics match the engine line for line — including that
    a normal assignment does _not_ make a field ref-gettable, and that `canGetRef` does not care whether
    another reference to the source AA is alive. The engine accepts them from `Main` only because it has no
    main/render ScriptEngine split.

## `ArrayGrid`/`RowList` item-component caches are position-keyed, not content-keyed

`ArrayGrid.itemComps[]` and `RowList.rowItemComps[][]` are reused across frames, indexed purely by
screen **position** (index / row+col) — cleared only on a full `content` field **reassignment**
(`ArrayGrid.setValue`, `content` branch). Whether a cached item component gets its `itemContent`
re-pushed was gated solely on the content child's **own** `.changed` flag
(`ArrayGrid.renderItemComponent`, `RowList`'s row-cell render path):

```ts
if (content.changed) {
    itemComp.setValue("itemContent", content, true);
    content.changed = false;
}
```

That misses in-place reordering. `removeChild`/`insertChild`/`appendChild`-as-move
(`ContentNode.appendChildToParent`, `Node.insertChildAtIndex`, `Node.removeChildrenAtIndex`) mark
`.changed` and call `makeDirty()` on the **container** node so `renderNodeContent`'s top-level check
correctly rebuilds the flattened `this.content[]`/`this.metadata[]` model (`refreshContent`) — but the
individual `ContentNode` objects that land at new positions in that array never had their own
`.changed` set. So after a reorder, `this.content[index]` can be a _different_ object than the one the
position-keyed cache slot was last told about, and the app never sees its updated field/content until
something else (a focus move touching unrelated fields on that slot) coincidentally papers over it.
Fix: also compare the cached item component's live `itemContent` value (a plain reference read) against
the content object now assigned to that slot, and push whenever the two differ — not only when
`content.changed`. Regression: `ArrayGridItemReorder.test.js`.

## `TimeGrid.channelParseCache` must invalidate on in-place program mutation, not just count

`TimeGrid` doesn't cache item _components_ like `ArrayGrid`/`RowList` do — it draws its program cells
directly — but it does cache each channel's **parsed** program model:
`TimeGrid.channelParseCache` (a `WeakMap<ContentNode, ChannelParse>`) holds the flattened
`programs`/`starts`/`durations`/`gaps` derived from a channel's program children, and the invalidation
gate used to be the channel's program **count** alone. That misses two real in-place mutations that
keep the count unchanged:

-   **`replaceChildAtIndex`** swapping a program for a different object at the same position —
    `ContentNode.makeDirty` only dirties the **container** (the channel), never the replaced child, so a
    count-only gate kept serving the stale (removed) program object — its title (read live from the
    object at draw time) stayed wrong indefinitely, with no self-correcting path (unlike `ArrayGrid`'s
    item cache, nothing here is refreshed by a focus move).
-   **A field edit on an existing program object** (e.g. a schedule correction to
    `PLAYSTART`/`PLAYDURATION`) — count unchanged again, and the edit sets the **program's own**
    `.changed`, not the channel's or the root's.

Fix: `channelParseStale` also compares the channel's current program children against the cached
`rawPrograms` by **object identity per index** and by each program's own `.changed` flag, re-parsing
only that channel when either differs — preserving the cache's whole reason to exist (avoiding O(N²)
reparsing while incrementally loading N channels; see the comment on `channelParseCache`'s
declaration). Consumed programs have their `.changed` reset to `false` at the end of `parseChannel` —
a `ContentNode`'s `.changed` is otherwise never cleared, since content trees aren't part of the render
tree's per-frame reset (`Node.renderChildren`). Regression: the "channel parse cache invalidates on
in-place program mutation" tests in `TimeGrid.test.js`.

## `Group.drawText`'s per-index text cache and `TimeGrid.refreshContent`

`Group.drawText` caches each drawn string by a **running per-frame index** the caller passes in
(`cachedLines[index]`), reused across paints unless `this.isDirty`:

```ts
if (this.isDirty || this.cachedLines[index] === undefined) {
    // ...measure fresh...
    this.cachedLines[index] = measured;
} else {
    measured = this.cachedLines[index]; // stale reuse
}
```

`TimeGrid.renderContent` draws every channel-info/time-label/program-title string through this with
**one running counter (`textIndex`) across the whole grid** — so the logical string bound to a given
index depends on exactly how many `drawText` calls preceded it: the time-bar labels, then each row's
channel-info draw followed by its program-title draws. `isDirty` is set by `Group.setValue` (any field
write on the node itself) — never by an **in-place mutation of the `content` tree** (append/replace on
a `ContentNode` already held by an assigned `content` field only marks that node's own `.changed` and
`markSubtreeStale()`, per the `channelParseCache` section above — `isDirty` is a distinct flag).

So: if a channel's program **count** shifts between two paints — e.g. an SGDEX-style content manager
assigns `content` once as soon as the channel list loads, then streams each row's programs in
afterward via an in-place append to the SAME already-assigned tree (never rewriting the `content`
field) — every `textIndex` from that row onward maps to a **different** logical string than what the
earlier (already-painted, `isDirty` now `false`) pass cached there. Device-observed symptom (SGDEX
**TimeGridView** sample): a program cell whose row was still loading on the first paint later showed
the **next row's channel name** instead of its own (now-loaded) program title — because that row grew
from 0 draws (channel-info only) to 2 (channel-info + program title), pushing every following index up
by one, and the stale cache at the shifted index still held what a later row's channel-info text used
to be there. Any key press "fixed" it only because navigation writes a field through `Group.setValue`
(`isDirty = true`), incidentally invalidating the whole cache.

Fix: `TimeGrid.refreshContent` sets `this.isDirty = true` unconditionally at its own start — every
reparse (the only time the channel/program model, and therefore the `textIndex` sequence, can have
changed) forces fresh `drawText` measurement for the whole node that frame. Regression: "a content
reparse forces fresh text draws" in `TimeGrid.test.js`.

## `TimeGrid` vertical navigation is always fixed-focus and wraps — there is no `vertFocusAnimationStyle`

**Device-observed**, and confirmed against the reference (`external/dev-doc/.../timegrid.md`), which
documents no `vertFocusAnimationStyle` field for `TimeGrid` at all (unlike `RowList`/`MarkupList`,
where it's app-configurable). The engine used to give `TimeGrid` `ArrayGrid`'s inherited
`floatingFocus` default and no wrap — the highlighted channel row floated down through the visible
window before the window started scrolling, and up/down stopped dead at the first/last channel. A
real device instead pins the focused channel at the **top** of the visible window unconditionally
(`updateTopRow` — content scrolls, the highlight never moves within the viewport) and **wraps**: up
from channel 0 goes to the last channel, down from the last goes to channel 0
(`handleUpDown`/`wrapIndex`), for both the main grid and the channel-info column. `renderContent`'s row
loop indexes channels with `(topRow + r) % channels.length` instead of a linear `topRow + r` with an
end-of-list `break`, capped at `Math.min(visible, channels.length)` so a channel count smaller than the
visible window doesn't repeat a row within one frame. A single-channel grid's wrap-to-self resolves to
a no-op and reports the key **unhandled**, matching `MarkupList`'s single-item wrap rule, so it bubbles
to an ancestor. Regression: "vertical navigation is fixed-focus and wraps" in `TimeGrid.test.js`.

## `TimeGrid` automatic per-row loading feedback (`automaticLoadingDataFeedback`)

The reference documents `automaticLoadingDataFeedback` (default `true`) as replacing "the program data
region of the grid... automatically... whenever the content field has not been set **or the user
scrolls to a time where the content has not yet been loaded**." The engine already handled the first
half (`channels.length === 0`, via `shouldShowLoading`/`renderLoading`) and the fully-manual
`showLoadingDataFeedback` whole-grid override, but never the per-row case — once at least one channel
had loaded, no row ever showed loading feedback again, even one with zero programs. This matters
because `TimeGrid` combined with wrap reaches unloaded rows immediately (e.g. one "up" press from
channel 0 jumps straight to the last channel), and a row-by-row lazy content loader (SGDEX's
`ContentManagerTimeGrid` sample) keeps most rows empty until their own async load completes.

Fix: the row loop in `renderContent` tracks whether **any** program cell actually intersected the
visible time window (`anyProgramVisible`) — false both for a channel with zero programs and for one
whose programs exist but don't cover the current window (scrolled to an unloaded time). When
`automaticLoadingDataFeedback` is true, an empty row draws `loadingDataText` across its own
program-grid width instead of staying blank; `showLoadingDataFeedback` stays a whole-grid manual
toggle, ignored while automatic feedback is on (per the reference). `renderLoading` takes an explicit
`textIndex` from the same running counter every other string in this render pass uses (previously a
hardcoded `99999` sentinel, safe only because there was ever at most one call per frame) — now that a
frame can call it once per unloaded row, each call needs its own slot in `Group.drawText`'s
`cachedLines` cache (see the section above) or they'd collide. Regression: "automatic per-row loading
feedback" in `TimeGrid.test.js`.

**The loading text also needs a background panel, or it can be invisible.** Every other row's own
cell drawing gives `programTitleColor` (default opaque white) something to contrast against — a plain
translucent-white panel (`0xffffff0f`) or `programBackgroundBitmapUri`. The per-row loading branch
skips ALL normal cell drawing (that's the whole point — there's no cell to draw), so without also
painting that same panel first, the text sits directly on whatever's behind the grid (often the
scene's own background), and white-on-a-light-background is invisible. Regression: "the loading text
gets a background panel for contrast" in `TimeGrid.test.js`.

## `TimeGrid.programIndexAtTime` must check whether the candidate has already ENDED, not just started

`programIndexAtTime(ch, time)` binary-searches `programStart[ch]` (ascending) for the LAST program
starting at or before `time`, and is the shared primitive behind both the render loop's per-row
scan-start optimization and every focus-targeting call (`handleUpDown`'s vertical move/wrap,
`jumpToChannel`, `jumpToTime`, `jumpToNow`). Checking START alone is wrong whenever `time` falls in a
genuine gap — an unfilled schedule gap (`fillProgramGaps=false`, the default) or a channel whose guide
data simply hasn't loaded that far: the nearest earlier program may have already **ended** before
`time`, in which case it will never actually be drawn there (it fails the row loop's own start/end
visibility check), yet `focusCell` would still park focus on it.

Symptom (reported): the focus indicator sometimes vanished after a vertical **wrap** — wrap jumps to a
channel that can have a very different, sparser schedule than the one just left, making a gap at the
anchor time much more likely than an adjacent-row move — and the same failure then persisted on
subsequent moves (pressing left from the now-invisible "focused" program), since the engine's own
notion of "current program" was already wrong. Fix: after the binary search, if the candidate's own
`start + duration <= time` (already ended), advance to the NEXT program instead, when one exists.
Provably safe for the render-loop's `time = viewStartTime` scan-start usage too: a candidate that has
already ended by `viewStartTime` is by definition entirely off-screen to the left, which the loop's own
`continue` would have skipped anyway — the fix just avoids landing there in the first place.
Regression: `programIndexAtTime` tests in `TimeGrid.test.js`.

## `TimeGrid` left navigation must respect `contentStartTime`, not just array index 0

`handleLeftRight`'s left branch only refused to move when the focused program was already at array
index 0 (`cur <= 0`). That's not the actual boundary a device enforces — the reference defines
`contentStartTime` as "the earliest time to which the time grid can be scrolled," and a channel's raw
program array can (and, per the SGDEX `TimeGridView` sample's own synthetic-timestamp content manager
in `content/CHRow.brs`, routinely does) hold entries **before** that boundary. `CHRow.brs` fakes each
channel's schedule as a contiguous sequence starting one hour before "now", while `TimeGridView.brs`
sets `contentStartTime` to "now" itself (rounded to the same mark) — so a channel's array index 0
typically **ends exactly at** `contentStartTime`, with the currently-airing show one index later.
Pressing left from there moved focus onto index 0 anyway (a real, present array entry — `cur` was `1`,
not `0`), landing on a program that contributes nothing to the scrollable range and can never actually
be drawn (same failure mode as the `programIndexAtTime` section above, reached from a different key).
Fix: also block the move when the target program's own end is at/before `contentStartTime`
(`programEndsBeforeContentStart`). Regression: "left navigation is blocked at contentStartTime" tests
in `TimeGrid.test.js`.

## `TimeGrid` gap-fill must cover a channel with ZERO programs, not just interior gaps

`fillProgramGaps`'s gap-fill loop (`parseChannel`) only fires **between two already-known programs**,
per its own documented wording ("if there is a gap between the program's start time and the previous
program's end time") — a channel with **zero** programs (still awaiting its own lazy per-row load, the
SGDEX `ContentManagerTimeGrid` model this node was built around) never enters that loop at all, so it
produced no cell, no `channelNoDataText`, and — since nothing was drawn — no focus indicator either,
until its real data arrived. This matters more than it might seem for one specific, real app
configuration: `TimeGridView.brs` sets `automaticLoadingDataFeedback = false` and relies **entirely**
on `fillProgramGaps` + `channelNoDataText = "Loading..."` for loading feedback — the
`automaticLoadingDataFeedback` per-row mechanism documented and implemented in the section above never
even activates for it.

Fix: `parseChannel` special-cases `programNodes.length === 0` (when `fillGaps` is on) by synthesizing a
single `_nodata_` gap covering the WHOLE navigable range (`contentStartTime` .. `contentStartTime +
maxDays`), not just the currently visible window — parsing is content-driven and cached per channel
independent of scroll position, so anything narrower would go stale the moment the user scrolled
without a reparse. `ChannelParse.placeholder` marks a parse built this way.

**That synthetic gap being enormous (multi-day) breaks two things that assume a normally-sized
program, both only reachable once a placeholder-backed channel is actually FOCUSED:**

1. **`ensureProgramVisible`'s "scroll to reveal" logic.** Its two branches (`pStart < viewStartTime` /
   `pEnd > viewEnd`) assume the whole program should fit in the window — for a program at least as long
   as the window itself, the second branch is almost always true (a multi-day span's end is almost
   always past `viewEnd`), so focusing an unloaded row kept scrolling `viewStartTime` all the way to the
   placeholder's far-future end. Fix: early-return when `pDuration >= duration` — nothing to "reveal"
   for a program that large; the window (already clamped into the same navigable range the placeholder
   spans) already overlaps it by construction.
2. **Stale `programIndexByChannel` once the placeholder is replaced by real data.** Nothing previously
   re-validated the focused program's index when a channel's parse changed shape — `initialFocusPending`
   only covers the very first "zero programs anywhere" → "first content" transition (largely moot once
   gap-fill means `programs[ch].length` is never actually zero), not "this specific channel's
   placeholder just became real while it stayed focused." Left pinned at the placeholder's index 0, the
   render loop can find no matching visible cell to highlight, and — since `channelFocused`/
   `programFocused` don't change VALUE (same index, `0`, before and after) — no notification fires
   either, so an app's own metadata panel never updates. Fix: `focusedChannelPendingIndex` tracks
   whether the channel the grid is CURRENTLY looking at is placeholder-backed (re-derived on every
   `focusCell`, so it never points at a channel the user has since navigated away from);
   `refreshContent` re-snaps focus once that channel's real data arrives, mirroring the existing
   `initialFocusPending` snap but not gated on "never focused anything before."

Regression: "focusing a still-loading (placeholder) row does not scroll the view to the far future" and
"real data replacing the FOCUSED channel's placeholder re-snaps focus" in `TimeGrid.test.js`.

## Screen lifecycle: `roSGScreen.close()` and `roScreen`

Device-measured in `test/simulator/probes/sgscreen-close-probe` (OS 16.0.4). Regressions: "Suspends a Scene
under an roScreen…" and "Ends the app when its last screen closes" in `test/cli/cli-scenegraph.test.js`, and
`test/extensions/scenegraph/RoSGScreenClose.test.js`.

-   **Every main-thread port drives the current screen.** The extension's `roMessagePort` factory registers
    `pollCurrentScreen` (`RoSGScreen.ts`) on every Main-thread port, which runs whatever `sgRoot.screen` is
    when the port is read. `setMessagePort` registers no callback, so `SetMessagePort(invalid)` or a port
    switch never stops the Scene (#1327). Never the screen that existed when the port was made: a
    screen created after another one closed must render whichever port Main reads, including the closed
    screen's own port. Don't bind `this.getNewEvents`, and don't bring back a pending-port queue.
-   **The most recently created screen owns the display** (`BrsDevice.pushDisplay`/`displayOwner`, a stack
    of `DisplayScreen`s). `getNewEvents` runs only while its screen is the owner, so a Scene is suspended
    under an `roScreen` created later (no paint, timers, tasks or key handling), and an `roSGScreen`
    created over an `roScreen` renders. An `roScreen` owns the display while it is referenced: a temporary
    that was never stored (`CreateObject("roScreen").GetWidth()`) gives it back at once, and so does an
    `roScreen` released by its variable. The stack is reset per app run in `setupPayload`. Don't replace it
    with a counter: that misses both creation order and temporaries.
-   **Keys and frames follow the owner** (probe mode `roscreen-first`). An `roScreen` under a SceneGraph
    screen takes no keys, even when Main reads the `roScreen`'s port first, because the Scene's callback
    shares every Main port and would otherwise lose the race. An `roScreen` under another `roScreen` still
    polls keys, since that order is unprobed. When the owning `roSGScreen` closes, the new owner's
    `restoreDisplay()` reposts its last frame (an `roScreen`'s front buffer). A Scene that was suspended
    repaints on its first owned pass.
-   **`close()` is idempotent** (a single `isScreenClosed`). `sgRoot.closeScreen()` drops the timers,
    animations and transitions only when the closed screen is the current one. Closing an older screen
    must not stop the Scene that is shown. Keys are discarded only when the closed screen owned the display.
-   **Closing the last screen ends the app** (`EXIT_USER_NAV`). It lives in core, next to the display stack.
    `close()` calls `BrsDevice.releaseDisplay()`, which sets `appEndAt` when no screen is left.
    `RoMessagePort`'s message-loop pass (`wait`/`GetMessage`/`PeekMessage`) makes that end due at once,
    otherwise it falls due after `AppEndDelayMs` when Main never reaches a port. Once it is due, `wait()`
    returns and `checkDebugger` throws `BlockEnd("end-statement")` before the next statement. It is never
    thrown inside `close()`, because the device still runs the statements right after it. With no end
    pending, `appEndDue()` is a single field read per statement, so keep it that way. Creating a new screen
    after that `close()` does not cancel the end, and `resetDisplay()` clears it per run.
-   `try`/`catch` never catches a `BlockEnd` (control flow: `exit for`, `return`, `goto`, `end`, a requested
    end). Regression: `try-catch-control-flow.brs`.
-   Known gap: a Task of the closed screen resumes once a new screen serves its rendezvous (on a device it stays
    frozen), and reading the closed Scene's fields returns values (a device blocks).

## Undocumented internal children are public surface — keep the device's order

Roku builds composite nodes from child nodes it never documents (`Video.trickPlayBar` has 12 children,
the ProgressBars 4, `Video` itself a `VideoBackground` + `Group`), and apps discover them by indexing
(`trickPlayBar.getChild(8)` is the position Label in jellyfin-roku). So for any node that builds children
internally, **child order, subtypes and the fields apps write to them** must match a device, even though no
spec lists them. Dump the real tree first with a probe (`test/simulator/probes/trickplaybar-children-probe`
is the template: recursive `subtype`/`translation`/`text`/`clippingRect` dump + a `getFields()` name list) and
pin the order with a node-level test (`test/extensions/scenegraph/TrickPlayBar.test.js`).

`TrickPlayBar` (see the child table in that probe's README) also shows the device idiom of driving a bar:
a **full-width Poster shown through `clippingRect`** (not a width change), and `hashMarkPositions`
reusing/removing/appending real Poster children. Nodes whose children are private references must keep
`serializesChildren()` false. Still unreplicated: the `Video` internal `Group` tree, and the
`bufferingBar`/`retrievingBar` ProgressBar children — see the README's "Other trees" section.

## Per-node memory: lazy fields and lazy methods (large content trees)

A large EPG (e.g. the SGDEX **TimeGridView** sample) creates thousands of `ContentNode`s. Two
per-instance costs used to be paid eagerly and could exhaust V8's young generation
(`young object promotion failed` OOM on deep scrolling). Both are now **built on demand**; keep them lazy.

1. **Hidden default fields (`Node.registerDefaultFields` / `resolveField`).** `ContentNode` declares ~105
   default fields, ~103 of them `hidden: true` metadata — **not** materialized up front.
   `registerDefaultFields` keeps every `hidden` default in a shared per-class spec
   (`Node.hiddenSpecCache`, a `WeakMap<constructor, Map<name, FieldModel>>`; only `ContentNode` populates
   it). Non-hidden defaults are still materialized in the constructor. **`resolveField(mapKey)`** builds
   the real `Field` on first read/write/observe/probe, preserving `system`+`hidden` flags — so a
   type-check-only resolve (`canAcceptValue`) does **not** un-hide it, nor does the engine's own read
   (`getValue`/`getValueJS`, e.g. a list drawing the node), while an app's read (`get`) or a write does.
   Any by-name lookup that must see hidden metadata goes through public **`resolveField`** (not
   `this.fields.get`) and spec-aware **`hasNodeField`** (not `this.fields.has`) — routed sites: `Node`
   get/getValue/setValue/observers, `exposeField` (`hasField`, `addField`), and `NodeFactory` paths (`addFields`,
   `addAliases`, `addChildren`, `populateNodeFromAA`, `linkField`). A fresh `ContentNode` materializes ~4
   fields instead of ~107. Regression: `test/extensions/scenegraph/HiddenFields.test.js`.

2. **Method Callables (`BrsComponent.buildMethods` / `ensureMethods`).** Each node's ~70 `roSGNode` method
   Callables (plus `StdlibArgument`s, closures, `BrsInterface` metadata) were the dominant per-node cost
   (~66 KB), and field access (`node.title`) never needs them. `BrsComponent` exposes a
   **`buildMethods()`** hook (default no-op — eager components unchanged) invoked at most once by
   **`ensureMethods()`** on the first `getMethod`/`hasInterface`/`GetInterface`. `RoSGNode`'s methods are
   **prototype getters** (zero per-instance cost) registered inside its `buildMethods()`; the per-node
   `RoHttpAgent` is likewise lazy. `ContentNode` overrides `buildMethods()` (`super` first, then
   `overrideMethods([count, keys, items, hasField])`). A data-only node with no method called allocates
   none of these. Measured: bare `Node` ~106 KB → ~42 KB, `ContentNode` ~112 KB → ~48 KB. Regression:
   `test/extensions/scenegraph/LazyMethods.test.js`. **Invariant:** the getters return a fresh Callable
   per access — reference them only inside `buildMethods()` (via `registerMethods`), never as an
   identity-stable `this.<method>` field; any new reader of a component's `interfaces` map must call
   `ensureMethods()` first.

> Still eager, next optimization target: each `setValue` costs ~15 KB (a `Field` + boxed value +
> dirty/`freshFields` tracking).

## Stack-overflow hot paths (fragile — read before touching)

Three distinct SceneGraph paths can recurse until the JS stack overflows; all surface as
`Maximum call stack size exceeded`. They are unrelated — diagnose which before "fixing" the others (the
alternating frame pair in the native stack identifies the path). A real overflow's BrightScript backtrace
is misleading (often one frame, because `Field.executeCallbacks` pops frames as the error unwinds);
capture the **native JS stack** mid-recursion (a temporary depth tripwire dumping `new Error().stack` via
`BrsDevice.stderr`).

1. **Observer dispatch — `Field.notifyObservers` + `ContentNode` parentField fan-out.** Regressed
   repeatedly (#905 → #943 → #904). Dispatch is **synchronous depth-first**, guarded by a per-field
   `notifying` re-entrancy flag — correct _only because_ dispatch is synchronous (`notifying` stays true
   for the field's entire observer subtree). Do **not** convert to breadth-first/queued: releasing
   `notifying` between dispatches lets a sibling re-enqueue the field and it never terminates; adding
   coalescing instead drops a legitimate _second_ notification within one cascade and leaves dependent
   fields stale (the blank-`Label` regression). A `ContentNode` whose own observer writes back into the
   same node is bounded by a per-`ContentNode` `propagating` guard in `notifyParentFields`. Regression:
   `button-label-app`, `contentnode-recursion-app`, `contentnode-parentfield-app`,
   `sharedcontent-recursion-app` in `test/cli/` — all must stay green together.

    > **A dispatch runs the observers registered when it started.** `dispatchObservers` walks the
    > observer lists it holds at the start. `addObserver` replaces a list instead of pushing to it, and
    > removal marks each callback `removed`, so an observer added during the dispatch waits for the next
    > change and one removed is skipped (device-measured, OS 16.1,
    > `test/simulator/probes/observer-dispatch-mutation-probe`). Don't walk a collection another call can
    > grow mid-dispatch: `unobserveFieldScoped` deletes the scope's `Map` entry and `observeFieldScoped`
    > re-inserts it at the end, which a live `Map` iteration visits again, so a callback that re-observes
    > its own field loops until memory runs out. Regression:
    > `observer-dispatch-mutation-app` in `test/cli/`.

    > **Every script call gets its own environment, and a node holds a reference on its `m`.**
    > `inSubEnv(func, environment)` runs in a new sub-environment _of_ the one given, never in it: the given
    > one is shared (a component type's `ComponentDefinition.environment`, or the one `addObserver` captured).
    > Running in it would keep the call's variables for the next call, release their references each time (a
    > bitmap still held would lose its pixels), and let a nested `callFunc` to a sibling of the same type change
    > the caller's `m`. So code that needs a value to stay on a shared environment must set it there, not on
    > `subInterpreter.environment`. A captured environment's `m` may not be the component's (an XML `onChange`
    > has its component type's, an object's method its own), so `invokeCallable` sets it from `hostNode.m`.
    >
    > References must stay balanced, because a component's `m` that reaches 0 is disposed with everything it
    > holds: `setM` moves the `m` variable's reference, and assigning `node.m` takes one. A node without a
    > component gets its `m` on the first access, with a reference too. The node gives the reference back only
    > when its `m` is replaced, since the engine can't tell when a node is gone, so garbage collection reclaims
    > `m`. In Node, `node-canvas` frees a collected canvas only from the event loop, which the app's thread
    > doesn't reach while it runs: components that each hold a large `roBitmap` and are created and removed many
    > times keep that memory until the app ends, as any bitmap in a reference cycle does. Setting the member to
    > `invalid` releases it at once.
    >
    > In developer mode, `bscs` and `query/r2d2-bitmaps` go on counting what the `m` of a removed component held:
    > nothing disposes it, and a finalizer runs only when the thread yields. The texture registry (`Graphics.ts`)
    > keeps descriptors, never the bitmaps, so that it doesn't stop them from being collected. A `WeakRef` to the
    > bitmap would: its target lives until the current job ends, and an app runs as a single job.
    >
    > Device-measured, OS 16.1, `test/simulator/probes/native-call-scope-probe` and `.../component-m-probe`.
    > Regression: `native-call-scope-app` and `component-m-app` in `test/cli/`, `SceneOnKeyEventReturn.test.js`,
    > `ComponentM.test.js`, `Graphics.test.js`.

    > **A list gives an item its `itemContent` again only for a change the item hasn't seen.**
    > Device-measured, OS 16.1, `test/simulator/probes/rowlist-content-rewrite-probe`:
    >
    > - Creation assigns `itemContent` once, whatever the item's observer writes back.
    > - A write that leaves a field's value unchanged does nothing.
    > - A new value from outside calls the item's observer once.
    >
    > These rules keep the engine there:
    >
    > - `Node.setValue` calls `makeDirty()` only when the value changed or the field notified
    >   (`alwaysNotify`). `update()`/`setFields()` must not add their own `makeDirty()` per field.
    > - `createItemComponent` clears `content.changed` after the first assignment.
    > - The per-frame re-assign (`ArrayGrid.refreshItemContent`, used by ArrayGrid, RowList and
    >   ZoomRowList) tests `ContentNode.holdersBehind`, not `changed`. `notifyParentFields` already notified
    >   the item's `itemContent` field of every write it delivered, so only a change it didn't deliver
    >   (silent, or made by an observer during the delivery) needs the re-assign. A node that derives
    >   state from its content without an observer (the built-in `ArrayGridItem` poster) overrides
    >   `Node.heldContentChanged`, which `notifyParentFields` calls with each notified field.
    > - `Node.setValue` still dirties a task's write to a node it doesn't own, unchanged or not: the
    >   task's copy may be stale, so the write must reach the owner.
    >
    > Regression: `rowlist-content-rewrite-app` in `test/cli/`.

    > **`notifyParentFields` must also fan out cross-thread.** It is the one notification path that starts
    > from a `Field` rather than from the node holding it, so it bypasses the fan-out `Node.setValue` does
    > through `rendezvousSet`. On a device the parent field's port observer _is_ the port the task waits
    > on, so a task mutating content held by an observed field (a rendezvous call applied on the render
    > thread) wakes itself; here the task holds its own copy and the render thread has to push the change
    > back. That is what `Field.container` (recorded by `Node.setValue`/`setValueSilent`, first writer
    > wins) exists for — it is the field's only route back to its owner's `syncType`/address. Regression:
    > `task-contentcache-app` in `test/cli/`.

    > **Observers a node's own machinery raises dispatch inline too.** A list's `itemFocused` from
    > `setFocus` or `jumpToItem` runs its observers before the call returns, even inside another observer
    > (device-measured, Roku Express 4K+ OS 16.0, `test/simulator/probes/list-focus-dispatch-probe`; the
    > `deferred-observer-app` fixture's unguarded read crashes on the device exactly where inline dispatch
    > reaches it). The engine once queued these "engine emissions" until the outermost observer
    > returned (`deferredQueue`, `enterInternalUpdate`), on the belief that a device delivers them from
    > the message loop. It doesn't, and the queue reordered every focus trace taken from an observer.
    > Don't bring it back to work around an app that reads state its own handler hasn't assigned yet:
    > that app crashes on a device too.
    >
    > One deferral path remains, gated by `observerDepth`, `initDepth` and `focusEmissionDepth`:
    > **`pendingInitFocusFields`**, for `focusedChild` emissions raised during a component's `init()`
    > (`initDepth > 0 && focusEmissionDepth > 0`). The reacting observer is often registered _after_ the
    > `setFocus` call, so a field (not a callback) is recorded and re-notified from the extension `tick`
    > hook after init unwinds (`deliverPendingInitFocus`, render-thread only). `notifyObservers` > **consumes** a field from `pendingInitFocusFields` as it dispatches so an inline re-focus of a
    > still-pending ancestor doesn't double-fire, and `invoke` zeroes `focusEmissionDepth` so a handler's
    > own focus changes are treated as app-initiated. `runAfterConstruction` shares its trigger (no init
    > and no observer on the stack): AnimatedImage replays its construction-time states through it, and a
    > list publishes the pending reset of new content (see the `ArrayGrid` focus model below). It drains
    > from `tick` **and** from `onMessageLoop`: a handler dispatched from the message loop returns there,
    > and while `Main` blocks in `wait(0)` no statement runs outside an observer, so a tick-only drain never
    > fires (a menu's content reset then never reached its ListPanel's `createNextPanelIndex`).
    > Regression: `init-focus-observer-app` (deferred delivery + no double-fire) plus the cascade apps
    > above; `panelset-content-nextpanel-app` for the message-loop drain.
    >
    > A third, separate queue — **`Field.runOnMessageLoop`** — holds the results of node operations
    > that are asynchronous on a device: every `ChannelStore` command publishes its result through it,
    > never inside the `command`/`request` write. It is drained (`deliverMessageLoopCallbacks`) **only**
    > from the core `onMessageLoop` extension hook — each `roMessagePort` `wait`/`GetMessage`/`PeekMessage`
    > pass on any thread, before the port is checked — and **never from the per-statement `tick`**:
    > a statement boundary is not a message-loop boundary (`onKeyEvent`, a `callFunc`'d function, `Main`
    > or a Task body keep running after issuing a command), so do not merge it into the construction
    > queue. Each pass runs only what was queued before it, one callback at a time (a chained command
    > waits a pass; a throw leaves the rest queued). Regression: `channelstore-node-app` in `test/cli/`
    > (re-entrant start sequence, next-statement check in Main and in a Task) and
    > `ChannelStoreCommands.test.js`.

    > **Argument binding is device-measured — `Field.satisfiedByEvent` (do not "generalize" it).** An
    > observer registered by _name_ is invoked with the `roSGNodeEvent` **only when it declares exactly one
    > parameter whose declared type accepts an object**; otherwise it is called with **no arguments** (every
    > parameter taking its declared default), which requires that no parameter is required; otherwise it is
    > **not invoked at all, silently**. There is no coercion and no partial binding, so a callback declaring
    > more than one parameter _never_ receives the event — not even when the extras are optional and the
    > first is `as object`. A default on the single parameter is irrelevant: `sub cb(e = invalid as object)`
    > still receives the event, not its default. This is not BrightScript's normal call-binding rule (which
    > would happily fill trailing optionals), so it cannot be delegated to `Callable.call` /
    > `getFirstSatisfiedSignature([event])` alone — that fallback matched the _zero-argument_ satisfaction
    > while the binding loop still assigned the event to parameter 0, which is how
    > `sub cb(state = "update" as string)` observing a Timer `fire` got an object in `state` and raised a
    > `Type Mismatch` on a later `state = "stop"` — a crash impossible on a device. Measured across 16
    > signature shapes × `observeField` / `observeFieldScoped` / `Timer.fire` / a string-typed field on Roku
    > OS 15.2 (all four identical); the probe app and its device trace are in
    > `test/simulator/probes/observer-signature-probe/`. Regression: "Binds an observer callback's parameters the way a device
    > does" in `test/cli/cli-scenegraph.test.js` (`observer-signature-app`).

2. **Re-entrant render — `Node.getBoundingRect`.** `localBoundingRect`/`boundingRect` refresh layout by
   rendering the whole tree from the root. If BrightScript queries a bounding rect _while a render is
   running_ — e.g. an `ArrayGrid`/`RowList` lazily creating an item whose `init()` or observer measures a
   `Label` — the refresh re-enters rendering and recurses. Guard: `SGRoot.rendering`, set around the
   scene/dialog render in `RoSGScreen` **and around `getBoundingRect`'s own refresh render**;
   `getBoundingRect` skips the full-scene refresh while `rendering` is true (returning already-computed
   rects, which also matches Roku — layout isn't finalized during `init()`). Keep any new synchronous
   "render the whole tree to measure" call behind this flag with a `finally` restore. Regression:
   `grid-measure-app` in `test/cli/`.

3. **Cross-thread serialization — AA/array cycles (`factory/Serializer.ts`).** `fromSGNode` dedupes
   revisited **nodes** via its `visited` WeakSet, but a plain AA/array cycle (a helper AA back-referencing
   its own task `m`, e.g. `this._plugin = m` — common in analytics SDKs) recurses
   `jsValueOf ↔ fromAssociativeArray` forever; the throw also aborts `checkTaskRun` before `started` is
   set, so the render loop retries every frame → OOM. Guard: containers share the visited set **per
   descent path** (added on entry, removed in `finally`) — a cyclic reference is dropped (`null`/`{}`,
   one-shot warning); a container referenced from two sibling paths still serializes both times. Don't
   "simplify" to whole-pass tracking like nodes — that drops diamond-shaped shared data. Regression:
   "circular container references" in `test/extensions/scenegraph/NodeSerialization.test.js`.

## Intrinsic UI transitions (`SGTransition.ts`) — logical state is instant, only presentation is timed

Nodes with built-in motion (today: `PanelSet` slides and list/grid/row-list focus motion) implement `UITransition`
and register with `sgRoot.addTransition` while moving. `RoSGScreen.getNewEvents` ticks them through
`sgRoot.processScenePass()`, before painting, and the frame stays dirty only while one is active, so an
idle scene costs nothing.

**Animations tick last in the pass** (`processScenePass`). A transition's settle publishes focus fields
(`rowItemFocused`, `itemFocused`) whose observers commonly start an Animation, such as JellyRock's backdrop
cross-fade. If animations are ticked before transitions, the paint draws the animated field's stale value
for one frame: the new image at full opacity, then its fade-in from 0. The same holds for anything else in
the pass that runs observers (Task updates, render queues, media events). Regression: "an animation
started from a settle observer…" in `RowListFocusMotion.test.js`.

The rules:

1. **Navigation state changes synchronously.** The focus index, the panel list, focus moves and every
   field a device emits at key time (`isGoingBack`, `numPanels`, `leftPanelIndex`) are still set inside the
   key handler. A transition only moves the presentation toward that state and emits the in-transit fields
   (per-frame `translation`, `slidingStatus`, `isOffscreenLeft`). Don't defer a logical change "until the
   slide ends". The one exception is device-measured: a panel sliding off the right stays a child until
   `slidingStatus` falls, even though it has already left `panels`/`numPanels` (`PanelSet.exiting`).
2. **Off means identical to before.** `sgRoot.uiTransitionsEnabled === false` (`DeviceInfo.uiTransitions`,
   CLI `--no-transitions`, env `BRS_UI_TRANSITIONS=0`), or a non-positive duration, settles synchronously
   on the same code path. vitest sets `BRS_UI_TRANSITIONS=0` (inherited by the spawned CLI suites), so
   every existing test runs settled. Transition tests opt in with `sgRoot.uiTransitionsEnabled = true` and a
   fake `sgClock` source, stepping `sgRoot.processTransitions()` themselves. One exception keeps a signal
   apps depend on: a key move along a RowList row publishes one in-transit `currFocusColumn` (half a column
   toward the key) right after `scrollingStatus` rises (`RowList.publishInstantSlide`). A device animates
   that move even with `skipFocusAnimations` (`rowlist-motion-rect-probe`), and the fractional values are
   the only horizontal-direction signal an app gets. The rects already report the new column. An app's
   `jumpToRowItem` stays instant. Regression: "with transitions off a key move along a row passes one
   in-transit currFocusColumn" in `RowList.test.js`.
3. **Motion advances in the tick, never in render.** `tickTransition` writes positions; `renderNode` only
   reads them, so layout passes stay pure and bounding rects report the in-transit geometry, as a device
   does. `PanelSet.renderChildNodes` does call `reconcileLayout`, which detects target changes. That call
   snaps a non-navigation change (an app resizing a panel) and starts a navigation slide. It doesn't move
   anything by elapsed time. With transitions off, a navigation never waits for that paint:
   `applyInstantSlide` reconciles at the end of `goBack`/`goForward`/`appendChildToParent`, so the jump, the
   `slidingStatus` pulse and the panel removal happen inside the call, not mid-frame, and also on a
   PanelSet that isn't drawn. Regression: "with transitions off a navigation settles inside the call" in
   `PanelSetSlide.test.js`.
   `BrightScriptExtension.onInit` clears the registry (`sgRoot.clearTransitions`), so a motion left
   running by one app never ticks into the next one on the same thread.
4. **Only a navigation slides.** `requestSlide()` (append/back/forward/replace) arms the next reconcile to
   animate. Any other layout change snaps. Don't make reconcile animate unconditionally: apps that size
   panels after attaching them would slide on startup.
5. **A tick reports what it did** (`TransitionTick`). "moving" and "settled" repaint; "waiting" keeps the
   transition registered with nothing to draw (a key held at the end of a non-wrapping list, a slide with
   nothing left to move holding `slidingStatus`). Returning "moving" there redraws every frame while the
   key is held.
6. **A settle can start the next transition.** `processTransitions` drops a transition _before_ ticking
   it and keeps it only when the tick reports it active or the owner re-registered during the tick. A
   settle observer writing `animateToItem`, or appending a panel, re-registers; dropping it after the tick
   froze the list mid-motion with `scrollingStatus` true. On a list, a motion its own settle observer
   starts is queued (`ArrayGrid.settleFollowUps`) and opens after the settle's last field: started inline
   (the observer runs inside the settle), the settle's tail wrote `scrollingStatus` false and the
   direction "none" over the new motion. Regression: "a motion started by a settle
   observer…" in `ListFocusMotion.test.js`.

PanelSet specifics (all device-measured, see `test/simulator/probes/panelset-slide-probe/README.md`):

-   a per-panel `easeOutQuint` lasting `slideDuration`, which is in **seconds**;
-   fixed role offsets (+5 / +80 / +115 ms) that don't scale with the duration;
-   the slide settles at 0.1 px;
-   a 40 px HD gap;
-   `isGoingBack` is a pulse;
-   a full-screen panel counts twice in `numPanels`;
-   `replaceChild` indexes panels, not children (the arrow Posters are children 0–1), and replaces only the
    last one: at any other index it returns `true` and changes nothing. A panel already in the set isn't taken
    out, so it is listed twice (`move-child-probe`, `PanelSetReplaceChild.test.js`).

List and grid focus motion (`LabelList`, `MarkupList`, `MarkupGrid`, `PosterGrid`, via
`ArrayGrid.focusMotionEnabled()`; device-measured, see the `list-focus-motion-probe` and
`grid-focus-motion-probe` READMEs under `test/simulator/probes/`):

-   `focusIndex` moves at the key, so the next key navigates from the target. The `itemFocused` _field_
    keeps the old value until the settle.
-   The motion is two-axis. `motionPos` is the unwrapped row and `motionCol` the column, each with its own
    segment (`FocusMotion.row`/`.col`). Each step is an `easeOutCubic` taking `motionStepMs(axis)`: lists
    200 ms; grids 330 ms (315 ms per row when the rows wrap).
-   A step lands when its time is up. Don't snap early: the device lands at u = 1, ~215 ms on a list.
    `currFocusRow` is `motionPos` modulo the row count, and `currFocusColumn` is `motionCol`.
-   `focusPercent` is the product of the row and column weights (`1 − fraction` on the cell being left,
    `fraction` on the next). It reads 0 below 0.05 and is rounded to 3 decimals. `itemHasFocus` is false on
    every item while moving.
-   Directions: `vertFocusDirection` for rows and `horizFocusDirection` (an undocumented grid field) for
    columns. Each opens when its axis starts moving. An axis that lands first resets its own; the last
    one resets after the settle.
-   A press mid-step queues one more step (one at most; further presses are consumed). A retarget
    (`animateToItem`, a held key's repeat) drops the queued step, or the motion would return to it.
-   A held key is released when the list leaves the focus chain (checked in `tickTransition`): the key's
    release goes to the newly focused node, and focus moving away never calls `setNodeFocus(false)` on the
    list. Without this the list repeats to its end and the scene redraws forever.
-   Focus leaving mid-motion (device-measured, `test/simulator/probes/focus-motion-edge-probe`): the motion
    runs on and its settle publishes only `scrollingStatus` false. `itemFocused` keeps the item the motion
    left, not even written silently. `unfocusedSettleIndex` remembers the target, so a later focus gain lands
    there (`focusGainIndex`).
-   Focus regained mid-motion keeps the motion. `publishMotionRegain` publishes the target item's
    `itemHasFocus` and then `itemFocused` at once, and the settle publishes `itemFocused` again.
    `motion.regained` keeps that item's `itemHasFocus` true for the rest of the motion. Don't re-apply the
    `itemFocused` field on a gain mid-motion: it still holds the item being left, so the cursor snapped back
    while the motion settled on the target. RowList and ZoomRowList weren't measured and override it to
    publish at the settle only.
-   Leaving the focus chain drops the focused item's `itemHasFocus` at once, from the list's `focusedChild`
    write (`ArrayGrid.setValue`), even while the list is hidden and not rendering.
-   Every jump path (`jumpToItem`, `jumpToRowItem`, `jumpToRow`) calls `settleMotion()` first.
-   A held key repeats after `motionHoldDelayMs()` (400 ms list, 530 ms grid). The first repeat ramps in,
    later ones are linear, and a repeat that can't continue (end of a non-wrapping row or column) eases
    out from rest. On release the step in flight eases out; the settle waits for the release.
-   `animateToItem` eases each axis over `cells × step`; `jumpToItem` and `skipFocusAnimations` are instant.
-   Drawing: `listMotionFrame()` offsets the settled layout by `shift` rows (the target window's top is
    `targetRow − currRow`, which also covers MarkupGrid's `updateCurrRow` scrolling), and places the
    indicator at `focusSlot`/`focusCol` (`gridMotionFocusRect` interpolates the columns). PosterGrid keeps
    `layoutByIndex` while moving, so the early-drawn indicator still frames the poster, and counts its
    reported extent from the settled window's rows only.
-   **List and grid rows move by their own heights, and the indicator resizes on the way** (screenshots in
    `test/simulator/probes/markupgrid-focus-resize-probe`, MarkupGrid, MarkupList and LabelList): with
    `rowHeights`/`columnWidths`, a fraction of
    a row scrolls that fraction of the row's own span (height plus spacing), and the indicator's top-left
    and size take the same fraction between the two items' rects, so it grows toward a larger item and
    shrinks toward a smaller one. `motionRowLayout` holds the vertical half (rows to draw, indicator y and
    height, window height) for MarkupGrid, PosterGrid, MarkupList and LabelList (CheckList and
    RadioButtonList through it); `gridMotionFocusRect` the horizontal. Never scroll by `itemSize` or one
    row's pitch: the rows and the ring then jump when the move settles. A wrapping list's wrap and section
    dividers take room too: each node's `spanOf(r)` adds `motionDividerSpace(r + 1, gap)`, the divider its row
    loop draws above slot `r + 1`, with the spacing that loop adds after it. Regression: the resize tests in
    `GridFocusMotion.test.js` and `ListFocusMotion.test.js`, and "rows scrolling across the wrap divider land
    where they settle" in the latter.
-   **A key's navigation state holds only at the observer depth the key set it at.** `navDirection`,
    `navAxis` and `animateRequested` are accessors that read 0/""/false inside an observer the move raised
    (`Field.currentObserverDepth()`), because that observer is app code: a `jumpToItem`/`jumpToRowItem`/
    `jumpToRow` it writes is an app jump (instant, no direction, no `itemUnfocused`/`itemFocused` on a row
    list). An opening observer that jumps supersedes the key's motion: `beginMotion` sees the motion it
    opened is gone and drops the move. A motion a settle observer starts is deferred to `settleFollowUps`
    and keeps the `animateRequested` it was requested with (ZoomRowList's ~265 ms `animateToRow` step).
    Regression: "an observer writes during a key move" in `ListFocusMotion.test.js` and
    `RowListFocusMotion.test.js`, and "an animateToRow written from a settle observer" there.
-   **A row change queued behind a slide along a row draws from the motion, not from `focusIndex`.** The
    queued press moves the focus cursor (and so the settled window) at once, while the slide on the old row
    is still in flight. RowList and ZoomRowList therefore:

    -   take the sliding row from `ArrayGrid.slidingRow()`: the motion's own row while its column segment
        moves, -1 once it lands;
    -   point the indicator column at `motionCol` only while that row slides, or on a row that doesn't wrap;
        a wrapping row at rest keeps its fixed slot;
    -   offset the rows by the motion frame whenever it differs from the settled window (RowList
        `frame.shift !== 0`, ZoomRowList rows from `motionPos`), not only once `rowMoved` is set.

    Keyed to `focusIndex`, the new row drew with the old row's moving column and jumped to the top before
    the rows scrolled, then snapped back (a flicker on a quick Right then Down). Regression: "a row change
    pressed during a slide along a row never shifts the row it moves to" in `RowListFocusMotion.test.js`.

-   **OK lands a running motion before it selects** (`test/simulator/probes/grid-ok-midmotion-probe`).
    `ArrayGrid.handleKey` calls `landMotionForSelect` ahead of every `handleOK`: the settle goes out at
    once, then lists and grids publish `itemFocused` again, and only then `itemSelected`. At rest OK
    publishes `itemSelected` alone. Without the landing, an app that tracks its focused item from
    `itemFocused` (Rokanban's team screen) opened the item focused before the move. Regression: "OK during a
    move lands it before itemSelected" in `GridFocusMotion.test.js`.
-   **Indicator layering is the same at rest and while moving, and depends on whether the app wrote
    `drawFocusFeedbackOnTop`** (screenshots in `test/simulator/probes/focus-opaque-layer-probe`, with an
    opaque focus bitmap; `grid-focus-layer-probe` used the see-through default ring and could not tell):

    -   written (XML attribute or BrightScript): honored as is, on every node;
    -   never written: the field **reads false**, yet grids and row lists (MarkupGrid, PosterGrid, RowList,
        ZoomRowList) draw the indicator **over** their items, while lists (LabelList, MarkupList) draw it
        **under**.

    `ArrayGrid.focusFeedbackOnTop()` holds the rule (`focusOnTopWritten` + `focusOnTopByDefault()`); every
    draw site asks it, never the raw field. `focusOnTopWritten` is class state, not a field, so
    `ArrayGrid.cloneNode` copies it (regression in `GridFocusFeedback.test.js`). Don't make the grid default `true` to get the over-the-items
    look (MarkupGrid once did): the device reads `false`. A moving indicator drawn over the cells regardless
    of the field hid the new item's content in an app whose side menu writes it false. RowList computes the
    in-transit rect up front (`motionIndicatorRect`) so it can draw it before the rows. ZoomRowList draws an
    under-indicator before the focused row's items, because its item offset depends on the measured title.
    Regression: the draw-order tests in `GridFocusMotion.test.js` and `RowListFocusMotion.test.js`.

-   **The footprint (an unfocused list's indicator) follows the same layering, but only lists have a
    built-in one** (screenshots in `test/simulator/probes/focus-footprint-layer-probe`).
    `focusFootprintBitmapUri` reads `""` on every node. Left unset, LabelList and MarkupList draw a built-in
    gray footprint on the focused item. MarkupGrid, PosterGrid and RowList draw nothing there, even with
    `drawFocusFeedbackOnTop` written true. So only LabelList, MarkupList (and TimeGrid, not probed) seed
    `ArrayGrid.builtinFootprintUri`. Don't seed it in the ArrayGrid base: once grids draw over their items,
    the translucent footprint shades the item the focus left (a RowList the app moved the focus away from).
    Regression: "draws %i built-in footprint while unfocused" in `GridFocusFeedback.test.js`.

Row lists (RowList, ZoomRowList; `rowlist-focus-motion-probe`) reuse the same engine through hooks.
`startFocusMotion` takes the target cell and an `apply` callback, and `openMotion` /
`emitMotionFrame` / `publishMotionSettle` / `directionFieldFor` / `onMotionPaused` are overridden.
`motionRowWeight`, `motionCellPercentIn`, `emitRowMotionFrame` and `settleRowMotionPercents` write
`rowFocusPercent` (ZoomRowList also `rowHeightPercent`, see `rowZoomWeight`) and `focusPercent` over the
`rowItemComps` matrix. Device facts that look like bugs but are not:

-   **The settle order differs per node and axis:**
    -   RowList row change: `itemFocused`, `rowHasFocus` swap, `scrollingStatus=false`, `rowItemFocused`.
    -   RowList move along a row: `rowItemFocused`, then `scrollingStatus=false`, with no direction field.
    -   ZoomRowList row change: `scrollingStatus=false`, then `rowFocused`, `rowItemFocused`.
    -   ZoomRowList move along a row: `scrollingStatus=false`, then `rowItemFocused`.
-   **A row change's column and indicator** (`rowlist-short-row-probe`, `rowlist-hero-grid-probe`):
    -   A `fixedFocusWrap` row whose items all fit floats its focus and is entered at the indicator's screen
        slot, clamped to its last item, not on its remembered column (`columnAtIndicator`). From a long row
        (indicator at slot 0) that is the first item; between two such rows (a grid made of 4-item rows) the
        column is kept. `fixedFocus` scrolls such a row to keep the focus at slot 0. `floatingFocus` keeps the
        screen slot.
    -   The indicator glides from its old x and size to the target slot and the new row's item size over the
        row change (`glideIndicator`): a landscape row's ring grows into a portrait row's. It doesn't snap to
        the target when the move opens. Its y is the target row's item top from the start.
    -   No row counter is drawn while the rows scroll.
-   `rowHasFocus` swaps only at the settle (`flaggedRow`), not when the motion starts. Any path that moves
    the cursor outside a motion must move `flaggedRow` too (`setFocusedItem`, `resetFocusForNewContent`).
-   An app's `jumpToRowItem` publishes **no** `itemFocused`/`itemUnfocused` (the field stays stale, and a
    later `itemUnfocused` reports the stale value). Key navigation, which routes through `jumpToRowItem`
    internally, still publishes both. A focus gain therefore lands on `rowItemFocused`'s row, not on the
    stale `itemFocused` (`focusGainIndex`). `Node.setNodeFocus` returns focusability, not "gained", so
    `ArrayGrid.setNodeFocus` re-applies the focus only when `focusOn` is true (a blur used to snap a RowList
    back to the stale row).
-   While a held key pauses before repeating, a RowList publishes an interim `rowItemFocused` and
    `itemHasFocus`.
-   **Clipping while moving** (screenshots in `test/simulator/probes/rowlist-clip-probe`): a move along a
    row clips nothing. A row change clips the scrolling rows to the window, which is each visible row's
    layout height (`rowLayoutHeight`, band included) plus its spacing, **the last spacing included**
    (`windowLayoutHeight`). Never derive the clip from `itemSize`/a uniform pitch: item components draw
    captions below the poster, and a row with a label/counter band is taller than `itemSize`. Either way
    they were cut mid-move. The scroll offset follows the same rule: rows move by the heights of the rows
    actually scrolled past (`slotOffset`/`slotSpan`), never by `shift × pitch`. With per-row `rowHeights`
    or `rowSpacings`, a uniform pitch overshoots and then snaps back at the settle (JellyRock's home rows;
    regression in `RowListFocusMotion.test.js`). The device also clips the focused row to its row height at rest; the engine
    doesn't (yet).
-   **A ZoomRowList row sliding under the fixed focus is cut at the row's left edge** (Roku's
    `zoomRowListDefaultLayoutTest` sample; see the `rowlist-clip-probe` README). The item losing the focus
    slides out of view there; the right side runs to the screen edge, and the focus ring stays outside the
    clip. `ZoomRowList.renderRow` pushes that clip whenever the row's items start left of the row.
    Regression: "a row sliding under the fixed focus is cut at the row's left edge" in
    `RowListFocusMotion.test.js`.
-   **ZoomRowList row decorations** (`rowDecorationComponentName`; `zoomrowlist-decoration-probe`):
    -   An on-top focus ring is drawn after every row and decoration, at rest (`settledIndicator`) as in motion.
        Drawing it with its item puts it under the decoration at rest and over it while moving.
    -   `rowContent` is written after the other fields.
    -   `rowFocus` never points past a row's items: `refreshContent` puts such a column on the last item for new
        `content`, and back to 0, unpublished, for items removed in place.
    -   Every path that moves the focus or the motion calls `publishRowZoom`: a row that scrolls off the list
        stops being drawn before the motion lands.
    -   Drop instances through `discardRowDecorations`, which releases their `rowContent`. Clearing the cache
        alone leaves them observing the row.
    -   Regression: `ZoomRowListDecoration.test.js`.
-   **ZoomRowList rows above the focus and new content** (`zoomrowlist-row-layout-probe`):
    -   `rowFocusPercent` follows the focus (`motionRowWeight`), `rowHeightPercent` and the row's size follow
        `rowZoomWeight`. They differ: a row above the focus keeps its zoom (`remainZoomedAboveFocus`), so it
        scrolls off at full height. Not when it doesn't zoom, and on a wrapping list only while it moves.
    -   The leaving row fades with its focus weight (`fadeOutAboveFocus`). `focusIsAtTop` applies both fields
        only while the top of `itemClippingRect` is 0. The ring neither fades nor resizes.
    -   New content keeps the focused row and column. It publishes `rowFocused`, and `rowItemFocused` only in
        the focus chain; a focus gain publishes that alone. `itemFocused` is never written, so
        `focusGainIndex` must not read it: that sent every focus gain back to row 0.
    -   Rows edited in place move the focus with its row, synchronously at each edit (`contentChildrenChanged`,
        `followFocusedRow`): removing the focused row goes to row 0, replacing it changes nothing, and moving a
        row is a removal plus an insertion. The remembered columns stay with the row INDEX. In a row change the
        row followed is the one at the top (`topMotionRow`), and a shift lands the motion on its target first.
        An emptied list and its first new row publish nothing.
    -   Observers can move the focus while these paths publish. `rowItemFocused` is written from the live focus
        (`publishRowItemFocused`), so a move made on `rowFocused` stands. A move made before an edit has placed
        the focus is dropped along with its motion.
    -   With `rowItemYOffset`/`rowItemZoomYOffset` set, the row title and counter reserve no space: items sit at
        the offset even when they overlap them.
    -   `animateToRow` never wraps; a key does.
    -   Regression: `ZoomRowListDecoration.test.js`.
-   **ZoomRowList default layout** (`zoomrowlist-defaults-probe`), for lists that leave the layout fields unset:
    -   The title space comes from the default row **height**, not from the drawing: an unset `rowHeight` is the
        item height plus `titleBand`, and an unset offset is `rowHeight - itemHeight`. Dropping the band puts the
        posters over the titles. Adding it at draw time moves the items of lists that set their own layout.
    -   The band is the tallest line of the title and counter the row shows, plus 6 px (14 zoomed) in HD or 9 px
        (21 zoomed) in FHD. An empty title or a title offset doesn't change it.
    -   Explicit heights are used as they are. Items taller than the row start above it (negative offset).
    -   The space between items scales with the item height. 0 and negative values are valid. `spacingAfterRow`
        defaults to 28 (HD) or 42 (FHD), also when it is 0.
    -   Items are cut at the row's left edge, and items, titles and decorations at the list top (`topCut`), at
        rest as in motion. The focus ring is never cut, so draw it outside those clips.
    -   `renderRows` stops at the first row whose top is below the screen, as a device does, even if that row's
        items would start above it.
    -   Regression: "ZoomRowList zoom defaults" in `ZoomRowList.test.js`.
-   A device ZoomRowList is not an ArrayGrid: it has no `vertFocusDirection`, `horizFocusDirection`,
    `skipFocusAnimations` or `numRows`. The engine keeps them, but doesn't emit the direction fields.
    `animateToRow` takes ~265 ms per row against ~330 ms for key steps.
-   RowList's `currRow` is the absolute top row (not a slot, as on ArrayGrid), so it has its own
    `rowMotionFrame`.
-   Regression: `test/extensions/scenegraph/RowListFocusMotion.test.js`. Rows are clipped to the viewport, and per-item focus frames are suppressed while moving
    (`hasNinePatch` must still follow `drawFocusFeedback`, or the reported rect loses its outset).
-   **Cached focus style must match the field.** The `ArrayGrid` constructor caches
    `vertFocusAnimationStyleName`/`wrap` from its own `floatingFocus` default, _before_ a subclass registers
    its default. Every subclass with a different default must call `applyVertFocusStyle()` at the end of its
    constructor: MarkupGrid, PosterGrid, LabelList and MarkupList do. The static layout keys off `wrap` and
    hid the mismatch, but the motion asks `isFixedFocusMode()`. A default-style list then animated as
    floating focus, with the indicator walking further down on every press.
    Regression: `test/extensions/scenegraph/ListFocusMotion.test.js`.

`PanelSet.focusIndex` must follow **where focus actually lands**, not where the PanelSet sent it.
Going back from a full-screen panel focuses the panel before it, and apps commonly redirect from that
panel's `focusedChild` observer (SceneGraphTutorial: `if isGoingBack then menuPanel.setFocus(true)`).
`syncFocusToActual()` runs after every focus move and at the start of each key press. Without it, the
Overhang title stays on the wrong panel and Right bumps. Regression: "navigation follows focus that an
app redirects while going back" in `PanelSetFullScreen.test.js`.

Regression: `test/extensions/scenegraph/PanelSetSlide.test.js` (fake clock, notification log, checkpoint
positions read off the device trace).

## Animation `control` — containers relay everything, `none` is inert, a pending `delay` reads "stopped"

**Device-measured** (probe channel: `test/simulator/probes/animation-control-probe`, Streaming Stick / Roku OS 15.2; the
engine reproduces all 37 records on states and value buckets). Four rules, each of which the engine got
wrong and none of which is guessable from the reference alone.

> The probe and its device/engine traces live in `test/simulator/probes/animation-control-probe`, same
> as `test/simulator/probes/observer-signature-probe` — re-measuring means rebuilding the
> channel from this section plus the trace format described in its README. The four rules below are the
> durable artifact; treat them as the record, not the traces.

1. **`control = "none"` is inert.** Writing it to a _running_ animation leaves it running and its
   interpolated fields keep advancing (opacity went 0.58 → 0.88 across the write). It used to route to
   `stop()`. The reference calls `none` the "initial state with no associated action" — which reads like
   it only describes the initial value, so this needed measuring.
2. **A container relays the whole control vocabulary, not just `start`/`stop`.** `ParallelAnimation` and
   `SequentialAnimation` forward `pause`, `resume` and `finish` too. This matters because a container's
   `updateAnimation` is a **no-op** — it animates nothing itself — so an un-forwarded `finish` flips only
   the container's own `state` and leaves every target field untouched, directly contradicting
   "All animated fields will be immediately set to their final values as if the animation had completed".
3. **`SequentialAnimation.finish` fast-forwards children that never ran.** Finishing during child 1 put
   children 2 _and_ 3 on their final values. Capture the cursor **before** calling `super.setValue`:
   `finishImmediately()` → `stop()` → this node's `stop()` override resets `currentChildIndex` to −1, so
   afterwards the active child is unknown. Sending `finish` to an already-stopped child still lands its
   target, because `finishImmediately` applies fraction 1 regardless of state.
4. **A pending `delay` keeps the PUBLIC `state` at `"stopped"`.** With `delay = 1`, `state` read
   `stopped` at start and through the delay, flipping to `running` only once it elapsed. The internal
   `_state` must still be `running` so `tick()` counts the delay down — hence the split between `_state`
   and `updateStateField`. **Only the initial delay was measured**: the repeat path re-seeds
   `delayRemaining` between iterations and deliberately does _not_ re-publish `"stopped"`, because what a
   repeating delayed animation reports between cycles is unmeasured. Don't "make it consistent" without a
   probe.

**Rule 4 has a sharp edge that bit twice during implementation.** A container polls its children to
decide when the group is finished, and if it reads the _public_ `state` field it sees a delay-pending
child as `"stopped"` — so it tears the whole group down before anything runs (`ParallelAnimation`), or
skips straight past the delayed child (`SequentialAnimation`). Containers must poll
**`AnimationBase.isSettled()`** (internal `_state`), never the field. For the same reason the
delay-pending publication is gated on `countsOwnDelay()`: both containers override `tick()` and never
decrement `delayRemaining`, so publishing `"stopped"` on them would stick forever. A container's own
`delay` is effectively ignored today (it relays `start` to its children immediately) — pre-existing and
**unmeasured**, so don't infer container delay semantics from this section.

Related edge: `resume` may only be relayed to children that are actually **paused**
(`AnimationBase.isPaused()`). `handleControl("resume")` restarts a non-paused animation from the
beginning, so relaying it blindly makes a child that had already _completed_ before the pause replay its
settled part — visible as a flicker in a mixed-duration parallel group.

Two things the probe **cleared**, so don't "fix" them: a device does **not** snap the target to
`keyValue[0]` when an animation with a delay starts (it stays at its authored value, as the engine
already did), and `pause` leaves each child's own `state` reading `paused`.

Regression: `test/extensions/scenegraph/AnimationControl.test.js`. Note the `resume` test asserts the
_paused precondition_ first — without pause propagation the children were never paused, so "they run
after resume" would pass vacuously.

## `PosterGrid` extent — asymmetric axes, trailing gaps, fall-back spacing

**Device-measured** (Streaming Stick / Roku OS 15.2, HD 1280x720 and FHD 1920x1080; probes
`postergrid-spacing-probe`, `postergrid-rows-probe`, `postergrid-captions-probe`,
`postergrid-margins-probe` and `postergrid-outset-axis-probe` under `test/simulator/probes/`, each fixture
isolating one unknown). The engine reproduces every width, every x/y offset and every uncaptioned height
exactly:

```
width  = Σ over DRAWN cols of (basePosterSize.x + colSpacing_i) + marginX + marginX
height = Σ over ALL N rows of (rowHeight_i + captionZone_i + rowSpacing_i) + marginTop + marginBottom
spacing_i = (column|row)Spacings[i] ?? itemSpacing.(x|y)
marginX = marginTop = 14 (HD) / 21 (FHD)
marginBottom = 50 (HD) / 75 (FHD),  but == marginTop when rows == 1 && numColumns > 1
```

Seven rules, each of which the engine had wrong:

1. **Short spacing arrays fall back to `itemSpacing`, they do not repeat the last entry.**
   `columnSpacings=[10]` across 3 columns measured 438 (`10 + 50 + 50`); repeating would have given 358. Note `LayoutGroup.itemSpacings` **is** device-confirmed to repeat — the two genuinely differ,
   which is why this was measured rather than reasoned by analogy. Watch the _fallback value_ too: it
   is `itemSpacing`, not the array's first entry (the old `defaultColumnSpacing` derived from
   `columnSpacings[0]`, which silently made short arrays behave like a repeat).
2. **The gap AFTER the last track counts**, on both axes — matching the reference's "the spacing after
   each row" wording. 3 columns of 100 at `itemSpacing.x = 50` measure 478, not 428.
3. **The axes are NOT symmetric.** `columnWidths` is **ignored** (cell width always comes from
   `basePosterSize.x`) while `rowHeights` **is** honored. Do not unify them into one helper.
4. **`rectMargins` is 14/14 (HD) and 21/21 (FHD)**, not `ArrayGrid`'s shared 24/4 — now measured on
   **both axes at both resolutions** by `postergrid-margins-probe` (`x=-14 y=-14 w=128` HD,
   `x=-21 y=-21 w=142` FHD), with `left == right == top` in all six of its cases. The FHD pair used to be
   an inference: the caption probe reads `boundingRect().height` only, so at FHD it pinned the vertical
   _sum_ (`21 + 75 = 96`) and nothing about x or about where the split falls. Any split summing to 96
   keeps every FHD height correct while moving every `y`, which is why that inference had to be closed by
   a probe printing the whole rect rather than argued from the design scale.
5. **The vertical outset is asymmetric: 14 above the first row, 50 below the last** (21/75 FHD), where
   the horizontal one is 14 on both sides. See the caption-zone section below — this was the "+36" that
   masqueraded as a missing caption zone for two rounds of probing.
6. **That extra bottom allowance is _conditional_** — absent exactly when the grid is a **horizontal
   strip**:

    ```
    marginBottom == marginTop   iff   displayed rows == 1 && numColumns > 1
    ```

    A **conjunction**, which is why no single variable explains it. `postergrid-outset-axis-probe` crossed
    17 cases × both resolutions specifically to kill the plausible single-axis rules, and killed all of
    them: **not** the column count (3 columns × 4 rows keeps the allowance, 3 × 1 loses it), **not** the
    content shape (one column 400 wide _keeps_ it; 3 columns of 100×400 lose it), **not** a width
    threshold (700 wide keeps it, 90 wide over 3 columns loses it — a threshold would have to be both
    above 700 and below 90), **not** the drawn item count (see rule 7), and **not** a mis-attributed
    caption allowance (a captioned 3×1 grid reads HD 172 = `14 + 100 + 23 + 21 + 14`, so the zone and the
    allowance are independent terms). That last one is only decidable at **HD**: at FHD,
    zone-present/allowance-absent and zone-absent/allowance-present both give 196. Run both resolutions —
    they cross-check each other.

    `rows` is the **declared** `numRows`, not the rows displayed: a 3-row, 3-column grid holding one row
    of content keeps the allowance (`grid-rect-probe` case `pg_3rows_1content`, OS 16.0). MarkupGrid has
    the same allowance and gate (`ArrayGrid.gridBottomAllowance`/`isHorizontalStrip`).

7. **Width counts the columns actually drawn; the allowance gate counts the columns declared.** A grid
   with `numColumns = 3` holding only 2 items reports a rect **two** cells wide (HD 228) — yet the
   allowance is still absent, which only a gate reading the declared `numColumns` produces. Two different
   notions of "columns" in one node, both device-measured (`countDrawnColumns` vs. `rectMarginBottom`).
   **Do not unify them.** Only reachable when no row is full (`content.length < numColumns`), which is
   why it went unnoticed until a probe case deliberately under-filled a row.

**Related general fix:** `Group.updateBoundingRects` built `rectToParent` from the node's _translation_,
discarding `drawRect.x/y`. Identical for an ordinary node, but a grid's `updateRect` outsets `drawRect`
by its focus margins — and a device reports that outset — so a grid's reported rect had the widened
width/height with un-offset x/y. It now derives the position from `drawRect` too.

The lesson below ("fixing two of three spaces is worse than fixing none, because the disagreement is
silent") has a corollary that this fix went on to demonstrate: **a _compensating_ error in a consumer is
equally silent, and repairing the producer is what surfaces it.** The leaked `+marginY` above was being
cancelled downstream by a `-focusMargins().top` subtraction in `RowList.getSubBoundingRect` (see the
grid-sub-rect section below). Both were wrong; together they read as correct. So when you fix a geometry
producer, audit its consumers for adjustments that were calibrated against the broken value — the tell is
a consumer-side correction whose magnitude happens to match the producer's error.

**All three coordinate spaces have to move together.** `rectLocal` stayed at `{0,0}` in the first cut,
so `localBoundingRect()`/`localSubBoundingRect()` disagreed with the parent and scene rects by the
margin (`ArrayGrid.getSubBoundingRect` bases its `"toParent"` variant on `rectLocal`). Local is parent-space
minus the node's own translation; fixing two of three spaces is worse than fixing none, because the
disagreement is silent.

**`Overhang` was the one node not positioning through `getDrawTranslation`** — it built its rect from
`origin` alone and passed `origin` to its children, ignoring its own `translation`. That made the
general fix above report `{0,0}` for a translated Overhang (previously `{30,40}` from the translation
path, which disagreed with where it actually painted). It now uses `getDrawTranslation` like every
other node, so its paint position and its reported rect agree. Regression: `OverhangLayout.test.js`.

**Per-track arrays: `rowHeights` follows the same fall-back rule as the spacing arrays.** It used to
resolve through `ArrayGrid.resolveNumber`, which _repeats_ the last entry — so `rowHeights=[200]` over
3 rows measured `3 x 200` instead of `200 + 100 + 100`. `resolveNumber` itself is left alone:
`ZoomRowList` depends on it and its behavior there is unmeasured.

**The trailing gap belongs to the reported extent, not to drawn geometry.** `computeRowWidth` feeds
both the reported width and the section/wrap divider rect; letting the trailing gap into the divider
drew it past the last poster's right edge. The divider takes the content-only width
(`includeTrailingGap: false`).

### The caption zone: there is no base caption zone

The "+36 the device reserves per cell with `caption1NumLines = 0`" recorded here for two rounds **was not
a caption zone at all** — it is the grid's own asymmetric **bottom** outset (rule 5 above). The
`postergrid-captions-probe` decoded it across 22 field combinations × {1 row, 2 rows} × {HD, FHD} = **88
readings, all reproduced exactly**:

```
height      = rows * (posterHeight + captionZone) + rowSpacing terms + marginTop + marginBottom
captionZone = 0                                            when caption1NumLines + caption2NumLines == 0
            = 23 + Σ lineHeight(font_i) * lines_i + captionLineSpacing * gaps
gaps        = max(0, lines1-1) + max(0, lines2-1) + (both blocks present ? 1 : 0)
```

**Why every pre-registered hypothesis lost, and to what.** Six candidate models were written down before
the run (five of them some form of "base zone + per-line"). All six were wrong the same way:

-   **The allowance is per _grid_, not per cell.** `h2 − h1` is exactly one cell in every one of the 22
    cases, so solving for the residue from the 1-row and the 2-row readings independently gives the same
    number (36 HD / 54 FHD). Only a grid-level term can do that. This is what a "cell padding" or
    "caption zone" model cannot fit, and it is invisible if you only ever measure one row count.
-   **It is not caption-related.** It is present with `caption1NumLines = 0`, and unchanged when
    `captionVertAlignment` is `center`/`above` — which draw the caption _over_ the poster, so no zone is
    needed at all. (Also already known not to be the empty-caption background:
    `showBackgroundForEmptyCaptions = false` changed nothing.)
-   **It is not poster-relative.** A 200- or 300-tall poster grows the cell 1:1 and nothing more.

**The caption base is 23, and it does not scale.** Three line counts (1, 2, 3) put the intercept at 23
with no extra step at the 0→1 boundary, and it measured **23 at both HD and FHD** — the lone non-scaling
value in this node, where every other margin goes 1.5×. It replaced a `captionVerticalMargin * 2` term
that gave 24 HD / 36 FHD. Above that base the zone is font-metric-driven (Largest → 61/line HD, Tiny →
18/line HD, matching the device's own `Label` heights), and `captionLineSpacing` is charged **per gap** —
`n−1` within a block plus one between the two blocks — which the engine already had right.

**Still divergent, but not here: the per-line term is 1–2px short.** The engine asks for the right thing
(the caption font's line height) but `RoFont.measureTextHeight` returns the font's _point size_, where a
device returns its real line height: device `Label` heights are SmallerBold 21/31, Largest 61/91, Tiny
18/26 against the engine's 20/30, 60/90, 16/24. So a captioned PosterGrid is still short by
`lines × 1..2`. That is an **engine-wide font-metric** gap — it moves every `Label`, `MultiStyleLabel`
and `ScrollableText` too, not just a caption — so it is deliberately **not** patched inside PosterGrid,
where it would hide behind a grid-shaped fudge factor. `PosterGridExtent.test.js` therefore pins the
uncaptioned heights absolutely and the captioned ones as _increments_, which hold under either metric.

**One inference from that run was later measured false, and is worth keeping as a worked example.**
caption2's per-line cost measured 20/29 against caption1's 21/31 with both fields defaulted, yet the two
were _equal_ when set explicitly to the same font — read at the time as the device defaulting
`caption2Font` to the non-bold face while the engine defaults both to `font:SmallerBoldSystemFont`. The
margins probe set `caption2Font` explicitly to each face in turn (group N) and the device returned
**identical heights for both**. `SmallerSystemFont` and `SmallerBoldSystemFont` share a point size, so
height cannot separate them and the increment gap was never evidence about a font identity at all. It is
fully explained by the metric gap in the previous paragraph: the device's real `Label` line heights are
21/26 HD and 31/38 FHD against the engine's point sizes. **The engine's bold default is correct.** The
lesson: an inference drawn from a _difference between two derived quantities_ inherits every error in
both, and here one of those errors was already known and documented one paragraph up.

**The probe measures heights, so anything that is not a height is unpinned by it.** Three values in this
node rode along on the 88 readings without being measured by them — the FHD `rectMargins` split, the FHD
**x** margin, and `CaptionTextOffset`. All three were marked as inferences in code, and
`postergrid-margins-probe` then measured all three directly. **Two of the four things it checked were
wrong**, which is the argument for marking inferences rather than letting them read as measurements:

-   the FHD split (21/75) and the FHD x margin (21) were **right** — the plain 1.5× scale wins, and
    `left == right == top`;
-   `CaptionTextOffset` was **wrong**: device-measured **0**, not `round(23 / 2)` = 12. The text starts
    immediately below the poster and the entire 23px base sits _below_ it, rather than being split around
    it.

Why heights could not have settled the split: any pair summing to 96 keeps every FHD height in the 88
readings correct while moving every `y`. Measuring `CaptionTextOffset` needed a **screenshot**, not a
rect — a caption `Label` lives inside an internal item component and `ArrayGrid.resolveSubpart` maps an
item sub-rect to that component, so no `findNode`/`localSubBoundingRect` path reaches the Label. The
probe renders a real cell beside a reconstruction whose caption box is placed at a known offset of 0 and
subtracts the two columns' first inked rows, so the glyph-box-vs-line-box term and the antialiasing
cancel instead of being eyeballed; the decoder was mutation-tested first (`CaptionTextOffset = 20` → the
subtraction reads 20; a block-count-dependent offset → the two pairs disagree). The test suite still
asserts integrality and containment rather than only the constant, because those hold under any offset.

**`CaptionTextOffset = 0` was still only half the answer: it holds for a flat background, not the
DEFAULT one.** `postergrid-margins-probe`'s group P fixture always overrode
`captionBackgroundBitmapUri` to a transparent, non-`.9.png` bitmap to keep its ink detection clean — so
it never saw what happens with the field left unset, which is what most real apps do (including Roku's
own `PosterGridExample` sample). `postergrid-caption-offset-probe` re-ran the same subtraction crossed
against caption font weight (bold vs. plain) and background (transparent override vs. default),
8 columns / 5 pairs, one HD device run:

```
control (bold, transparent)        0   — reproduces group P exactly
font weight (plain, transparent)   0   — NOT the cause
default background (plain)         11
default background (bold)          12  — 1px from the plain reading, attributed to ink-detection
                                          noise (bolder strokes cross the threshold earlier), not a
                                          real font-dependent term
```

Font weight was never the variable; **the default caption background is a real `.9.png`, and a device
insets the caption text by that bitmap's own content-margin instead of drawing it flush** — the same
mechanism `ArrayGrid.focusMargins()` already uses for a focus bitmap's content-margin over its flat
`marginX`/`marginY` fallback, just never wired up for caption placement. `PosterGrid.ts` now resolves
this via `resolveCaptionTextOffset()`: when the resolved caption-background bitmap is a valid 9-patch
(`RoBitmap.ninePatch`), the offset is that bitmap's own `getPatchSizes().margins.top`; otherwise it
falls back to the flat `CaptionTextOffset` (0). This only applies to the below/above (zone-reserving)
branch — an on-poster caption (`top`/`center`/`bottom`) has no zone to be inset from.

Because most real apps never set `captionBackgroundBitmapUri`, the DEFAULT case matters more than the
override group P tested — so `caption_background.9.png`
(`src/extensions/scenegraph/common/images/{HD,FHD}/`) was recalibrated to make its own `margins.top`
match the reading (11 HD; a few 1px alpha-only marker pixels, no visible change). FHD (17) is the same
1.5× inference this node uses for its other margins, **not** separately device-measured — this probe
has not been run on an FHD device. A CUSTOM `captionBackgroundBitmapUri` that is itself a 9-patch
inherits `resolveCaptionTextOffset()` by construction, but no probe case exercised one, so that path is
also unmeasured.

### A hidden PosterGrid must measure what a visible one measures

`ArrayGrid.measureHiddenExtent` re-derives the extent arithmetically for the case it exists for — an app
assigns content to a still-hidden grid, sizes sibling UI from `boundingRect()`, then reveals it. Its
generic path adds `itemSize[1] + margin.y * 2` **per row**, which is device-correct for a grid whose
outset is symmetric and per-row (`LabelList` measured `Σ rowHeights + gaps + rows × 2 × marginY`) but
cannot agree with PosterGrid's once-per-grid asymmetric outset at more than one row count, and cannot see
a caption zone at all. So `PosterGrid` **overrides** `measureHiddenExtent`, and both paths derive their
per-row terms from the same helper (`accumulateRowExtent`).

**The override is reached from the hidden branch of `renderNodeContent`, which runs none of the setup the
visible branch does below it.** So everything the visible pass does before laying out a row, the hidden
pass has to do for itself, and the list is longer than it looks:

| shared step                                                              | why the hidden pass needs it                                                                                                               | symptom when it's missing                                                                                                                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `content.changed` → `refreshContent()`                                   | `renderNodeContent` runs it only on the visible path (the inherited `measureHiddenExtent` does it itself, so overriding it drops the step) | content appended _after_ `content` was assigned is invisible to the measurement — a feed arriving late measures the stale row count                                            |
| `currRow` ← `isFixedFocusMode() ? updateCurrRow() : updateListCurrRow()` | `getRenderRowIndex(r)` maps a row _position_ to a content index through `currRow`                                                          | a grid scrolled past its first page measures its ORIGINAL rows: wrong height under per-row `rowHeights`, and under fixedFocus a wrong drawn-column count, so a wrong width too |
| `numCols` ← declared-or-inferred column count                            | `rectMarginBottom` and `computeReportedWidth` both read it                                                                                 | the strip gate and the reported width read 0 columns                                                                                                                           |
| rows actually **covered**, not rows requested                            | the bottom allowance is gated on the count, and a row can drop out at either end (out-of-range index, scene-edge cutoff)                   | fixedFocus with a partial last page: 50 charged where the visible pass charged 14                                                                                              |
| wrap/section divider between rows                                        | `wrapDividerHeight`/`sectionDividerHeight` are plain field reads — nothing about them needs laid-out items                                 | fixedFocusWrap short by one divider (HD 24) once the window wraps past the last row                                                                                            |

`resolveLayoutTerms` holds the first three and both passes call it, so they cannot drift again;
`accumulateRowExtent` holds the last two and returns `renderedRows` alongside the extent.

The trap worth remembering: before the override, the inherited arithmetic agreed with the visible pass at
**exactly one row** and diverged in _both_ directions either side of it (HD: 0 at 1 row, −28 at 2, −56 at
3). A single-row regression test would have passed and proved nothing. Any test here must vary the row
count _and_ the scroll position _and_ the focus style — the divergences above hid behind a grid measured
unscrolled at `focusIndex` 0, which is exactly where all the paths coincide. Pinned by
`PosterGridExtent.test.js` ("a hidden grid picks up content appended after the content node was assigned",
"a hidden %s grid measures the same extent as a visible one after scrolling").

## A grid's reported rect is outset — its item sub-rects are NOT

Three outsets meet on `subBoundingRect("item<r>_<c>")` and only two of them exist. Keep them apart:

| outset                                                       | applied by                 | shows up in                                                                                     |
| ------------------------------------------------------------ | -------------------------- | ----------------------------------------------------------------------------------------------- |
| `rectMargins()` + `reportedExtent()`                         | `ArrayGrid.updateRect`     | the **grid's own** reported rect (device-measured)                                              |
| `focusMargins(bmp)` → the 9-patch's declared content margins | `ArrayGrid.focusFrameRect` | the **drawn** focus frame — paint only (a device's `focusIndicator` reports a frame, see below) |
| _(none)_                                                     | —                          | an **item sub-rect**                                                                            |

**The own rects, DEVICE-MEASURED** (OS 16.0, `test/simulator/probes/grid-rect-probe`, HD and FHD). The
outsets don't depend on the focus bitmap, `drawFocusFeedback`, focus or visibility, and they count the
spacing after the last row. `reportedExtent` holds each rule, so the visible and hidden passes can't
drift:

| node       | sides / top                         | bottom                                                                     | extent                                                                                  |
| ---------- | ----------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| MarkupGrid | 22 (both resolutions)               | 22, plus `gridBottomAllowance` (36 HD / 54 FHD) unless `isHorizontalStrip` | columns plus the spacing after each (none for one column), rows plus spacing            |
| MarkupList | 24 / 6 HD, 36 / 9 FHD               | 5 × top                                                                    | rows plus spacing, outset once per list                                                 |
| RowList    | 22 (both resolutions)               | 22                                                                         | `itemSize.x`, and the first `min(numRows, rows)` rows plus spacing, whatever the scroll |
| PosterGrid | see the `PosterGrid` extent section |                                                                            |                                                                                         |

**Override `focusFrameRect`, never `renderFocus`.** `renderFocus` is a template like
`renderNode`/`renderNodeContent`: it owns which uri and blend field the focus state selects, the validity
guard, the `hasNinePatch` write that `rectMargins()` reads, and the `drawImage` call —
`focusFrameRect(itemRect, bmp, index)` owns only the geometry. `PosterGrid` used to override the whole
method to specialize its rect math and silently dropped both the blend color (making
`focusBitmapBlendColor` _and_ `focusFootprintBlendColor` no-ops on that type) and the `hasNinePatch`
write; a geometry-only hook makes that class of omission impossible. Two deliberate asymmetries in
`PosterGrid`'s override, both pinned by `GridFocusFeedback.test.js`: its outset is device-measured
constants (`marginY + focusPadding*`) so it is **not** gated on `bmp.ninePatch` the way the base is —
there are no markers to read — and it takes only `posterRect`'s x/width, so the frame's height still spans
the caption band. The `index` parameter is what lets it find that cell's laid-out poster; it replaced a
`focusLayoutOverride` field that the call sites set and cleared around `renderFocus` to smuggle the layout
in. `-1` means "the caller has no index" (`TimeGrid`, and the row-based grids, whose position is
(row, col) rather than a flat content index).

The base's non-9-patch branch returns `itemRect` **itself, not a copy**: `Group.drawImage` writes
`rect.width`/`rect.height` for a plain bitmap and `renderItemComponent` then positions and clips the item
against the same object, so the scaled size the draw computes is what the item is laid out against. An
override returning a fresh object severs that link — which is what every override wants, but do it
knowingly.

The calibrated invariant is **an item sub-rect is the bare item slot, focused cell included**. Neither the
grid's outset nor the focus frame reaches it. Each of the three
methods reports that rect in its own space. DEVICE-MEASURED on OS 16.0 over PosterGrid, MarkupGrid and
RowList, under an offset parent, with the grid's own scale and with two rows
(`test/simulator/probes/subrect-space-probe`, `device-trace-os16.0.txt`):

| method                 | space                                                     | item 1 of a grid at [100,40] in a Group at [700,40], 100x100 items 20 apart |
| ---------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------- |
| `sceneSubBoundingRect` | scene                                                     | `{920,80,100,100}`                                                          |
| `subBoundingRect`      | **the grid's own**, from its translation origin, unscaled | `{120,0,100,100}`                                                           |
| `localSubBoundingRect` | the item's own                                            | `{0,0,100,100}`                                                             |

`subBoundingRect` is **not** the grid's parent space, whatever `ifsgnodeboundingrect.md` says ("in its
parent node's coordinate system"). Read "parent" as the item's parent, the grid. Under the grid's own
`scale="[0.5,0.5]"` it still reports `{120,0,100,100}` (scene `{…,50,50}`). `list-focus-motion-probe`
corroborates `local` independently: every `localSubBoundingRect("itemN").y` is 0 on the device.
`ancestorSubBoundingRect` walks up from the grid's **parent** space (the sub part through the grid's own
transform), so `getSubBoundingRect` keeps an internal `"ancestor"` type for it. See the ancestor rule below.

**A sub part the grid does not have** (`"bogus"`, `item9` past the content, or `item2` on a 2-row
RowList) is a **zero-size rect at the grid's translation origin**: `{0,0,0,0}` in parent/local, and the
origin's scene point in scene space. It is _not_ the grid's own rect, despite the spec. A **non-grid**
node (a Rectangle in the same probe) does return its own rect, as the spec says. So
`Node.getSubBoundingRect` is only that own-rect fallback, and every sub-part rule lives in
`ArrayGrid.getSubBoundingRect`. A missing part returns a literal `{0,0,0,0}` for parent/local;
converting the origin through scene space and back leaves a `1e-14` residue under a fractional scale,
which breaks `r.x = 0` in an app. For scene it reads the own rect first (which refreshes layout), then
steps back to the origin by `rectLocal × scale`. For ancestor it is the grid's translation.

Pinned by `SubBoundingRect.test.js` (injected rects, including an outset grid), by
`RowListItemSubRect.test.js` over {HD,FHD} × {`RowList`,`ZoomRowList`} × translations (which asserts the
_composition_ rather than either mechanism), and by the CLI fixture `rowlist-subrect-app` (which derives
its own expectation from its declared `translation`/`rowItemSize`, so no pixel constant can drift).

**Row lists compute their sub parts from layout** (`layoutSubpartRect`, DEVICE-MEASURED in
`test/simulator/probes/grid-rect-probe`, HD and FHD). A device reports every cell, including rows scrolled
off or past `numRows`, at its laid-out position. So `RowList.layoutSubpartRect` derives each rect from the
focus state, with no item component involved:

-   `item<r>_<c>` is the cell's `rowItemSize` slot, not the item component's drawn box. A column past the
    row's end is a zero-size rect at the row's left edge.
-   `item<r>` is **row r**: `{focusX, itemsY, itemSize.x, rowHeight}`. `focusX` is the focused item's x,
    the same in every row. ZoomRowList reports `{0, rowTop, rowWidth, rowHeight}` and keeps its cells
    component-based, so its off-window rows are still missing.
-   Each row keeps its own horizontal scroll. Fit and floating-focus scrolling are measured against the
    **list's** width (`itemSize.x`), not the screen's (`RowList.listWidth`). fixedFocusWrap reports
    linear positions, like fixedFocus.
-   **A RowList motion in flight moves them, frame by frame** (DEVICE-MEASURED, OS 16.0,
    `test/simulator/probes/rowlist-motion-rect-probe`). While the focus changes rows, every rect scrolls
    with the rows (`motionScrollY`, the same frame `renderContent` draws). While it moves along a row, that
    row's cells and its `item<r>` rect slide (`cellX`). A MarkupList is different: its rects stay
    static during a motion (`list-focus-motion-probe`). Overlays that track the incoming row read these
    per-frame rects. `skipFocusAnimations` lands only a RowList row change at once
    (`RowList.skipsFocusAnimation`): a move along a row still slides.
-   **`itemsY` uses the focused row's label band for every row**, not the row's own band. While the focus
    moves between two rows, the band blends between theirs (`focusBandHeight`). A label-less row under a
    labelled focused row reports its items one band lower than they are drawn (device: drawn at 530,
    reported at 566). Same probe, with a device screenshot. Floating focus is unmeasured: it uses the
    focused row, not the top visible row.

Flat grids (MarkupGrid, MarkupList, PosterGrid) still read their item components. That diverges from the
same probe in three ways: a device reports the slot size (`itemSize`), reports a hidden grid's items, and
reports items past the window at their layout positions (`mg_scrolled`).

**Still divergent from the probe, not fixed:**

-   `focusIndicator` on a device is the focus frame: the focused item outset by 21 (PosterGrid) or 22
    (MarkupGrid/RowList) at FHD, reported even while the grid is unfocused. `local` is the outset itself
    (`{-21,-21,142,142}`). The engine resolves it to the focused item. Those outsets equal each grid's own
    `rectMargins` at FHD, but there is no HD data yet.

**`ancestorBoundingRect(A)` / `ancestorSubBoundingRect(id, A)`** are the rect in A's own coordinates.
Each node in between applies its translation, scale and rotation around `scaleRotateCenter`
(`localRectToParent`, `RoSGNode.rectInAncestor`), and A's own transform is not applied. A node that isn't
an ancestor (or is the node itself) gets `boundingRect()` / `subBoundingRect(id)` (DEVICE-MEASURED,
`grid-rect-probe` case `a_chain`). The walk reads fields, so it refreshes layout once, not once per hop.

**On component-based grids the grid's own outset doesn't leak into an item sub-rect only because it
cancels.** `ArrayGrid.sceneRectToOwn` re-expresses the item rect as `rectLocal.y + (subScene.y -
this.rectToScene.y)`. That cancels the outset **only if `rectLocal` and `rectToScene` carry it
identically**. `ownRectToScene` relies on the same identity in reverse. Any future per-space adjustment
must therefore be applied to all three spaces, or it reappears as a residue in every sub-rect.

### Worked example: two compensating errors that read as correct

An app positioned a home-screen preview overlay from a `RowList`'s focused-item sub-rect. Three PRs each
chased the same device symptom ("the overlay sits too low"), and two of them subtracted the _same_ outset:

| state                                                            | `sub.y − focusedPoster.y`                        |
| ---------------------------------------------------------------- | ------------------------------------------------ |
| `marginY` = 33/22 (square, unmeasured)                           | +33                                              |
| `marginY` → 6/4 (device-measured)                                | +6                                               |
| plus a `− focusMargins(bmp).top` in `RowList.getSubBoundingRect` | **0** ← aligned, by two errors cancelling        |
| minus the `+marginY` leak, once `updateBoundingRects` was fixed  | **−6** ← regression: overlay one margin too high |

Why it stayed invisible: the cancellation was _exact_ for that app, whose focus 9-patch declares 6px
content margins — the same number as `RowList`'s FHD `marginY`. The default `focus_grid.9.png` declares
19px, so the CLI fixture (HD, `marginY` 4) had visibly _un_-cancelled arithmetic all along, and that
expectation was simply moved (`−15` → `−19`) rather than questioned. The footprint outset's own regression
test asserted only the _shape_ of the outset (`top > 0`), never a pixel count, so it never disagreed with
a device either.

Two facts settled which side was wrong: `sceneSubBoundingRect` was _already_ `poster − top` before the
producer fix (the three spaces silently disagreed by `marginY`, and the fix only made `toParent`/`local`
agree with the space that already leaked), and `PosterGridItem`'s sub-rect independently moved onto its
poster. The consumer-side subtraction was deleted. RowList's sub parts are now computed from its layout
(above), which has no outset term at all.

Do not "fix" a misplaced focused-item overlay by adjusting this rect: the painted frame legitimately sits
outside the reported rect, and that asymmetry is what makes the wrong fix look right.

### Known fallout from the `updateBoundingRects` fix

-   **A `LayoutGroup` positions a grid by its outset rect, as a device does.** `chooseActiveRect` prefers
    `child.rectToParent`, so the outset rect lands in the layout slot. DEVICE-MEASURED (`grid-rect-probe`
    cases `lg_*`): a MarkupGrid or RowList after a 40px Rectangle in a vertical LayoutGroup with spacing 10
    gets translation `[22,72]`, a PosterGrid `[21,71]` at FHD, and the next sibling follows the outset
    rect. Don't add a paint-rect hook.
-   **`renderTracking` flips on the ancestor.** `updateParentRects` (`Group.ts:674-696`) unions the moved
    `rectToParent` into the parent: a plain `Group` wrapping a `LabelList` went `{0,0,348,216}`/`"full"` →
    `{-24,-4,348,216}`/`"partial"`. Apps gating viewable-impression work on `renderTracking == "full"`
    silently stop firing.
-   **Two untested side effects**, both arguably now _correct_ by the fix's own rationale and worth locking
    in with a test rather than reverting: `SimpleLabel` reports the anchored glyph box (a center/center label
    at `[500,300]` reports `{473,288}`), and `PosterGridItem`'s sub-rect landed on its poster (`sub.y` 4 → 0).

## `ArrayGrid.scrollingStatus` — a lazy pulse around the focus settle, in device order

Per `zoomrowlist.md` the field is "set to true whenever the list is scrolling the focus horizontally or
vertically". It is documented only under `ZoomRowList` but exists on **every** `ArrayGrid`-derived node on
a device, and apps alias it up from a plain `RowList`. The order of a move is **device-measured**, the same
on RowList (Roku OS 15.3, `test/simulator/probes/list-refocus-settle-probe`) and LabelList/MarkupList
(OS 16.0, `test/simulator/probes/list-focus-motion-probe`):

```
key:     scrollingStatus=true → itemUnfocused → vertFocusDirection=down|up
motion:  currFocusRow 0.10 … 0.99            (instant path: skipped)
settle:  currFocusRow → itemFocused → scrollingStatus=false → rowItemFocused → vertFocusDirection=none
```

The rules below are easy to get backwards. An earlier version put **both** edges ahead of every settled
field. That was half right: it was built for an app that tears its overlay down on the falling edge and
rebuilds it from `rowItemFocused`, and the device order still serves it.

1. **The falling edge goes after `itemFocused` and before `rowItemFocused`.** Apps tear transient scroll
   state down on the falling edge (hiding a shared overlay/preview container that belongs to the
   _outgoing_ item) and rebuild it from the `rowItemFocused` settle. Put the edge after `rowItemFocused`
   and the teardown runs last: the focused item's poster **and** its preview player both vanish.
   `openScrollPulse` goes out before `itemUnfocused` and `closeScrollPulse` right after `itemFocused`.

2. **A key that scrolls nothing must emit NOTHING.** That is why the pulse is _armed_ by `handleKey`
   (`armScrollPulse`) and only _emitted_ by the settle paths (both edges idempotent per press), rather
   than opened before the handler and closed after it. A boundary press on a non-wrapping list, or any
   key while the grid is outside the focus chain, publishes **no** focus fields at all. A pulse there is
   a teardown with no settle behind it. (Reachable in practice: `StandardDialog`/`Dialog`/`PanelSet`
   forward keys to children without checking focus.)
    - It is not `alwaysNotify`, so a device emits nothing on those paths.
    - Don't add `alwaysNotify`: the pulse always changes value, so both edges notify without it. Adding it
      resurrects the spurious same-value notification that `ZoomRowList`'s old redeclaration produced.

`handleKey` arms **inside** its `try`, and `endScrollPulse` disarms (and closes a stranded pulse) in the
`finally`. An exception from an observer must not strand the field at `true`, which would silently
suppress every later notification.

The settle paths are:

-   `ArrayGrid.setFocusedItem`;
-   `RowList.setFocusedItem` _and_ `setRowItemFocused`. The horizontal handlers reach the latter directly,
    so it opens the pulse too and closes it right before `rowItemFocused`;
-   `ZoomRowList.setFocusedItem` (open before `rowUnfocused`, close after `rowFocused`, before
    `rowItemFocused`) _and_ its direct `rowItemFocused` write in `handleLeftRight`;
-   the animated list motion (`moveFocusAnimated`/`settleMotion`), which emits the same order spread over
    the motion's frames.

**TimeGrid** still uses `emitScrollPulse` (both edges ahead of its settle), because its
channel/program settle order has not been measured. Probe it before moving its edges. Adding a new
navigation path means opening and closing the pulse in it.

`jumpToItem`/`jumpToRowItem` deliberately do **not** pulse: those are content-loading paths, and
device-confirmed not to scroll the focus. `animateToItem` pulses on an animated list (device-measured)
but not on the instant path.

Related trap in the same area: `ZoomRowList.handleUpDown` must **not** pre-assign `this.focusIndex` before
calling `setFocusedItem`, which reads it as the _outgoing_ row to emit `rowUnfocused` (and assigns it
itself). Pre-assigning made that emission dead, so an app collapsing the outgoing row never got the
callback.

Regression: `test/extensions/scenegraph/ArrayGridFields.test.js` (asserts on a merged notification log, so
values _and_ order are pinned — including three no-pulse cases), `ListFocusMotion.test.js` and the channel-info/time-pan test in
`test/extensions/scenegraph/TimeGrid.test.js`.

### `currFocusRow`/`currFocusColumn` must be current BEFORE `itemFocused` fires

Both fields are documented on the base `ArrayGrid` (`arraygrid.md`), not just `RowList`. Apps commonly read
`currFocusRow`/`currFocusColumn` **synchronously from inside an `itemFocused` observer** — e.g. a header
that collapses once the focused row leaves index 0 (found via a real app, Jellyfin-Roku's
`VisualLibraryScene`). Since an engine emission dispatches its observers inline (see "Observers a node's
own machinery raises dispatch inline too" above), whichever field is `super.setValue`'d _first_ in
source order is the one an observer on a _later_ field sees as already-settled — and vice versa. Two bugs
from getting this backwards, both fixed together:

1. `ArrayGrid.setFocusedItem` never wrote `currFocusRow`/`currFocusColumn` at all for grid types
   (MarkupGrid/PosterGrid) — they stayed pinned at the `0.0` default forever, since the base class never
   derives row/column from `focusIndex`/`numColumns`.
2. `RowList.setFocusedItem` emitted `itemFocused` before calling `setRowItemFocused` (which sets
   `currFocusRow`/`currFocusColumn`), so a synchronous read inside an `itemFocused` observer got the row
   from _before_ this navigation — the app's collapse logic ran one navigation late, or never, depending on
   how many rows existed.

Fix: both `ArrayGrid.setFocusedItem` and `RowList.setFocusedItem` now `super.setValue` `currFocusRow`/
`currFocusColumn` immediately before `itemFocused`. `RowList.setRowItemFocused` still re-applies the same values afterward (a harmless same-value
no-op) before settling `rowItemFocused` last — that ordering is unchanged.

Regression: `test/extensions/scenegraph/ArrayGridFields.test.js`, describe block
`"ArrayGrid currFocusRow/currFocusColumn reflect the new focus before itemFocused fires"`.

### The list focus model: gains, jumps and new content (`ArrayGrid.listFocusModel`)

Device-measured on a Roku Express 4K+ (OS 16.0) with `test/simulator/probes/list-focus-dispatch-probe`, for
LabelList/MarkupList (and the grids, which share the code). RowList, ZoomRowList and TimeGrid override
`listFocusModel()` to keep their older behavior until they are measured.

-   **A focus gain re-applies the focus where it is.** The item's `itemHasFocus` (if it changes) and then
    `itemFocused`; never `itemUnfocused`, also not -1 on the first focus. `applyFocusGain` sets
    `gainingFocus` around its `setFocusedItem` call; ZoomRowList overrides it.
-   **A move** (`jumpToItem`, an instant key): the old item's `itemHasFocus` false, `itemUnfocused`, the
    direction, then the new item's `itemHasFocus` true, `currFocusRow`/`Column` and `itemFocused`.
-   **An unfocused `jumpToItem`** publishes `itemUnfocused` -1 at once, on every write (the field is
    alwaysNotify), and records the target silently; the next gain lands there.
-   **New content publishes nothing at the write.** The focus resets to item 0 silently, and `itemFocused` 0
    goes out once: before the next `jumpToItem`/`animateToItem`, or when the current handler or `init()`
    returns (`Field.runAfterConstruction`), and only if the list is in the focus chain then. Like every
    other focus landing it calls `itemFocusCallback`, so a ListPanel/GridPanel publishes
    `createNextPanelIndex` for it. So `init()`
    assigning content and calling `setFocus` fires `itemFocused` 0 twice (the gain, then the reset), and a
    handler doing content, `setFocus`, `jumpToItem` 3 fires 0, 0, 3. Unit tests with no message loop call
    `flushContentFocus()` where a device would have returned from the handler.
-   **Children added to, removed from or replaced in the content node** (`test/simulator/probes/focus-populate-buttons-probe`
    A1–A6) work the same way: nothing at the write, then `itemFocused` for the item the list is on (clamped
    to the new count) once the handler returns, if the list is in the focus chain. `ContentNode.recordChildChange`
    calls `contentChildrenChanged` on the node holding the content field. This is what an app that assigns an
    empty content node and appends pages to it from a Task observer relies on (JellyRock's library grid
    sets its backdrop from that `itemFocused` 0). An append that keeps the focus on item 3 publishes 3 again. An
    unfocused list that had no item (`itemFocused` -1) takes 0 silently at the write.
    -   Only the children of the content node itself count; a change deeper in the tree (a section's
        items) doesn't trigger it. The publish keeps the focus where it is, unless items at and below it
        were removed: then it lands on the last item left, and the cursor, `currFocusRow`/`Column` and the item
        focus move with it. An earlier render-time version called `setFocusedItem(0)` and broke vertical
        navigation past row one (#1040). Don't go back to that.
    -   It publishes the **data index** (`dataIndexAt`), like every other focus landing. In a sectioned grid
        the position differs, because placeholders pad each section's last row.
    -   During a focus motion the flush publishes nothing; the settle publishes `itemFocused` once.
    -   Render thread only (`sgRoot.inTaskThread()`): a Task's copy of the list must not move its own
        `itemFocused`.
    -   The hook sets the grid's own `contentDirty`, and `refreshContentIfChanged()` (used by render, measure,
        gain and flush) rebuilds the view on it or on the content node's `changed`. `changed` alone isn't
        enough: every consumer of the node shares it, another list's render may already have cleared it, and
        some mutators record the child change before they set it. A gain whose target still isn't in the view
        rebuilds once more, for a deeper change behind a cleared flag. Without this, a list whose `itemFocused` became 0 silently would gain onto a
        stale empty view. Regressions: `panelset-nextpanel-app`, `ListInPlaceContent.test.js`.
-   **A gain on an empty list publishes `itemFocused` -1** (same probe, A1–A3).
-   Still unmodeled: a `callFunc` body or an `onKeyEvent` isn't a handler to `Field.canDeliverDeferred`
    (only `init()` and observers are), so a publish deferred from there goes out at the next statement.

Regression for the in-place rules: "Republishes a grid's focus after in-place content changes…" in
`test/cli/cli-scenegraph.test.js` (`inplace-focus-app`, driven from a field observer).

Still unmodeled: the device creates the target item's component during `jumpToItem` (its `itemHasFocus`
lands between `itemUnfocused` and `itemFocused` even when it was off screen); the engine creates item
components at the next paint.

## Focus chain consistency (`focusedChild` ↔ live focus)

`focusedChild` is a stored, observable field: `Node.setNodeFocus` walks the parent chain (`createPath`) at
focus time and points each ancestor's `focusedChild` toward the focused node. The trap is **timing**: a
component often calls `m.top.setFocus(true)` in `init()`, which runs (inside `createNode`) **before** the
node is appended to its parent (`addChildren`). At that moment the chain is just `[node]`, so ancestors
never get `focusedChild` set — and a later `m.top.focusedChild.<anything>` hits `invalid` (dot-on-invalid
crash). So `Node.setNodeParent` (the single chokepoint all append paths call) **repairs the chain on
attach**: if live `sgRoot.focused` is within the newly parented subtree, it re-points `focusedChild` from
the root down. Each attach extends the chain one level. Don't remove that repair as "redundant".
Regression: `test/extensions/scenegraph/FocusBeforeAttach.test.js`.

**Detaching the focused node leaves nothing focused** (DEVICE-MEASURED, OS 16.0,
`test/simulator/probes/buttongroup-shrink-probe`): `removeChild`, `replaceChild`, `reparent` (even onto the
same parent), removing an ancestor and a reparenting `appendChild` all clear the focus and every
`focusedChild` on the way. `Node.detachChild` (the child-list removal paths) runs `setNodeFocus(false)` on
the focused node **before** clearing the parent, so the chain is still reachable. **Exception, load-bearing:**
a focus taken inside a still-detached tree (a component's `init()` focusing itself) survives mounting and
reparenting that tree, on the device too. Router libraries mount every view with `appendChild` then
`reparent` onto the same outlet, so dropping it there leaves a fresh screen with no focus. The gate is
`sgRoot.focusTakenInScene`, recorded by `setFocused`. An app's later `setFocus(true)` on an ancestor of that
focus, under the scene, claims it for the scene (`claimFocusForScene`): the device focuses the view there.
Both exist for one pre-existing difference: the device never makes a detached focus live (the scene's chain
doesn't reach it, `view.isInFocusChain()` stays false after attach), while the engine makes it live and
threads it into the scene's chain on attach (`restoreFocusChainOnAttach`). The engine does that only when
nothing under the scene holds the focus; otherwise the detached focus stays in its tree, as on the device
(see "Disconnected trees" below). The drop is deliberately not in
`removeParent`: Scene's `dialog = invalid` calls that too, and dialog focus is unmodeled. Regression:
`FocusOnRemoval.test.js`.

**Moving a child within its parent is a full removal first** (DEVICE-MEASURED, OS 16.1,
`test/simulator/probes/move-child-probe`): `insertChild`, `replaceChild` and `appendChild` take it out, with
the `remove` change, no parent and the focus lost, even if it was already at that index. The target index then
counts the children left. The call doesn't look again after the `remove` observers: a child one of them attached
elsewhere is still placed, its parent is the node of the call, and the other place keeps listing it. Regression:
`Reparent.test.js`.

**A `ButtonGroup` rebuilds its children when `buttons` changes** (same probe): a different array removes
every child, custom ones included, through `removeChildrenAtIndex` (one `remove(0, n-1)` change, the
removed nodes detached), then creates a new Button per entry; the same array changes nothing.
`buttonFocused` follows a Button child gaining focus at once (`ButtonGroup.setValue` sees its
`focusedChild` write) and is never reset by a `buttons` change. Regression: `ButtonGroup.test.js`
("ButtonGroup buttons replacement").

### A focus transaction commits before it notifies, and a nested request writes only part of the chain

Device-measured on a Roku Express 4K+, OS 15.3 and 16.0 (identical): `test/simulator/probes/focus-probe`,
`focus-probe2`, `focus-flag-probe` and `list-refocus-settle-probe`, plus OS 16.0 runs of the
`focus-steal-app` and `container-redirect-focus-app` CLI fixtures. The engine matches `focus-probe2`,
`focus-flag-probe` and `focus-steal-app` line for line. These rules exist because apps re-grab focus from
their own observers (sgRouter's outlet, the `OnFocusedChildChange` shape in media apps, an overlay
re-shown from `rowItemFocused`).

1. **Commit, then notify.** `setNodeFocus` stages _every_ `focusedChild` write (`stageFocusedChild`)
   and dispatches the observers only afterwards (`notifyStagedFocus`), losing subtree first, so an
   observer reads the **finished** chain. Dispatch is synchronous, inside the `setFocus` call (init-time
   focus emissions excepted, see `pendingInitFocusFields`). Staging holds back only the notification:
   the write still goes through the virtual `setValue`, because `Group.setValue` marks the node dirty and
   `ScrollableText.setValue` tracks its focused state. Writing the `Field` directly freezes every focus
   visual.

2. **`hasFocus()` is "my `focusedChild` links to myself"** (or the node holds the live focus,
   `sgRoot.focused`, which internal dialog focus moves set without writing links). A device leaves stale
   links in place, so a node the chain moved away from can keep reporting focus, and two or more nodes
   can report it at once. That is device behavior; don't "fix" it.

3. **Two pointers drive the writes.** `sgRoot.chainOwner` is the node whose path the next transaction
   unsets. `sgRoot.lastFocusTarget` is the target of the last BrightScript `setFocus(true)` call to
   return (set in the `setFocus` callable, after the subclass overrides ran).

    - **A top-level call** (`applyFocus`) unsets the chain owner's path below their common ancestor,
      clearing only links that still point along it (`unsetPathBelow`). It then writes the target's whole
      path, moves `sgRoot.focused`, and becomes the chain owner.
    - **A call raised while a focus round is dispatching** (`applyNestedFocus`) writes its path only below
      its common ancestor with `lastFocusTarget`. If that write replaces the root's link, it also unsets the
      chain owner's path and takes it over. The live focus follows only when the chain from the root now
      leads to the target.
        - _Redirecting the owner's link lower down takes the chain over too_ (`redirectsOwner`). A nested
          write that moves a link the chain owner hangs below unsets the owner's path (through
          `chainExtension`, like a top-level call) and takes the chain. A panel whose gain observer appends
          the next panel and focuses its grid moves the PanelSet's link off the panel; left the owner, it had
          the next `setFocus` (an app opening an example screen) unset its stale self-link and notify it again,
          so the app's gain handler ran twice, re-appending the panel and doubling its item observer. The
          device shows the same takeover: in `panelset-bounce-focus-probe` `forward`, the panel's forward to its
          list clears the menu's links. Regression: "a forward into a sibling subtree takes the chain over from
          the container" in `Focus.test.js`.
    - **A forward extends the owner's chain** (`test/simulator/probes/nested-forward-focus-probe`). When a
      nested call moves the live focus onto a node below the chain owner and newly writes that node's
      self-link, the node becomes `sgRoot.chainExtension`, and the next top-level call unsets the chain
      through it (`previous = chainExtension ?? chainOwner`). Without it, a list that forwards focus to a
      button from its own observer left the button's self-link behind: the button kept `hasFocus()` and
      never collapsed (the Popcorn gallery's ExpandButtonList). Re-writing links that already existed
      extends nothing (`focus-flag-probe` D keeps them), and a takeover of the Scene's link still unsets
      only the owner's own path (`focus-flag-probe` A1).
    - **Focusing a node between the chain owner and the focus keeps the chain.** `holdsLiveFocus`: the owner
      is a proper ancestor and the live focus a proper descendant. `restageChain` re-notifies the chain
      from the focused node up and changes no link, so a forwarding container's observer sees it doesn't
      hold the focus and doesn't forward again. Focusing the owner itself rewrites the chain as usual
      (container-redirect scenario 2).
    - **PanelSet key navigation is one transaction on the target panel** (`moveFocusToCurrentPanel`,
      `test/simulator/probes/panelset-bounce-focus-probe`, OS 16.0.4). Never a release of the panel left
      followed by a focus of the PanelSet itself: that cut a forwarding panel's link mid-chain (the next
      transaction skipped it, so it never saw it leave), and the transient chain clear notified the screen
      that it had lost the focus. The target's `setFocus` unsets the old chain through any forward.
        - _A plain panel takes the focus in two phases._ `Node.announcePanelFocus` writes only its self-link
          and notifies it while the chain still leads to the panel left; `Node.completePanelFocus` then
          finishes the move, but only if the panel still links to itself **and** the focus is still on the
          left panel's chain. So a panel that bounces the focus back on its gain (`setFocus(false)` on itself,
          `setFocus(true)` on the menu: a details panel with nothing to show while it loads) leaves the menu
          focused; one that forwards into its own list, or to the grid of a panel it just appended, keeps it
          there; one whose observer only re-focuses the menu (`noUnfocus`) still takes the focus. While it is
          notified, the panel reports `isInFocusChain()` true as well as `hasFocus()` (its self-link is written
          before it is notified, the probe's `chainGate` case), so a gain handler gated on it still forwards. A list panel, a panel with
          an `initialFocus` to apply, or a move started inside a focus round (an observer setting `goBack`, where
          the first phase's notification would only be queued) takes the focus at once (the device's Left back
          to a ListPanel is one ordinary transaction to its list).
        - _The target becomes `lastFocusTarget`_ when the move completes, a firmware `setFocus` returning
          after any call nested in it; otherwise a panel forwarding to its grid again after a Left would find
          that grid as the target and write only its self-link.
        - Regression: `PanelSetForwardFocus.test.js`, and "navigation follows focus that an app redirects
          while going back" in `PanelSetFullScreen.test.js` (a real observer, not a `setNodeFocus` stub: the
          two-phase move never calls `setNodeFocus` on a plain panel).
    - **`setFocus(false)` on the focused node notifies the chain from that node up**
      (`test/simulator/probes/focus-populate-buttons-probe` B1–B4). This is the sgRouter shape: the
      outlet's `focusedChild` observer sees the chain go and makes the view re-focus its saved node (a
      button row) inside the same transaction. On the device the row and its button were already notified
      in this round, so the row's nested `setFocus` writes its self-link without notifying it again, and
      its gain observer never forwards back to the button. Root-down, the outlet ran first and the row
      forwarded to the button it had just lost. That re-wrote the button's self-link, which the next
      `setFocus` didn't unset, so every button the user passed kept `hasFocus()` and its border (JellyRock's
      detail screen). Regression: `inplace-focus-app`.
    - Still open: within a `setFocus(true)` transaction the device notifies the gaining path from the leaf
      up and then the losing nodes (the gallery run of the probe above; the same probe shows the gain alone
      leaf-up), while the engine notifies the losing nodes first, from the root down. `focus-probe2` N1 has
      the device notifying a losing sibling first, so the rule is not yet known.
    - Also open (same probe, B2): `setFocus(true)` on an ancestor of the focused node, where the focused
      node is the chain owner, keeps the focus on that node and notifies it and the ancestor again. The
      engine moves the focus to the ancestor, whose forward then writes only the button's self-link.
    - **`setFocus(true)` returns the node's `focusable` value**, wherever the focus ends up, also when a
      `focusedChild` observer moved it away before the call returned (`setfocus-return-probe` C2–E2). So the
      return says nothing about a landing: an override that must know (ArrayGrid's gain, TimeGrid's focus
      cell) checks `sgRoot.focused === this` after `super.setNodeFocus`. PanelSet's and ButtonGroup's
      `refreshFocus` check the chain themselves, so they run when an observer forwarded the focus inside
      them. Regression: "setFocus(true) returns focusable when an observer forwards the focus" in
      `Focus.test.js`.
    - **What this produces:**
        - _Forward focus_ to a sibling or into the container that just gained focus, or a request reaching
          for an overlay beside it, writes up to the Scene and takes the focus.
        - _A node re-grabbing the focus it is losing_ writes only its own self-link (`focus-probe` S4,
          `focus-probe2` N3), which leaves the chain where the transaction put it.
        - _A request raised before a forward's `setFocus` returned_ (an `itemFocused` observer inside the
          forwarded list's call: R7, container-redirect scenario 1) does the same.
        - _An observer restoring focus during a `setFocus(false)`_ restores only the self-link, which leaves
          nothing focused (`focus-steal-app`).

4. **A nested call's notifications join the current round.** `notifyStagedFocus` appends them to the
   dispatching round (each field once per round) and returns, so the forwarded node's observer runs after
   the forward's `setFocus` returned (`focus-flag-probe` A1). Ordinary field observers stay synchronous.

The engine once dropped a nested request when a classifier judged it a "backwards steal", and kept its own
flag for `hasFocus()`. The probes contradict both: a container's gain observer can send the focus to an
overlay beside it (B1), and a loss observer's re-grab still writes the grabber's own link. Don't
reintroduce a drop rule; the partial writes above are what keeps the chain consistent with the live focus.
The original bug (live focus on the grabber, `focusedChild` on another node, so the remote drove the old
subtree) can't happen, because the live focus moves only when the chain leads to the target.

**Still unmodeled: dialogs.** A device keeps a shown `scene.dialog` out of the scene's chain: `sceneFC` and
`isInFocusChain()` of the scene subtree are unchanged, and the dialog stays modal even after the app
re-focuses a node behind it (`focus-probe` S6/S7, container-redirect scenario 2). The engine moves the
chain to the dialog.

**Disconnected trees.** A component's `init()` focusing itself before it is appended has a path rooted at
the detached node, and it writes only that path. **While the live focus is under the scene, it stays
there** (DEVICE-MEASURED, `buttongroup-shrink-probe` `mount2-reparented`: a second view's self-focus
leaves the scene on the first view). `Node.staysInDetachedTree` gates this, and `linkDetachedPath` writes
the detached tree's links and self-link, so the node reports `hasFocus()` without being focused. The
scene's chain isn't unset, and attaching the tree threads nothing. Don't drop the gate: a scene-appended
overlay dialog that focuses its own button before it is appended (a field observer laying it out) would
take the focus off the screen behind it. The opener then records no node to hand the focus back to, and
closing the dialog leaves the screen unfocused (`FocusOnRemoval.test.js`, "an overlay that focuses its
button before it is appended returns the focus on close"). With nothing focused under the scene (startup,
or after a removal), the engine still makes a detached focus live, and `restoreFocusChainOnAttach`
threads it once the subtree is mounted. The device doesn't (the pre-existing difference above).

**Focusing the mounted view hands the focus to a detached focus requested outside `init()`**
(DEVICE-MEASURED, OS 16.1, `test/simulator/probes/detached-init-focus-probe` S2/S3/S7/S11–S14).

-   **The rule.** A node focused while its tree was detached, by code outside any component's `init()`
    (an observer, the opener after `CreateObject`), takes the focus when a mounted ancestor whose links lead
    to it is focused. The ancestor's `hasFocus()` stays false, and `focusable` on it makes no difference
    (S7). A focus requested inside an `init()` only writes the links. The ancestor focuses itself and the
    node keeps a stale self-link (S11/S13).
-   **Why it matters.** A production app's search screen focuses its keyboard in its `init()`. The screen
    stack then appends the screen and calls `screen.setFocus(true)`. The screen takes the focus, and its
    `focusedChild` observer, seeing `hasFocus()`, resets the background and forwards to the keyboard
    (device trace of the app). Handing that focus straight to the keyboard skipped the background reset.
-   **Implementation.**
    -   `linkDetachedPath` records the node in `Node.detachedFocus`, with whether it was requested outside
        `init()` (`Field.isConstructing()`). The node's next `focusedChild` write drops the record.
    -   A top-level `setFocus(true)` on a node under the scene whose links still lead to a descendant
        recorded `true` (`detachedFocusBelow`) calls that node's own `setNodeFocus(true)`. That is an ordinary
        top-level focus (`applyFocus`), so a subclass still runs its gain logic.
    -   Stale links left in the scene's tree don't count (S5/S6).
-   **A detached request isn't the scene's last target.** `setFocus` records `sgRoot.lastFocusTarget` only
    when the call didn't stay inside a detached tree (`focusStaysDetached`). Otherwise the screen's forward
    above is compared against the keyboard's own init-time call, read as the keyboard re-grabbing the
    focus, and writes only its self-link.
-   **Notification order.** The device notifies the target before the view. The engine notifies root
    first, as on every other path (the open gain-order question above).
-   **Regressions.** "Focuses a mounted screen itself when its keyboard took the focus in the screen's
    init()" in `test/cli/cli-scenegraph.test.js` (`detached-init-focus-app`), and "focusing a mounted view
    hands the focus to the node it focused while detached" in `FocusOnRemoval.test.js`.

**A list or grid that focused itself while detached claims the focus once mounted with content**
(DEVICE-MEASURED, OS 16.1, `test/simulator/probes/detached-focus-adoption-probe`). A screen's user row (a
`RowList`) focuses itself in its own `init()`, before the screen appends it. The screen then gets mounted
by a router while another node holds the focus, and receives its items. On the device, the row takes the
focus at the next pass and the keys follow. A plain `Group` never does this. The row takes it from
whatever holds the focus, even a node the app focused after the mount, and visible or not. That is why
`view.setFocus(true)` in the same synchronous call still focuses the view: the claim comes at the next
pass. `linkDetachedPath` records the focus in `Node.detachedFocus`, and `Node.queueFocusClaims` queues the
recorded nodes whose `detachedFocusClaim()` isn't `"never"` (`ArrayGrid`: `"now"` once its content has
children) when their tree comes on display. `sgRoot.processFocusClaims` runs each scene pass and calls
`Node.claimDetachedFocus`, which runs the node's own `setNodeFocus(true)`. A claim lapses when the
detached-focus record does: the list's next `focusedChild` write.

-   **Queue only displayed nodes, never a detached tree, not even through a `WeakRef`.** Creating a `WeakRef`
    or calling `deref()` keeps the target alive until the thread yields, and the app thread runs the whole
    app without yielding (1,000 dropped lists held that way: about 540MB). The `detachedFocus` `WeakMap` doesn't
    hold its keys that way.
-   So `queueFocusClaims` must run wherever a tree can come on display: `setNodeParent`, `scene.dialog`,
    `sgRoot.setScene`, and `linkDetachedPath` itself (a `Dialog` on display has no parent). It looks through
    the attached subtree only once some list or grid has taken a detached focus. A node found unmounted at a
    pass leaves the queue, and mounting it again queues it again.
-   **A claim is made once per detached focus** (`DetachedFocus.claimOrder` is cleared). The detached-focus record
    itself can outlive it (a claim under an open dialog only sets the dialog's return focus), so it doesn't mean
    the list may still claim.
-   Claims run in the order the nodes took their focus, not tree order, so the last one ends up focused.
-   "Under the scene" means `Node.isMounted`: each parent holds the node as a child. A list in a closed dialog,
    which keeps the scene as its parent, doesn't claim.
-   While the scene's dialog holds the focus, the claim makes the list the dialog's return focus
    (`returnFocusTo`). On the device the dialog keeps the keys, and the focus is on the list once it closes
    (probe case N).

Regression: `FocusOnRemoval.test.js`, "a list that focused itself while detached takes the focus once mounted
with content", "... isn't held until it is mounted, nor after it is removed", "an open dialog keeps the
keys when a list claims", and "a list that claimed under a dialog doesn't claim again when its view is moved".

**A node can't be attached to itself or to a node below it** (DEVICE-MEASURED, OS 16.1,
`test/simulator/probes/append-ancestor-probe`). `appendChild`, `insertChild`, `replaceChild` and `reparent` return
`false` and change nothing. `appendChildren`, `insertChildren` and `replaceChildren` return `true`, and on the
device they do build the loop. The engine skips that node instead, because parent and child walks assume a tree
and would never end. A grid's `focusFeedbackPoster` is attached without joining its children, so it ignores a
Poster that holds the grid (not measured). Any new way of attaching a node needs the same check
(`isSelfOrAncestorOf`). Regression: `AppendAncestor.test.js`.

**`isInFocusChain()` follows the node's own links** (DEVICE-MEASURED, same probe, and every
`outletInChain`/`outletFC` line of `focus-probe`): it is true while the node's `focusedChild` is a node, as
well as while the node holds or is above the live focus. So a view whose child focused itself while the view
was detached reports it before and after mounting. Regression: `FocusOnRemoval.test.js`, "isInFocusChain
follows the node's own links".

Regression: `focus-steal-app`, `container-redirect-focus-app` and `dialog-buttongroup-focus-app` in
`test/cli/`, and `Focus.test.js` (port observers stand in for BrightScript ones; the tests set
`sgRoot.setLastFocusTarget` where a BrightScript `setFocus` would).

## `Label` and `MultiStyleLabel` lay out lines differently

The `LabelBase` reference describes one layout for both nodes. A device has two, so do not merge them or "fix" either to
the reference:

-   **Newlines.** `MultiStyleLabel` starts a line at every newline whatever `wrap` is, and without `wrap` ellipsizes each
    line on its own. `Label` without `wrap` draws only the text before the first newline, but without a `width` it
    measures the whole text.
-   **Line height.** Each `MultiStyleLabel` line is as tall as its own tallest span, plus a fixed 12 FHD / 8 HD gap.
-   **Newline at the end.** `Label` drops it. `MultiStyleLabel` adds a line without height, after the gap.
-   **Cut lines.** `Label` cuts the lines first, adds an ellipsis, and aligns what is left. `MultiStyleLabel` aligns all
    the lines as one block and skips those that end below `height`; only a wrapped paragraph that is cut gets an
    ellipsis, never `numLines`/`maxLines`.
-   **Baseline.** `MultiStyleLabel` lines are placed with `RoFont.getBaselineOffset()`, so the text sits at the same
    height as in a `Label`.

Shared by both: `numLines` reserves height, a `height` below one line is the label's height, and text taller than the box
is still aligned and starts above it. `displayPartialLines` clips to the `width`/`height` **fields**, so a label without
one of them draws nothing (`Group.withTextBox`). An empty wrapped `Label` is one line tall, which is also what an empty
`StdDlgTextItem` measures on a device.

`Label` caches its layout by the values it depends on (`TextSpec`), not by `isDirty`: that flag stays set through
measure passes. Add any new layout input to `TextSpec`.

`breakTextIntoLines` is shared by `Label` and `ScrollableText`. It drops the one space a line breaks at, and the blanks at
the end of the text. Keep both rules there: a scrollable `StdDlgTextItem` sizes its `ScrollableText` with a `Label`, and
scrolls when the two disagree.

Regression: "Label layout" in `Label.test.js` and "MultiStyleLabel lines" in `MultiStyleLabel.test.js`. Evidence:
`test/simulator/probes/label-newline-probe`.
