import {
    BrsComponent,
    ValueKind,
    BrsString,
    BrsValue,
    BrsBoolean,
    Uninitialized,
    BrsInvalid,
    Callable,
    StdlibArgument,
    Interpreter,
    BrsDevice,
    BrsType,
    RoMessagePort,
    RoFontRegistry,
    RoTextureManager,
    getFontRegistry,
    getTextureManager,
    BrsEvent,
    IfGetMessagePort,
    IfSetMessagePort,
    BrsCanvas,
    BrsCanvasContext2D,
    BrsDraw2D,
    DisplayScreen,
    createNewCanvas,
    drawObjectToComponent,
    IfDraw2D,
    releaseCanvas,
    rgbaIntToHex,
} from "brs-engine";
import { sgRoot } from "../SGRoot";
import { Scene, Node, Dialog, StandardDialog } from "../nodes";
import { createScene, initializeNode } from "../factory/NodeFactory";
import { RoSGScreenEvent } from "../events/RoSGScreenEvent";

// Roku Remote Mapping
const rokuKeys: Map<number, string> = new Map([
    [0, "back"],
    [2, "up"],
    [3, "down"],
    [4, "left"],
    [5, "right"],
    [6, "OK"],
    [7, "replay"],
    [8, "rewind"],
    [9, "fastforward"],
    [10, "options"],
    [13, "play"],
]);

/**
 * Message callback of every main-thread port, including the ones given to `setMessagePort`: whatever
 * port Main reads, the pass runs on the current screen, so a screen created after another one closed
 * renders no matter which port Main waits on.
 */
export function pollCurrentScreen(interpreter: Interpreter) {
    return sgRoot.screen?.getNewEvents(interpreter) ?? NO_EVENTS;
}

/** Returned, never modified, by every pass that has nothing to report. */
const NO_EVENTS: BrsEvent[] = [];

export class RoSGScreen extends BrsComponent implements BrsValue, BrsDraw2D, DisplayScreen {
    readonly kind = ValueKind.Object;
    readonly x: number = 0;
    readonly y: number = 0;
    private readonly draw2D: IfDraw2D;
    private readonly maxMs: number;
    private readonly canvas: BrsCanvas;
    private readonly context: BrsCanvasContext2D;
    private readonly textureManager: RoTextureManager;
    private readonly fontRegistry: RoFontRegistry;
    private readonly port?: RoMessagePort;
    private sceneType?: BrsString;
    private alphaEnable: boolean;
    private lastMessage: number;
    private rendering: boolean;
    private closed: boolean = false;
    /** Set while a screen above holds the display, so the Scene repaints once it is back on top. */
    private suspended: boolean = false;
    width: number;
    height: number;
    scaleMode: number;
    isDirty: boolean;

    constructor() {
        super("roSGScreen");
        this.draw2D = new IfDraw2D(this);
        this.textureManager = getTextureManager();
        this.fontRegistry = getFontRegistry();
        this.alphaEnable = true;
        this.scaleMode = 1;
        this.isDirty = false;
        this.rendering = false;
        this.lastMessage = performance.now();
        const maxFps = BrsDevice.deviceInfo.maxFps;
        this.maxMs = Math.trunc((1 / maxFps) * 1000);
        this.width = 1280;
        this.height = 720;
        this.canvas = createNewCanvas(this.width, this.height);
        this.context = this.canvas.getContext("2d") as BrsCanvasContext2D;

        // Every main-thread port already runs pollCurrentScreen, whatever port the screen is given.
        const setPortIface = new IfSetMessagePort(this);
        const getPortIface = new IfGetMessagePort(this);
        this.registerMethods({
            ifSGScreen: [
                this.getGlobalNode,
                this.show,
                this.close,
                this.createScene,
                this.getScene,
                setPortIface.setMessagePort,
                getPortIface.getMessagePort,
            ],
        });
        sgRoot.setScreen(this);
        BrsDevice.pushDisplay(this);
    }

    /** Owns the display until closed, unless a screen created later sits on top of it. */
    ownsDisplay() {
        return !this.closed;
    }

    clearCanvas(rgba: number): void {
        if (Number.isNaN(rgba)) {
            rgba = 0xff;
        }
        const ctx = this.context;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if ((rgba & 255) > 0) {
            ctx.fillStyle = rgbaIntToHex(rgba);
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        }
        this.isDirty = true;
    }
    getContext(): BrsCanvasContext2D {
        return this.context;
    }
    getCanvas(): BrsCanvas {
        return this.canvas;
    }
    getRgbaCanvas(rgba: number): BrsCanvas {
        return this.canvas;
    }
    setCanvasAlpha(alphaEnable: boolean): void {
        this.alphaEnable = alphaEnable;
        this.isDirty = true;
    }
    getCanvasAlpha(): boolean {
        return this.alphaEnable;
    }
    isDrawable(): boolean {
        return true;
    }
    drawImage(
        object: BrsComponent,
        x: number,
        y: number,
        scaleX: number = 1,
        scaleY: number = 1,
        rgba?: number,
        alpha?: number
    ): boolean {
        this.isDirty = true;
        return drawObjectToComponent(this, object, x, y, scaleX, scaleY, rgba, alpha);
    }
    makeDirty(): void {
        this.isDirty = true;
    }
    finishDraw(): void {
        if (this.isDirty) {
            postMessage(this.context.getImageData(0, 0, this.width, this.height));
            this.isDirty = false;
        }
    }

