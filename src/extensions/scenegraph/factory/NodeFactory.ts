import {
    BrsDevice,
    Interpreter,
    TaskData,
    BrsBoolean,
    BrsInvalid,
    BrsString,
    BrsType,
    Callable,
    Double,
    Float,
    Int32,
    Int64,
    isInvalid,
    RoArray,
    RoAssociativeArray,
    RoInvalid,
    RoMessagePort,
    Uninitialized,
    ValueKind,
    RuntimeError,
} from "brs-engine";
import {
    AnimatedImage,
    ArrayGrid,
    Audio,
    BusySpinner,
    Button,
    ButtonGroup,
    ChannelStore,
    CheckList,
    ComponentLibrary,
    ContentNode,
    Dialog,
    Effect,
    Font,
    Group,
    MaskGroup,
    Keyboard,
    KeyboardDialog,
    Label,
    LabelList,
    LayoutGroup,
    InfoPane,
    MarkupGrid,
    MarkupList,
    MiniKeyboard,
    DynamicKeyGrid,
    DynamicKeyboard,
    DynamicMiniKeyboard,
    DynamicPinPad,
    DynamicCustomKeyboard,
    MultiStyleLabel,
    MonospaceLabel,
    PinPad,
    PinDialog,
    Node,
    Overhang,
    OverhangPanelSetScene,
    PanelSet,
    Panel,
    ListPanel,
    GridPanel,
    Poster,
    PosterGrid,
    RadioButtonList,
    Rectangle,
    RowList,
    RSGPalette,
    Scene,
    ScrollableText,
    ScrollingLabel,
    SimpleLabel,
    SGNodeType,
    SoundEffect,
    StandardDialog,
    StandardKeyboardDialog,
    StandardMessageDialog,
    StandardPinPadDialog,
    StandardProgressDialog,
    ParentalControlPinPad,
    ProgressDialog,
    StdDlgActionCardItem,
    StdDlgBulletTextItem,
    StdDlgButton,
    StdDlgButtonArea,
    StdDlgContentArea,
    StdDlgCustomItem,
    StdDlgDeterminateProgressItem,
    StdDlgKeyboardItem,
    StdDlgMultiStyleTextItem,
    StdDlgProgressItem,
    StdDlgSideCardArea,
    StdDlgTextItem,
    StdDlgTitleArea,
    TargetSet,
    TargetGroup,
    TargetList,
    Task,
    TextEditBox,
    TimeGrid,
    VoiceTextEditBox,
    Timer,
    TrickPlayBar,
    ProgressBar,
    Video,
    ZoomRowList,
    Animation,
    ParallelAnimation,
    SequentialAnimation,
    FloatFieldInterpolator,
    FloatArrayFieldInterpolator,
    ColorFieldInterpolator,
    Vector2DFieldInterpolator,
} from "../nodes";
import { Field } from "../nodes/Field";
import { ComponentDefinition, ComponentNode } from "../parser/ComponentDefinition";
import { brsValueOf, replayPortNodeEvents } from "./Serializer";
import { sgRoot } from "../SGRoot";
import { convertHexColor, convertLong, convertNumber } from "../SGUtil";
import { FieldAliasTarget, FieldKind, ObservedField } from "../SGTypes";

/**
 * Checks if a given string value is a valid SGNodeType.
 * @param value String to check against SGNodeType enum values
 * @returns True if the value matches a SGNodeType (case-insensitive), false otherwise
 */
export function isSGNodeType(value: string): value is SGNodeType {
    return builtInTypeOf(value.toLowerCase()) !== undefined;
}

/** Lower-cased name → SGNodeType, built on first use (the enum may not be ready at module load). */
let builtInTypes: Map<string, SGNodeType> | undefined;

function builtInTypeOf(lowerName: string): SGNodeType | undefined {
    builtInTypes ??= new Map(Object.values(SGNodeType).map((type) => [type.toLowerCase(), type]));
    return builtInTypes.get(lowerName);
}

export class SGNodeFactory {
    private static readonly additionalNodes = new Map<string, (name: string) => Node>();

    /**
     * Adds additional node/component types to the factory, so other software can extend brs if necessary.
     * This would allow other software using this to add other node/component types at runtime
     * For example, adding custom implementations of the built-in types, or
     * adding additional types (PinPad, BusySpinner, etc) that aren't here yet
     *
     * @static
     * @param types Array of pairs of [nodeTypeName, construction function], such that when a given nodeType is requested,
     * the construction function is called and returns one of those components
     */
    public static addNodeTypes(types: [string, (name: string) => Node][]) {
        for (const [nodeType, ctor] of types) {
            this.additionalNodes.set(nodeType.toLowerCase(), ctor);
        }
    }

