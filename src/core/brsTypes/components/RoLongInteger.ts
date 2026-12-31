import { BrsComponent } from "./BrsComponent";
import { BrsValue, ValueKind, BrsBoolean, BrsInvalid } from "../BrsType";
import { Callable, StdlibArgument } from "../Callable";
import { BrsType, isBrsNumber } from "..";
import { Unboxable } from "../Boxing";
import { Int64 } from "../Int64";
import { IfToStr } from "../interfaces/IfToStr";
import Long from "long";

export class RoLongInteger extends BrsComponent implements BrsValue, Unboxable {
    readonly kind = ValueKind.Object;
    private intrinsic: Int64;

    constructor(initialValue: Int64) {
        super("roLongInteger");

        this.intrinsic = new Int64(isBrsNumber(initialValue) ? initialValue.getValue() : 0);
    }

    /** Built on the first method access: boxing a value (e.g. an "object" argument) allocates one of these. */
    protected buildMethods() {
        this.registerMethods({
            ifLongInt: [this.getLongInt, this.setLongInt],
            ifToStr: [new IfToStr(this).toStr],
        });
    }

    getValue(): Long {
        return this.intrinsic.getValue();
    }

    toBoolean(): boolean {
        return this.intrinsic.toBoolean();
    }

    unbox() {
        return this.intrinsic;
    }

    copy() {
        return new RoLongInteger(this.intrinsic);
    }

    equalTo(other: BrsType): BrsBoolean {
        if (other instanceof RoLongInteger) {
            return BrsBoolean.from(other.intrinsic.getValue().low === this.intrinsic.getValue().low);
        }

        return BrsBoolean.False;
    }

    toString(_parent?: BrsType): string {
        return this.intrinsic.toString();
    }

    // ---------- ifLongInt ----------

    private get getLongInt(): Callable {
        return new Callable("getLongInt", {
            signature: {
                args: [],
                returns: ValueKind.Int64,
            },
            impl: (_interpreter) => {
                return this.intrinsic;
            },
        });
    }

    private get setLongInt(): Callable {
        return new Callable("setLongInt", {
            signature: {
                args: [new StdlibArgument("value", ValueKind.Int64)],
                returns: ValueKind.Void,
            },
            impl: (_interpreter, value: Int64) => {
                this.intrinsic = value;
                return BrsInvalid.Instance;
            },
        });
    }
}
