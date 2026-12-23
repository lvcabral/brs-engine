import {
    BrsType,
    isBrsString,
    isBrsNumber,
    Int32,
    Float,
    isBoxable,
    isUnboxable,
    isBrsBoolean,
    isAnyNumber,
    jsValueOf,
    toArrayIndex,
    toIntegerArg,
    omittedArg,
} from "..";
import { containerMember, CopyVisited, fieldCopyMember, MemberStore } from "../Boxing";
import { BrsValue, ValueKind, BrsString, BrsBoolean, BrsInvalid, Comparable } from "../BrsType";
import { BrsComponent } from "./BrsComponent";
import { Callable, StdlibArgument } from "../Callable";
import { Interpreter } from "../../interpreter";
import { RoAssociativeArray } from "./RoAssociativeArray";
import { RoFunction } from "./RoFunction";
import { isSceneGraphNode } from "../../extensions";
import { BrsArray, IfArray, IfArrayGet, IfArraySet } from "../interfaces/IfArray";
import { IfEnum } from "../interfaces/IfEnum";
import { BrsDevice } from "../../device/BrsDevice";

export class RoArray extends BrsComponent implements BrsValue, BrsArray {
    readonly kind = ValueKind.Object;
    readonly resizable: boolean = true;
    maxSize = 0;
    elements: BrsType[];
    enumIndex: number;

    constructor(elements: BrsType[], store?: MemberStore);
    constructor(capacity: Int32 | Float, resizable: BrsBoolean);
    constructor(...args: any) {
        super("roArray");
        this.elements = [];
        if (Array.isArray(args[0]) && args.length <= 2) {
            const store: MemberStore = args[1] ?? "build";
            for (const element of args[0]) {
                this.elements.push(this.addChildRef(element, store));
            }
        } else if (args.length === 2 && isAnyNumber(args[0]) && (isBrsBoolean(args[1]) || isAnyNumber(args[1]))) {
            this.maxSize = jsValueOf(args[0]) as number;
            this.resizable = args[1].toBoolean();
        } else {
            throw new Error(`BRIGHTSCRIPT: ERROR: Runtime: "roArray": invalid number of parameters:`);
        }
        this.enumIndex = this.elements.length ? 0 : -1;
    }

    /**
     * Built on the first method/interface lookup rather than in the constructor: an `roArray` is one of
     * the most frequently allocated components in the engine (every `[...]` literal, every container
     * copy, every `vector2d`/`rect2d` field write), and the great majority never have a method called
     * on them. Registering eagerly allocated four interface objects and ~13 `Callable`s per instance.
     */
    protected buildMethods() {
        const ifArray = new IfArray(this);
        const ifArrayGet = new IfArrayGet(this);
        const ifArraySet = new IfArraySet(this);
        const ifEnum = new IfEnum(this);
        this.registerMethods({
            ifArray: [
                ifArray.peek,
                ifArray.pop,
                ifArray.push,
                ifArray.shift,
                ifArray.unshift,
                ifArray.delete,
                ifArray.count,
                ifArray.clear,
                ifArray.append,
            ],
            ifArrayGet: [ifArrayGet.getEntry],
            ifArraySet: [ifArraySet.setEntry],
            ifArrayJoin: [this.join],
            ifArraySort: [this.sort, this.sortBy, this.reverse],
            ifArraySlice: [this.slice],
            ifArraySizeInfo: [this.capacity, this.isResizable, this.reserve, this.shrinkToFit],
            ifEnum: [ifEnum.isEmpty, ifEnum.isNext, ifEnum.next, ifEnum.reset],
        });
    }

    toString(parent?: BrsType): string {
        if (parent) {
            return "<Component: roArray>";
        }

        return [
            "<Component: roArray> =",
            "[",
            ...Array.from(this.elements, (el: BrsType) =>
                el === undefined ? "    invalid" : `    ${el.toString(this)}`
            ),
            "]",
        ].join("\n");
    }

    equalTo(other: BrsType) {
        return BrsBoolean.False;
    }

    getValue() {
        return this.elements;
    }

    getElements() {
        return this.elements.slice();
    }

    add(element: BrsType, onTail: boolean = true, store: MemberStore = "build") {
        element = this.addChildRef(element, store);
        if (onTail) {
            this.elements.push(element);
            this.updateNext(true);
        } else {
            // The enumeration stays on the same element, and an ended one stays ended.
            this.elements.unshift(element);
            if (this.enumIndex >= 0) {
                this.enumIndex++;
            }
            this.updateCapacity(1.25);
        }
    }