    /**
     * Creates a SceneGraph node of the specified type.
     * Supports built-in node types and custom nodes added via addNodeTypes.
     * @param nodeType Type of node to create (SGNodeType enum or string)
     * @param nodeName Optional name for the node (defaults to nodeType)
     * @returns Created node instance or undefined if type is not recognized
     */
    public static createNode(nodeType: SGNodeType | string, nodeName?: string): Node | undefined {
        const name = nodeName || nodeType;
        const additionalCtor = this.additionalNodes.get(nodeType?.toLowerCase());
        if (additionalCtor) {
            return additionalCtor(name);
        }
        switch (nodeType.toLowerCase()) {
            case SGNodeType.Node.toLowerCase():
                return new Node([], name);
            case SGNodeType.RenderableNode.toLowerCase():
                return new Group([], isRenderableNodeAlias(name.toLowerCase()) ? SGNodeType.Group : name);
            case SGNodeType.Group.toLowerCase():
            case SGNodeType.StdDlgGraphicItem.toLowerCase():
            case SGNodeType.StdDlgAreaBase.toLowerCase():
            case SGNodeType.StdDlgItemBase.toLowerCase():
            case SGNodeType.StdDlgItemGroup.toLowerCase():
                return new Group([], name);
            case SGNodeType.TargetSet.toLowerCase():
                return new TargetSet([], name);
            case SGNodeType.TargetGroup.toLowerCase():
                return new TargetGroup([], name);
            case SGNodeType.TargetList.toLowerCase():
                return new TargetList([], name);
            case SGNodeType.ScrollableText.toLowerCase():
                return new ScrollableText([], name);
            case SGNodeType.MaskGroup.toLowerCase():
                return new MaskGroup([], name);
            case SGNodeType.LayoutGroup.toLowerCase():
                return new LayoutGroup([], name);
            case SGNodeType.Button.toLowerCase():
                return new Button([], name);
            case SGNodeType.ButtonGroup.toLowerCase():
                return new ButtonGroup([], name);
            case SGNodeType.KeyboardDialog.toLowerCase():
                return new KeyboardDialog([], name);
            case SGNodeType.PinDialog.toLowerCase():
                return new PinDialog([], name);
            case SGNodeType.Dialog.toLowerCase():
                return new Dialog([], name);
            case SGNodeType.Rectangle.toLowerCase():
                return new Rectangle([], name);
            case SGNodeType.Effect.toLowerCase():
                return new Effect([], name);
            case SGNodeType.Label.toLowerCase():
                return new Label([], name);
            case SGNodeType.SimpleLabel.toLowerCase():
                return new SimpleLabel([], name);
            case SGNodeType.MultiStyleLabel.toLowerCase():
                return new MultiStyleLabel([], name);
            case SGNodeType.MonospaceLabel.toLowerCase():
                return new MonospaceLabel([], name);
            case SGNodeType.InfoPane.toLowerCase():
                return new InfoPane([], name);
            case SGNodeType.ScrollingLabel.toLowerCase():
                return new ScrollingLabel([], name);
            case SGNodeType.Font.toLowerCase():
                return new Font([], name);
            case SGNodeType.Poster.toLowerCase():
                return new Poster([], name);
            case SGNodeType.AnimatedImage.toLowerCase():
                return new AnimatedImage([], name);
            case SGNodeType.PosterGrid.toLowerCase():
                return new PosterGrid([], name);
            case SGNodeType.ArrayGrid.toLowerCase():
                return new ArrayGrid([], name);
            case SGNodeType.LabelList.toLowerCase():
                return new LabelList([], name);
            case SGNodeType.CheckList.toLowerCase():
                return new CheckList([], name);
            case SGNodeType.RadioButtonList.toLowerCase():
                return new RadioButtonList([], name);
            case SGNodeType.RowList.toLowerCase():
                return new RowList([], name);
            case SGNodeType.ZoomRowList.toLowerCase():
                return new ZoomRowList([], name);
            case SGNodeType.MarkupList.toLowerCase():
                return new MarkupList([], name);
            case SGNodeType.MarkupGrid.toLowerCase():
                return new MarkupGrid([], name);
            case SGNodeType.TimeGrid.toLowerCase():
                return new TimeGrid([], name);
            case SGNodeType.ContentNode.toLowerCase():
                return new ContentNode(name);
            case SGNodeType.ComponentLibrary.toLowerCase():
                return new ComponentLibrary([], name);
            case SGNodeType.Task.toLowerCase():
                return new Task([], name);
            case SGNodeType.Timer.toLowerCase():
                return new Timer([], name);
            case SGNodeType.Scene.toLowerCase():
                return new Scene([], name);
            case SGNodeType.Audio.toLowerCase():
                return new Audio([], name);
            case SGNodeType.SoundEffect.toLowerCase():
                return new SoundEffect([], name);
            case SGNodeType.Video.toLowerCase():
                return new Video([], name);
            case SGNodeType.TrickPlayBar.toLowerCase():
                return new TrickPlayBar([], name);
            case SGNodeType.ProgressBar.toLowerCase():
                return new ProgressBar([], name);
            case SGNodeType.Keyboard.toLowerCase():
                return new Keyboard([], name);
            case SGNodeType.MiniKeyboard.toLowerCase():
                return new MiniKeyboard([], name);
            case SGNodeType.DynamicKeyGrid.toLowerCase():
                return new DynamicKeyGrid([], name);
            case SGNodeType.DynamicKeyboard.toLowerCase():
                return new DynamicKeyboard([], name);
            case SGNodeType.DynamicMiniKeyboard.toLowerCase():
                return new DynamicMiniKeyboard([], name);
            case SGNodeType.DynamicPinPad.toLowerCase():
                return new DynamicPinPad([], name);
            case SGNodeType.DynamicCustomKeyboard.toLowerCase():
                return new DynamicCustomKeyboard([], name);
            case SGNodeType.PinPad.toLowerCase():
                return new PinPad([], name);
            case SGNodeType.ParentalControlPinPad.toLowerCase():
                return new ParentalControlPinPad([], name);
            case SGNodeType.TextEditBox.toLowerCase():
                return new TextEditBox([], name);
            case SGNodeType.VoiceTextEditBox.toLowerCase():
                return new VoiceTextEditBox([], name);
            case SGNodeType.Overhang.toLowerCase():
                return new Overhang([], name);
            case SGNodeType.OverhangPanelSetScene.toLowerCase():
                return new OverhangPanelSetScene([], name);
            case SGNodeType.PanelSet.toLowerCase():
                return new PanelSet([], name);
            case SGNodeType.Panel.toLowerCase():
                return new Panel([], name);
            case SGNodeType.GridPanel.toLowerCase():
                return new GridPanel([], name);
            case SGNodeType.ListPanel.toLowerCase():
                return new ListPanel([], name);
            case SGNodeType.StandardDialog.toLowerCase():
                return new StandardDialog([], name);
            case SGNodeType.StandardKeyboardDialog.toLowerCase():
                return new StandardKeyboardDialog([], name);
            case SGNodeType.StandardMessageDialog.toLowerCase():
                return new StandardMessageDialog([], name);
            case SGNodeType.StandardPinPadDialog.toLowerCase():
                return new StandardPinPadDialog([], name);
            case SGNodeType.StandardProgressDialog.toLowerCase():
                return new StandardProgressDialog([], name);
            case SGNodeType.ProgressDialog.toLowerCase():
                return new ProgressDialog([], name);
            case SGNodeType.StdDlgContentArea.toLowerCase():
                return new StdDlgContentArea([], name);
            case SGNodeType.StdDlgCustomItem.toLowerCase():
                return new StdDlgCustomItem([], name);
            case SGNodeType.StdDlgDeterminateProgressItem.toLowerCase():
                return new StdDlgDeterminateProgressItem([], name);
            case SGNodeType.StdDlgTitleArea.toLowerCase():
                return new StdDlgTitleArea([], name);
            case SGNodeType.StdDlgTextItem.toLowerCase():
                return new StdDlgTextItem([], name);
            case SGNodeType.StdDlgActionCardItem.toLowerCase():
                return new StdDlgActionCardItem([], name);
            case SGNodeType.StdDlgBulletTextItem.toLowerCase():
                return new StdDlgBulletTextItem([], name);
            case SGNodeType.StdDlgButton.toLowerCase():
                return new StdDlgButton([], name);
            case SGNodeType.StdDlgButtonArea.toLowerCase():
                return new StdDlgButtonArea([], name);
            case SGNodeType.StdDlgKeyboardItem.toLowerCase():
                return new StdDlgKeyboardItem([], name);
            case SGNodeType.StdDlgMultiStyleTextItem.toLowerCase():
                return new StdDlgMultiStyleTextItem([], name);
            case SGNodeType.StdDlgProgressItem.toLowerCase():
                return new StdDlgProgressItem([], name);
            case SGNodeType.StdDlgSideCardArea.toLowerCase():
                return new StdDlgSideCardArea([], name);
            case SGNodeType.BusySpinner.toLowerCase():
                return new BusySpinner([], name);
            case SGNodeType.RSGPalette.toLowerCase():
                return new RSGPalette([], name);
            case SGNodeType.ChannelStore.toLowerCase():
                return new ChannelStore([], name);
            case SGNodeType.Animation.toLowerCase():
                return new Animation([], name);
            case SGNodeType.ParallelAnimation.toLowerCase():
                return new ParallelAnimation([], name);
            case SGNodeType.SequentialAnimation.toLowerCase():
                return new SequentialAnimation([], name);
            case SGNodeType.FloatFieldInterpolator.toLowerCase():
                return new FloatFieldInterpolator([], name);
            case SGNodeType.FloatArrayFieldInterpolator.toLowerCase():
                return new FloatArrayFieldInterpolator([], name);
            case SGNodeType.ColorFieldInterpolator.toLowerCase():
                return new ColorFieldInterpolator([], name);
            case SGNodeType.Vector2DFieldInterpolator.toLowerCase():
                return new Vector2DFieldInterpolator([], name);
            default:
                if (isSGNodeType(nodeType)) {
                    // Temporarily until all node types are implemented
                    BrsDevice.stderr.write(
                        `warning,Warning: The roSGNode with type "${nodeType}" is not implemented yet, created as regular "Node".`
                    );
                    return new Node([], name);
                }
                return;
        }
    }

    /**
     * Checks to see if the given node type can be resolved by the Factory
     * That is, if it is a built in type or has been added at run time.
     *
     * @static
     * @param nodeType The name of node to resolve
     * @returns {boolean} true if that type is resolvable/constructable, false otherwise
     */
    public static canResolveNodeType(nodeType: SGNodeType | string): boolean {
        return this.additionalNodes.has(nodeType?.toLowerCase()) || isSGNodeType(nodeType);
    }
}

