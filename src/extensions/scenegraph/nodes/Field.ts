import {
    BrsBoolean,
    BrsComponent,
    BrsInvalid,
    BoxedNumber,
    BrsNumber,
    BrsString,
    BrsType,
    Double,
    Float,
    Int32,
    Int64,
    isAnyNumber,
    isBoxable,
    isBoxedNumber,
    isBrsBoolean,
    isBrsString,
    isInvalid,
    isUnboxable,
    RoArray,
    RoAssociativeArray,
    RoFloat,
    RoMessagePort,
    Callable,
    Interpreter,
    Scope,
    BlockEnd,
    isStringComp,
    RuntimeError,
    DebugMode,
    Uninitialized,
    BrsDevice,
    ValueKind,
} from "brs-engine";
import { Node } from "./Node";
import { RoSGNodeEvent } from "../events/RoSGNodeEvent";
import { getBrsValueFromFieldType, getValueKindFromFieldType } from "../factory/NodeFactory";
import { fromAssociativeArray, toAssociativeArray, jsValueOf } from "../factory/Serializer";
import { BrsCallback, FieldKind, isContentNode, isFont } from "../SGTypes";
import { convertHexColor, parseFieldLong, parseFieldString } from "../SGUtil";

/** A number that becomes an roFloat element of a float field. */
type FloatSource = BrsNumber | BoxedNumber | number;

const rectKeys = ["x", "y", "width", "height"];

/**
 * An element of a rect2d, vector2d, vector2darray or floatarray field: always an roFloat on a device,
 * even when the app assigned whole numbers.
 * @param value The element's number, boxed or not.
 */
function toRoFloat(value: FloatSource): RoFloat {
    return new RoFloat(typeof value !== "number" && isBoxedNumber(value) ? value.unbox() : value);
}

/**
 * Whether a port observer can still receive events (see `Task.threadPorts`). Optional-called so
 * this bundle still runs against a brs-engine without `isDetached`.
 * @param port The port registered as an observer.
 */
function isAttachedPort(port: RoMessagePort) {
    return !port.isDetached?.();
}

/**
 * Whether a port observer stands for a port the node's thread can still read: one that is attached,
 * or one whose real port is on a running Task's thread.
 * @param port The port registered as an observer.
 * @param scope Node that registered it.
 */
function isLivePortFor(port: RoMessagePort, scope: Node) {
    return isAttachedPort(port) || scope.holdsThreadPort(port);
}

/**
 * Whether a callback is a port observer, registered by `scope`, standing for a live port.
 * @param callback The registered observer.
 * @param scope Node that must have registered it.
 */
function isLivePortObserverOf(callback: BrsCallback, scope: Node) {
    return (
        callback.observer instanceof RoMessagePort &&
        callback.hostNode === scope &&
        isLivePortFor(callback.observer, scope)
    );
}

/**
 * Built-in fields that reject `invalid` although their type has a default: the strings that only take some
 * values, the unsigned integers, and a few structured ones. DEVICE-MEASURED, `invalid-field-probe`.
 */
const KeptOnInvalid: ReadonlySet<string> = new Set([
    "audioselectionpreferences",
    "availableaudiotracks",
    "availablesubtitletracks",
    "bitmapmargins",
    "bullettype",
    "captionhorizalignment",
    "captionvertalignment",
    "cgms",
    "childrenderorder",
    "clipid",
    "control",
    "cursorposition",
    "domain",
    "drawingstyles",
    "easefunction",
    "fadeoutabovefocus",
    "graphicalign",
    "horizalign",
    "horizalignment",
    "horizfocusanimationstyle",
    "horizfocusdirection",
    "horizorigin",
    "icontype",
    "keyboarddomain",
    "keylayouttype",
    "layoutdirection",
    "loaddisplaymode",
    "loadstatus",
    "maxtextlength",
    "namedtextstyle",
    "pinlength",
    "playbackactionbuttonfocused",
    "playbackactionbuttonselected",
    "posterdisplaymode",
    "remainzoomedabovefocus",
    "rendertracking",
    "rowfocusanimationstyle",
    "seekmode",
    "state",
    "subtitleselectionpreferences",
    "targetrects",
    "texthorizalign",
    "textvertalign",
    "vertalign",
    "vertalignment",
    "vertfocusanimationstyle",
    "vertfocusdirection",
    "vertorigin",
    "voiceentrytype",
]);

const GridCounts: ReadonlySet<string> = new Set(["numrows", "numcolumns"]);

/** Field types that read a string written to them by the number at its start (`parseFieldString`). */
const StringReadingKinds: ReadonlySet<FieldKind> = new Set([
    FieldKind.Int32,
    FieldKind.Int64,
    FieldKind.Float,
    FieldKind.Double,
    FieldKind.Time,
    FieldKind.Boolean,
    FieldKind.Color,
    FieldKind.Uri,
    FieldKind.IntArray,
    FieldKind.FloatArray,
    FieldKind.BoolArray,
    FieldKind.StringArray,
    FieldKind.Array,
]);

/** Field types that take a number or a boolean, converting it to their own type. */
const ScalarKinds: ReadonlySet<FieldKind> = new Set([
    FieldKind.Int32,
    FieldKind.Int64,
    FieldKind.Float,
    FieldKind.Double,
    FieldKind.Boolean,
    FieldKind.String,
    FieldKind.IntArray,
    FieldKind.FloatArray,
    FieldKind.BoolArray,
    FieldKind.StringArray,
]);

/** The number and boolean types, whose value a node acts on (see `Field.scalarValueFor`). */
const NumberBooleanKinds: ReadonlySet<FieldKind> = new Set([
    FieldKind.Int32,
    FieldKind.Int64,
    FieldKind.Float,
    FieldKind.Double,
    FieldKind.Time,
    FieldKind.Boolean,
]);