    /** With `keepPosition` (`Delete`), the enumeration stays on the same element; `Pop` and `Shift` keep the index. */
    remove(index: number, keepPosition: boolean = false) {
        let removed;
        if (index === 0) {
            removed = this.elements.shift();
        } else if (index === this.tail()) {
            removed = this.elements.pop();
        } else {
            removed = this.elements.splice(index, 1)[0];
        }
        if (keepPosition && this.enumIndex > index) {
            this.enumIndex--;
        }
        // An ended enumeration stays ended.
        if (this.enumIndex >= this.elements.length) {
            this.enumIndex = -1;
        }
        this.removeChildRef(removed);
        return removed;
    }

    clear() {
        for (const element of this.elements) {
            this.removeChildRef(element);
        }
        this.elements.length = 0;
        this.enumIndex = -1;
    }

    tail() {
        return this.elements.length - 1;
    }

    /** Boxing kinds for a node-field copy; deliberately differ from `RoAssociativeArray`'s (device-derived, #979). */
    private static readonly noBoxKinds = [ValueKind.Float, ValueKind.Double, ValueKind.Boolean];
    private static readonly toBoxKinds = [ValueKind.Int32, ValueKind.Int64, ValueKind.String];

    /**
     * Copies this array and, recursively, the arrays/associative arrays inside it.
     *
     * A nested SceneGraph node is carried over as-is — never cloned. See
     * `RoAssociativeArray.deepCopy` for the device-confirmed reasoning and the `visited` cycle guard.
     *
     * An element this cannot copy becomes **`invalid` in place**, so `Count()` is unchanged — unlike an
     * associative array, which drops the key outright. Device-confirmed (probe S11.10-S11.13: 3
     * elements in, 3 out, with the uncopyable ones reading back `invalid`).
     * @param boxContent Box the intrinsic values the way Roku does when copying a node field.
     * @param visited Cycle guard; see `RoAssociativeArray.deepCopy`.
     */
    deepCopy(boxContent = false, visited?: CopyVisited): RoArray {
        visited ??= new WeakMap();
        const seen = visited.get(this);
        if (seen instanceof RoArray) {
            return seen;
        }
        const copy = new RoArray([]);
        visited.set(this, copy);
        for (const value of this.elements) {
            if (value instanceof RoArray || value instanceof RoAssociativeArray) {
                copy.add(value.deepCopy(boxContent, visited));
            } else if (isSceneGraphNode(value)) {
                copy.add(value);
            } else if (isBoxable(value) && !(value instanceof Callable)) {
                copy.add(boxContent ? fieldCopyMember(value, RoArray.noBoxKinds, RoArray.toBoxKinds) : value);
            } else if (isUnboxable(value) && !(value instanceof RoFunction)) {
                copy.add(value.copy());
            } else {
                copy.add(BrsInvalid.Instance);
            }
        }
        return copy;
    }

    boxLiterals() {
        for (let i = 0; i < this.elements.length; i++) {
            const element = this.elements[i];
            if (isBoxable(element) && !(element instanceof Callable)) {
                this.elements[i] = element.box();
            }
        }
    }

    get(index: BrsType) {
        if (index.kind === ValueKind.String) {
            return this.getMethod(index.value) ?? BrsInvalid.Instance;
        }
        const idx = toArrayIndex(index);
        return idx === undefined ? BrsInvalid.Instance : this.elements[idx] ?? BrsInvalid.Instance;
    }

    set(index: BrsType, value: BrsType, _isCaseSensitive = false, store: MemberStore = "build") {
        const idx = toArrayIndex(index);
        if (idx !== undefined && idx >= 0) {
            value = this.addChildRef(value, store);
            this.removeChildRef(this.elements[idx]);
            this.elements[idx] = value;
        }
        return BrsInvalid.Instance;
    }

    hasNext() {
        return BrsBoolean.from(this.enumIndex >= 0);
    }

    getNext() {
        const index = this.enumIndex;
        if (index >= 0) {
            this.enumIndex++;
            if (this.enumIndex >= this.elements.length) {
                this.enumIndex = -1;
            }
        }
        return this.elements[index] ?? BrsInvalid.Instance;
    }

    resetNext() {
        this.enumIndex = this.elements.length > 0 ? 0 : -1;
    }

    updateNext(grow?: boolean, factor?: number) {
        const hasItems = this.elements.length > 0;
        if (this.enumIndex === -1 && hasItems) {
            this.enumIndex = 0;
        } else if (this.enumIndex >= this.elements.length || !hasItems) {
            this.enumIndex = -1;
        }
        if (grow) {
            this.updateCapacity(factor ?? 1.25);
        }
    }

    private updateCapacity(growthFactor = 0) {
        if (this.resizable && growthFactor > 0) {
            if (this.elements.length > 0 && this.elements.length > this.maxSize) {
                let count = this.elements.length - 1;
                let newCap = Math.trunc(count * growthFactor);
                if (newCap - this.maxSize < 10) {
                    this.maxSize = Math.trunc(10 * (count / 10 + 1));
                } else {
                    this.maxSize = newCap;
                }
            }
        } else {
            this.maxSize = Math.max(this.elements.length, this.maxSize);
        }
    }