/**
 * Creates a node by its type name as defined in XML component files and initializes it.
 * Handles both built-in node types and custom component definitions.
 * @param type Type name of the node to create
 * @param interpreter Optional interpreter instance for component initialization
 * @returns Created node instance or BrsInvalid if creation fails
 */
export function createNode(type: string, interpreter?: Interpreter, parent?: Node): Node | BrsInvalid {
    // A channel component definition shadows a built-in node type of the same name.
    let node: Node | BrsInvalid;
    const typeDef = sgRoot.nodeDefMap.get(type.toLowerCase());
    if (typeDef) {
        if (interpreter instanceof Interpreter) {
            node = initializeNode(interpreter, type, typeDef, undefined, parent);
        } else if (sgRoot.inTaskThread() && sgRoot.interpreter) {
            node = initializeNode(sgRoot.interpreter, type, typeDef, undefined, parent);
        } else {
            node = createNodeByTypeDef(typeDef, type);
            if (node instanceof BrsInvalid) {
                node = new Node([], type);
            }
        }
    } else {
        node = SGNodeFactory.createNode(type) ?? BrsInvalid.Instance;
        if (node instanceof BrsInvalid) {
            BrsDevice.stderr.write(
                `warning,Warning: Failed to create roSGNode with type ${type}: ${interpreter?.formatLocation() ?? ""}`
            );
            return BrsInvalid.Instance;
        }
    }
    // If Node is being created in a task thread, ensure its parent is set to the current task.
    if (node instanceof Node && sgRoot.inTaskThread()) {
        const task = sgRoot.getCurrentThreadTask();
        if (task && isInvalid(node.getNodeParent())) {
            node.setNodeParent(task);
        }
    }
    return node;
}

/**
 * Creates a SceneGraph node based on the specified type and subtype.
 * Focused on serialization, custom XML nodes are created flat, without children and not initialized.
 * @param type Type name of the node to create
 * @param subtype Subtype name of the node to create
 * @returns Created node instance or BrsInvalid if creation fails
 */
export function createFlatNode(type: string, subtype: string): Node | BrsInvalid {
    let node: Node | BrsInvalid = BrsInvalid.Instance;
    const typeDef = sgRoot.nodeDefMap.get(subtype.toLowerCase());
    if (typeDef) {
        node = createNodeByTypeDef(typeDef, subtype);
    }
    if (node instanceof BrsInvalid) {
        node = SGNodeFactory.createNode(type, subtype) ?? BrsInvalid.Instance;
    }
    if (node instanceof BrsInvalid) {
        BrsDevice.stderr.write(
            `warning,Warning: Failed to create roSGNode with type ${type}:${subtype}: ${
                sgRoot.interpreter?.formatLocation() ?? ""
            }`
        );
    }
    return node;
}

/**
 * Creates a SceneGraph node based on a component definition (simplified without children).
 * @param typeDef Definition of the component to create a node from
 * @param subtype Subtype name of the node to create
 * @returns Created node instance or BrsInvalid if creation fails
 */
function createNodeByTypeDef(typeDef: ComponentDefinition, subtype: string): Node | BrsInvalid {
    let node: Node | BrsInvalid = BrsInvalid.Instance;
    const typeDefStack = updateTypeDefHierarchy(typeDef);
    const nodeDef = typeDefStack.pop();
    if (nodeDef) {
        node = SGNodeFactory.createNode(nodeDef.extends as SGNodeType, subtype) ?? BrsInvalid.Instance;
        if (node instanceof Node) {
            const fields = nodeDef.fields;
            for (const [fieldName, fieldValue] of Object.entries(fields)) {
                if (!(fieldValue instanceof Object)) {
                    continue;
                }
                node.declareField(fieldName, fieldValue.type, fieldValue.alwaysNotify === "true");
            }
            // Flat/deserialized nodes skip initializeNode(), so establish the `m` context here
            // (top/global) that a custom component's script functions expect. Without it, invoking
            // a public function via callFunc on a cross-thread-restored or cloned node runs with an
            // empty `m`, so `m.top` is invalid and the call crashes.
            const mPointer = new RoAssociativeArray([]);
            mPointer.set(new BrsString("top"), node);
            mPointer.set(new BrsString("global"), sgRoot.mGlobal);
            node.m = mPointer;
        }
    }
    return node;
}

/**
 * Creates a Scene node by its type name as defined in XML component files.
 * Validates that the type is a Scene subtype before creation.
 * @param interpreter Interpreter instance for component initialization
 * @param type Type name of the Scene to create
 * @returns Created Scene instance or BrsInvalid if creation fails or type is not a Scene subtype
 */
export function createScene(interpreter: Interpreter, type: string): Node | BrsInvalid {
    const sceneName = type.toLowerCase();
    if (sceneName === SGNodeType.Scene.toLowerCase()) {
        return new Scene([], SGNodeType.Scene);
    } else if (sceneName === SGNodeType.OverhangPanelSetScene.toLowerCase()) {
        return new OverhangPanelSetScene([], SGNodeType.OverhangPanelSetScene);
    }
    const typeDef = sgRoot.nodeDefMap.get(sceneName);
    if (typeDef) {
        updateTypeDefHierarchy(typeDef);
        if (isSubtypeCheck(sceneName, SGNodeType.Scene)) {
            return new Scene([], type);
        } else if (isSubtypeCheck(sceneName, SGNodeType.OverhangPanelSetScene)) {
            return new OverhangPanelSetScene([], type);
        }
    }
    BrsDevice.stderr.write(
        `warning,Warning: roSGNode: Failed to create a Scene with type ${type}: ${interpreter.formatLocation()}`
    );
    return BrsInvalid.Instance;
}

/**
 * Checks if a custom node type exists in the node definition map.
 * @param node Node type name to check
 * @returns True if the custom node definition exists, false otherwise
 */
export function customNodeExists(node: string) {
    return sgRoot.nodeDefMap.has(node.toLowerCase());
}

/**
 * Initializes a node with its fields, children, and execution environment.
 * Walks the component inheritance hierarchy and calls init() methods in order.
 * Sets up the node's m pointer with top and global references.
 * @param interpreter Interpreter instance for code execution
 * @param type Type name of the node
 * @param typeDef Optional component definition for the node type
 * @param node Optional pre-created node instance to initialize
 * @returns Initialized node instance or BrsInvalid if initialization fails
 */
