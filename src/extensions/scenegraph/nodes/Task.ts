import {
    AAMember,
    Interpreter,
    BrsDevice,
    BrsEvent,
    BrsComponent,
    BrsInvalid,
    BrsString,
    BrsType,
    isBrsString,
    SharedObject,
    isThreadUpdate,
    TaskData,
    TaskState,
    ThreadUpdate,
    SyncType,
    RoArray,
    RoAssociativeArray,
    PrimitiveKinds,
    isSyncAction,
    RuntimeError,
    RuntimeErrorDetail,
    DataType,
    LogLevel,
    getNow,
    PORT_NO_WAIT,
    RoMessagePort,
    backgroundJobsPending,
} from "brs-engine";
import { sgClock } from "../SGClock";
import { sgRoot } from "../SGRoot";
import {
    brsValueOf,
    collectPortNodeEvents,
    detachLaunchedPorts,
    fromSGNode,
    jsValueOf,
    SerializedPortEvent,
    serializeTaskM,
    updateSGNode,
} from "../factory/Serializer";
import { FieldKind, FieldModel, MethodCallPayload, isMethodCallPayload } from "../SGTypes";
import { Node } from "./Node";
import { ContentNode } from "./ContentNode";
import { Global } from "./Global";
import { SGNodeType } from ".";
import type { Field, Scene } from "..";

/** How often an idle Task wakes to let the port poll its in-flight background jobs. */
const BackgroundPollMs = 10;

/**
 * Maximum time (ms) a blocking rendezvous wait sleeps before re-checking cooperative conditions.
 * `Atomics.wait` on the response buffer can't simultaneously watch the debug-halt slot, so a wait
 * that would otherwise sleep for the full rendezvous timeout is capped to this interval; each wake
 * re-checks `BrsDevice.pauseIfDebugging()` so the thread freezes promptly when the Micro Debugger
 * activates on another thread instead of running out the clock and throwing a spurious timeout.
 */
const RENDEZVOUS_POLL_MS = 100;

/** Fallback counter used only when no shared array is present (e.g. isolated unit tests). */
let localRendezvousId = 0;

/** Context captured by {@link Task.beginRendezvous} and consumed by {@link Task.endRendezvous}. */
interface RendezvousCtx {
    id: number;
    file: string;
    line: number;
    startedMs: number;
}

/**
 * Allocates the next id in the monotonic sequence Roku's SceneGraph debug console assigns to each
 * `logrendezvous` crossing (`Rendezvous[N]`), shared by every thread via the control array so ids
 * never collide across a Task and the render thread.
 * @returns The id to print on this rendezvous' BLOCK/UNBLOCK lines.
 */
function nextRendezvousId(): number {
    const shared = BrsDevice.sharedArray;
    if (shared.length > DataType.RDN) {
        return Atomics.add(shared, DataType.RDN, 1) + 1;
    }
    return ++localRendezvousId;
}

/**
 * Countdown for a blocking rendezvous wait, measured against the render thread's liveness rather
 * than wall time.
 *
 * Incoming requests are only served when the render thread reaches its message loop
 * (`sgRoot.processTasks`), so app code that runs for longer than the timeout inside a single
 * callback — a screen building hundreds of components, say — would otherwise fail a request the
 * render thread has not had a chance to answer yet. The countdown therefore restarts whenever the
 * render thread's heartbeat advances, and only expires when the render thread stops executing
 * BrightScript altogether: dead, or blocked waiting on this thread. That is the deadlock the
 * timeout exists to report; a busy render thread is a device-faithful wait, not a failure.
 * @param timeoutMs Milliseconds of render-thread silence tolerated before the wait fails.
 * @param label Describes the pending rendezvous for the one-shot "still waiting" warning.
 * @param waiter Describes who is waiting, for the one-shot warning. Defaults to the render thread.
 * @returns A countdown exposing the remaining time and a restart for uncounted pauses.
 */
export function rendezvousDeadline(timeoutMs: number, label: () => string, waiter: string = "the render thread") {
    const started = Date.now();
    let beat = BrsDevice.readRenderHeartbeat();
    let deadline = started + timeoutMs;
    let warned = false;
    return {
        /**
         * @returns Milliseconds left before the wait fails; positive while the render thread runs.
         */
        remaining(): number {
            const current = BrsDevice.readRenderHeartbeat();
            if (current !== beat) {
                beat = current;
                deadline = Date.now() + timeoutMs;
                const elapsed = Date.now() - started;
                if (!warned && elapsed > timeoutMs) {
                    warned = true;
                    BrsDevice.stderr.write(
                        `warning,[task:${sgRoot.threadId}] Rendezvous ${label()} pending for ${elapsed}ms: ` +
                            `${waiter} is busy and has not reached its message loop`
                    );
                }
            }
            return deadline - Date.now();
        },
        /** Restarts the countdown, for time that must not be counted (e.g. a debug session). */
        restart() {
            beat = BrsDevice.readRenderHeartbeat();
            deadline = Date.now() + timeoutMs;
        },
    };
}

/**
 * Renders a field value for a rendezvous trace, but only when it is cheap and safe to print.
 * Nodes and containers are reported by kind alone — stringifying a content tree inside the render
 * loop would cost more than the trace is worth.
 * @param value Value to describe.
 * @returns A short printable form.
 */
function describeSimpleValue(value: BrsType): string {
    if (value === undefined || value === null) {
        return "undefined";
    }
    if (value.kind === undefined) {
        return "?";
    }
    if (isBrsString(value)) {
        return `"${value.getValue().slice(0, 24)}"`;
    }
    // Never stringify a component: `toString` on an array or AA renders every element (a whole
    // content tree, worst case) and this runs inside the rendezvous round trip being measured, so
    // printing the value would distort the very timings the trace exists to expose.
    if (value instanceof BrsComponent) {
        return `<${value.getComponentName()}>`;
    }
    return String(value.toString()).slice(0, 24);
}

/**
 * Builds the frozen `m` a render-initiated `callFunc` dispatch runs against — see
 * `.claude/docs/threading-and-rendezvous.md` for the snapshot semantics.
 * @param m The Task's own live `m`, as of the capture moment.
 * @returns A standalone associative array snapshotting `m`'s key set at this moment.
 */
function buildCallFuncSnapshot(m: RoAssociativeArray): RoAssociativeArray {
    const snapshot = new RoAssociativeArray([]);
    for (const [key, value] of m.elements) {
        const lowerKey = key.toLowerCase();
        if (lowerKey === "top" || lowerKey === "global" || value instanceof Node || PrimitiveKinds.has(value.kind)) {
            snapshot.set(new BrsString(key), value, true);
        } else {
            snapshot.set(new BrsString(key), BrsInvalid.Instance, true);
        }
    }
    return snapshot;
}

/** Most fan-out `set` updates packed into one slot hand-off (see `Task.flushFanout`). */
const FANOUT_BATCH_MAX = 1000;
/**
 * Cap on a fan-out batch's UTF-8 size, well under the shared buffer's 16MB limit. Checked before an
 * update joins a batch, so a batch never outgrows the buffer; an update too large for the cap on its
 * own travels alone.
 */
const FANOUT_BATCH_MAX_BYTES = 1024 * 1024;

/**
 * SceneGraph `Task` node implementation responsible for executing BrightScript in a worker thread.
 * Manages control/state fields, SharedArrayBuffer message passing, and thread synchronization.
 */