    private aaCompare(fieldName: BrsString, flags: BrsString, a: RoAssociativeArray, b: RoAssociativeArray) {
        let compare = 0;
        const originalArrayCopy = [...this.elements];
        const caseInsensitive = flags.toString().includes("i");
        const aHasField = a.elements.has(fieldName.toString().toLowerCase());
        const bHasField = b.elements.has(fieldName.toString().toLowerCase());
        if (aHasField && bHasField) {
            const valueA = a.get(fieldName);
            const valueB = b.get(fieldName);
            compare = sortCompare(originalArrayCopy, valueA, valueB, caseInsensitive);
        } else if (aHasField) {
            // assocArray with fields come before assocArrays without
            compare = -1;
        } else if (bHasField) {
            // assocArray with fields come before assocArrays without
            compare = 1;
        }
        return compare;
    }

    dispose() {
        for (const element of this.elements) {
            this.removeChildRef(element);
        }
    }

    /** Takes a reference on a component member; returns what to store (see `containerMember`). */
    addChildRef<T extends BrsType | undefined>(value: T, store: MemberStore = "build"): T {
        if (value instanceof BrsComponent) {
            value.addReference();
            return value;
        }
        return value ? containerMember(value, store, true) : value;
    }

    removeChildRef(value: BrsType | undefined) {
        if (value instanceof BrsComponent) {
            value.removeReference();
        }
    }

    // ifArrayJoin
    private get join(): Callable {
        return new Callable("join", {
            signature: {
                args: [new StdlibArgument("separator", ValueKind.String)],
                returns: ValueKind.String,
            },
            impl: (interpreter: Interpreter, separator: BrsString) => {
                if (
                    this.elements.some(function (element) {
                        return !isBrsString(element);
                    })
                ) {
                    if (BrsDevice.isDevMode) {
                        BrsDevice.stderr.write(
                            `warning,roArray.Join: Array contains non-string value(s). ${interpreter.formatLocation()}`
                        );
                    }
                    return new BrsString("");
                }
                return new BrsString(this.elements.join(separator.value));
            },
        });
    }

    // ifArraySort
    private get sort(): Callable {
        return new Callable("sort", {
            signature: {
                args: [new StdlibArgument("flags", ValueKind.String, new BrsString(""))],
                returns: ValueKind.Void,
            },
            impl: (interpreter: Interpreter, flags: BrsString) => {
                if (flags.toString().match(/([^ir])/g) == null) {
                    const caseInsensitive = flags.toString().includes("i");
                    const originalArrayCopy = [...this.elements];
                    this.elements.sort((a, b) => {
                        return sortCompare(originalArrayCopy, a, b, caseInsensitive);
                    });
                    if (flags.toString().includes("r")) {
                        this.elements.reverse();
                    }
                } else if (BrsDevice.isDevMode) {
                    BrsDevice.stderr.write(
                        `warning,roArray.Sort: Flags contains invalid option(s). ${interpreter.formatLocation()}`
                    );
                }
                return BrsInvalid.Instance;
            },
        });
    }

    private get sortBy(): Callable {
        return new Callable("sortBy", {
            signature: {
                args: [
                    new StdlibArgument("fieldName", ValueKind.String),
                    new StdlibArgument("flags", ValueKind.String, new BrsString("")),
                ],
                returns: ValueKind.Void,
            },
            impl: (interpreter: Interpreter, fieldName: BrsString, flags: BrsString) => {
                if (flags.toString().match(/([^ir])/g) == null) {
                    const originalArrayCopy = [...this.elements];
                    this.elements.sort((a, b) => {
                        let compare = 0;
                        if (a instanceof RoAssociativeArray && b instanceof RoAssociativeArray) {
                            compare = this.aaCompare(fieldName, flags, a, b);
                        } else if (a !== undefined && b !== undefined) {
                            compare = sortCompare(originalArrayCopy, a, b, false, false);
                        }
                        return compare;
                    });
                    if (flags.toString().includes("r")) {
                        this.elements.reverse();
                    }
                } else if (BrsDevice.isDevMode) {
                    BrsDevice.stderr.write(
                        `warning,roArray.SortBy: Flags contains invalid option(s). ${interpreter.formatLocation()}`
                    );
                }
                return BrsInvalid.Instance;
            },
        });
    }

    private get reverse(): Callable {
        return new Callable("reverse", {
            signature: {
                args: [],
                returns: ValueKind.Void,
            },
            impl: (_: Interpreter, separator: BrsString) => {
                this.elements.reverse();
                return BrsInvalid.Instance;
            },
        });
    }