export function initializeNode(
    interpreter: Interpreter,
    type: string,
    typeDef?: ComponentDefinition,
    node?: Node,
    parent?: Node
) {
    if (typeDef) {
        //use typeDef object to tack on all the bells & whistles of a custom node
        const typeDefStack = updateTypeDefHierarchy(typeDef);
        const componentEnv = typeDef.environment;

        // Start from the "basemost" component of the tree.
        typeDef = typeDefStack.pop();

        // If not already created, create the node.
        node ??= SGNodeFactory.createNode(typeDef!.extends as SGNodeType, type);
        // Default to Node as parent.
        node ??= new Node([], type);
        // Attach the parent before running init() so a custom component's init() can read its
        // parent (e.g. m.top.getParent().itemSize on a list item), matching a real device where
        // the item component is already a child of its list when init() runs.
        if (parent && isInvalid(node.getNodeParent())) {
            node.setNodeParent(parent);
        }
        const mPointer = new RoAssociativeArray([]);
        // Add children, fields and call each init method starting from the
        // "basemost" component of the tree.
        //
        // Mark the whole init scope so engine-initiated focus emissions raised here (a component's
        // init calling setFocus, or a focus-before-attach chain repair) are recorded and deferred:
        // on Roku those focus observers dispatch from the MESSAGE LOOP after init returns, so an
        // observer registered LATER in the same init still catches them. Nesting is handled by
        // initDepth — a child component created inside this init re-enters initializeNode; the
        // pending notifications are delivered from the extension `tick` hook once initDepth is 0
        // (see Field.enterInit/exitInit and Field.deliverPendingInitFocus).
        Field.enterInit();
        try {
            while (typeDef) {
                interpreter.inSubEnv((subInterpreter) => {
                    subInterpreter.environment.hostNode = node;
                    if (node instanceof Scene) {
                        node.setInitState("initializing");
                    }
                    addChildren(subInterpreter, node!, typeDef!);
                    addFields(subInterpreter, node!, typeDef!);
                    return BrsInvalid.Instance;
                }, componentEnv);

                // Pre-render default state of the tree (layout only — nothing to draw yet).
                if (node instanceof Scene) {
                    node.layoutNode(interpreter, [0, 0], 0, 1);
                }

                const init = interpreter.inSubEnv((subInterpreter: Interpreter) => {
                    return subInterpreter.getCallableFunction("init");
                }, typeDef.environment);

                interpreter.inSubEnv((subInterpreter: Interpreter) => {
                    subInterpreter.environment.hostNode = node;

                    mPointer.set(new BrsString("top"), node!);
                    mPointer.set(new BrsString("global"), sgRoot.mGlobal);
                    subInterpreter.environment.setM(mPointer);
                    subInterpreter.environment.setRootM(mPointer);
                    node!.m = mPointer;
                    if (init instanceof Callable) {
                        const originalLocation = interpreter.location;
                        const funcLoc = init.getLocation() ?? originalLocation;
                        interpreter.addToStack({
                            functionName: "init",
                            functionLocation: funcLoc,
                            callLocation: originalLocation,
                            signature: init.signatures[0].signature,
                        });
                        try {
                            node!.location = interpreter.formatLocation(funcLoc);
                            init.call(subInterpreter);
                            interpreter.popFromStack();
                            interpreter.location = originalLocation;
                        } catch (err) {
                            if (err instanceof RuntimeError) {
                                interpreter.checkCrashDebug(err);
                            }
                            if (!interpreter.inExitMode()) {
                                interpreter.popFromStack();
                                interpreter.location = originalLocation;
                            }
                            throw err;
                        }
                    }
                    return BrsInvalid.Instance;
                }, componentEnv);

                typeDef = typeDefStack.pop();
            }
            if (node instanceof Scene) {
                node.setInitState("initialized");
            }
        } finally {
            Field.exitInit();
        }
        return node;
    } else {
        BrsDevice.stderr.write(
            `warning,Warning: Failed to initialize roSGNode with type ${type}: ${interpreter.formatLocation()}`
        );
        return BrsInvalid.Instance;
    }
}

/**
 * Initializes a Task node on its own Worker thread.
 * Creates the task with its component hierarchy and restores serialized state.
 * Sets up the task's execution environment and thread context.
 * @param interpreter Interpreter instance for the task thread
 * @param taskData Serialized task data including fields and context
 * @returns Initialized Task node or BrsInvalid if initialization fails
 */
export function initializeTask(interpreter: Interpreter, taskData: TaskData) {
    sgRoot.setCurrentThread(taskData.id);
    // This thread's `m.global` is always an incomplete mirror of render's authoritative copy —
    // a field another task adds to it later (after this task's own launch) must still rendezvous
    // to the owner instead of answering `invalid` locally, exactly like any other cross-thread
    // node reached through `m.global` (see Node.get / issue #1219).
    sgRoot.mGlobal.setRemoteProxy(true);
    const type = taskData.name;
    let typeDef = sgRoot.nodeDefMap.get(type.toLowerCase());
    if (typeDef) {
        //use typeDef object to tack on all the bells & whistles of a custom node
        const typeDefStack = updateTypeDefHierarchy(typeDef);
        const componentEnv = typeDef.environment;

        // Start from the "basemost" component of the tree.
        typeDef = typeDefStack.pop();
        if (typeDef?.extends !== SGNodeType.Task) {
            BrsDevice.stderr.write(
                `error,ERROR: Task node type mismatch: expected 'Task' but got '${
                    typeDef?.extends ?? "undefined"
                }' in node "${type}"!`
            );
            return BrsInvalid.Instance;
        }
        // Create the Task node.
        const node = new Task([], type);
        const mPointer = new RoAssociativeArray([]);

        // Configure Threads
        sgRoot.setThread(0, taskData.render);
        node.threadId = taskData.id;
        node.inThread = true;
        sgRoot.addTask(node, taskData.id);
        interpreter.environment.hostNode = node;

        // Add children and fields starting from the "basemost" component of the tree.
        while (typeDef) {
            interpreter.inSubEnv((subInterpreter: Interpreter) => {
                subInterpreter.environment.hostNode = node;
                addChildren(subInterpreter, node, typeDef!);
                addFields(subInterpreter, node, typeDef!);
                return BrsInvalid.Instance;
            }, componentEnv);

            mPointer.set(new BrsString("top"), node);
            mPointer.set(new BrsString("global"), sgRoot.mGlobal);
            node.m = mPointer;

            typeDef = typeDefStack.pop();
        }
        loadTaskData(interpreter, node, taskData);
        return node;
    } else {
        BrsDevice.stderr.write(
            `warning,Warning: Failed to initialize Task with type ${type}: ${interpreter.formatLocation()}`
        );
        return BrsInvalid.Instance;
    }
}

/**
 * Maps the address a node was serialized under to this thread's instance of it, so circular
 * references elsewhere in the same payload resolve to the live node.
 * @param nodeMap Address map being built.
 * @param source Serialized node representation, if present.
 * @param node This thread's instance of that node.
 */
function registerSerializedAddress(nodeMap: Map<string, Node>, source: any, node: Node | undefined) {
    const address: unknown = source?.["_address_"];
    if (node && typeof address === "string") {
        nodeMap.set(address, node);
    }
}

/**
 * Restores task fields and context from serialized task data.
 * Sets up the task's m pointer, global state, and scene reference.
 * Restores field observers and message port connections.
 * @param interpreter Interpreter instance for the task thread
 * @param node Task node to restore data into
 * @param taskData Serialized task data with field values and state
 */
function loadTaskData(interpreter: Interpreter, node: Node, taskData: TaskData) {
    let port: RoMessagePort | undefined;
    const ports = new Map<string, RoMessagePort>();
    // Restore `m` in the order the payload was written. `serializeTaskM` emits `top` and `global`
    // first and writes any node it has already emitted as a `_circular_` back-reference, so
    // replaying that order is what makes those back-references resolve: every one of them points
    // at a node an earlier entry has already rebuilt. Restoring the other entries first (as this
    // did) turned every reference into a subtree of `top`/`global` into a forward reference with
    // nothing to resolve against, and it deserialized to invalid.
    const nodeMap = new Map<string, Node>();
    // `top`/`global` themselves are rebuilt by the caller, not by this pass — register the
    // addresses they were serialized under so references to them resolve regardless of key order.
    registerSerializedAddress(nodeMap, taskData.m?.global, sgRoot.mGlobal);
    registerSerializedAddress(nodeMap, taskData.m?.top, node);
    if (taskData.m) {
        for (let [key, value] of Object.entries(taskData.m)) {
            if (key === "global") {
                restoreNodeFields(taskData.m.global, sgRoot.mGlobal, nodeMap);
            } else if (key === "top") {
                restoreNodeFields(taskData.m.top, node, nodeMap);
            } else {
                const brsValue = brsValueOf(value, undefined, nodeMap);
                if (brsValue instanceof RoMessagePort) {
                    ports.set(key.toLowerCase(), brsValue);
                    port ||= brsValue;
                }
                node.m.set(new BrsString(key), brsValue);
            }
        }
        // Observers are attached in a second pass: they need the task's message port, and that
        // only turns up while restoring `m`'s other entries.
        if (taskData.m.global) {
            restoreNodeObservers(interpreter, taskData.m.global, sgRoot.mGlobal, port, ports);
        }
        if (taskData.m.top) {
            restoreNodeObservers(interpreter, taskData.m.top, node, port, ports);
        }
    }
    // Deliver events that were already queued on the task's ports before launch (a device task
    // sees them because its copied `m` references the same native port).
    if (taskData.portEvents) {
        replayPortNodeEvents(taskData.portEvents, node.m, node, sgRoot.mGlobal);
    }
}