    equalTo(other: BrsType) {
        return BrsBoolean.False;
    }

    toString() {
        return "<Component: roSGScreen>";
    }

    dispose() {
        releaseCanvas(this.canvas);
    }

    getDebugData() {
        return {
            textures: this.textureManager.count(),
            fonts: this.fontRegistry.count(),
        };
    }

    /**
     * Handles control keys and renders the Scene, only while this screen owns the display: the Scene
     * is suspended under a screen created later (e.g. an `roScreen`), as on a device.
     */
    getNewEvents(interpreter: Interpreter) {
        if (this.rendering || !interpreter) {
            return NO_EVENTS;
        }
        if (BrsDevice.displayOwner() !== this) {
            this.suspended = true;
            // Nothing paints while suspended, so settle removed subtrees here rather than hold them.
            sgRoot.flushDetachedTracking();
            return NO_EVENTS;
        }
        if (this.suspended) {
            this.suspended = false;
            this.isDirty = true;
        }
        this.rendering = true;
        try {
            const events: BrsEvent[] = [];
            // Handle control keys
            const event = this.handleNextKey(interpreter);
            if (event instanceof RoSGScreenEvent) {
                // Route screen events to the screen's own port (matches Roku behavior)
                this.port?.pushMessage(event);
            } else if (event instanceof BrsEvent) {
                events.push(event);
            }
            // Handle Scene Events
            if (sgRoot.scene instanceof Scene) {
                // Every scene update, animations last (see processScenePass).
                const passUpdated = sgRoot.processScenePass();
                this.isDirty ||= passUpdated;
                // Render Scene and Dialog
                const showDialog = sgRoot.scene?.dialog instanceof Node;
                if (sgRoot.isDirty || this.isDirty || showDialog) {
                    sgRoot.clearDirty();
                    sgRoot.rendering = true;
                    try {
                        sgRoot.scene.paintNode(interpreter, [0, 0], 0, 1, this.draw2D);
                        if (showDialog) {
                            const dialog = sgRoot.scene.dialog!;
                            dialog.setValueSilent("visible", BrsBoolean.True);
                            const screenRect = { x: 0, y: 0, width: this.width, height: this.height };
                            this.draw2D.doDrawRotatedRect(screenRect, 255, 0, [0, 0], 0.5);
                            dialog.paintNode(interpreter, [0, 0], 0, 1, this.draw2D);
                        }
                    } finally {
                        sgRoot.rendering = false;
                        // Frame-level backstop for the clip stack. Individual clips are bracketed with
                        // try/finally, but an error escaping arbitrary BrightScript (an item
                        // component's init(), a field observer) can unwind past a bracket that has not
                        // been entered yet. A leaked clip is permanent canvas state, so without this
                        // one bad frame would silently clip every frame after it.
                        this.draw2D.resetClips();
                    }
                    // After the paint: the device reports this frame's newly rendered nodes before
                    // the removed ones drop to "none" (probe case H).
                    sgRoot.flushDetachedTracking();
                }
                // Limited FPS enforcement - caps redraw cadence only. Keep polling timers during
                // the wait so near-zero-duration Timer nodes (e.g. the promise library's
                // "essentially next tick" scheduling) fire as soon as they're due instead of being
                // held hostage to a full frame period. Per the Roku docs, `duration` supports
                // millisecond granularity and `fire` observers run on the render thread (not tied
                // to draw cadence), and multi-hop Timer chains measurably don't accumulate this
                // per-hop frame-period latency on a real device.
                let timeStamp = Date.now();
                while (timeStamp - this.lastMessage < this.maxMs) {
                    if (sgRoot.processTimers()) {
                        this.isDirty = true;
                    }
                    // Keep feeding Task fan-out slots as the tasks drain them. Runs no BrightScript.
                    sgRoot.flushFanouts();
                    timeStamp = Date.now();
                }
                this.finishDraw();
                this.lastMessage = timeStamp;
            }
            return events;
        } finally {
            this.rendering = false;
        }
    }