export class Task extends Node {
    /** Built-in Task fields defined by Roku (control/state/functionName). */
    readonly defaultFields: FieldModel[] = [
        { name: "control", type: "string" },
        { name: "state", type: "string", value: "init" },
        { name: "functionName", type: "string" },
    ];
    /** Shared buffer used to communicate updates between host and task thread (via the broker). */
    private taskBuffer?: SharedObject;
    /**
     * Dedicated buffer carrying rendezvous responses directly between the render thread (writer) and
     * this Task thread (reader), bypassing the main-thread broker. Allocated on the render-thread
     * instance when the task activates.
     */
    private directBuffer?: SharedObject;
    /**
     * Render-side write handle for the dedicated fan-out buffer (render → this task) used to deliver
     * observed-field updates directly. Present only on the render-thread instance.
     */
    private fanoutBuffer?: SharedObject;
    /**
     * Render-side queue of pending fan-out updates for this task, flushed synchronously into
     * `fanoutBuffer` during `processTasks` (the render thread can't rely on async writes — it
     * busy-waits for FPS and doesn't yield its event loop mid-frame).
     */
    private readonly fanoutQueue: ThreadUpdate[] = [];
    /**
     * Task thread: items of the last loaded fan-out batch not applied yet, consumed from
     * `pendingFanoutHead` on (see `processThreadUpdate`).
     */
    private pendingFanout: any[] = [];
    private pendingFanoutHead = 0;
    /**
     * Render thread: this thread's stand-ins for ports the running task thread waits on, both the ones
     * handed to it at launch and the ones rebuilt here when it observes a field by rendezvous. They are
     * detached, since nothing here reads them, but their observer registrations still mark the fields
     * the task waits on. A re-run launched from the port-less clone of `m` starts with none.
     */
    private threadPorts?: WeakSet<RoMessagePort>;
    /** Render thread: number of times this Task was activated (see `Field.remotePortObservers`). */
    runNumber = 0;
    /** Task thread: a fan-out batch is being applied (see `processThreadUpdate`). */
    private applyingFanout = false;
    /**
     * Dedicated buffer carrying replies from this Task thread back to a `callFunc` request
     * initiated by whichever thread manages it (typically render — see `requestTaskMethodCall`).
     * The request itself travels over `fanoutBuffer`/`fanoutQueue` (the only channel a Task polls
     * during normal execution, not just while blocked in its own outgoing wait); the reply can't
     * reuse `directBuffer` because a nested task→render rendezvous served while handling the call
     * (e.g. a `m.global` read) could be in flight on it at the same time, in the opposite direction.
     */
    private callBackBuffer?: SharedObject;
    /**
     * Frozen snapshot of this Task's own `m`, set by `captureCallFuncSnapshot()` — see
     * `.claude/docs/threading-and-rendezvous.md`.
     */
    private callFuncM?: RoAssociativeArray;
    /** One-shot signal consumed by `consumeCallFuncMOverride()`. */
    private useCallFuncSnapshot = false;

    /** Thread identifier assigned by sgRoot once scheduled. */
    threadId: number;
    /** Indicates the task is currently marked as active (control = run). */
    active: boolean;
    /** Whether the task has started execution at least once. */
    started: boolean;
    /** True when this instance runs on a dedicated worker thread. */
    inThread: boolean;
    /** Incrementing identifier for rendezvous acknowledgements. */
    private syncRequestId: number = 1;
    /** Tracks acknowledgements completed by the main thread. */
    private readonly completedAcks: Set<number> = new Set();
    /**
     * Request ids of rendezvous field *reads* still awaiting a response.
     *
     * The owner answers a `get` with an update whose action is `set`, so the reply travels the same
     * path as a genuine push and used to be applied with notification — making a read of a field
     * indistinguishable from a change to it, and firing the reader's own observers. That is never
     * right (a read fires nothing on a device) and it is actively destructive for a port observer:
     * an AA- or array-valued field always compares unequal (`RoAssociativeArray.equalTo` is
     * unconditionally false), so *every* read pushed a phantom event onto the port. An app driving a
     * dispatch loop off such a port sees completions that never happened.
     */
    private readonly pendingReads: Set<number> = new Set();

    /**
     * Creates a Task node, registering default and initial fields.
     * @param members AA members originating from XML component instantiation.
     * @param name Specific component type name (defaults to `Task`).
     */
    constructor(members: AAMember[] = [], readonly name: string = SGNodeType.Task) {
        super([], name);
        this.setExtendsType(SGNodeType.Task, SGNodeType.Node);
        this.syncType = "task";
        this.threadId = -1; // Not activated yet
        this.active = false;
        this.started = false;
        this.inThread = false;

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(members);
    }