/**
 * Updates the component hierarchy map and builds an inheritance stack.
 * Traverses the component's extends chain and populates subtypeHierarchy.
 * @param typeDef Component definition to process
 * @returns Stack of component definitions ordered from most derived to base
 */
export function updateTypeDefHierarchy(typeDef: ComponentDefinition | undefined) {
    let typeDefStack: ComponentDefinition[] = [];
    if (!typeDef) {
        return typeDefStack;
    }
    //use typeDef object to tack on all the bells & whistles of a custom node
    // Adding all component extensions to the stack to call init methods
    // in the correct order.
    typeDefStack.push(typeDef);
    while (typeDef) {
        // Overwrites a built-in's entry of the same name: on a device the firmware's own nodes of a
        // shadowed type follow the channel's `extends` too (shadow-builtin-probe S3).
        subtypeHierarchy.set(typeDef.name!.toLowerCase(), typeDef.extends || SGNodeType.Node);
        typeDef = sgRoot.nodeDefMap.get(typeDef.extends.toLowerCase());
        if (typeDef) typeDefStack.push(typeDef);
    }
    return typeDefStack;
}

/**
 * Restores a node's identity and field values from a serialized object.
 *
 * Split from observer restoration ({@link restoreNodeObservers}) so the fields can be rebuilt in
 * payload order — the port the observers need is only discovered later.
 * @param source Serialized source object containing field values
 * @param node Node to restore fields into
 * @param nodeMap Optional address map used to resolve circular references to already-known nodes
 */
function restoreNodeFields(source: any, node: Node, nodeMap?: Map<string, Node>) {
    node.setOwner(source["_owner_"] ?? sgRoot.threadId);
    node.setAddress(source["_address_"] ?? node.getAddress());
    // Register under the address it was serialized with (which `setAddress` has just applied), so
    // back-references to this node later in the payload resolve to it.
    nodeMap?.set(node.getAddress(), node);
    const fieldTypes = source["_fieldtypes_"] ?? {};
    for (let [key, value] of Object.entries(source)) {
        if (key.startsWith("_") && key.endsWith("_") && key.length > 2) {
            // Ignore serialization metadata fields
            continue;
        }
        const brsValue = brsValueOf(value, undefined, nodeMap);
        if (brsValue instanceof Node) {
            BrsDevice.stdout.write(
                `debug,[thread:${sgRoot.threadId}] Restoring Node ${node.nodeSubtype} field "${key}"`
            );
        }
        node.setValueSilent(key, brsValue, undefined, FieldKind.fromString(fieldTypes[key] ?? ""));
    }
}

/**
 * Reattaches the field observers a serialized node carried, binding them to the task's port.
 * @param interpreter Interpreter instance for observer setup
 * @param source Serialized source object containing the observed-field list
 * @param node Node to attach the observers to
 * @param port Message port for the field observers; no-op when the task has none
 */
function restoreNodeObservers(
    interpreter: Interpreter,
    source: any,
    node: Node,
    port?: RoMessagePort,
    ports?: Map<string, RoMessagePort>
) {
    const observedFields = source["_observed_"];
    if ((!port && !ports?.size) || !Array.isArray(observedFields)) {
        return;
    }
    for (const observed of observedFields as ObservedField[]) {
        if (!observed?.name) {
            continue;
        }
        if (observed.name.startsWith("_") && observed.name.endsWith("_") && observed.name.length > 2) {
            continue;
        }
        if (!(observed.name in source) && !node.hasNodeField(observed.name)) {
            continue;
        }
        const targetPort = (observed.port ? ports?.get(observed.port.toLowerCase()) : undefined) ?? port;
        if (targetPort) {
            const infoFields = observed.info ? brsValueOf(observed.info) : undefined;
            node.addObserver(interpreter, "unscoped", new BrsString(observed.name), targetPort, infoFields);
        }
    }
}

/**
 * Adds fields to a node based on its component definition.
 * Handles field aliases, default values, and onChange callbacks.
 * Validates that aliased fields and duplicate fields are handled correctly.
 * @param interpreter Interpreter instance for callback registration
 * @param node Node to add fields to
 * @param typeDef Component definition containing field specifications
 */
function addFields(interpreter: Interpreter, node: Node, typeDef: ComponentDefinition) {
    const fields = typeDef.fields;
    for (const [fieldName, fieldValue] of Object.entries(fields)) {
        if (!(fieldValue instanceof Object)) {
            continue;
        }
        if (fieldValue.alias?.includes(".")) {
            // An unresolvable alias target only warns (like a device): the remaining targets are
            // still tried, and the fields declared after this one are still added.
            addAliases(fieldName, fieldValue.alias, node, typeDef);
            // Apply the XML default, mirroring the non-alias branch below. Alias targets share the
            // parent field's Field instance, so this single write propagates the default to every
            // target child (e.g. a `height` field defaulting to "42" and aliased to a child Poster's
            // height, which would otherwise stay 0 and fall back to the bitmap's native size).
            // An aliased field typically has no `type` attribute — its type comes from the shared
            // target field — so coerce the value using the resolved field's type, not fieldValue.type.
            const aliasField = node.resolveField(fieldName.toLowerCase());
            if (fieldValue.value && aliasField) {
                node.setValueSilent(fieldName, getBrsValueFromFieldType(aliasField.getType(), fieldValue.value));
            }
        } else {
            // A ContentNode's hidden metadata isn't a field the node has yet: declareField replaces it.
            const field = node.getNodeFields().get(fieldName.toLowerCase());
            if (field && !field.isHidden()) {
                if (field.isSystem()) {
                    // A device ignores a <field> that redeclares a built-in one: its type, value and
                    // onChange (DEVICE-MEASURED, `poster-displaymode-probe`). Later fields are still added.
                    continue;
                }
                let msg = `warning,Error creating XML component ${node.nodeSubtype}\n`;
                msg += `-- Attempt to add duplicate field "${fieldName}" to RokuML component "${node.nodeSubtype}"\n`;
                msg += `---- Extends node type "${typeDef.extends}" already has a field named ${fieldName}\n`;
                msg += `-- Error found ${typeDef.xmlPath}`;
                BrsDevice.stderr.write(msg);
                return;
            }
            node.declareField(fieldName, fieldValue.type, fieldValue.alwaysNotify === "true");
            // set default value if it was specified in xml
            if (fieldValue.value) {
                node.setValueSilent(fieldName, getBrsValueFromFieldType(fieldValue.type, fieldValue.value));
            }
        }
        // Add the onChange callback if it exists.
        if (fieldValue.onChange) {
            const field = node.getNodeFields().get(fieldName.toLowerCase());
            const callableFunction = interpreter.getCallableFunction(fieldValue.onChange);
            if (callableFunction instanceof Callable && field) {
                // observers set via `onChange` can never be removed, despite RBI's documentation claiming
                // that it is equivalent to calling the ifSGNodeField observeField() method".
                field.addObserver("permanent", interpreter, callableFunction, node, new BrsString(fieldName));
            }
        }
    }
}