    /** Handle control keys */
    private handleNextKey(interpreter: Interpreter) {
        const nextKey = BrsDevice.updateKeysBuffer();
        if (!nextKey || !(sgRoot?.scene instanceof Scene)) {
            return BrsInvalid.Instance;
        }
        this.isDirty = true;
        const keyCode = nextKey.key - nextKey.mod;
        if (keyCode > 0x10ffff) {
            // Not a remote key or a character (e.g. a brs-engine mouse button): no onKeyEvent
            return BrsInvalid.Instance;
        }
        let key: BrsString;
        if (keyCode < 32) {
            key = new BrsString(rokuKeys.get(keyCode) ?? "");
        } else {
            key = new BrsString(`Lit_${String.fromCodePoint(keyCode)}`);
        }
        const press = BrsBoolean.from(nextKey.mod === 0);
        let handled = false;
        const dialog = sgRoot.scene.dialog;
        if ((dialog instanceof Dialog || dialog instanceof StandardDialog) && dialog.isVisible()) {
            handled = dialog.handleKey(key.value, press.toBoolean());
            if (!handled && dialog instanceof StandardDialog) {
                // The StandardDialog framework navigation didn't consume the key. Route it through
                // the normal focus chain so a custom dialog component's focused content (e.g. a
                // plain ButtonGroup) and its onKeyEvent get a chance to handle it, as on Roku.
                handled = sgRoot.scene.handleOnKeyEvent(interpreter, key, press);
            }
        } else {
            handled = sgRoot.scene.handleOnKeyEvent(interpreter, key, press);
        }
        if (press.toBoolean()) {
            this.playNavigationSound(key.value, handled);
            if (key.value === "back" && !handled) {
                return new RoSGScreenEvent(BrsBoolean.True);
            }
        }
        return BrsInvalid.Instance;
    }

    /** Play the navigation sound effect based on key type and handled flag */
    private playNavigationSound(key: string, handled: boolean) {
        let sound = "deadend";
        if (key === "back") {
            sound = "navsingle";
        } else if (["OK", "options"].includes(key) && handled) {
            sound = "select";
        } else if (["rewind", "fastforward"].includes(key) && handled) {
            sound = "navmulti";
        } else if (handled) {
            sound = "navsingle";
        }
        BrsDevice.playSound(sound);
    }

    /** Returns a global reference object for the SceneGraph application. */
    private readonly getGlobalNode = new Callable("getGlobalNode", {
        signature: {
            args: [],
            returns: ValueKind.Dynamic,
        },
        impl: (_: Interpreter) => {
            return sgRoot.mGlobal;
        },
    });

    /** Renders the SceneGraph scene defined by the roSGScreen object on the display screen. */
    private readonly show = new Callable("show", {
        signature: {
            args: [],
            returns: ValueKind.Boolean,
        },
        impl: (interpreter: Interpreter) => {
            if (this.sceneType && sgRoot.scene) {
                const typeDef = sgRoot.nodeDefMap.get(this.sceneType.value.toLowerCase());
                initializeNode(interpreter, this.sceneType.value, typeDef, sgRoot.scene);
            }
            this.isDirty = true;
            return BrsBoolean.True;
        },
    });

    /** Removes the SceneGraph scene from the display screen. */
    private readonly close = new Callable("close", {
        signature: {
            args: [],
            returns: ValueKind.Void,
        },
        impl: (_: Interpreter) => {
            if (this.closed) {
                return Uninitialized.Instance;
            }
            const owned = BrsDevice.displayOwner() === this;
            this.closed = true;
            if (owned) {
                // Keys pressed for this screen must not reach the next one; a screen on top keeps its own.
                BrsDevice.resetKeysBuffer();
                // The screen below takes the display back with the frame it last showed.
                BrsDevice.displayOwner()?.restoreDisplay?.();
            }
            sgRoot.closeScreen(this);
            BrsDevice.releaseDisplay();
            this.port?.pushMessage(new RoSGScreenEvent(BrsBoolean.True));
            return Uninitialized.Instance;
        },
    });

    /** Creates the SceneGraph scene object based on the specified sceneType object. */
    private readonly createScene = new Callable("createScene", {
        signature: {
            args: [new StdlibArgument("sceneType", ValueKind.String)],
            returns: ValueKind.Object,
        },
        impl: (interpreter: Interpreter, sceneType: BrsString) => {
            if (sgRoot.resolution === "FHD") {
                this.width = 1920;
                this.height = 1080;
                this.canvas.width = this.width;
                this.canvas.height = this.height;
            } else if (sgRoot.resolution === "SD") {
                this.width = 720;
                this.height = 480;
                this.canvas.width = this.width;
                this.canvas.height = this.height;
            }
            const scene = createScene(interpreter, sceneType.value);
            if (scene instanceof Scene) {
                this.sceneType = sceneType;
                sgRoot.setScene(scene);
            } else if (scene instanceof BrsInvalid) {
                BrsDevice.stderr.write(
                    `warning,BRIGHTSCRIPT: ERROR: roSGScreen.CreateScene: No such node ${
                        sceneType.value
                    }: ${interpreter.formatLocation()}`
                );
            } else {
                BrsDevice.stderr.write(
                    `warning,BRIGHTSCRIPT: ERROR: roSGScreen.CreateScene: Type mismatch converting from '${
                        sceneType.value
                    }' to 'Scene': ${interpreter.formatLocation()}`
                );
                return BrsInvalid.Instance;
            }
            return scene;
        },
    });

    /** Returns the roSGScene object associated with the screen. */
    private readonly getScene = new Callable("getScene", {
        signature: {
            args: [],
            returns: ValueKind.Object,
        },
        impl: (_: Interpreter) => {
            return sgRoot.scene ?? BrsInvalid.Instance;
        },
    });
}
