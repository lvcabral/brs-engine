import { BrsValue, ValueKind, BrsString, BrsBoolean } from "../BrsType";
import { BrsComponent } from "./BrsComponent";
import { BrsType, Float, Int32 } from "..";
import { RoAssociativeArray } from "./RoAssociativeArray";
import { Callable, StdlibArgument } from "../Callable";
import { Interpreter } from "../../interpreter";
import { RemoteControl } from "../../common";
import { BrsDevice } from "../../device/BrsDevice";

export class RoRemoteInfo extends BrsComponent implements BrsValue {
    readonly kind = ValueKind.Object;

    constructor() {
        super("roRemoteInfo");
        this.registerMethods({
            ifRemoteInfo: [this.getModel, this.isAwake, this.hasFeature, this.getMouseMovement],
        });
    }

    toString(parent?: BrsType): string {
        return "<Component: roRemoteInfo>";
    }

    equalTo(other: BrsType) {
        return BrsBoolean.False;
    }

    /** Returns the model number of the specified Roku remote control. */
    private readonly getModel = new Callable("getModel", {
        signature: {
            args: [new StdlibArgument("remoteIndex", ValueKind.Int32)],
            returns: ValueKind.Int32,
        },
        impl: (interpreter: Interpreter, remoteIndex: Int32) => {
            const remote = getRemote(interpreter, remoteIndex.getValue());
            return new Int32(remote.model);
        },
    });

    /** Checks whether the specified Roku remote control is awake. */
    private readonly isAwake = new Callable("isAwake", {
        signature: {
            args: [new StdlibArgument("remoteIndex", ValueKind.Int32)],
            returns: ValueKind.Boolean,
        },
        impl: (interpreter: Interpreter, remoteIndex: Int32) => {
            const remote = getRemote(interpreter, remoteIndex.getValue());
            return BrsBoolean.from(remote.model > 0);
        },
    });

    /** Checks if the current device/firmware supports the passed in feature string. */
    private readonly hasFeature = new Callable("hasFeature", {
        signature: {
            args: [new StdlibArgument("feature", ValueKind.String), new StdlibArgument("remoteIndex", ValueKind.Int32)],
            returns: ValueKind.Boolean,
        },
        impl: (interpreter: Interpreter, feature: BrsString, remoteIndex: Int32) => {
            // MuteSwitch feature always returns true in Roku; `multi_controllers` and `mouse_controls` are
            // brs-engine-only capability flags (no Roku equivalent) - unconditional so apps can
            // detect a simulator new enough to support `roUniversalControlEvent.GetValue()` and
            // `roRemoteInfo.GetMouseMovement()` before calling them, regardless of whether the
            // app's manifest turns the behavior on.
            const features = ["muteswitch", "multi_controllers", "mouse_controls"];
            const remote = getRemote(interpreter, remoteIndex.getValue());
            if (remote.features.length) {
                features.push(...remote.features);
            }
            return BrsBoolean.from(features.includes(feature.value.toLowerCase()));
        },
    });

    /**
     * [brs-engine extension - no equivalent on real Roku hardware] Returns the relative mouse
     * motion since the previous call as `{ x, y, wheel }` (Floats, in screen pixels) and resets
     * it, plus `captured` (Boolean), whether the display has the mouse captured now. Without
     * `mouse_controls=1` in the manifest it is always zeros and `false`, so apps can poll it
     * unconditionally each frame.
     */
    private readonly getMouseMovement = new Callable("getMouseMovement", {
        signature: {
            args: [],
            returns: ValueKind.Object,
        },
        impl: (_: Interpreter) => {
            const { x, y, wheel, captured } = BrsDevice.getMouseMovement();
            return new RoAssociativeArray([
                { name: new BrsString("x"), value: new Float(x) },
                { name: new BrsString("y"), value: new Float(y) },
                { name: new BrsString("wheel"), value: new Float(wheel) },
                { name: new BrsString("captured"), value: BrsBoolean.from(captured) },
            ]);
        },
    });
}

function getRemote(_: Interpreter, index: number): RemoteControl {
    const remotes = BrsDevice.deviceInfo.remoteControls;
    if (Array.isArray(remotes) && remotes.length && index < remotes.length) {
        if (index < 0) {
            index = BrsDevice.lastRemote;
        }
        return remotes[index];
    }
    return { model: 0, features: ["wifi"] };
}