/**
 * Add aliases for a field to a node based on the component definition.
 *
 * An unresolvable target (missing node or missing field) writes the device-style warning and is
 * skipped — the remaining targets are still tried, so an alias whose FIRST target is bad still
 * binds to any later valid ones (and vice versa). Matching a real device, a failed alias never
 * aborts the component: fields declared after it must still be added, so callers must not treat
 * this as fatal. When no target resolves at all, the field is simply not created.
 * @param fieldName The name of the field to alias.
 * @param fieldAlias The alias string specifying target nodes and fields.
 * @param node The node to which aliases are added.
 * @param typeDef The component definition containing field specifications.
 */
function addAliases(fieldName: string, fieldAlias: string, node: Node, typeDef: ComponentDefinition) {
    // Parse comma-separated alias list (e.g., "child1.field1,child2.field2")
    const aliasParts = fieldAlias.split(",").map((s: string) => s.trim());
    const targets: FieldAliasTarget[] = [];
    let sharedField: Field | undefined;
    let fieldType: FieldKind | undefined;
    for (const aliasPart of aliasParts) {
        const [childName, childField] = aliasPart.split(/\.(.*)/s, 2);
        const childNode = node.findNodeById(node, childName, true);
        if (childNode instanceof Node && childField) {
            const field = childNode.resolveField(childField.toLowerCase());
            if (field) {
                if (!sharedField) {
                    // Get first child field and type
                    sharedField = field;
                    fieldType = field.getType();
                } else if (
                    field.getType() === fieldType ||
                    (FieldKind.holdsString(field.getType()) && FieldKind.holdsString(fieldType))
                ) {
                    // Set siblings with the shared field
                    childNode.getNodeFields().set(childField.toLowerCase(), sharedField);
                } else {
                    // Invalid field type, stop processing aliases
                    break;
                }
                targets.push({ nodeId: childName, fieldName: childField });
            } else {
                let msg = `warning,Error creating XML component ${node.nodeSubtype}\n`;
                msg += `-- Interface field alias failed: Node "${childName}" has no field named "${childField}"\n`;
                msg += `-- Error found ${typeDef.xmlPath}`;
                BrsDevice.stderr.write(msg);
            }
        } else {
            let msg = `warning,Error creating XML component ${node.nodeSubtype}\n`;
            msg += `-- Interface field alias failed: No node named ${childName}\n`;
            msg += `-- Error found ${typeDef.xmlPath}`;
            BrsDevice.stderr.write(msg);
        }
    }
    if (targets.length > 0 && sharedField) {
        node.addNodeFieldAlias(fieldName, targets, sharedField);
    }
}

/**
 * Adds child nodes to a parent node based on its component definition.
 * Creates child nodes, sets their fields, and handles role-based assignment.
 * Recursively adds children's own children from the definition tree.
 * @param interpreter Interpreter instance for child node creation
 * @param node Parent node to add children to
 * @param typeDef Component definition or component node containing children specifications
 * @param owner Custom component whose XML declares these children, recorded on each new node
 */
function addChildren(
    interpreter: Interpreter,
    node: Node,
    typeDef: ComponentDefinition | ComponentNode,
    owner: Node = node
) {
    const children = typeDef.children;
    const appendChild = node.getMethod("appendchild");

    for (let child of children) {
        const newChild = createNode(child.name, interpreter);
        if (newChild instanceof Node) {
            newChild.location = interpreter.formatLocation();
            newChild.componentOwner = owner;
            for (let [key, value] of Object.entries(child.fields)) {
                // resolveField materializes a hidden metadata default (e.g. a ContentNode child
                // declared with title="…" in XML) so its value is applied like any other field.
                const field = newChild.resolveField(key.toLowerCase());
                if (field) {
                    newChild.setValue(key, getBrsValueFromFieldType(field.getType(), value));
                }
            }
            if (child.fields?.role) {
                const targetField = child.fields.role;
                if (node.hasNodeField(targetField.toLowerCase())) {
                    node.setValue(targetField, newChild, false);
                } else {
                    BrsDevice.stderr.write(
                        `warning,WARNING: Role/Field ${targetField} does not exist in ${node.getId()} node: ${interpreter.formatLocation()}`
                    );
                }
            }
            appendChild?.call(interpreter, newChild);
            if (child.children.length > 0) {
                // we need to add the child's own children
                addChildren(interpreter, newChild, child, owner);
            }
        }
    }
}

/* Hierarchy of all node Types. Used to discover if a current node is a subtype of another node */
export const subtypeHierarchy = new Map<string, string>();

/**
 * RenderableNode and Group are the same underlying class under two names (device-confirmed: a
 * bare `CreateObject("roSGNode", "RenderableNode")` node reports `subtype()` as "Group"), not a
 * parent/child pair - so this alias can't be expressed as a normal entry in `subtypeHierarchy`
 * (that would only make the walk work in one direction; see `isSubtypeCheck`'s "renderablenode"
 * handling below, which normalizes both the type being checked and the type checked against).
 * @param value Lowercased node type name to compare against the alias.
 */
function isRenderableNodeAlias(value: string): boolean {
    return value === SGNodeType.RenderableNode.toLowerCase();
}

/**
 *  Checks the node sub type hierarchy to see if the current node is a sub component of the given node type
 *
 * @param {string} currentNodeType
 * @param {string} checkType
 * @returns {boolean}
 */
export function isSubtypeCheck(currentNodeType: string, checkType: string): boolean {
    currentNodeType = currentNodeType.toLowerCase();
    currentNodeType = isRenderableNodeAlias(currentNodeType) ? SGNodeType.Group.toLowerCase() : currentNodeType;
    checkType = checkType.toLowerCase();
    checkType = isRenderableNodeAlias(checkType) ? SGNodeType.Group.toLowerCase() : checkType;
    if (currentNodeType === checkType) {
        return true;
    }
    let nextNodeType = subtypeHierarchy.get(currentNodeType);
    if (nextNodeType == null) {
        return false;
    }
    return isSubtypeCheck(nextNodeType, checkType);
}

/**
 * Gets the base SGNodeType for a given subtype or custom component.
 * Walks the inheritance hierarchy to find the built-in node type.
 * @param subType Node subtype or custom component name
 * @returns Base SGNodeType or Node if not found
 */
export function getNodeType(subType: string): SGNodeType {
    let key = subType.toLowerCase();
    while (true) {
        // A built-in name the channel redefines is not a root: keep walking its `extends`.
        const builtIn = builtInTypeOf(key);
        if (builtIn && !sgRoot.nodeDefMap.has(key)) {
            return builtIn;
        }
        const parent = subtypeHierarchy.get(key);
        if (!parent) {
            return builtIn ?? SGNodeType.Node;
        }
        key = parent.toLowerCase();
    }
}

/**
 * Converts the data type of a field to the appropriate value kind.
 * @param type data type of field
 */
export function getValueKindFromFieldType(type: string) {
    switch (type.toLowerCase()) {
        case "bool":
        case "boolean":
            return ValueKind.Boolean;
        case "color":
        case "int":
        case "integer":
            return ValueKind.Int32;
        case "longinteger":
            return ValueKind.Int64;
        case "float":
            return ValueKind.Float;
        case "time":
        case "double":
            return ValueKind.Double;
        case "uri":
        case "str":
        case "string":
            return ValueKind.String;
        case "function":
            return ValueKind.Callable;
        case "node":
        case "font":
        case "roarray":
        case "array":
        case "roassociativearray":
        case "associativearray":
        case "assocarray":
        case "rect2d":
        case "vector2d":
        case "floatarray":
        case "intarray":
        case "boolarray":
        case "stringarray":
        case "vector2darray":
        case "rect2darray":
        case "colorarray":
        case "timearray":
        case "nodearray":
            return ValueKind.Object;
        default:
            return ValueKind.Invalid;
    }
}