/** A hex number in a string written to an integer field, which wraps to 32 bits instead of clamping. */
const hexStart = /^(?:0x|&h|#)/i;
/** The hex color in a string written to a color field: `0x` and `&h` may have no digits (read as 0), `#` may not. */
const colorHex = /^(?:(?:0x|&h)[\da-f]*|#[\da-f]+)/i;

/** Array types, which read a string starting with "[" as an array literal. */
const ArrayKinds: ReadonlySet<FieldKind> = new Set([
    FieldKind.IntArray,
    FieldKind.FloatArray,
    FieldKind.BoolArray,
    FieldKind.StringArray,
    FieldKind.Array,
]);

/** The value of a number or boolean as a JS number (a boolean is 1 or 0). */
function scalarNumber(value: BrsType): number {
    if (isBrsBoolean(value)) {
        return Number(value.toBoolean());
    }
    const number = ((isBoxedNumber(value) ? value.unbox() : value) as BrsNumber).getValue();
    return typeof number === "number" ? number : number.toNumber();
}

/** A string element of a `stringarray` field: a number as printed, a boolean as "1" or "0". */
function scalarString(value: number | boolean): BrsString {
    if (typeof value === "boolean") {
        return new BrsString(value ? "1" : "0");
    }
    return new BrsString(Number.isInteger(value) ? String(value) : new Float(value).toString());
}

export class Field {
    // Observer collections are allocated lazily. A node like ContentNode registers ~100 default
    // fields and is instantiated in the thousands (e.g. a TimeGrid EPG); eagerly allocating two
    // arrays + a Map per field wastes hundreds of MB on fields that are never observed. Almost all
    // fields have no observers, so these stay undefined until the first observeField.
    private permanentObservers?: BrsCallback[];
    private unscopedObservers?: BrsCallback[];
    private scopedObservers?: Map<Node, BrsCallback[]>;
    /** True while this field's observers are dispatching, to break re-entrant cascades. */
    private notifying = false;

    // ---- Observer dispatch state (per Worker thread) ------------------------------------------
    // Observers dispatch synchronously, nested inside the write that raised them, including fields a
    // node's own machinery emits (a list's `itemFocused` from `setFocus` or `jumpToItem`): a device
    // runs those inline too, even inside another observer (list-focus-dispatch-probe).
    // Same-field re-notification (`notifying`) and same-ContentNode re-entry (`propagating`) break
    // the #904/#905/#943 cascades.
    /** Depth of Callable observers currently executing on this thread. */
    private static observerDepth = 0;
    /**
     * >0 while a component's `init()` is running (the `init` hierarchy walk in `initializeNode`).
     * Focus emissions raised during `init` must defer until the OUTERMOST init unwinds — on Roku a
     * `setFocus(true)` in `init()` dispatches its `focusedChild` observers from the message loop
     * after `init` returns, so an observer registered LATER in the same `init` still catches it.
     * Nests: a component's `init` can create/append child components (their own `init` runs
     * reentrantly), so the queue drains only when this returns to 0.
     */
    private static initDepth = 0;
    /**
     * >0 while `Node.setNodeFocus`/`restoreFocusChainOnAttach` is writing `focusedChild` down the
     * ancestor chain. Combined with `initDepth`, this defers ONLY the init-time focus notifications;
     * a focus change outside `init` (normal navigation, or reentrant from inside an observer) is
     * unaffected and still dispatches synchronously.
     */
    private static focusEmissionDepth = 0;
    /**
     * Fields whose focus-chain notification was raised during a component's init() and deferred.
     * The observer that reacts is often registered LATER in the same init (after the setFocus call),
     * so we can't queue a specific callback at emission time — instead we remember the FIELD and
     * re-run notifyObservers() at the outermost init unwind, reading whatever observers exist by then
     * (matching Roku dispatching focus notifications from the message loop after init returns).
     * A Set coalesces repeated writes to one final notification per field, in insertion order.
     */
    private static readonly pendingInitFocusFields = new Set<Field>();

    /**
     * Callbacks to run once, after the outermost construction unwinds and no observer dispatch is
     * in progress — a generic sibling of `pendingInitFocusFields`, deliberately kept separate from
     * it. `Field` doesn't know or care what a callback does; used by `AnimatedImage.ts` to replay
     * construction-time `state` transitions as separate observer notifications (matching a real,
     * asynchronous device's timing) instead of the focus mechanism's coalesce-to-one-value
     * semantics, which would be wrong for a value with more than two meaningful states.
     */
    private static readonly pendingConstructionCallbacks: (() => void)[] = [];
    /** Callbacks queued with `runOnMessageLoop`. */
    private static readonly messageLoopCallbacks: (() => void)[] = [];

    /** True when deferred work may be dispatched: not mid-init, not inside another observer. */
    private static canDeliverDeferred(): boolean {
        return Field.initDepth === 0 && Field.observerDepth === 0;
    }

    /** How many observers are running on this thread: app code a node's own handler may have raised. */
    static currentObserverDepth(): number {
        return Field.observerDepth;
    }

    /** True while inside a component's `init()` hierarchy walk (construction). */
    static isConstructing(): boolean {
        return Field.initDepth > 0;
    }

    /**
     * Queues a callback to run once, after the outermost construction and observer dispatch unwind
     * (same trigger condition as `deliverPendingInitFocus`).
     */
    static runAfterConstruction(callback: () => void) {
        Field.pendingConstructionCallbacks.push(callback);
    }

    /**
     * Sibling of `deliverPendingInitFocus`, called from the same tick site. Cheap no-op unless
     * there is pending work and it is safe to dispatch (not mid-init, not inside another observer).
     */
    static deliverPendingConstructionCallbacks() {
        if (Field.pendingConstructionCallbacks.length > 0 && Field.canDeliverDeferred()) {
            const callbacks = Field.pendingConstructionCallbacks.splice(0);
            for (const callback of callbacks) {
                callback();
            }
        }
    }

    /**
     * Queues a callback to run from this thread's message loop (a `wait()`/`GetMessage` pass, via the
     * extension's `onMessageLoop` hook), after the code that queued it has returned. For a node whose
     * operation completes asynchronously on a device, so its result must not be published (nor its
     * observers run) inside the field write that started it — see `ChannelStore.publish`. Unlike the
     * construction queue this is never drained from `tick`: a statement boundary is not a message-loop
     * boundary (`onKeyEvent`, a `callFunc`'d function, `Main` or a Task body keep running).
     */
    static runOnMessageLoop(callback: () => void) {
        Field.messageLoopCallbacks.push(callback);
    }

    /**
     * Runs the callbacks queued with `runOnMessageLoop` before this call (a chained command waits for
     * the next pass), one at a time (one that throws leaves the rest queued).
     * @returns True if any callback ran.
     */
    static deliverMessageLoopCallbacks(): boolean {
        const count = Field.canDeliverDeferred() ? Field.messageLoopCallbacks.length : 0;
        for (let i = 0; i < count; i++) {
            Field.messageLoopCallbacks.shift()!();
        }
        return count > 0;
    }

    /** Marks entry into a component's `init()` (the init hierarchy walk). */
    static enterInit() {
        Field.initDepth++;
    }

    /** Marks exit from a component's `init()`. The pending focus notifications are NOT dispatched
     * here — they are delivered from the next message-loop iteration (see deliverPendingInitFocus),
     * matching Roku, where a `setFocus` in init() fires its observers from the message loop after
     * init returns rather than synchronously at the end of init. */
    static exitInit() {
        Field.initDepth--;
    }

    /**
     * Delivers focus notifications deferred during init(), from the message loop (the extension
     * `tick` hook) once the outermost init has fully unwound. Called on every tick; it is a cheap
     * no-op unless there is pending work and it is safe to dispatch (not mid-init, not inside another
     * observer).
     */
    static deliverPendingInitFocus() {
        if (Field.pendingInitFocusFields.size > 0 && Field.canDeliverDeferred()) {
            Field.drainInitFocus();
        }
    }

    /**
     * Re-notifies the fields whose focus-chain notification was deferred during init(). Runs each
     * field's observers synchronously (they were never dispatched during init), draining in
     * insertion order and picking up any fields a handler defers in turn, until quiescent.
     */
    private static drainInitFocus() {
        let guard = 0;
        // notifyObservers() consumes each field from the set as it dispatches (see the delete there),
        // so an inline re-focus of a still-pending ancestor won't be dispatched twice. We still pop
        // here to guarantee loop progress (e.g. if a field's dispatch is suppressed by `notifying`).
        for (const field of Field.pendingInitFocusFields) {
            if (++guard > 100000) {
                BrsDevice.stderr.write("error,[sg] init focus drain exceeded limit; possible observer loop");
                Field.pendingInitFocusFields.clear();
                break;
            }
            Field.pendingInitFocusFields.delete(field);
            field.notifyObservers();
        }
    }

    /** Marks entry into a focus-chain emission (`focusedChild` writes in setNodeFocus/attach). */
    static enterFocusEmission() {
        Field.focusEmissionDepth++;
    }

    /** Marks exit from a focus-chain emission. */
    static exitFocusEmission() {
        Field.focusEmissionDepth--;
    }

    /**
     * Set once any `inheritParentTransform` field holds false, cleared only between app runs, so the render path
     * reads that field on every node only after some node has detached (`Group.isTransformDetached`).
     */
    static transformDetachUsed = false;

    /** Resets deferred-dispatch state between app runs so nothing leaks across setups. */
    static resetDispatch() {
        Field.observerDepth = 0;
        Field.initDepth = 0;
        Field.focusEmissionDepth = 0;
        Field.pendingInitFocusFields.clear();
        Field.pendingConstructionCallbacks.length = 0;
        Field.messageLoopCallbacks.length = 0;
        Field.transformDetachUsed = false;
    }

    constructor(
        private readonly name: string = "",
        private value: BrsType,
        private readonly type: FieldKind,
        private readonly alwaysNotify: boolean = false,
        private readonly system: boolean = false,
        private hidden: boolean = false,
        private valueRef: boolean = false,
        normalize?: (value: string) => string
    ) {
        // Assigned only when given, so the many fields without one don't carry the slot.
        if (normalize) {
            this.normalize = normalize;
        }
        this.value = this.convertValue(value);
        this.noteTransformDetach();
    }

    toString(parent?: BrsType): string {
        return this.value.toString(parent);
    }

    /**
     * Returns whether or not the field is "hidden".
     *
     * The reason for this is that some fields (content metadata fields) are
     * by default "hidden". This means they are accessible on the
     * node without an access error, but they don't show up when you print the node.
     */
    isHidden() {
        return this.hidden;
    }

    setHidden(isHidden: boolean) {
        this.hidden = isHidden;
    }

    isSystem() {
        return this.system;
    }

    isAlwaysNotify() {
        return this.alwaysNotify;
    }

    /**
     * True if this field currently has any observer registered, local (see `isObserved`) or a
     * cross-thread port observer. Used by nodes like `AnimatedImage`/`Poster` to decide whether a
     * construction-time transition needs deferring: if an observer already exists (e.g.
     * `observeField` called before a direct field write, still within the same `init()` — the
     * "preload and swap" pattern), Roku's set-then-read-back contract requires synchronous dispatch
     * regardless of `Field.isConstructing()`; deferral is only for the case where none could
     * possibly exist yet (an XML attribute applied to a node during its own construction).
     */
    hasObservers(): boolean {
        return this.isObserved() || (this.remotePortObservers?.size ?? 0) > 0;
    }

    isValueRef() {
        return this.valueRef;
    }

    getName(): string {
        return this.name;
    }

    /**
     * Builds an independent Field with this one's metadata and value — every attribute travels by
     * construction, so a newly added one cannot silently vanish from a copy the way hand-passing the
     * 7 positional constructor arguments dropped `valueRef`. A container value is copied so the new
     * Field owns its storage (a by-ref field would otherwise hand the same AA to both
     * `orig.getRef()` and `clone.getRef()`). NOT carried: `container` and the observer collections.
     * @returns An independent Field with this field's name, type, flags and value.
     */
    copy(): Field {
        const owned =
            this.value instanceof RoAssociativeArray || this.value instanceof RoArray
                ? this.value.deepCopy()
                : this.value;
        return new Field(
            this.name,
            owned,
            this.type,
            this.alwaysNotify,
            this.system,
            this.hidden,
            this.valueRef,
            this.normalize
        );
    }

    /**
     * Node this field belongs to, recorded the first time the owning node writes it.
     *
     * A `Field` is otherwise anonymous — it knows its name and value but not who holds it — which
     * is fine for local notification (the observer callbacks carry the node) but not for
     * cross-thread delivery, where the fan-out needs the owner's `syncType` and address. See
     * `ContentNode.notifyParentFields`, the one notification path that starts from a field rather
     * than from a node.
     */
    private container?: Node;
    private readonly normalize?: (value: string) => string;

    /**
     * Records the node that holds this field. First writer wins, so a field shared through an
     * alias keeps the node that originally defined it.
     * @param node Node holding this field.
     */
    setContainer(node: Node) {
        this.container ??= node;
    }

    /** Returns the node holding this field, when known. */
    getContainer(): Node | undefined {
        return this.container;
    }

    getType(): FieldKind {
        return this.type;
    }

    getValue(unhide: boolean = true): BrsType {
        // Once a field is accessed, it is no longer hidden.
        if (unhide) {
            this.hidden = false;
        }

        return this.value;
    }

    setValue(value: BrsType, notify: boolean = true, byRef: boolean = false) {
        // Once a field is set, it is no longer hidden.
        this.hidden = false;

        // Set whether this field has a value by reference.
        this.valueRef = byRef;

        const oldValue = this.value;
        if (!byRef) {
            // Update parent field on content-capable nodes (e.g., ContentNode)
            if (isContentNode(oldValue)) {
                oldValue.removeParentField(this);
            }
            if (isContentNode(value)) {
                value.addParentField(this);
            }
            value = this.convertValue(value);
        }
        // Update field value and notify changes
        this.value = value;
        this.noteTransformDetach();
        if (notify && (this.alwaysNotify || !this.isEqual(oldValue, value))) {
            this.notifyObservers();
            return true;
        }
        return false;
    }

    /**
     * Dispatches this field's observers synchronously (depth-first), matching Roku's
     * observer semantics. If an observer mutates other fields whose observers cascade back
     * to this same field while it is still dispatching, the re-entrant notification is
     * suppressed. This preserves ordering and sequential re-notifications (e.g. a field
     * legitimately notified twice within one cascade) while breaking the cyclic ContentNode
     * parentField cascades that overflowed the call stack (#904).
     */
    notifyObservers() {
        if (this.notifying) {
            return;
        }
        // Focus-chain notification raised during a component's init(): defer to the outermost init
        // unwind and re-notify then, reading observers registered later in the same init. Recording
        // the FIELD (not a callback) is what lets an observer added AFTER the setFocus call still
        // fire — see pendingInitFocusFields / drainInitFocus.
        if (Field.focusEmissionDepth > 0 && Field.initDepth > 0) {
            Field.pendingInitFocusFields.add(this);
            return;
        }
        // We are dispatching this field now, so consume any owed init-focus notification for it:
        // if a drain is in progress and an earlier field's observer re-focused this one (an inline
        // dispatch, since initDepth is 0 during delivery), removing it here stops drainInitFocus
        // from dispatching the same field a second time.
        Field.pendingInitFocusFields.delete(this);
        this.notifying = true;
        try {
            this.dispatchObservers();
        } finally {
            this.notifying = false;
        }
    }

    private dispatchObservers() {
        // Only the observers registered when the change happened run, each one only while it is still
        // registered (DEVICE-MEASURED, `observer-dispatch-mutation-probe`): an observer added during the
        // dispatch waits for the next change, and one removed during it is skipped. Adding an observer
        // replaces its list and removing one marks it `removed`, so walking the lists held now gives
        // exactly that, even for a callback that unobserves and re-observes its own field.
        // An XML `onChange` runs on the thread that owns the node, whichever thread wrote the field
        // (a Task node is owned by render), so a task thread skips it for a node it doesn't own.
        if (!this.isObserved()) {
            return;
        }
        const lists: BrsCallback[][] = [];
        if (this.permanentObservers && !this.permanentObservers[0]?.eventParams.node.shouldRendezvous()) {
            lists.push(this.permanentObservers);
        }
        if (this.unscopedObservers) {
            lists.push(this.unscopedObservers);
        }
        if (this.scopedObservers) {
            lists.push(...this.scopedObservers.values());
        }
        for (const list of lists) {
            for (const observer of list) {
                if (!observer.removed) {
                    this.executeCallbacks(observer);
                }
            }
        }
    }

    /** Whether a field of this type reads a string written to it by the number at its start. */
    static readsStrings(kind: FieldKind): boolean {
        return StringReadingKinds.has(kind);
    }

    canAcceptValue(value: BrsType) {
        if (isInvalid(value)) {
            return this.valueForInvalid() !== undefined;
        }
        if (isBrsString(value) && StringReadingKinds.has(this.type)) {
            return this.fromString(value.getValue()) !== undefined;
        }
        const scalar = this.acceptsScalar(value);
        if (scalar !== undefined) {
            return scalar;
        }
        if (
            (isAnyNumber(this.value) && isAnyNumber(value)) ||
            (isBrsString(this.value) && isBrsString(value)) ||
            (isBrsString(this.value) && isAnyNumber(value)) ||
            (isBrsString(this.value) && isBrsBoolean(value)) ||
            (isBrsBoolean(this.value) && isBrsString(value))
        ) {
            return true;
        } else if (FieldKind.holdsString(this.type) && isStringComp(value)) {
            return true;
        } else if (this.type === FieldKind.StringArray && value instanceof RoArray) {
            return value.elements.every(
                (element) => isBrsString(element) || isAnyNumber(element) || isBrsBoolean(element)
            );
        } else if (this.type === FieldKind.Node && value instanceof Node) {
            return true;
        } else if (this.type === FieldKind.Font && (isBrsString(value) || value instanceof Node)) {
            // Any string or node is taken: one that is not a usable Font is stored as invalid.
            return true;
        } else if (this.type === FieldKind.Rect2D && value instanceof RoArray) {
            return value.elements.length === 4 && value.elements.every((element) => isAnyNumber(element));
        } else if (this.type === FieldKind.Rect2D && value instanceof RoAssociativeArray) {
            const valueObj = fromAssociativeArray(value);
            return (
                valueObj &&
                typeof valueObj.x === "number" &&
                typeof valueObj.y === "number" &&
                typeof valueObj.width === "number" &&
                typeof valueObj.height === "number"
            );
        } else if (this.type === FieldKind.Vector2D && value instanceof RoArray) {
            return value.elements.length === 2 && value.elements.every((element) => isAnyNumber(element));
        } else if (this.type === FieldKind.Vector2D && value instanceof RoAssociativeArray) {
            const valueObj = fromAssociativeArray(value);
            return valueObj && typeof valueObj.x === "number" && typeof valueObj.y === "number";
        } else if (this.type === FieldKind.Vector2DArray && value instanceof RoArray) {
            return (
                (value.elements.length === 2 && value.elements.every((element) => isAnyNumber(element))) ||
                value.elements.every(
                    (element) =>
                        element instanceof RoArray &&
                        element.elements.length === 2 &&
                        element.elements.every((item) => isAnyNumber(item))
                )
            );
        } else if (
            [FieldKind.FloatArray, FieldKind.IntArray, FieldKind.ColorArray, FieldKind.TimeArray].includes(this.type) &&
            (isAnyNumber(value) || value instanceof RoArray)
        ) {
            return true;
        } else if (this.type === FieldKind.BoolArray && (isBrsBoolean(value) || value instanceof RoArray)) {
            return true;
        }
        const result = this.type === FieldKind.fromBrsType(value);
        return result;
    }

    /**
     * The value a write of `value` stores in a field of a number or boolean type, unboxed: what a node acts on,
     * so a write of another type it converts (`mute = 1`) works as the typed one.
     * @returns Undefined for a field of another type, or a value it rejects.
     */
    scalarValueFor(value: BrsType): BrsType | undefined {
        if (!NumberBooleanKinds.has(this.type) || isInvalid(value) || !this.canAcceptValue(value)) {
            return undefined;
        }
        const stored = this.convertValue(value);
        return isUnboxable(stored) ? stored.unbox() : stored;
    }

    /**
     * Whether this field takes a number or boolean, by its declared type. DEVICE-MEASURED, `field-coercion-probe`:
     * numbers and booleans convert to each other, `time` and `color` take no longinteger or boolean, and `uri`
     * takes neither.
     * @returns Undefined when the value is not a number or boolean, or the type has no rule here.
     */
    private acceptsScalar(value: BrsType): boolean | undefined {
        const isNumber = isAnyNumber(value);
        if (!isNumber && !isBrsBoolean(value)) {
            return undefined;
        } else if (ScalarKinds.has(this.type)) {
            return true;
        } else if (this.type === FieldKind.Time || this.type === FieldKind.Color) {
            return isNumber && !((isBoxedNumber(value) ? value.unbox() : value) instanceof Int64);
        }
        return this.type === FieldKind.Uri ? false : undefined;
    }

    /**
     * The value a string written to a `StringReadingKinds` field stores: the number it starts with, converted
     * to the field's type, or for an array type an array literal. A `uri` takes any string that doesn't start
     * with a number, and a `time` takes "". DEVICE-MEASURED, `field-coercion-probe`.
     * @param text String the app wrote.
     * @returns The value to store, or undefined for a type mismatch.
     */
    private fromString(text: string): BrsType | undefined {
        if (ArrayKinds.has(this.type) && text.startsWith("[")) {
            // The parser hands back the fallback it was given for a literal it can't read.
            const unread = new RoArray([]);
            const array = getBrsValueFromFieldType(this.type, text, unread);
            return array instanceof RoArray && array !== unread ? array : undefined;
        }
        const parsed = parseFieldString(text);
        if (this.type === FieldKind.Uri) {
            return parsed === undefined ? new BrsString(text) : undefined;
        } else if (this.type === FieldKind.Time && text === "") {
            return new Double(0);
        } else if (parsed === undefined) {
            return undefined;
        }
        const number = Number(parsed);
        switch (this.type) {
            case FieldKind.Int32:
                return new Int32(hexStart.test(text) ? Math.trunc(number) | 0 : number);
            case FieldKind.Int64: {
                const whole = parseFieldLong(text);
                return whole === undefined ? new Int64(number) : Int64.fromString(whole);
            }
            case FieldKind.Float:
                return new Float(number);
            case FieldKind.Double:
                return new Double(number);
            case FieldKind.Time:
                return new Double(Math.max(0, number));
            case FieldKind.Boolean:
                return BrsBoolean.from(number !== 0);
            case FieldKind.Color: {
                if (typeof parsed === "boolean") {
                    return undefined;
                }
                // Hex is RGB, or RGBA with 8 digits, as in XML; a decimal number is the value itself.
                const hex = colorHex.exec(text);
                return new Int32(hex ? convertHexColor(hex[0]) : number);
            }
            case FieldKind.IntArray:
                return new RoArray([new Int32(number).box()]);
            case FieldKind.FloatArray:
                return new RoArray([toRoFloat(number)]);
            case FieldKind.BoolArray:
                return new RoArray([BrsBoolean.from(number !== 0)]);
            case FieldKind.StringArray:
                return new RoArray([scalarString(parsed)]);
            case FieldKind.Array:
                // Holds what the string reads as.
                if (typeof parsed === "boolean") {
                    return new RoArray([BrsBoolean.from(parsed)]);
                }
                return new RoArray([Number.isInteger(parsed) ? new Int32(parsed) : new Float(parsed)]);
            default:
                return undefined;
        }
    }

    addObserver(
        mode: "permanent" | "unscoped" | "scoped",
        interpreter: Interpreter,
        observer: Callable | RoMessagePort,
        target: Node,
        fieldName: BrsString,
        infoFields?: RoArray
    ) {
        // Once a field is accessed, it is no longer hidden.
        this.hidden = false;
        const subscriber = (interpreter.environment.hostNode ?? target) as Node;
        let brsCallback: BrsCallback = {
            interpreter,
            environment: interpreter.environment,
            hostNode: subscriber,
            observer,
            eventParams: {
                node: target,
                fieldName,
                infoFields,
            },
        };
        if (mode === "scoped") {
            this.scopedObservers ??= new Map();
            const maybeCallbacks = this.scopedObservers.get(subscriber) || [];
            this.scopedObservers.set(subscriber, [...maybeCallbacks, brsCallback]);
        } else if (mode === "unscoped") {
            this.unscopedObservers = [...(this.unscopedObservers ?? []), brsCallback];
        } else {
            this.permanentObservers = [...(this.permanentObservers ?? []), brsCallback];
        }
    }

    /**
     * The live port observers `scope` registered on this field (see `isPortObserved`).
     * @param scope Node that registered them.
     */
    getObserversWithPort(scope: Node): BrsCallback[] {
        const observers = this.unscopedObservers?.filter((callback) => isLivePortObserverOf(callback, scope)) ?? [];
        for (const callback of this.scopedObservers?.get(scope) ?? []) {
            if (isLivePortObserverOf(callback, scope)) {
                observers.push(callback);
            }
        }
        return observers;
    }

    removeUnscopedObservers() {
        markRemoved(this.unscopedObservers);
        this.unscopedObservers = undefined;
    }

    removeScopedObservers(scope: Node) {
        markRemoved(this.scopedObservers?.get(scope));
        this.scopedObservers?.delete(scope);
    }

    clearObservers() {
        markRemoved(this.permanentObservers);
        markRemoved(this.unscopedObservers);
        for (const callbacks of this.scopedObservers?.values() ?? []) {
            markRemoved(callbacks);
        }
        this.permanentObservers = undefined;
        this.unscopedObservers = undefined;
        this.scopedObservers = undefined;
    }

    isObserved() {
        return (
            (this.permanentObservers?.length ?? 0) > 0 ||
            (this.unscopedObservers?.length ?? 0) > 0 ||
            (this.scopedObservers?.size ?? 0) > 0
        );
    }

    /**
     * Whether `scope` observes this field through a port.
     *
     * The `hostNode` match matters: an unscoped observer used to answer true for *every* scope, so
     * callers picking cross-thread fan-out targets delivered each update to every active task. The
     * node that registered the observer is recorded on the callback, so attribution is exact — and
     * for a Task that registered in `init()` (on the render thread, never via rendezvous) this is the
     * only record that it is waiting.
     * @param scope Node to test for port observation.
     */
    isPortObserved(scope: Node) {
        return (
            (this.unscopedObservers?.some((callback) => isLivePortObserverOf(callback, scope)) ?? false) ||
            (this.scopedObservers?.get(scope)?.some((callback) => isLivePortObserverOf(callback, scope)) ?? false)
        );
    }

    /**
     * Task threads that observe this field through an `roMessagePort`.
     *
     * A port cannot cross a thread boundary: `observeField(field, port)` from a task rendezvouses
     * the call here and the port is rebuilt as a fresh, empty one, while the task's real port is
     * registered only on its own copy. So the render side cannot tell *which* thread is waiting by
     * looking at its observer list — and `isPortObserved` answers true for any scope once a single
     * unscoped port observer exists, which would broadcast every update to every task. Recording
     * the originating thread id makes the fan-out exact.
     *
     * The thread id maps to the Task run that observed (`Task.runNumber`): a Task keeps its thread id when
     * it is run again, but the ports of its earlier runs are gone.
     */
    private remotePortObservers?: Map<number, number>;

    /**
     * Registers a task thread as a port observer of this field.
     * @param threadId Task thread that called observeField with a port.
     * @param run The Task's run number.
     */
    addRemotePortObserver(threadId: number, run: number) {
        this.hidden = false;
        this.remotePortObservers ??= new Map();
        this.remotePortObservers.set(threadId, run);
    }

    /**
     * Removes a task thread's port observation of this field.
     * @param threadId Task thread that called unobserveField.
     */
    removeRemotePortObserver(threadId: number) {
        this.remotePortObservers?.delete(threadId);
    }

    /**
     * Checks whether a task thread observes this field through a port.
     * @param threadId Task thread to test.
     * @param run The Task's current run number.
     */
    hasRemotePortObserver(threadId: number, run: number) {
        return this.remotePortObservers?.get(threadId) === run;
    }

    /** Raises `transformDetachUsed` when this is an `inheritParentTransform` field set to false. */
    private noteTransformDetach() {
        if (
            !Field.transformDetachUsed &&
            this.type === FieldKind.Boolean &&
            this.name.length === 22 &&
            this.name.toLowerCase() === "inheritparenttransform" &&
            jsValueOf(this.value) === false
        ) {
            Field.transformDetachUsed = true;
        }
    }

    private convertValue(value: BrsType) {
        if (isInvalid(value)) {
            // Keeps the caller's `invalid` when that is what the field holds: every new node has such fields.
            const stored = this.valueForInvalid();
            if (stored && !isInvalid(stored)) {
                value = stored;
            }
        }
        if (isBrsString(value) && StringReadingKinds.has(this.type)) {
            // A string it can't read keeps the field's value (a new field takes its type's default): only
            // writes that skip `canAcceptValue` get here with one.
            const read = this.fromString(value.getValue());
            value = read ?? (value === this.value ? getBrsValueFromFieldType(this.type) : this.value);
        } else if (this.type === FieldKind.Time && isAnyNumber(value)) {
            // A negative float or double is 0 (an integer wraps on a device: not replicated).
            const unboxed = isBoxedNumber(value) ? value.unbox() : value;
            if (unboxed.kind !== ValueKind.Int32 && scalarNumber(unboxed) < 0) {
                value = new Double(0);
            }
        }
        if (isAnyNumber(value) && value.kind !== getValueKindFromFieldType(this.type)) {
            if (isBoxedNumber(value)) {
                value = value.unbox();
            }
            value = this.convertNumber(value);
        } else if (isBrsBoolean(value) && FieldKind.holdsString(this.type)) {
            value = new BrsString(value.toBoolean() ? "1" : "0");
        } else if (isBrsBoolean(value) && this.type === FieldKind.BoolArray) {
            value = new RoArray([value]);
        } else if (isBrsBoolean(value) && ScalarKinds.has(this.type) && this.type !== FieldKind.Boolean) {
            value = this.convertNumber(new Int32(scalarNumber(value)));
        } else if (this.type === FieldKind.StringArray && value instanceof RoArray) {
            value = this.convertElements(value, (element) => isBrsString(element), scalarString);
        } else if (this.type === FieldKind.BoolArray && value instanceof RoArray) {
            value = this.convertElements(
                value,
                (element) => isBrsBoolean(element),
                (item) => BrsBoolean.from(!!item)
            );
        } else if (this.type === FieldKind.FloatArray && value instanceof RoArray) {
            value = this.convertFloatArray(value);
        } else if (this.type === FieldKind.Rect2D) {
            value = this.convertRect2D(value);
        } else if (this.type === FieldKind.Vector2D) {
            value = this.convertVector2D(value);
        } else if (this.type === FieldKind.Vector2DArray) {
            value = this.convertVector2DArray(value);
        } else if (this.type === FieldKind.ColorArray && value instanceof RoArray) {
            value = this.convertColorArray(value);
        } else if (FieldKind.holdsString(this.type) && isStringComp(value)) {
            value = new BrsString(value.getValue());
        } else if (this.type === FieldKind.Font && value instanceof Node && !isFont(value)) {
            // A device stores invalid for a node that is not a Font, without a type mismatch warning.
            value = BrsInvalid.Instance;
        }
        // Normalized here so every write stores the same value and observers compare against it,
        // including writes to an alias, which share this Field.
        if (this.normalize && value instanceof BrsString) {
            const normalized = this.normalize(value.getValue());
            if (normalized !== value.getValue()) {
                value = new BrsString(normalized);
            }
        }
        if (isBoxable(value)) {
            value = value.box();
        }
        return value;
    }

    /**
     * The value an assignment of `invalid` stores: the type's default (not the declared one), or undefined when
     * the field doesn't take `invalid` and keeps its value. DEVICE-MEASURED, `invalid-field-probe`.
     */
    valueForInvalid(): BrsType | undefined {
        if (this.system && KeptOnInvalid.has(this.name.toLowerCase())) {
            return undefined;
        }
        switch (this.type) {
            case FieldKind.Uri:
            case FieldKind.Vector2D:
            case FieldKind.Vector2DArray:
            case FieldKind.Rect2D:
            case FieldKind.Function:
            case FieldKind.Interface:
            case FieldKind.Object:
                return undefined;
            case FieldKind.Node:
            case FieldKind.Font:
            case FieldKind.Array:
            case FieldKind.AssocArray:
                return BrsInvalid.Instance;
            case FieldKind.ColorArray:
                return new RoArray([new Int32(-1).box()]);
            case FieldKind.TimeArray:
                return new RoArray([new Double(0).box()]);
            default:
                // A grid has at least one row and one column.
                return this.system && GridCounts.has(this.name.toLowerCase())
                    ? new Int32(1)
                    : getBrsValueFromFieldType(this.type);
        }
    }

    private convertNumber(value: BrsNumber): BrsType {
        let newValue: BrsType = value;
        if (this.type === FieldKind.Float) {
            newValue = new Float(value.getValue());
        } else if (this.type === FieldKind.Int32 || this.type === FieldKind.Color) {
            newValue = new Int32(value.getValue());
        } else if (this.type === FieldKind.Int64) {
            newValue = new Int64(value.getValue());
        } else if (this.type === FieldKind.Double || this.type === FieldKind.Time) {
            newValue = new Double(value.getValue());
        } else if (this.type === FieldKind.Boolean) {
            newValue = BrsBoolean.from(scalarNumber(value) !== 0);
        } else if (this.type === FieldKind.BoolArray) {
            newValue = new RoArray([BrsBoolean.from(scalarNumber(value) !== 0)]);
        } else if (this.type === FieldKind.StringArray) {
            newValue = new RoArray([scalarString(scalarNumber(value))]);
        } else if (FieldKind.holdsString(this.type)) {
            newValue = new BrsString(value.toString());
        } else if (this.type === FieldKind.IntArray || this.type === FieldKind.ColorArray) {
            newValue = new RoArray([new Int32(value.getValue()).box()]);
        } else if (this.type === FieldKind.FloatArray) {
            newValue = new RoArray([toRoFloat(value)]);
        } else if (this.type === FieldKind.TimeArray) {
            newValue = new RoArray([new Double(value.getValue()).box()]);
        }
        return newValue;
    }

    /**
     * Converts the number and boolean elements of an array that `keep` doesn't take, copying the array only
     * when one changes.
     */
    private convertElements(
        value: RoArray,
        keep: (element: BrsType) => boolean,
        convert: (item: number | boolean) => BrsType
    ): RoArray {
        const convertible = (element: BrsType) => !keep(element) && (isAnyNumber(element) || isBrsBoolean(element));
        if (!value.elements.some(convertible)) {
            return value;
        }
        return new RoArray(
            value.elements.map((element) => {
                if (!convertible(element)) {
                    return element;
                }
                return convert(isBrsBoolean(element) ? element.toBoolean() : scalarNumber(element));
            })
        );
    }

    private convertFloatArray(value: RoArray): RoArray {
        return new RoArray(value.elements.map((element) => (isAnyNumber(element) ? toRoFloat(element) : element)));
    }

    private convertRect2D(value: BrsType): RoAssociativeArray {
        let members: FloatSource[] = [0, 0, 0, 0];
        if (value instanceof RoArray) {
            if (value.elements.length === 4 && value.elements.every((item) => isAnyNumber(item))) {
                members = value.elements;
            }
        } else if (value instanceof RoAssociativeArray) {
            const rectValue = fromAssociativeArray(value);
            const sides = rectKeys.map((key) => rectValue[key]);
            if (sides.every((side) => typeof side === "number")) {
                members = sides;
            }
        }
        return new RoAssociativeArray(
            rectKeys.map((key, index) => ({ name: new BrsString(key), value: toRoFloat(members[index]) }))
        );
    }

    private convertVector2D(value: BrsType): RoArray {
        let members: FloatSource[] = [];
        if (value instanceof RoArray) {
            if (value.elements.length === 2 && value.elements.every((item) => isAnyNumber(item))) {
                members = value.elements;
            }
        } else if (value instanceof RoAssociativeArray) {
            const vecValue = fromAssociativeArray(value);
            if (typeof vecValue.x === "number" && typeof vecValue.y === "number") {
                members = [vecValue.x, vecValue.y];
            }
        }
        return new RoArray(members.map((member) => toRoFloat(member)));
    }

    private convertVector2DArray(value: BrsType): RoArray {
        const vector2DArray: RoArray = new RoArray([]);
        if (value instanceof RoArray) {
            if (value.elements.length === 2 && value.elements.every((item: any) => isAnyNumber(item))) {
                // Single Vector2D case
                vector2DArray.elements.push(this.convertVector2D(value));
            } else {
                // Array of Vector2D case
                for (const element of value.elements) {
                    if (element instanceof RoArray) {
                        vector2DArray.elements.push(this.convertVector2D(element));
                    }
                }
            }
        }
        return vector2DArray;
    }

    /**
     * Normalizes a `colorarray` so every element is stored as a packed `0xRRGGBBAA` integer.
     *
     * BrightScript apps routinely build color lists as hex STRINGS (e.g. an interpolator's
     * `keyValue = [colorBlack + alpha60, colorBackgroundPrimary]`). Without this conversion the
     * strings were stored verbatim, and consumers that do bitwise math on them (e.g.
     * ColorFieldInterpolator's HSV blend, ArrayGrid.resolveColor) relied on JS `ToNumber`
     * coercion instead: a 6-digit `"0x0D1117"` became `0x000D1117`, shifting every lane one byte
     * right so the intended blue became the alpha (0x17, ~9% opaque) and the color was drawn
     * nearly invisible. `convertHexColor` applies the implicit `FF` alpha a device assumes for a
     * 6-digit color, and accepts the `#`/`0x`/`&h` prefixes interchangeably — matching the scalar
     * `color` path (Group.setValue) and the XML attribute path (NodeFactory.parseColorArray).
     */
    private convertColorArray(value: RoArray): RoArray {
        const colors: BrsType[] = [];
        for (const element of value.elements) {
            if (isBrsString(element)) {
                colors.push(new Int32(convertHexColor(element.getValue())).box());
            } else if (isAnyNumber(element)) {
                const number = isBoxedNumber(element) ? element.unbox() : element;
                colors.push(new Int32(number.getValue()).box());
            }
        }
        return new RoArray(colors);
    }

    /** Whether the field's value is no longer `previous` (with the comparison change notification uses). */
    differsFrom(previous: BrsType): boolean {
        return !this.isEqual(previous, this.value);
    }

    private isEqual(oldValue: BrsType, newValue: BrsType): boolean {
        if (isAnyNumber(oldValue) && isAnyNumber(newValue)) {
            return oldValue.getValue() === newValue.getValue();
        } else if (isBrsString(oldValue) && isBrsString(newValue)) {
            return oldValue.getValue() === newValue.getValue();
        } else if (isBrsBoolean(oldValue) && isBrsBoolean(newValue)) {
            return oldValue.toBoolean() === newValue.toBoolean();
        } else if (oldValue instanceof Node && newValue instanceof Node) {
            return oldValue === newValue && !newValue.changed;
        } else if (oldValue instanceof BrsComponent && newValue instanceof BrsComponent) {
            return oldValue === newValue || oldValue.equalTo(newValue).toBoolean();
        } else {
            return oldValue.equalTo(newValue).toBoolean();
        }
    }

    private executeCallbacks(callback: BrsCallback) {
        if (callback.running) {
            // Prevent stack overflow by not re-entering a running callback
            return;
        }
        if (callback.observer instanceof RoMessagePort) {
            if (isAttachedPort(callback.observer)) {
                callback.observer.pushMessage(this.buildEvent(callback));
            }
            return;
        }
        // Snapshot the event (value + info fields) at notification time, matching the RoMessagePort
        // branch which also builds the event before deferring via pushMessage.
        const event = this.buildEvent(callback);

        Field.observerDepth++;
        try {
            this.invoke(callback, event);
        } finally {
            Field.observerDepth--;
        }
    }

    /** Builds the event delivered to an observer, snapshotting the field value and info fields. */
    private buildEvent(callback: BrsCallback): RoSGNodeEvent {
        const { eventParams } = callback;
        // Get info fields current value, if exists.
        let infoFields: RoAssociativeArray | undefined;
        if (eventParams.infoFields) {
            const fieldsMap = new Map();
            if (eventParams.infoFields.elements?.length) {
                for (const element of eventParams.infoFields.elements) {
                    if (isBrsString(element)) {
                        const key = element.getValue();
                        fieldsMap.set(key, eventParams.node.getValue(key));
                    }
                }
            }
            infoFields = toAssociativeArray(fieldsMap);
        }
        // Every time a callback happens, a new event is created.
        return new RoSGNodeEvent(eventParams.node, eventParams.fieldName, this.value, infoFields);
    }

    /** Runs a single Callable observer callback with the caller's host node / m scope restored. */
    private invoke(callback: BrsCallback, event: RoSGNodeEvent) {
        if (!(callback.observer instanceof Callable)) {
            return;
        }
        // While the handler's BrightScript executes, its own focus changes are app-initiated even when
        // this dispatch happens inside a focus-chain write: stash the focus-emission marker and restore
        // it after; a nested focus write re-enters it on its own.
        const stashedFocusDepth = Field.focusEmissionDepth;
        Field.focusEmissionDepth = 0;
        try {
            this.invokeCallable(callback, event);
        } finally {
            Field.focusEmissionDepth = stashedFocusDepth;
        }
    }

    /**
     * Decides whether an observer callback receives the event as its argument.
     *
     * Device-measured on Roku OS 15.2: an observer registered by name is invoked with the event
     * ONLY when it declares exactly ONE parameter whose declared type accepts an object. There is
     * no coercion, and no partial binding — a callback declaring more than one parameter never
     * receives the event, even when the extra parameters are optional and the first one is
     * `as object`. A default on the single parameter is irrelevant: it still receives the event.
     *
     * When this returns undefined the caller falls back to a zero-argument call, which succeeds
     * only when no parameter is required; otherwise the callback is not invoked at all (silently,
     * as on device).
     *
     * @param observer the callable registered as the observer
     * @param event the event to be delivered
     * @returns the satisfied signature when the event is to be passed, otherwise undefined
     */
    private static satisfiedByEvent(observer: Callable, event: RoSGNodeEvent) {
        return observer
            .getAllSignatureMismatches([event])
            .find((satisfaction) => satisfaction.mismatches.length === 0 && satisfaction.signature.args.length === 1);
    }

    private invokeCallable(callback: BrsCallback, event: RoSGNodeEvent) {
        const { interpreter, observer, hostNode, environment } = callback;
        if (!(observer instanceof Callable)) {
            return;
        }
        interpreter.inSubEnv((subInterpreter) => {
            callback.running = true;
            subInterpreter.environment.hostNode = hostNode;
            // The registered environment's `m` isn't always the component's: an XML `onChange` has its component
            // type's, and an observer registered by an object's method has that object.
            subInterpreter.environment.setM(hostNode.m);
            subInterpreter.environment.setRootM(hostNode.m);
            // Check whether the callback is expecting an event parameter.
            const eventSatisfaction = Field.satisfiedByEvent(observer, event);
            const satisfiedSignature = eventSatisfaction ?? observer.getFirstSatisfiedSignature([]);
            if (satisfiedSignature) {
                const { signature, impl } = satisfiedSignature;
                const originalLocation = interpreter.location;
                const funcLoc = observer.getLocation() ?? originalLocation;
                interpreter.addToStack({
                    functionName: observer.getName(),
                    functionLocation: funcLoc,
                    callLocation: originalLocation,
                    signature: satisfiedSignature.signature,
                });
                try {
                    if (eventSatisfaction) {
                        // The event is bound to the single declared parameter (see `satisfiedByEvent`).
                        subInterpreter.environment.define(Scope.Function, signature.args[0].name.text, event);
                        impl(subInterpreter, event);
                    } else {
                        // The event was not passed, so every declared parameter takes its default.
                        for (const param of signature.args) {
                            const paramValue: BrsType = param.defaultValue
                                ? subInterpreter.evaluate(param.defaultValue)
                                : Uninitialized.Instance;
                            subInterpreter.environment.define(Scope.Function, param.name.text, paramValue);
                        }
                        impl(subInterpreter);
                    }
                    interpreter.popFromStack();
                    interpreter.location = originalLocation;
                } catch (err) {
                    if (err instanceof RuntimeError) {
                        interpreter.checkCrashDebug(err);
                    }
                    if (interpreter.debugMode === DebugMode.EXIT) {
                        throw err;
                    } else {
                        interpreter.popFromStack();
                        interpreter.location = originalLocation;
                    }
                    if (!(err instanceof BlockEnd)) {
                        callback.running = false;
                        throw err;
                    }
                }
            }
            callback.running = false;
            return BrsInvalid.Instance;
        }, environment);
    }
}

/**
 * Commits a value via `commit` immediately — except while construction is in progress and the
 * field has no observer yet, when each value is queued instead and replayed as separate,
 * normally-dispatched `commit` calls once construction unwinds. For a node whose synchronous load
 * finishes before the owning component's `init()` can attach an observer (a real device's async
 * load would still be in progress at that point) — see `AnimatedImage.setState`/
 * `Poster.setLoadStatus`, which share this exact construction-vs-`init()` timing gap.
 *
 * The field is left at its last real value while queued (never pre-committed via `commit`):
 * `Field.setValue` only notifies on an actual change, so pre-committing ahead of the replay would
 * make the replay's own write a no-op.
 */
export class DeferredFieldWrites {
    private pending: string[] = [];

    constructor(
        private readonly resolveField: () => Field | undefined,
        private readonly commit: (value: string) => void
    ) {}

    set(value: string) {
        if (Field.isConstructing() && !this.resolveField()?.hasObservers()) {
            if (this.pending.length === 0) {
                Field.runAfterConstruction(() => this.flush());
            }
            this.pending.push(value);
        } else {
            this.commit(value);
        }
    }

    private flush() {
        const values = this.pending;
        this.pending = [];
        for (const value of values) {
            this.commit(value);
        }
    }
}

/** Marks observers as removed, so a dispatch already holding them skips them. */
function markRemoved(callbacks?: BrsCallback[]) {
    for (const callback of callbacks ?? []) {
        callback.removed = true;
    }
}