    /**
     * Overrides `Node.setValue` to add control/state synchronization semantics.
     * @param index Field name being updated.
     * @param value New BrightScript value.
     * @param alwaysNotify Whether observers should always be notified.
     * @param kind Optional explicit field kind.
     * @param sync When false skips sending thread updates back to the main thread.
     */
    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind, sync: boolean = true) {
        const validStates = new Set(["init", "run", "stop", "done"]);
        const mapKey = index.toLowerCase();
        const field = this.fields.get(mapKey);

        if (field && mapKey === "control" && isBrsString(value)) {
            let control = value.getValue().toLowerCase();
            if (!validStates.has(control)) {
                control = "";
            }
            this.setControlField(field, control, sync);
            return;
        } else if (field && mapKey === "state" && isBrsString(value)) {
            // Roku documentation states this is read-only but it allows change the value to valid states
            // But it does not trigger any action
            if (validStates.has(value.getValue().toLowerCase())) {
                field.setValue(value);
            }
            return;
        }
        super.setValue(index, value, alwaysNotify, kind);
        // Re-resolve: `super.setValue` may have *created* the field (the `alwaysNotify !== undefined`
        // branch), and the pre-`super` lookup above used `fields.get`, which misses lazily
        // materialized/aliased fields. Capturing it before the call skipped the sync entirely.
        const synced = this.resolveField(mapKey);
        // Notify other threads of field changes
        if (synced && sync && this.changed) {
            const ownTask = sgRoot.getCurrentThreadTask();
            if (ownTask && ownTask !== this && this.shouldRendezvous()) {
                // A *foreign* Task node — another task's node, typically reached through `m.global`.
                // This copy was never activated on this thread, so it has no thread of its own
                // (`threadId < 0`) and its own `syncRemoteField` would drop the write silently. Send
                // it out through the current thread's channel, addressed at the target node, exactly
                // as `Node.rendezvousSet` does for non-Task nodes.
                ownTask.syncRemoteField(mapKey, synced.getValue(false), this.syncType, this.address);
            } else {
                this.syncRemoteField(mapKey, synced.getValue(false));
            }
            this.changed = false;
        }
    }

    /**
     * Handles control field updates, toggling thread state and mirroring Roku behavior.
     * @param field Control field instance to mutate.
     * @param control Lowercase control command (`run`, `stop`, etc.).
     * @param sync When true sends updates to the owning thread.
     */
    private setControlField(field: Field, control: string, sync: boolean) {
        if (control === "run") {
            this.activateTask();
        } else if (control === "stop" || control === "done") {
            this.deactivateTask();
        }
        field.setValue(new BrsString(control));
        if (control !== "" && control !== "init") {
            const state = this.fields.get("state")!;
            state.setValue(new BrsString(control));
            this.fields.set("state", state);
            // Notify other threads of field changes
            if (this.threadId >= 0 && this.inThread && sync) {
                const update: ThreadUpdate = {
                    id: this.threadId,
                    action: "set",
                    type: this.syncType,
                    address: this.address,
                    key: "control",
                    value: control,
                };
                this.sendThreadUpdate(update);
            }
        }
    }

    /**
     * Handles a request from a worker thread to retrieve a field value from the main thread.
     * @param node The node (or Global/Scene) being queried.
     * @param update The thread update request containing the field key.
     */
    private handleGetFieldRequest(node: Node | Global | Scene, update: ThreadUpdate) {
        if (update.id < 0) {
            return;
        }
        const value = node.get(new BrsString(update.key));
        BrsDevice.stdout.write(
            `debug,[task-sync] Task #${sgRoot.threadId} responding to field request for ${update.type}.${update.key} from thread ${update.id}`
        );
        update.action = "set";
        update.address = node.getAddress();
        if (value instanceof Node) {
            // Serialize the node SHALLOW (identity + own fields, no children). The requester reads a
            // node it does not own, so every child/method access rendezvouses back here anyway — the
            // children are never read from the requester's local copy. Deep-serializing them made each
            // `m.top.content` read cost O(programs) and, repeated across a Task's content build, drove
            // an allocation storm that OOMs V8 on large content (e.g. a TimeGrid EPG with 1000s of items).
            update.value = fromSGNode(value, false);
        } else {
            update.value = jsValueOf(value);
        }
        this.sendThreadUpdate(update);
    }

    /**
     * Waits for an acknowledgement from the main thread for a specific field update.
     * @param update The thread update request containing the field key and request ID.
     * @param timeoutMs Time to wait in milliseconds (default 10000).
     * @returns True if acknowledgement was received, false on timeout.
     */
    private waitForFieldAck(update: ThreadUpdate, timeoutMs: number = sgRoot.rendezvousTimeout) {
        // Responses (including acks) arrive on the dedicated direct buffer; taskBuffer is the fallback.
        const responseBuffer = this.directBuffer ?? this.taskBuffer;
        if (!responseBuffer || update.requestId === undefined) {
            return false;
        }
        const countdown = rendezvousDeadline(timeoutMs, () => `set ${update.type}.${update.key}`);
        while (true) {
            if (this.completedAcks.delete(update.requestId)) {
                return true;
            }
            if (BrsDevice.pauseIfDebugging()) {
                // Frozen for a debug session on another thread; debug time must not count toward
                // the rendezvous timeout, and the request has already been sent (do not re-send).
                countdown.restart();
                continue;
            }
            const remaining = countdown.remaining();
            if (remaining <= 0) {
                break;
            }
            // Cap the sleep so the loop re-checks pauseIfDebugging even if the debugger activates
            // after we entered the wait; the real timeout is enforced by the `remaining` check above.
            responseBuffer.waitVersion(0, Math.min(remaining, RENDEZVOUS_POLL_MS));
            this.processThreadUpdate(responseBuffer);
        }
        throw this.rendezvousTimeoutError("set", update.type, update.key);
    }

    /**
     * Builds the runtime error raised when a rendezvous is not served within the configured timeout.
     * The countdown tracks the render thread's heartbeat (see {@link rendezvousDeadline}), so this
     * only fires once the render thread has stopped executing BrightScript altogether — never merely
     * because it is slow. On a real device that corresponds to a blocked render thread, which
     * terminates the app; here it surfaces as an `ExecutionTimeout` runtime error instead of silently
     * returning `invalid`.
     * @param action Rendezvous action that timed out (`get`, `set`, or `call`).
     * @param type Sync type domain of the target node.
     * @param key Field or method name involved in the rendezvous.
     * @returns A RuntimeError carrying the ExecutionTimeout errno and a descriptive message.
     */
    private rendezvousTimeoutError(action: string, type: SyncType, key: string): RuntimeError {
        const message = `Rendezvous timeout: render thread blocked while serving ${action} ${type}.${key} (thread ${this.threadId})`;
        BrsDevice.stderr.write(`error,[task:${sgRoot.threadId}] ${message}`);
        return new RuntimeError(
            { errno: RuntimeErrorDetail.ExecutionTimeout.errno, message },
            sgRoot.interpreter?.location
        );
    }

    /**
     * Marks the task as active and registers it with sgRoot if not already done.
     */
    private activateTask() {
        if (!this.active) {
            this.runNumber++;
        }
        this.active = true;
        if (this.inThread) return;
        // Create the direct render→task buffers up front — before any field can be synced — so every
        // render-side fan-out takes the direct path. Done lazily in checkTaskRun they would miss the
        // window between activation and the first processTasks pass, where a field set (e.g. a Task's
        // `request`) would fall back to the broker, which in direct mode has no read buffer for the
        // task and silently drops the update.
        this.ensureDirectBuffers();
        // In main thread add this task to sgRoot. (in a task thread it's added by `loadTaskData()`)
        if (this.threadId < 0) {
            sgRoot.addTask(this);
        } else if (sgRoot.getThreadTask(this.threadId) !== this) {
            sgRoot.setThread(this.threadId, this.address, this);
        }
    }

    /**
     * Allocates the dedicated render→task rendezvous buffers (direct response + observed-field
     * fan-out + callFunc reply) so the render thread delivers them straight to the Task thread
     * without a main-thread relay hop. Idempotent and render-thread only.
     */
    private ensureDirectBuffers() {
        if (this.inThread || this.fanoutBuffer) {
            return;
        }
        this.directBuffer = new SharedObject();
        this.fanoutBuffer = new SharedObject();
        this.callBackBuffer = new SharedObject();
        if (sgRoot.logRendezvous) {
            BrsDevice.stdout.write(
                `debug,[rendezvous] thread ${sgRoot.threadId} allocated direct buffers for task ${this.nodeSubtype} (thread ${this.threadId})`
            );
        }
    }

    /**
     * Marks the task as inactive and notifies the main thread to stop execution.
     */
    private deactivateTask() {
        if (this.started) {
            const taskData: TaskData = {
                id: this.threadId,
                name: this.nodeSubtype,
                state: TaskState.STOP,
            };
            postMessage(taskData);
            this.started = false;
        }
        // Fan-out not handed over yet belongs to the run that just ended (or never launched), and
        // `flushFanout` would otherwise deliver it to the next launch.
        this.fanoutQueue.length = 0;
        this.threadPorts = undefined;
        this.active = false;
    }

    /**
     * Sends a fire-and-forget roRenderThreadQueue message to the render thread (non-blocking, unlike
     * a rendezvous). Used by `RoRenderThreadQueue.PostMessage`/`CopyMessage` from a Task thread. The
     * render thread routes it to its queue singleton by message id, so no node address is needed;
     * the (otherwise unused) `address` field carries the posting function name for `msgInfo.function`.
     * @param messageId Channel id the message was posted to.
     * @param value Serialized message payload.
     * @param fn Name of the BrightScript function that posted the message.
     */
    postRenderQueueMessage(messageId: string, value: any, fn: string = "") {
        if (this.threadId < 0 || !this.active) {
            return;
        }
        const update: ThreadUpdate = {
            id: this.threadId,
            action: "post",
            type: "node",
            address: fn,
            key: messageId,
            value,
        };
        this.sendThreadUpdate(update);
    }

    /**
     * Sends a stop command to the worker thread to terminate execution.
     */
    stopTask() {
        const update: ThreadUpdate = {
            id: this.threadId,
            action: "set",
            type: "task",
            address: this.address,
            key: "control",
            value: "stop",
        };
        postMessage(update);
    }

    /**
     * Initializes the shared buffer wrapper from a raw SharedArrayBuffer.
     * @param data Buffer supplied by the scheduler for inter-thread messaging.
     */
    setTaskBuffer(data: SharedArrayBuffer) {
        this.taskBuffer = new SharedObject();
        this.taskBuffer.setBuffer(data);
        this.active = true;
    }

    /**
     * Initializes the dedicated direct-response buffer on the Task thread (Phase 3a).
     * @param data Buffer the render thread writes rendezvous responses into.
     */
    setDirectBuffer(data: SharedArrayBuffer) {
        this.directBuffer = new SharedObject();
        this.directBuffer.setBuffer(data);
    }

    /**
     * Initializes the dedicated callFunc-reply buffer on the Task thread.
     * @param data Buffer this thread writes `callFunc` replies into, for the managing thread
     *   (typically render) that called `requestTaskMethodCall` to read.
     */
    setCallBackBuffer(data: SharedArrayBuffer) {
        this.callBackBuffer = new SharedObject();
        this.callBackBuffer.setBuffer(data);
    }

    /**
     * Synchronizes a field change back to the owning thread when applicable.
     * @param key Field name to synchronize.
     * @param fieldValue The new value of the field being synchronized.
     * @param type The sync type domain (e.g. "task") for the update message.
     * @param address The address of the node for the update message (defaults to this node's address).
     */
    syncRemoteField(key: string, fieldValue: BrsType, type: SyncType = this.syncType, address: string = this.address) {
        if (this.threadId < 0 || !this.active) {
            return;
        }
        // See .claude/docs/threading-and-rendezvous.md for the scriptScope/re-own rules below.
        const value =
            fieldValue instanceof Node
                ? fromSGNode(fieldValue, true, undefined, undefined, { scriptScope: this.inThread })
                : jsValueOf(fieldValue);
        if (fieldValue instanceof Node) {
            // Re-own to render only when reporting through this task's own field (a hand-off);
            // never for a field on some other render-owned node the task keeps using itself.
            if (this.inThread && address === this.address) {
                fieldValue.setOwner(0);
            }
            fieldValue.changed = false;
        }
        const update: ThreadUpdate = {
            id: this.threadId,
            action: "set",
            type,
            address,
            key,
            value,
        };
        // Phase 3b: on the render thread, queue fan-out for direct delivery (drained in processTasks)
        // instead of relaying it through the main-thread broker.
        if (this.fanoutBuffer && !this.inThread) {
            this.fanoutQueue.push(update);
            if (sgRoot.logRendezvous) {
                BrsDevice.stdout.write(
                    `debug,[rendezvous] thread ${sgRoot.threadId} queued fan-out ${type}.${key} -> task thread ${this.threadId} (queue ${this.fanoutQueue.length})`
                );
            }
            return;
        }
        if (sgRoot.logRendezvous) {
            BrsDevice.stdout.write(
                `debug,[rendezvous] thread ${sgRoot.threadId} broker fan-out ${type}.${key} -> task thread ${
                    this.threadId
                } (inThread=${this.inThread} fanoutBuffer=${!!this.fanoutBuffer})`
            );
        }
        this.sendThreadUpdate(update);
    }

    /**
     * Flushes queued fan-out updates into the dedicated buffer (render thread only). Writes are
     * synchronous and non-blocking: whenever the single slot is free, consecutive `set` updates are
     * packed into one `{ batch }` payload (bounded by `FANOUT_BATCH_MAX`/`FANOUT_BATCH_MAX_BYTES`),
     * leaving the rest queued for the next render pass so a slow task can never stall the render
     * thread. Batching matters because each slot hand-off costs a render-loop round trip. Other
     * actions (a `callFunc` request) still travel alone.
     *
     * Nothing is handed over until the task has launched: a write between activation and launch is
     * also swept into the launch replay, and `dropFanoutCoveredByReplay` can only discard the fan-out
     * copy while it is still queued. `processTasks` flushes right after `checkTaskRun` launches.
     */
    flushFanout() {
        if (!this.fanoutBuffer || !this.started) {
            return;
        }
        while (this.fanoutQueue.length > 0 && this.fanoutBuffer.getVersion() === 0) {
            const parts: string[] = [];
            let bytes = 0;
            let last: ThreadUpdate | undefined;
            // Walk with an index and remove the consumed run with one `splice`: a `shift()` per update
            // re-indexes the whole backlog each time, quadratic when a hot field queues thousands.
            let consumed = 0;
            while (
                consumed < this.fanoutQueue.length &&
                parts.length < FANOUT_BATCH_MAX &&
                (consumed === 0 || this.fanoutQueue[consumed].action === "set")
            ) {
                const update = this.fanoutQueue[consumed];
                let json: string | undefined;
                try {
                    json = JSON.stringify(update);
                } catch (err: any) {
                    // A non-serializable payload (e.g. a value with a cycle) must never propagate out of
                    // here: on the render thread this runs inside the render loop, so a throw would stall
                    // every rendezvous. Drop just this update and keep draining the rest.
                    BrsDevice.stderr.write(
                        `error,[task:${sgRoot.threadId}] Dropped fan-out ${update.type}.${update.key} to thread ${
                            this.threadId
                        }: ${err?.message ?? err}`
                    );
                }
                if (json !== undefined) {
                    // UTF-8 upper bound (≤ 3 bytes per UTF-16 unit): cheap, and only ever errs toward a
                    // smaller batch. An update that would push the batch over the cap waits for the next one.
                    const itemBytes = json.length * 3;
                    if (parts.length > 0 && bytes + itemBytes > FANOUT_BATCH_MAX_BYTES) {
                        break;
                    }
                    parts.push(json);
                    bytes += itemBytes;
                    last = update;
                }
                consumed++;
                if (update.action !== "set") {
                    break;
                }
            }
            this.fanoutQueue.splice(0, consumed);
            if (parts.length === 0) {
                continue;
            }
            this.fanoutBuffer.storeJson(parts.length === 1 ? parts[0] : `{"batch":[${parts.join(",")}]}`);
            if (sgRoot.logRendezvous) {
                BrsDevice.stdout.write(
                    `debug,[rendezvous] thread ${sgRoot.threadId} flushed fan-out ${last?.type}.${last?.key}${
                        parts.length > 1 ? ` (batch of ${parts.length})` : ""
                    } -> task thread ${this.threadId} (queue ${this.fanoutQueue.length})`
                );
            }
        }
    }

    /**
     * Requests a field value from the task thread using the rendezvous mechanism.
     * Blocks until the value is received or timeout occurs.
     * @param type The sync type domain (e.g. "task").
     * @param address The address of the node.
     * @param fieldName The field to retrieve.
     * @param timeoutMs Timeout in milliseconds.
     * @returns True if the value was successfully retrieved.
     */
    requestFieldValue(
        type: SyncType,
        address: string,
        fieldName: string,
        timeoutMs: number = sgRoot.rendezvousTimeout
    ): boolean {
        if (!this.taskBuffer || this.threadId < 0) {
            return false;
        }
        const requestId = this.syncRequestId++;
        const request: ThreadUpdate = {
            id: this.threadId,
            action: "get",
            type,
            address,
            key: fieldName,
            value: null,
            requestId,
        };
        const rdzCtx = this.beginRendezvous("get", type, fieldName);
        // Mark before sending: the reply is applied inside `processThreadUpdate` below, which has to
        // recognise it as a read and store the value without notifying observers.
        this.pendingReads.add(requestId);
        this.sendThreadUpdate(request);
        const countdown = rendezvousDeadline(timeoutMs, () => `get ${type}.${fieldName}`);
        const responseBuffer = this.directBuffer ?? this.taskBuffer;

        while (true) {
            const update = this.processThreadUpdate(responseBuffer);
            if (update?.requestId === requestId) {
                if (update.action === "set") {
                    this.pendingReads.delete(requestId);
                    this.endRendezvous(rdzCtx, "get", type, fieldName);
                    return true;
                } else if (update.action === "nil") {
                    this.pendingReads.delete(requestId);
                    this.endRendezvous(rdzCtx, "get", type, fieldName);
                    return false;
                }
            }
            if (BrsDevice.pauseIfDebugging()) {
                // Frozen for a debug session on another thread; debug time must not count toward
                // the rendezvous timeout, and the request has already been sent (do not re-send).
                countdown.restart();
                continue;
            }
            const remaining = countdown.remaining();
            if (remaining <= 0) {
                break;
            }
            // Cap the sleep so the loop re-checks pauseIfDebugging even if the debugger activates
            // after we entered the wait; the real timeout is enforced by the `remaining` check above.
            responseBuffer.waitVersion(0, Math.min(remaining, RENDEZVOUS_POLL_MS));
        }
        this.pendingReads.delete(requestId);
        throw this.rendezvousTimeoutError("get", type, fieldName);
    }

    /**
     * Shared blocking wait for a method-call reply, used by `requestMethodCall` and
     * `requestTaskMethodCall`.
     * @param rdzCtx Rendezvous tracking context from the caller's `beginRendezvous`.
     * @param responseBuffer Buffer this thread polls for the reply.
     * @param requestId Id the caller's request was tagged with; only a reply carrying it resolves.
     * @param type The sync type domain (for logging/timeout messages only).
     * @param methodName The method name that was called (for logging/timeout messages only).
     * @param timeoutMs Timeout in milliseconds.
     * @param waiter Describes who this thread is waiting on, for the "still waiting" warning.
     * @param pumpTasks Whether to call `sgRoot.processTasks()` every iteration before polling.
     * @returns The method return value, or undefined on a `nil` reply.
     * @throws {@link rendezvousTimeoutError} if no matching reply arrives before the deadline.
     */
    private waitForCallReply(
        rdzCtx: RendezvousCtx | undefined,
        responseBuffer: SharedObject,
        requestId: number,
        type: SyncType,
        methodName: string,
        timeoutMs: number,
        waiter: string = "the render thread",
        pumpTasks: boolean = false
    ): BrsType | undefined {
        const countdown = rendezvousDeadline(timeoutMs, () => `call ${type}.${methodName}`, waiter);
        while (true) {
            if (pumpTasks) {
                sgRoot.processTasks();
            }
            const update = this.processThreadUpdate(responseBuffer);
            if (update?.requestId === requestId) {
                if (update.action === "resp") {
                    this.endRendezvous(rdzCtx, "call", type, methodName);
                    return brsValueOf(update.value);
                } else if (update.action === "nil") {
                    this.endRendezvous(rdzCtx, "call", type, methodName);
                    return undefined;
                }
            }
            if (pumpTasks && !this.active) {
                // The target task finished and tore down its worker while we were waiting (a race
                // between its final field sync and its own control=stop relay reaching us -- see
                // .claude/docs/threading-and-rendezvous.md). No reply can ever arrive; fall back
                // instead of blocking for the full timeout.
                this.endRendezvous(rdzCtx, "call", type, methodName);
                return undefined;
            }
            if (BrsDevice.pauseIfDebugging()) {
                // Frozen for a debug session on another thread; debug time must not count toward
                // the rendezvous timeout, and the request has already been sent (do not re-send).
                countdown.restart();
                continue;
            }
            const remaining = countdown.remaining();
            if (remaining <= 0) {
                break;
            }
            // Cap the sleep so the loop re-checks pauseIfDebugging even if the debugger activates
            // after we entered the wait; the real timeout is enforced by the `remaining` check above.
            responseBuffer.waitVersion(0, Math.min(remaining, RENDEZVOUS_POLL_MS));
        }
        throw this.rendezvousTimeoutError("call", type, methodName);
    }

    /**
     * Requests a method call on the task thread (or from task to main) using rendezvous.
     * Blocks until the return value is received or timeout occurs.
     * @param type The sync type domain.
     * @param address The address of the target node.
     * @param methodName The method name to call.
     * @param payload Optional arguments and context for the call.
     * @param timeoutMs Timeout in milliseconds.
     * @returns The method return value or undefined on error/timeout.
     */
    requestMethodCall(
        type: SyncType,
        address: string,
        methodName: string,
        payload?: MethodCallPayload,
        timeoutMs: number = sgRoot.rendezvousTimeout
    ): BrsType | undefined {
        if (!this.taskBuffer || this.threadId < 0) {
            return undefined;
        }
        const value = payload ?? null;
        const requestId = this.syncRequestId++;
        const request: ThreadUpdate = {
            id: this.threadId,
            action: "call",
            type,
            address,
            key: methodName,
            value,
            requestId,
        };
        const rdzCtx = this.beginRendezvous("call", type, methodName);
        this.sendThreadUpdate(request);
        const responseBuffer = this.directBuffer ?? this.taskBuffer;
        return this.waitForCallReply(rdzCtx, responseBuffer, requestId, type, methodName, timeoutMs);
    }

    /**
     * A Task's callable interface functions always run on its own worker thread, regardless of
     * which thread built/owns the node's fields — see `Node.callFuncThread`.
     * @returns This task's thread id when active and scheduled, otherwise undefined (falls back to
     *   ordinary owner-based routing — correctly so for a reconstructed copy of a *foreign* Task
     *   reached via `m.global`/a field, since `active`/`threadId` are never serialized cross-thread).
     */
    protected callFuncThread(): number | undefined {
        return this.active && this.threadId >= 0 ? this.threadId : undefined;
    }

    /**
     * Captures this Task's `callFuncM` snapshot. Call exactly once, on the task thread itself,
     * right after `init()` completes and before the task function begins running — see
     * `.claude/docs/threading-and-rendezvous.md`. No-op when this Task has no callable interface
     * functions, since `callFunction` can never dispatch to it.
     */
    captureCallFuncSnapshot() {
        if (this.funcNames.size === 0) {
            return;
        }
        this.callFuncM = buildCallFuncSnapshot(this.m);
        this.callFuncM.addReference(); // held by the Task, like `m`
    }

    /**
     * Consumes the one-shot `useCallFuncSnapshot` signal `handleMethodCallRequest` sets
     * immediately before dispatching a render-initiated `callFunc` on this thread.
     * @returns The frozen `callFuncM` snapshot when the signal is set, otherwise undefined (use
     *   the live `this.m`, e.g. for a Task calling `callFunc` on itself directly).
     */
    protected consumeCallFuncMOverride(): RoAssociativeArray | undefined {
        if (!this.useCallFuncSnapshot) {
            return undefined;
        }
        this.useCallFuncSnapshot = false;
        return this.callFuncM;
    }

    /**
     * Requests a `callFunc`-class method call on this Task's own worker thread. Mirrors
     * `requestMethodCall`'s protocol but travels via `fanoutQueue`/`fanoutBuffer` with the reply
     * on the dedicated `callBackBuffer` — see `.claude/docs/threading-and-rendezvous.md`.
     * @param type The sync type domain.
     * @param address The address of the target node.
     * @param methodName The method name to call.
     * @param payload Optional arguments and context for the call.
     * @param timeoutMs Timeout in milliseconds.
     * @returns The method return value or undefined on error/timeout.
     */
    requestTaskMethodCall(
        type: SyncType,
        address: string,
        methodName: string,
        payload?: MethodCallPayload,
        timeoutMs: number = sgRoot.rendezvousTimeout
    ): BrsType | undefined {
        if (this.inThread || !this.fanoutBuffer || !this.callBackBuffer || this.threadId < 0 || !this.active) {
            return undefined;
        }
        const value = payload ?? null;
        const requestId = this.syncRequestId++;
        const request: ThreadUpdate = {
            id: sgRoot.threadId,
            action: "call",
            type,
            address,
            key: methodName,
            value,
            requestId,
            direct: true,
        };
        const rdzCtx = this.beginRendezvous("call", type, methodName);
        this.fanoutQueue.push(request);
        return this.waitForCallReply(
            rdzCtx,
            this.callBackBuffer,
            requestId,
            type,
            methodName,
            timeoutMs,
            "the task thread",
            true
        );
    }

    /**
     * MessagePort callback invoked when observers wait on task-owned fields.
     * @param _ Interpreter instance (unused).
     * @param wait Milliseconds to wait for a buffer version change.
     * @returns Array of generated events (empty for Task nodes).
     */
    protected getNewEvents(_: Interpreter, wait: number) {
        if (this.taskBuffer && this.inThread) {
            // Freeze the task's idle wait while another thread owns the debug session.
            if (BrsDevice.pauseIfDebugging()) {
                return new Array<BrsEvent>();
            }
            // Don't sleep on the slot while a loaded batch still has items to apply (left behind by
            // an item that threw): they are already here, and the slot may stay idle indefinitely.
            if (wait !== PORT_NO_WAIT && this.pendingFanoutHead >= this.pendingFanout.length) {
                let timeout = wait === 0 ? undefined : wait;
                // Background jobs (async transfers, textures) settle through the port's other
                // callbacks, which only run once this wait returns, so wake up to let them poll.
                if (backgroundJobsPending()) {
                    timeout = Math.min(timeout ?? BackgroundPollMs, BackgroundPollMs);
                }
                this.taskBuffer.waitVersion(0, timeout);
            }
            this.processThreadUpdate(this.taskBuffer, true);
        }
        return new Array<BrsEvent>();
    }

    holdsThreadPort(port: RoMessagePort) {
        return this.threadPorts?.has(port) ?? false;
    }

    /**
     * Validates readiness and posts task metadata to the scheduler when control becomes `run`.
     */
    checkTaskRun() {
        const functionName = this.getValueJS("functionName") as string;
        if (!functionName || functionName.trim() === "") {
            this.setValue("control", new BrsString("stop"));
            return;
        }
        if (!this.started) {
            this.taskBuffer = new SharedObject();
            // Direct render→task buffers (responses + fan-out) are normally allocated at activation;
            // ensure they exist here too in case the task was started without going through activate.
            this.ensureDirectBuffers();
            const taskData: TaskData = {
                id: this.threadId,
                name: this.nodeSubtype,
                state: TaskState.RUN,
                buffer: this.taskBuffer.getBuffer(),
                directToTask: this.directBuffer?.getBuffer(),
                fanout: this.fanoutBuffer?.getBuffer(),
                callBack: this.callBackBuffer?.getBuffer(),
                tmp: BrsDevice.getTmpVolume(),
                cacheFS: BrsDevice.getCacheFS(),
                m: serializeTaskM(this.m, this),
                render: sgRoot.getRenderThreadInfo()?.id,
            };
            // Events already queued on the task's ports (e.g. an observed field set right before
            // `control = "RUN"`) must cross with `m`: on a device the copied `m` references the
            // same native port, so the task function's wait() drains them after launch.
            const portEvents = collectPortNodeEvents(this.m, this);
            if (portEvents) {
                taskData.portEvents = portEvents;
                this.dropFanoutCoveredByReplay(portEvents);
            }
            this.threadPorts = new WeakSet(detachLaunchedPorts(this.m));
            postMessage(taskData);
            this.started = true;
        }
    }

    /**
     * Discards the queued fan-out updates that the launch payload's replayed port events already
     * cover, so a single write is not delivered twice.
     *
     * Activation and launch are not the same moment: `control = "run"` runs `activateTask`
     * synchronously, which turns render→task fan-out on, while this method (which posts the payload)
     * only runs on the next `processTasks` pass. A write landing in between is captured by *both*
     * paths — as a queued fan-out update and as an event on the render-side copy of the port that
     * `collectPortNodeEvents` sweeps into the payload — and the task saw it twice.
     *
     * Matching is on the (node, field) pair, not on the value: a field written twice with the same
     * value under `alwaysNotify` notifies twice but only syncs once, so comparing values would keep
     * the wrong number of copies. Events the replay cannot re-target (a node that is neither the task
     * node nor the global node, which `replayPortNodeEvents` drops with a warning) are deliberately
     * left alone — for those the fan-out is the only path that can deliver.
     * @param portEvents Pre-launch port events being shipped with the payload.
     */
    private dropFanoutCoveredByReplay(portEvents: Record<string, SerializedPortEvent[]>) {
        if (this.fanoutQueue.length === 0) {
            return;
        }
        const globalAddress = sgRoot.mGlobal.getAddress();
        const replayed = new Set<string>();
        for (const events of Object.values(portEvents)) {
            for (const event of events) {
                if (event.node === this.address || event.node === globalAddress) {
                    replayed.add(`${event.node}|${event.field.toLowerCase()}`);
                }
            }
        }
        if (replayed.size === 0) {
            return;
        }
        for (let i = this.fanoutQueue.length - 1; i >= 0; i--) {
            const update = this.fanoutQueue[i];
            if (replayed.has(`${update.address}|${update.key.toLowerCase()}`)) {
                this.fanoutQueue.splice(i, 1);
                if (sgRoot.logRendezvous) {
                    BrsDevice.stdout.write(
                        `debug,[rendezvous] thread ${sgRoot.threadId} dropped fan-out ${update.type}.${update.key} -> task thread ${this.threadId} (replayed at launch)`
                    );
                }
            }
        }
    }

    /**
     * Posts a serialized node update to the owning thread.
     * @param update ThreadUpdate containing the details of the field change and optional rendezvous requestId for acknowledgements.
     * @param requestAck When true (default) the method will wait for an acknowledgement from the main thread confirming the update was processed, otherwise it will fire-and-forget without waiting. This should be false for updates originating from the main thread to avoid deadlocks, and can be true for updates originating from the task thread when the caller needs to ensure the main thread has processed the change before proceeding.
     */
    sendThreadUpdate(update: ThreadUpdate, requestAck: boolean = true) {
        const isRequest = update.action === "set" || update.action === "get" || update.action === "call";
        // Tag outbound requests originating from a task thread with a unique id so the matching
        // response/ack can be correlated unambiguously. Responses (resp/ack/nil) and render-thread
        // requests preserve the requestId already present on the update.
        if (this.inThread && isRequest && requestAck && update.requestId === undefined) {
            update.requestId = this.syncRequestId++;
        }
        // Phase 3a: the render thread delivers a rendezvous *response* (it carries a requestId)
        // directly to the requesting task's buffer, bypassing the broker. Fan-out sets (no requestId)
        // and all task-originated traffic still go through the broker via postMessage.
        if (!this.inThread && this.directBuffer && update.requestId !== undefined) {
            this.directBuffer.store(update);
            return;
        }
        // A task thread replying to a direct-flagged callFunc request — mirrors the render-side
        // direct-buffer branch above, in the opposite direction.
        if (this.inThread && update.direct && this.callBackBuffer && !isRequest) {
            this.callBackBuffer.store(update);
            return;
        }
        postMessage(update);
        if (this.inThread && update.action === "set" && update.requestId !== undefined) {
            const rdzCtx = this.beginRendezvous("set", update.type, update.key);
            this.waitForFieldAck(update);
            this.endRendezvous(rdzCtx, "set", update.type, update.key);
        }
    }

    /**
     * Marks the start of a rendezvous wait: prints the console `[sg.node.BLOCK]` line (when
     * `sgRoot.logRendezvous` is on) and captures the id/call-site needed to later report the
     * completed rendezvous to ECP `query/sgrendezvous` (when `sgRoot.rendezvousTracking` is on). A
     * no-op (returns `undefined`) when neither consumer is active, so a plain run pays no cost.
     *
     * The BrightScript call site (`file(line)`) comes from this thread's own interpreter location:
     * `requestFieldValue`/`requestMethodCall`/`sendThreadUpdate` run synchronously on the thread whose
     * statement triggered the rendezvous, so `sgRoot.interpreter` here is that statement's interpreter.
     * The id and location are computed once and shared by both consumers.
     * @param action Rendezvous action performed (`get`, `set`, or `call`).
     * @param type Sync type domain of the target (`global`, `task`, `scene`, or `node`).
     * @param key Field or method name involved in the rendezvous.
     * @returns Context to pass to {@link endRendezvous}, or `undefined` if tracing/tracking are off.
     */
    private beginRendezvous(action: string, type: SyncType, key: string): RendezvousCtx | undefined {
        const tracking = sgRoot.rendezvousTracking && BrsDevice.tracking;
        if (!sgRoot.logRendezvous && !tracking) {
            return undefined;
        }
        const id = nextRendezvousId();
        const loc = sgRoot.interpreter?.location;
        let file = "pkg:/unknown";
        if (loc) {
            file = loc.file.startsWith("pkg:") ? loc.file : `pkg:/${loc.file}`;
        }
        const line = loc?.start.line ?? 0;
        if (sgRoot.logRendezvous) {
            const location = line ? `${file}(${line})` : `${file}(??)`;
            const detail = BrsDevice.deviceInfo.logLevel === LogLevel.Debug ? ` ${action} ${type}.${key}` : "";
            BrsDevice.stdout.write(`print,${getNow()} [sg.node.BLOCK] Rendezvous[${id}]${detail} at ${location}\r\n`);
        }
        return { id, file, line, startedMs: Math.round(sgClock.perfNow()) };
    }

    /**
     * Marks the end of a rendezvous wait: prints the console `[sg.node.UNBLOCK]` line (when
     * `sgRoot.logRendezvous` is on) and, when `sgRoot.rendezvousTracking` is on, posts the completed
     * `RendezvousEvent` for the host to queue for ECP `query/sgrendezvous`. A no-op when `ctx` is
     * `undefined`, meaning both were off when the matching {@link beginRendezvous} ran.
     * @param ctx The context returned by {@link beginRendezvous}, or `undefined`.
     * @param action Rendezvous action performed (`get`, `set`, or `call`).
     * @param type Sync type domain of the target (`global`, `task`, `scene`, or `node`).
     * @param key Field or method name involved in the rendezvous.
     */
    private endRendezvous(ctx: RendezvousCtx | undefined, action: string, type: SyncType, key: string) {
        if (!ctx) {
            return;
        }
        const endedMs = Math.round(sgClock.perfNow());
        if (sgRoot.logRendezvous) {
            const elapsedMs = endedMs - ctx.startedMs;
            const detail = BrsDevice.deviceInfo.logLevel === LogLevel.Debug ? ` ${action} ${type}.${key}` : "";
            const duration = elapsedMs > 0 ? ` in ${(elapsedMs / 1000).toFixed(3)} s` : "";
            BrsDevice.stdout.write(
                `print,${getNow()} [sg.node.UNBLOCK] Rendezvous[${ctx.id}]${detail} completed${duration}\r\n`
            );
        }
        if (sgRoot.rendezvousTracking && BrsDevice.tracking) {
            postMessage({
                rendezvous: { id: ctx.id, startTm: ctx.startedMs, endTm: endedMs, line: ctx.line, file: ctx.file },
            });
        }
    }

    /**
     * Applies pending updates stored in the shared buffer that originated from another thread.
     * @param buffer Buffer to read (defaults to the task's own incoming buffer).
     * @param fromWait True when called from a port `wait()` (see below), false from `tick`.
     * @returns The ThreadUpdate that was applied, if any.
     */
    processThreadUpdate(
        buffer: SharedObject | undefined = this.taskBuffer,
        fromWait: boolean = false
    ): ThreadUpdate | undefined {
        if (!buffer) {
            return undefined;
        }
        const fanout = buffer === this.taskBuffer;
        // Applying a batch item can run BrightScript on this thread (an observer of a node this
        // thread owns), and its `tick` lands back here. Applying more items from inside that handler
        // would re-enter its own field observer, which `Field` skips while it runs; it also must not
        // load the next batch on top of this one (the slot was reset on load, so render may have
        // refilled it). So a re-entrant tick does nothing and the outer loop carries on in order.
        // A port `wait()` inside the handler still drains, otherwise a handler waiting for the next
        // fan-out event could never get it.
        if (fanout && this.applyingFanout && !fromWait) {
            return undefined;
        }
        // Finish the current fan-out batch before loading anything new from the slot.
        if (!fanout || this.pendingFanoutHead >= this.pendingFanout.length) {
            // Only process updates when the buffer version is exactly 1,
            // which indicates a new update is available from the other thread.
            // (Versioning protocol: 1 = update ready, 0 = idle/no update)
            if (buffer.getVersion() !== 1) {
                return undefined;
            }
            // Load update from buffer and reset version to 0 (idle)
            const update = buffer.load(true);
            if (!Array.isArray(update?.batch)) {
                return this.applyThreadUpdate(update);
            }
            this.pendingFanout = update.batch;
            this.pendingFanoutHead = 0;
        }
        // A packed run of fan-out `set` updates (see `flushFanout`), applied in send order. The head
        // advances before each item is applied, so an item that throws isn't re-applied and doesn't
        // take the rest of the batch with it: they are applied on the next call.
        let applied: ThreadUpdate | undefined;
        const wasApplying = this.applyingFanout;
        this.applyingFanout = true;
        try {
            while (this.pendingFanoutHead < this.pendingFanout.length) {
                const item = this.pendingFanout[this.pendingFanoutHead];
                this.pendingFanoutHead++;
                applied = this.applyThreadUpdate(item) ?? applied;
            }
        } finally {
            this.applyingFanout = wasApplying;
        }
        this.pendingFanout = [];
        this.pendingFanoutHead = 0;
        return applied;
    }

    /**
     * Applies one update loaded from a shared buffer (see `processThreadUpdate`).
     * @param update Deserialized payload; ignored unless it is a ThreadUpdate.
     * @returns The ThreadUpdate that was applied, if any.
     */
    private applyThreadUpdate(update: any): ThreadUpdate | undefined {
        if (isThreadUpdate(update)) {
            if (update.action === "ack") {
                if (this.inThread && update.requestId !== undefined) {
                    this.completedAcks.add(update.requestId);
                }
                return update;
            }
            if (update.action === "resp") {
                return update;
            }
            if (update.action === "nil") {
                return update;
            }
            if (update.action === "post") {
                // Fire-and-forget roRenderThreadQueue message: enqueue for the render-loop drain.
                // `address` carries the posting function name (see postRenderQueueMessage).
                sgRoot.enqueueRenderQueueMessage(update.key, update.value, update.address);
                return update;
            }
            const node = this.getNodeToUpdate(update);
            if (!node) {
                const replied = this.handleUnresolvedNode(update);
                BrsDevice.stdout.write(
                    `debug,[task:${sgRoot.threadId}] Node sync type: ${update.type}, from ${update.id} ${
                        update.action
                    } '${update.key}' address ${update.address ?? "n/a"} - target node not found! It was ${
                        replied ? "replied" : "not replied"
                    }`
                );
                return undefined;
            }
            if (update.action === "get") {
                this.handleGetFieldRequest(node, update);
                return undefined;
            }
            if (update.action === "call") {
                this.handleMethodCallRequest(node, update);
                return undefined;
            }
            if (update.action === "set") {
                this.handleSetFieldRequest(node, update);
                return update;
            }
        }
        return undefined;
    }

    /**
     * Resolves the node target for an incoming thread update message.
     * @param type Domain identifier (`global`, `task`, or `scene`).
     * @returns Target node, if available.
     */
    private getNodeToUpdate(update: ThreadUpdate): Node | undefined {
        if (update.type === "global") {
            return sgRoot.mGlobal;
        } else if (update.type === "scene") {
            return sgRoot.scene;
        } else if (update.type === "task") {
            // A `task`-domain update normally targets the sending task's own node, whose address
            // matches ours. A worker-pool dispatch (one task writing *another* Task node's field)
            // carries the target's address instead, so honor it rather than assuming `this` —
            // otherwise the write lands on the sender's node. Unresolvable falls through to
            // `handleUnresolvedNode`, which still acks so the sender does not hang.
            if (update.address && update.address !== this.address) {
                return this.resolveNode(update.address, true);
            }
            return this;
        } else if (update.address) {
            return this.resolveNode(update.address, true);
        }
        return undefined;
    }

    /**
     * Handles field update requests received via thread updates,
     * applying changes to the target node and sending acknowledgements if needed.
     * @param node Target node on which the field update should be applied.
     * @param update Thread update containing field change details and optional rendezvous requestId for acknowledgements.
     * @returns The processed ThreadUpdate for potential further handling, or undefined if the update was fully handled here.
     */
    private handleSetFieldRequest(node: Node, update: ThreadUpdate) {
        const oldValue = node.getValue(update.key);
        let value: BrsType;
        // `update.value` is null when the other thread set the field to `invalid` (jsValueOf maps it
        // to null), which is a legitimate way to clear a node-valued field — reading `_address_` off
        // it threw and killed the whole task-update pass.
        // As in `handleMethodCallRequest`: a node arriving as a field value carries its port
        // observations, which belong to the sending thread.
        const priorThread = sgRoot.deserializingThread;
        sgRoot.deserializingThread = this.inThread ? -1 : update.id;
        try {
            if (!this.inThread && oldValue instanceof Node && oldValue.getAddress() === update.value?._address_) {
                // Update existing node to preserve references
                value = updateSGNode(update.value, oldValue);
            } else {
                value = brsValueOf(update.value);
            }
        } finally {
            sgRoot.deserializingThread = priorThread;
        }
        node.markFieldFresh(update.key);
        // An update that lands on a node nobody is watching (a stale duplicate holding the same
        // address) or whose value already equals what the field held (which suppresses notification)
        // looks identical to a successful delivery unless the receiving side's state is reported.
        const observed = sgRoot.logRendezvous
            ? node.resolveField(update.key.toLowerCase())?.isObserved() ?? false
            : false;
        const previous = sgRoot.logRendezvous ? describeSimpleValue(oldValue) : "";
        // Ack the sender before applying the value: applying it can synchronously fire an observer
        // (e.g. a Task's own field-change observer calling `callFunc` right back onto this same
        // task), which would otherwise block this thread and starve the sender's own blocking wait
        // for this very ack -- a deadlock. The ack is a transport-level receipt, independent of
        // whatever the observer subsequently does. See .claude/docs/threading-and-rendezvous.md.
        if (!this.inThread && update.requestId !== undefined) {
            const ack: ThreadUpdate = { ...update, action: "ack", value: null };
            this.sendThreadUpdate(ack);
        }
        // A reply to one of *our* reads only mirrors the owner's value locally — it is not a change,
        // so it must not fire this thread's observers (see `pendingReads`).
        const isReadReply = update.requestId !== undefined && this.pendingReads.has(update.requestId);
        if (isReadReply) {
            node.setValueSilent(update.key, value);
        } else {
            node.setValue(update.key, value, false, undefined, false);
        }
        if (sgRoot.logRendezvous) {
            BrsDevice.stdout.write(
                `debug,[rendezvous] thread ${sgRoot.threadId} applied set ${update.type}.${update.key} from thread ${
                    update.id
                } on ${
                    node.nodeSubtype
                }#${node.getAddress()} (observed=${observed} silent=${isReadReply} ${previous}->${describeSimpleValue(
                    value
                )})`
            );
        }
        // The render fans a task's applied set out to the other observing tasks itself (targeted to
        // observers, excluding the originator) rather than relying on the broker to blind-relay.
        if (this.fanoutBuffer && !this.inThread) {
            if (update.type === "task") {
                // A `task`-domain field belongs to one specific Task node. Fanning it out *by type
                // alone* used to be unsafe — it would land one task's field in another task's
                // identically-named field — which is why this was skipped wholesale. Updates now
                // carry the target's address and `getNodeToUpdate` resolves it, so both deliveries
                // below are unambiguous.
                //
                // 1. The node's own thread, when the write came from somewhere else (a worker-pool
                //    dispatch: one task writing another task's field).
                const target = node !== this && node instanceof Task ? node : undefined;
                target?.syncRemoteField(update.key, value);
                // 2. Any *other* task port-observing the field — e.g. a coordinator watching its
                //    pool slots' `response`. `observeField(field, port)` from a task rendezvouses
                //    here and registers on the render copy, so `isPortObserved` sees it; without
                //    this the observing task's own port never fires and it waits forever.
                node.fanOutFieldToObservingTasks(update.key, update.id, target?.threadId ?? -1);
            } else {
                node.fanOutFieldToObservingTasks(update.key, update.id);
            }
        }
        return update;
    }

    /**
     * Records (or clears) a task thread's port observation when its `observeField`/`unobserveField`
     * call arrives here by rendezvous.
     *
     * The `roMessagePort` argument does not survive serialization — it is rebuilt as a fresh, empty
     * port (see `detachRebuiltPort`) — so the observer registered on the render copy can't reach the task.
     * Remembering *which thread* asked lets `fanOutFieldToObservingTasks` push the value back to
     * that thread, where the real port lives.
     * @param target Node the method was called on.
     * @param update Thread update carrying the originating thread id in `id`.
     * @param args Serialized argument list from the method-call payload.
     */
    private trackRemotePortObserver(target: Node, update: ThreadUpdate, args: any) {
        const method = update.key.toLowerCase();
        const observing = method.startsWith("observefield");
        const unobserving = method.startsWith("unobservefield");
        if (!observing && !unobserving) {
            return;
        }
        const fieldName = Array.isArray(args) ? args[0] : undefined;
        if (typeof fieldName !== "string") {
            return;
        }
        const field = target.resolveField(fieldName.toLowerCase());
        if (!field) {
            return;
        }
        // `observeField` is overloaded on its second argument; only the port form needs tracking,
        // and a serialized port is the `{_component_: "roMessagePort"}` stub.
        if (observing && args[1]?._component_?.toLowerCase() !== "romessageport") {
            return;
        }
        if (observing) {
            field.addRemotePortObserver(update.id, this.runNumber);
        } else {
            field.removeRemotePortObserver(update.id);
        }
    }

    /**
     * Detaches the port rebuilt here for a task thread's `observeField` call, so the observer about to be
     * registered with it doesn't queue events nothing reads. The task's real port gets them by fan-out.
     * @param method Name of the method the task thread called.
     * @param port The call's second argument, ignored unless it is a port.
     */
    private detachRebuiltPort(method: string, port: BrsType) {
        if (port instanceof RoMessagePort && method.toLowerCase().startsWith("observefield")) {
            port.detach?.();
            this.threadPorts ??= new WeakSet();
            this.threadPorts.add(port);
        }
    }

    /**
     * Handles method call requests received via thread updates.
     * @param target Target node on which the method is called.
     * @param update Thread update containing method call details.
     */
    private handleMethodCallRequest(target: Node, update: ThreadUpdate) {
        const payload = update.value;
        if (!isMethodCallPayload(payload)) {
            BrsDevice.stderr.write(
                `warning,[task:${sgRoot.threadId}] Invalid method call payload from Task thread: ${update.type}.${update.key}`
            );
            return;
        }
        const hostNode = this.resolveNode(payload.host) ?? target;
        const method = target.getMethod(update.key);
        if (!method || !sgRoot.interpreter) {
            return;
        }
        // Attribute any `_observed_` carried by node arguments to the calling thread while they are
        // rebuilt (see `applyRemotePortObservers`); restore so nested rebuilds stay correct.
        const priorThread = sgRoot.deserializingThread;
        sgRoot.deserializingThread = this.inThread ? -1 : update.id;
        let value: BrsType;
        try {
            value = brsValueOf(payload.args);
        } finally {
            sgRoot.deserializingThread = priorThread;
        }
        const args: BrsType[] = value instanceof RoArray ? value.getElements() : [];
        const location = payload.location ?? sgRoot.interpreter.location;
        if (!this.inThread) {
            this.trackRemotePortObserver(target, update, payload.args);
            this.detachRebuiltPort(update.key, args[1]);
        }
        // Signal the callFuncM snapshot for this one dispatch — see .claude/docs/threading-and-rendezvous.md.
        const snapshotTarget = update.direct === true && target instanceof Task ? target : undefined;
        if (snapshotTarget) {
            snapshotTarget.useCallFuncSnapshot = true;
        }
        let result: BrsType;
        try {
            result = sgRoot.interpreter.call(method, args, hostNode.m, location, hostNode);
        } finally {
            if (snapshotTarget) {
                snapshotTarget.useCallFuncSnapshot = false;
            }
        }
        update.action = "resp";
        if (result instanceof Node) {
            const deep = result instanceof ContentNode;
            update.value = fromSGNode(result, deep);
        } else {
            update.value = jsValueOf(result);
        }
        this.sendThreadUpdate(update);
    }

    /**
     * Handles cases where the target node for an update cannot be found.
     * Sends appropriate error/nil responses back to the caller.
     * @param update The failed update request.
     * @returns True if a response was sent back.
     */
    handleUnresolvedNode(update: ThreadUpdate) {
        let responseAction = "";
        if (update.action === "set" && update.requestId !== undefined) {
            responseAction = "ack";
        } else if (update.action === "call" || update.action === "get") {
            responseAction = "nil";
        }
        if (isSyncAction(responseAction)) {
            update.action = responseAction;
            update.value = BrsInvalid.Instance;
            this.sendThreadUpdate(update);
            return true;
        }
        return false;
    }

    /**
     * Resolves the node based on the given address.
     * @param address The address of the node to resolve.
     * @returns The resolved node, or undefined if not found.
     */
    private resolveNode(address: string, searchFields: boolean = false): Node | undefined {
        if (address) {
            // Live reachability wins. The cross-thread registry can hold a *stale duplicate* instance
            // for an address: `toSGNode` copies `_address_` when it rebuilds a node on the receiving
            // thread, so repeated serializations of the same logical node mint new instances that share
            // its address, and `registerCrossThreadNode` keeps only the latest. Resolving the registry
            // first therefore risks targeting a detached duplicate instead of the node actually wired
            // into the scene (field writes/observers landing on the wrong copy). Walk the trees first so
            // a node still reachable from task/scene/global always resolves to its authoritative copy.
            const rootNodes = [this, sgRoot.scene, sgRoot.mGlobal];
            for (const rootNode of rootNodes) {
                const foundNode = this.findNodeByAddress(rootNode, address, searchFields);
                if (foundNode) {
                    return foundNode;
                }
            }
            // Fallback: a node held only by the other thread (a true orphan — e.g. a per-request
            // callback node a task keeps a reference to) is unreachable from the trees above; resolve it
            // by address so late write-backs still reach it, mirroring Roku's process-wide references.
            const crossThreadNode = sgRoot.getCrossThreadNode(address);
            if (crossThreadNode) {
                return crossThreadNode;
            }
        }
        return undefined;
    }
}