/**
 *  Converts a specified BrightScript type in string into BrsType representation, with actual value
 *  Note: only supports native types so far.  Objects such as array/AA aren't handled at the moment.
 *  @param {string} type data type of field
 *  @param {string} value optional value specified as string
 *  @param {BrsType} defaultValue optional default value to return if no value is provided
 *  @returns {BrsType} BrsType value representation of the type
 */
export function getBrsValueFromFieldType(type: string, value?: string, defaultValue?: BrsType): BrsType {
    let returnValue: BrsType;

    switch (type.toLowerCase()) {
        case "bool":
        case "boolean": {
            const fallback = defaultValue ?? BrsBoolean.False;
            returnValue = value ? BrsBoolean.from(value.toLowerCase() === "true") : fallback;
            break;
        }
        case "int":
        case "integer": {
            const fallback = defaultValue ?? new Int32(0);
            const parsedValue = convertNumber(value ?? "");
            returnValue = Number.isNaN(parsedValue) ? fallback : new Int32(parsedValue);
            break;
        }
        case "longinteger": {
            const fallback = defaultValue ?? new Int64(0);
            const parsedValue = convertLong(value ?? "");
            returnValue = parsedValue ? new Int64(parsedValue) : fallback;
            break;
        }
        case "float": {
            const fallback = defaultValue ?? new Float(0);
            const parsedValue = convertNumber(value ?? "");
            returnValue = Number.isNaN(parsedValue) ? fallback : new Float(parsedValue);
            break;
        }
        case "time":
        case "double": {
            const fallback = defaultValue ?? new Double(0);
            const parsedValue = convertNumber(value ?? "");
            returnValue = Number.isNaN(parsedValue) ? fallback : new Double(parsedValue);
            break;
        }
        case "node":
            returnValue = defaultValue ?? new RoInvalid();
            break;
        case "font":
            returnValue = parseFont(value);
            break;
        case "boolarray": {
            // Roku accepts a scalar shorthand for boolean arrays (e.g. showRowLabel="true" or
            // variableWidthItems="true"), meaning "this value for every row". A bare true/false that is
            // not an array literal becomes a single-element array so per-row resolution repeats it —
            // otherwise parseArray would yield an empty array and the flag would read as unset.
            const trimmed = value?.trim();
            if (trimmed && !trimmed.startsWith("[")) {
                returnValue = new RoArray([BrsBoolean.from(trimmed.toLowerCase() === "true")]);
            } else {
                returnValue = parseArray(value ?? "", defaultValue);
            }
            break;
        }
        case "roarray":
        case "array":
        case "vector2d":
        case "rect2d":
        case "floatarray":
        case "intarray":
        case "timearray":
        case "vector2darray":
        case "rect2darray":
        case "nodearray":
            returnValue = parseArray(value ?? "", defaultValue);
            break;
        case "stringarray":
            if (value && !value.trim().startsWith("[") && !value.trim().endsWith("]")) {
                returnValue = new BrsString(value);
            } else {
                returnValue = parseArray(value ?? "", defaultValue);
            }
            break;
        case "colorarray":
            returnValue = parseColorArray(value ?? "", defaultValue);
            break;
        case "roassociativearray":
        case "associativearray":
        case "assocarray": {
            returnValue = parseAA(value ?? "", defaultValue);
            break;
        }
        case "object":
            returnValue = defaultValue ?? BrsInvalid.Instance;
            break;
        case "uri":
        case "str":
        case "string":
            returnValue = new BrsString(value ?? "");
            break;
        case "color": {
            returnValue = defaultValue ?? new Int32(-1);
            if (value?.length) {
                const colorValue = convertHexColor(value);
                returnValue = colorValue === -1 ? returnValue : new Int32(colorValue);
            }
            break;
        }
        default:
            returnValue = defaultValue ?? Uninitialized.Instance;
            break;
    }

    return returnValue;
}

/**
 * Reads a string as a literal of a field type (`"[1, 2]"`, `"{}"`, `"font:..."`).
 * @param type Field type to read it as.
 * @param text String the app wrote.
 * @returns Undefined when the string is not such a literal.
 */
export function readFieldLiteral(type: FieldKind, text: string): BrsType | undefined {
    // The parser hands back the fallback it was given for a literal it can't read, or invalid for an `assocarray`.
    const unread = new RoArray([]);
    const parsed = getBrsValueFromFieldType(type, text, unread);
    const failed = parsed === unread || (isInvalid(parsed) && type !== FieldKind.Font);
    return failed ? undefined : parsed;
}

/**
 * Parses a string representation of a font into a Font object.
 * Supports system fonts prefixed with "font:".
 * @param value String representation of the font, undefined for a field declared without a value
 * @returns The default Font when there is no value, a Font for a known system font name, or
 *   BrsInvalid for any other string (a device stores invalid for those, see font-invalid-probe)
 */
function parseFont(value?: string): BrsType {
    if (value === undefined) {
        return new Font();
    }
    if (!value.startsWith("font:")) {
        return BrsInvalid.Instance;
    }
    const font = new Font();
    return font.setSystemFont(value.slice(5).toLowerCase()) ? font : BrsInvalid.Instance;
}

const MAX_LITERAL_DEPTH = 64;

/** Bounded recursive-descent parser for BrightScript/JSON XML field literals. */
class FieldLiteralParser {
    private pos = 0;

    constructor(private readonly input: string) {}

    parseAssocArrayRoot(): RoAssociativeArray | undefined {
        this.skipWhitespace();
        if (this.peek() !== "{") {
            return undefined;
        }
        const result = this.parseAssocArray(0);
        if (!result) {
            return undefined;
        }
        this.skipWhitespace();
        return this.pos === this.input.length ? result : undefined;
    }

    parseArrayRoot(): RoArray | undefined {
        this.skipWhitespace();
        if (this.peek() !== "[") {
            return undefined;
        }
        const result = this.parseArray(0);
        if (!result) {
            return undefined;
        }
        this.skipWhitespace();
        return this.pos === this.input.length ? result : undefined;
    }

    private peek(): string | undefined {
        return this.input[this.pos];
    }

    private skipWhitespace(): boolean {
        let sawNewline = false;
        while (this.pos < this.input.length) {
            const ch = this.input[this.pos];
            if (ch === "\n" || ch === "\r") {
                sawNewline = true;
                this.pos++;
            } else if (ch === " " || ch === "\t") {
                this.pos++;
            } else {
                break;
            }
        }
        return sawNewline;
    }

    private isValueDelimiter(ch: string | undefined): boolean {
        return (
            ch === undefined ||
            ch === " " ||
            ch === "\t" ||
            ch === "\r" ||
            ch === "\n" ||
            ch === "," ||
            ch === "]" ||
            ch === "}"
        );
    }

    private parseValue(depth: number): BrsType | undefined {
        if (depth > MAX_LITERAL_DEPTH) {
            return undefined;
        }
        this.skipWhitespace();
        const ch = this.peek();
        if (ch === undefined) {
            return undefined;
        }
        if (ch === "{") {
            return this.parseAssocArray(depth + 1);
        }
        if (ch === "[") {
            return this.parseArray(depth + 1);
        }
        if (ch === '"' || ch === "'") {
            const str = this.parseString();
            return str === undefined ? undefined : new BrsString(str);
        }
        if (ch === "-" || ch === "+" || ch === "&" || (ch >= "0" && ch <= "9")) {
            return this.parseNumber();
        }
        return this.parseKeyword();
    }