    // ifArraySlice

    /** Returns a copy of a portion of an array into a new array selected from start to end (end not included) */
    private get slice(): Callable {
        return new Callable("slice", {
            signature: {
                args: [
                    new StdlibArgument("start", ValueKind.Dynamic, new Int32(0)),
                    new StdlibArgument("end", ValueKind.Dynamic, omittedArg),
                ],
                returns: ValueKind.Object,
            },
            impl: (interpreter: Interpreter, start: BrsType, end: BrsType) => {
                const from = toIntegerArg(interpreter, start);
                const to = end === omittedArg ? undefined : toIntegerArg(interpreter, end);
                return new RoArray(this.elements.slice(from, to));
            },
        });
    }

    // ifArraySizeInfo

    /** Returns the maximum number of entries that can be stored in the array. */
    private get capacity(): Callable {
        return new Callable("capacity", {
            signature: {
                args: [],
                returns: ValueKind.Int32,
            },
            impl: (_: Interpreter) => {
                return new Int32(this.maxSize);
            },
        });
    }

    /** Returns true if the array can be resized. */
    private get isResizable(): Callable {
        return new Callable("isResizable", {
            signature: {
                args: [],
                returns: ValueKind.Boolean,
            },
            impl: (_: Interpreter) => {
                return BrsBoolean.from(this.resizable);
            },
        });
    }

    /** Sends a request to allocate or increase storage capacity of the array to hold at least the specified number of items. */
    private get reserve(): Callable {
        return new Callable("reserve", {
            signature: {
                args: [new StdlibArgument("minSize", ValueKind.Int32)],
                returns: ValueKind.Boolean,
            },
            impl: (_: Interpreter, minSize: Int32) => {
                if (this.resizable && minSize.getValue() > this.maxSize) {
                    this.maxSize = minSize.getValue();
                }
                return BrsBoolean.from(this.resizable || minSize.getValue() <= this.maxSize);
            },
        });
    }

    /** Request to free or decrease storage to the minimum needed to store the current number of items. */
    private get shrinkToFit(): Callable {
        return new Callable("shrinkToFit", {
            signature: {
                args: [],
                returns: ValueKind.Boolean,
            },
            impl: (_: Interpreter) => {
                if (this.resizable) {
                    this.maxSize = this.elements.length;
                }
                // Currently Roku always returns true
                return BrsBoolean.from(true);
            },
        });
    }
}

/**
 * Gives the order for sorting different types in a mixed array
 *
 * Mixed Arrays seem to get sorted in this order (tested with Roku OS 9.4):
 *
 * numbers in numeric order
 * strings in alphabetical order,
 * assocArrays in original order
 * everything else in original order
 */
function getTypeSortIndex(a: BrsType): number {
    if (isBrsNumber(a)) {
        return 0;
    } else if (isBrsString(a)) {
        return 1;
    } else if (a instanceof RoAssociativeArray) {
        return 2;
    }
    return 3;
}

/**
 * Sorts two BrsTypes in the order that Roku would sort them
 * @param originalArray A copy of the original array. Used to get the order of items
 * @param a
 * @param b
 * @param caseInsensitive Should strings be compared case insensitively? defaults to false
 * @param sortInsideTypes Should two numbers or two strings be sorted? defaults to true
 * @return compare value for array.sort()
 */
function sortCompare(
    originalArray: BrsType[],
    a: BrsType,
    b: BrsType,
    caseInsensitive: boolean = false,
    sortInsideTypes: boolean = true
): number {
    let compare = 0;
    if (a !== undefined && b !== undefined) {
        const aSortOrder = getTypeSortIndex(a);
        const bSortOrder = getTypeSortIndex(b);
        if (aSortOrder < bSortOrder) {
            compare = -1;
        } else if (bSortOrder < aSortOrder) {
            compare = 1;
        } else if (sortInsideTypes && isBrsNumber(a)) {
            // two numbers are in numeric order
            compare = (a as Comparable).greaterThan(b).toBoolean() ? 1 : -1;
        } else if (sortInsideTypes && isBrsString(a)) {
            // two strings are in alphabetical order
            let aStr = a.toString();
            let bStr = b.toString();
            if (caseInsensitive) {
                aStr = aStr.toLowerCase();
                bStr = bStr.toLowerCase();
            }
            // roku does not use locale for sorting strings
            compare = aStr > bStr ? 1 : -1;
        } else {
            // everything else is in the same order as the original
            const aOriginalIndex = originalArray.indexOf(a);
            const bOriginalIndex = originalArray.indexOf(b);
            if (aOriginalIndex > -1 && bOriginalIndex > -1) {
                compare = aOriginalIndex - bOriginalIndex;
            }
        }
    }
    return compare;
}