    private parseAssocArray(depth: number): RoAssociativeArray | undefined {
        if (depth > MAX_LITERAL_DEPTH || this.peek() !== "{") {
            return undefined;
        }
        this.pos++;
        this.skipWhitespace();
        const aa = new RoAssociativeArray([]);
        if (this.peek() === "}") {
            this.pos++;
            return aa;
        }
        while (this.pos < this.input.length) {
            const key = this.parseKey();
            if (key === undefined) {
                return undefined;
            }
            this.skipWhitespace();
            if (this.peek() !== ":") {
                return undefined;
            }
            this.pos++;
            const val = this.parseValue(depth);
            if (val === undefined) {
                return undefined;
            }
            aa.set(new BrsString(key), val, true);
            const sawNewline = this.skipWhitespace();
            const next = this.peek();
            if (next === ",") {
                this.pos++;
                this.skipWhitespace();
                if (this.peek() === "}") {
                    this.pos++;
                    return aa;
                }
            } else if (next === "}") {
                this.pos++;
                return aa;
            } else if (!sawNewline) {
                return undefined;
            }
        }
        return undefined;
    }

    private parseArray(depth: number): RoArray | undefined {
        if (depth > MAX_LITERAL_DEPTH || this.peek() !== "[") {
            return undefined;
        }
        this.pos++;
        this.skipWhitespace();
        const items: BrsType[] = [];
        if (this.peek() === "]") {
            this.pos++;
            return new RoArray(items);
        }
        while (this.pos < this.input.length) {
            const val = this.parseValue(depth);
            if (val === undefined) {
                return undefined;
            }
            items.push(val);
            const sawNewline = this.skipWhitespace();
            const next = this.peek();
            if (next === ",") {
                this.pos++;
                this.skipWhitespace();
                if (this.peek() === "]") {
                    this.pos++;
                    return new RoArray(items);
                }
            } else if (next === "]") {
                this.pos++;
                return new RoArray(items);
            } else if (!sawNewline) {
                return undefined;
            }
        }
        return undefined;
    }

    private parseKey(): string | undefined {
        const ch = this.peek();
        if (ch === '"' || ch === "'") {
            return this.parseString();
        }
        const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.input.slice(this.pos));
        if (!match) {
            return undefined;
        }
        this.pos += match[0].length;
        return match[0].toLowerCase();
    }

    private parseString(): string | undefined {
        const quote = this.input[this.pos++];
        let out = "";
        while (this.pos < this.input.length) {
            const ch = this.input[this.pos++];
            if (ch === quote) {
                return out;
            }
            if (ch === "\\") {
                if (this.pos >= this.input.length) {
                    return undefined;
                }
                const esc = this.input[this.pos++];
                switch (esc) {
                    case '"':
                    case "'":
                    case "\\":
                    case "/":
                        out += esc;
                        break;
                    case "b":
                        out += "\b";
                        break;
                    case "f":
                        out += "\f";
                        break;
                    case "n":
                        out += "\n";
                        break;
                    case "r":
                        out += "\r";
                        break;
                    case "t":
                        out += "\t";
                        break;
                    case "u": {
                        const hex = this.input.slice(this.pos, this.pos + 4);
                        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
                            return undefined;
                        }
                        out += String.fromCodePoint(Number.parseInt(hex, 16));
                        this.pos += 4;
                        break;
                    }
                    default:
                        return undefined;
                }
            } else {
                out += ch;
            }
        }
        return undefined;
    }

    private parseNumber(): BrsType | undefined {
        const rest = this.input.slice(this.pos);
        const hexMatch = /^([+-]?)(?:0x|&h)([0-9a-fA-F]+)/i.exec(rest);
        if (hexMatch) {
            const endPos = this.pos + hexMatch[0].length;
            if (!this.isValueDelimiter(this.input[endPos])) {
                return undefined;
            }
            this.pos = endPos;
            const sign = hexMatch[1] === "-" ? -1 : 1;
            const parsed = sign * Number.parseInt(hexMatch[2], 16);
            return this.makeInteger(parsed);
        }
        const decMatch = /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest);
        if (!decMatch) {
            return undefined;
        }
        const endPos = this.pos + decMatch[0].length;
        if (!this.isValueDelimiter(this.input[endPos])) {
            return undefined;
        }
        this.pos = endPos;
        const num = Number(decMatch[0]);
        if (!Number.isFinite(num)) {
            return undefined;
        }
        if (decMatch[0].includes(".") || /[eE]/.test(decMatch[0])) {
            return num >= -3.4e38 && num <= 3.4e38 ? new Float(num) : new Double(num);
        }
        return this.makeInteger(num);
    }

    private makeInteger(value: number): Int32 | Int64 {
        const maxInt = 0x80000000;
        return value >= -maxInt && value < maxInt ? new Int32(value) : new Int64(value);
    }

    private parseKeyword(): BrsType | undefined {
        const match = /^[A-Za-z]+/.exec(this.input.slice(this.pos));
        if (!match) {
            return undefined;
        }
        const endPos = this.pos + match[0].length;
        if (!this.isValueDelimiter(this.input[endPos])) {
            return undefined;
        }
        const word = match[0].toLowerCase();
        if (word === "true") {
            this.pos = endPos;
            return BrsBoolean.True;
        }
        if (word === "false") {
            this.pos = endPos;
            return BrsBoolean.False;
        }
        if (word === "invalid" || word === "null") {
            this.pos = endPos;
            return BrsInvalid.Instance;
        }
        return undefined;
    }
}

// Parses a BrightScript/JSON associative array literal into a RoAssociativeArray.
function parseAA(value: string, defaultValue?: BrsType): BrsType {
    const fallback = defaultValue instanceof RoAssociativeArray ? defaultValue : BrsInvalid.Instance;
    const trimmed = value?.trim();
    if (!trimmed?.startsWith("{") || !trimmed.endsWith("}")) {
        return fallback;
    }
    return new FieldLiteralParser(trimmed).parseAssocArrayRoot() ?? fallback;
}

// Parses a BrightScript/JSON array literal into a RoArray.
function parseArray(value: string, defaultValue?: BrsType): RoArray {
    const fallback = defaultValue instanceof RoArray ? defaultValue : new RoArray([]);
    const trimmed = value?.trim();
    if (!trimmed?.startsWith("[") || !trimmed.endsWith("]")) {
        return fallback;
    }
    return new FieldLiteralParser(trimmed).parseArrayRoot() ?? fallback;
}

/**
 * Parses a string representation of a color array into a RoArray of Int32 color values.
 * Converts each hex color string to an integer using convertHexColor.
 * Handles BrightScript hex formats: 0xRRGGBBAA, &hRRGGBBAA, #RRGGBBAA
 * @param value String representation of the color array (e.g., "[ 0xFF10EBFF, 0x10101FFF ]")
 * @param defaultValue Optional default value to return if parsing fails
 * @returns RoArray with Int32 color values or empty array if parsing fails
 */
function parseColorArray(value: string, defaultValue?: BrsType): RoArray {
    const fallback = defaultValue instanceof RoArray ? defaultValue : new RoArray([]);
    const trimmed = value?.trim();
    if (!trimmed?.startsWith("[") || !trimmed.endsWith("]")) {
        return fallback;
    }
    const content = trimmed.slice(1, -1).trim();
    if (!content) {
        return fallback;
    }
    const colorStrings = content.split(",");
    const colors: Int32[] = [];

    for (const colorStr of colorStrings) {
        if (colorStr.trim() !== "") {
            colors.push(new Int32(convertHexColor(colorStr)));
        }
    }
    return new RoArray(colors);
}
