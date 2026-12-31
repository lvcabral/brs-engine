import { containerMember, CopyVisited, fieldCopyMember, MemberStore } from "../Boxing";
import { BrsValue, ValueKind, BrsString, BrsBoolean, BrsInvalid } from "../BrsType";
import { BrsComponent, BrsIterable } from "./BrsComponent";
import { BrsType, isBoxable, isUnboxable, RoFunction } from "..";
import { isSceneGraphNode } from "../../extensions";
import { Callable, StdlibArgument } from "../Callable";
import { Interpreter } from "../../interpreter";
import { Int32 } from "../Int32";
import { RoArray } from "./RoArray";
import { IfEnum } from "../interfaces/IfEnum";
import { BrsDevice } from "../../device/BrsDevice";

/** A member of an `AssociativeArray` in BrightScript. */
export interface AAMember {
    /** The member's name. */
    name: BrsString;
    /** The value associated with `name`. */
    value: BrsType;
}

export class RoAssociativeArray extends BrsComponent implements BrsValue, BrsIterable {
    readonly kind = ValueKind.Object;
    elements = new Map<string, BrsType>();
    enumIndex: number;
    /** Maps lowercased element name to original name used in this.elements.
     * Main benefit of it is fast, case-insensitive access.
     */
    keyMap = new Map<string, Set<string>>();
    private modeCaseSensitive: boolean;

    constructor(elements: AAMember[], cs: boolean = false, store: MemberStore = "build") {
        super("roAssociativeArray");
        this.modeCaseSensitive = cs;
        for (const member of elements) {
            this.set(member.name, member.value, true, store);
        }
        this.enumIndex = elements.length ? 0 : -1;
    }

    /**
     * Built on the first method/interface lookup rather than in the constructor — see
     * `RoArray.buildMethods`. An `roAssociativeArray` is allocated for every `{...}` literal and every
     * container copy, and most instances never have a method called on them.
     */
    protected buildMethods() {
        const ifEnum = new IfEnum(this);
        this.registerMethods({
            ifAssociativeArray: [
                this.clear,
                this.delete,
                this.addReplace,
                this.count,
                this.doesExist,
                this.append,
                this.keys,
                this.values,
                this.items,
                this.lookup,
                this.lookupCI,
                this.setModeCaseSensitive,
            ],
            ifEnum: [ifEnum.isEmpty, ifEnum.isNext, ifEnum.next, ifEnum.reset],
        });
    }

    toString(parent?: BrsType): string {
        if (parent) {
            return "<Component: roAssociativeArray>";
        }

        return [
            "<Component: roAssociativeArray> =",
            "{",
            ...Array.from(this.elements.keys())
                .sort()
                .map((key) => `    ${key}: ${this.elements.get(key)!.toString(this)}`),
            "}",
        ].join("\n");
    }

    equalTo(other: BrsType) {
        return BrsBoolean.False;
    }

    getValue() {
        return this.elements;
    }

    getElements() {
        return Array.from(this.elements.keys())
            .sort()
            .map((key) => new BrsString(key));
    }

    getValues() {
        return Array.from(this.elements.keys())
            .sort()
            .map((key) => this.elements.get(key)!);
    }

    /** Whether keys are matched case-sensitively, so a copy can preserve the mode. */
    isCaseSensitive(): boolean {
        return this.modeCaseSensitive;
    }

    clearElements() {
        let refs = 0;
        for (const element of this.elements.values()) {
            if (this.removeChildRef(element)) {
                refs++;
            }
        }
        this.elements.clear();
        this.keyMap.clear();
        this.enumIndex = -1;
        return refs;
    }

    /** Boxing kinds for a node-field copy; deliberately differ from `RoArray`'s (device-derived, #979). */
    private static readonly noBoxKinds = [ValueKind.Float, ValueKind.Boolean];
    private static readonly toBoxKinds = [ValueKind.Int32, ValueKind.Int64, ValueKind.Double];

    /**
     * Copies this associative array and, recursively, the arrays/associative arrays inside it.
     *
     * A nested SceneGraph node is carried over as-is — **never** cloned: a clone comes from
     * `createFlatNode`, which never runs `init()`, so the component's cached `m` is lost.
     * Device-confirmed (`test/simulator/probes/node-container-copy-probe`).
     * A member this cannot copy — a function reference, `roDateTime`, `roByteArray`, `roMessagePort`,
     * … — has its **key dropped**, so the copy has fewer members than the source. Device-confirmed for
     * both a node-field assignment/read and `roUtils.DeepCopy` (probe S11: 8 members in, 3 out; the two
     * paths agree). Note `RoArray` differs — it keeps the slot and stores `invalid`.
     * @param boxContent Box the intrinsic values the way Roku does when copying a node field.
     * @param visited Cycle guard — a back-pointer (`parent.child.parent`) is ordinary in app data and
     *   would otherwise overflow the JS stack. A device preserves the cycle (probe S12).
     */
    deepCopy(boxContent = false, visited?: CopyVisited): RoAssociativeArray {
        visited ??= new WeakMap();
        const seen = visited.get(this);
        if (seen instanceof RoAssociativeArray) {
            return seen;
        }
        // Register the (still empty) copy before recursing so a cycle resolves to it.
        const copy = new RoAssociativeArray([], this.modeCaseSensitive);
        visited.set(this, copy);
        for (const [key, value] of this.elements) {
            const name = new BrsString(key);
            if (value instanceof RoArray || value instanceof RoAssociativeArray) {
                copy.set(name, value.deepCopy(boxContent, visited), true);
            } else if (isSceneGraphNode(value)) {
                copy.set(name, value, true);
            } else if (isBoxable(value) && !(value instanceof Callable)) {
                const member = boxContent
                    ? fieldCopyMember(value, RoAssociativeArray.noBoxKinds, RoAssociativeArray.toBoxKinds)
                    : value;
                copy.set(name, member, true);
            } else if (isUnboxable(value) && !(value instanceof RoFunction)) {
                copy.set(name, value.copy(), true);
            }
            // Anything else is dropped — its key simply does not appear in the copy.
        }
        return copy;
    }

    boxLiterals() {
        for (const [key, value] of this.elements) {
            if (isBoxable(value) && !(value instanceof Callable)) {
                this.elements.set(key, value.box());
            }
        }
    }

    get(index: BrsType, isCaseSensitive = false) {
        if (isUnboxable(index)) {
            index = index.unbox();
        }
        if (index.kind !== ValueKind.String) {
            throw new Error("Associative array indexes must be strings");
        }

        // A member read only sees stored elements — on Roku `aa.items` is invalid when no such
        // key exists, even though Items() is an interface method (apps rely on that to probe
        // parsed JSON: `if invalid <> data.items`). Interface methods are resolvable only at a
        // call site: the interpreter's DottedGet/IndexedGet visitors fall back to getMethod()
        // when this get() yields invalid for a call's callee.
        return this.findElement(index.value, isCaseSensitive) ?? BrsInvalid.Instance;
    }

    /**
     * Same as a case-insensitive `get`, for a member name the caller already has lowercased (a dotted
     * read caches it on the name token), so a read doesn't build a key or lowercase it again.
     * @param lowerName the member name, lowercased
     * @returns the member's value, or invalid
     */
    getMember(lowerName: string) {
        const realKey = this.keyMap.get(lowerName)?.values().next().value;
        return (realKey === undefined ? undefined : this.elements.get(realKey)) ?? BrsInvalid.Instance;
    }

    set(index: BrsType, value: BrsType, isCaseSensitive = false, store: MemberStore = "build") {
        if (isUnboxable(index)) {
            index = index.unbox();
        }
        if (index.kind !== ValueKind.String) {
            throw new Error("Associative array indexes must be strings");
        }
        // override old key with new one
        let oldKey = this.findElementKey(index.value);
        value = this.addChildRef(value, store);
        if (oldKey) this.removeChildRef(this.elements.get(oldKey));
        let indexValue = isCaseSensitive ? index.value : index.value.toLowerCase();
        if (!this.modeCaseSensitive && oldKey) {
            if (oldKey === indexValue) {
                // Replace in place: keep the key's position in the backing Map. Roku does not
                // reorder an AA when an existing key's value is replaced — a delete + re-insert
                // here moved the key to the end, which made a `for each` that assigns to existing
                // keys of the same AA skip entries (and visit others twice).
                this.elements.set(oldKey, value);
                return BrsInvalid.Instance;
            }
            // Different casing: re-case the stored key to the latest write (matching Roku).
            this.elements.delete(oldKey);
            this.keyMap.set(oldKey.toLowerCase(), new Set()); // clear key set cuz in insensitive mode we should have 1 key in set
        }
        this.elements.set(indexValue, value);

        let lkey = index.value.toLowerCase();
        if (!this.keyMap.has(lkey)) {
            this.keyMap.set(lkey, new Set());
        }
        this.keyMap.get(lkey)?.add(indexValue);

        return BrsInvalid.Instance;
    }

    hasNext() {
        return BrsBoolean.from(this.enumIndex >= 0);
    }

    getNext() {
        const keys = Array.from(this.elements.keys());
        const index = this.enumIndex;
        if (index >= 0) {
            this.enumIndex++;
            if (this.enumIndex >= keys.length) {
                this.enumIndex = -1;
            }
        }
        const next = keys[index];
        return next ? new BrsString(next) : BrsInvalid.Instance;
    }

    resetNext() {
        this.enumIndex = this.elements.size > 0 ? 0 : -1;
    }

    private updateNext() {
        const keys = Array.from(this.elements.keys());
        const hasItems = keys.length > 0;
        if (this.enumIndex === -1 && hasItems) {
            this.enumIndex = 0;
        } else if (this.enumIndex >= keys.length || !hasItems) {
            this.enumIndex = -1;
        }
    }

    dispose() {
        for (const element of this.elements.values()) {
            this.removeChildRef(element);
        }
    }

    /** Takes a reference on a component member; returns what to store (see `containerMember`). */
    addChildRef<T extends BrsType | undefined>(value: T, store: MemberStore = "build"): T {
        if (value instanceof BrsComponent) {
            value.addReference();
            return value;
        }
        return value ? containerMember(value, store) : value;
    }

    /** Drops a reference on a component member; returns true when the member is still referenced elsewhere. */
    removeChildRef(value: BrsType | undefined) {
        if (value instanceof BrsComponent) {
            return value.removeReference() > 0;
        }
        return false;
    }

    /** if AA is in insensitive mode, it means that we should do insensitive search of real key */
    private findElementKey(elementKey: string, isCaseSensitiveFind = false) {
        if (this.modeCaseSensitive && isCaseSensitiveFind) {
            return elementKey;
        } else {
            return this.keyMap.get(elementKey.toLowerCase())?.values().next().value;
        }
    }

    private findElement(elementKey: string, isCaseSensitiveFind = false) {
        let realKey = this.findElementKey(elementKey, isCaseSensitiveFind);
        return realKey === undefined ? undefined : this.elements.get(realKey);
    }

    /** Removes all elements from the associative array */
    private get clear(): Callable {
        return new Callable("clear", {
            signature: {
                args: [],
                returns: ValueKind.Void,
            },
            impl: (_: Interpreter) => {
                this.clearElements();
                return BrsInvalid.Instance;
            },
        });
    }

    /** Removes a given item from the associative array */
    private get delete(): Callable {
        return new Callable("delete", {
            signature: {
                args: [new StdlibArgument("str", ValueKind.String)],
                returns: ValueKind.Boolean,
            },
            impl: (_: Interpreter, str: BrsString) => {
                let key = this.findElementKey(str.value, this.modeCaseSensitive);
                if (key) {
                    this.removeChildRef(this.elements.get(key));
                }
                let deleted = key ? this.elements.delete(key) : false;

                let lKey = str.value.toLowerCase();
                if (this.modeCaseSensitive) {
                    let keySet = this.keyMap.get(lKey);
                    if (keySet && key) {
                        keySet?.delete(key);
                    }
                    if (keySet?.size === 0) {
                        this.keyMap.delete(lKey);
                    }
                } else {
                    this.keyMap.delete(lKey);
                }
                this.updateNext();
                return BrsBoolean.from(deleted);
            },
        });
    }

    /** Given a key and value, adds an item to the associative array if it doesn't exist
     * Or replaces the value of a key that already exists in the associative array
     */
    private get addReplace(): Callable {
        return new Callable("addReplace", {
            signature: {
                args: [new StdlibArgument("key", ValueKind.String), new StdlibArgument("value", ValueKind.Dynamic)],
                returns: ValueKind.Void,
            },
            impl: (_: Interpreter, key: BrsString, value: BrsType) => {
                this.set(key, value, /* isCaseSensitive */ true, "add");
                this.updateNext();
                return BrsInvalid.Instance;
            },
        });
    }

    /** Returns the number of items in the associative array */
    private get count(): Callable {
        return new Callable("count", {
            signature: {
                args: [],
                returns: ValueKind.Int32,
            },
            impl: (_: Interpreter) => {
                return new Int32(this.elements.size);
            },
        });
    }

    /** Returns a boolean indicating whether or not a given key exists in the associative array */
    private get doesExist(): Callable {
        return new Callable("doesExist", {
            signature: {
                args: [new StdlibArgument("str", ValueKind.String)],
                returns: ValueKind.Boolean,
            },
            impl: (_: Interpreter, str: BrsString) => {
                let key = this.findElementKey(str.value, this.modeCaseSensitive);
                return key && this.elements.has(key) ? BrsBoolean.True : BrsBoolean.False;
            },
        });
    }

    /** Appends a new associative array to another. If two keys are the same, the value of the original AA is replaced with the new one. */
    private get append(): Callable {
        return new Callable("append", {
            signature: {
                args: [new StdlibArgument("obj", ValueKind.Object)],
                returns: ValueKind.Void,
            },
            impl: (interpreter: Interpreter, obj: BrsComponent) => {
                if (!(obj instanceof RoAssociativeArray)) {
                    BrsDevice.stderr.write(
                        `warning,BRIGHTSCRIPT: ERROR: roAssociativeArray.Append: invalid parameter type ${obj.getComponentName()}: ${interpreter.formatLocation()}`
                    );
                    return BrsInvalid.Instance;
                }

                for (const [key, value] of obj.elements) {
                    this.set(new BrsString(key), value, true);
                }
                this.updateNext();

                return BrsInvalid.Instance;
            },
        });
    }

    /** Returns an array of keys from the associative array in lexicographical order */
    private get keys(): Callable {
        return new Callable("keys", {
            signature: {
                args: [],
                returns: ValueKind.Object,
            },
            impl: (_: Interpreter) => {
                return new RoArray(this.getElements().map((key: BrsString) => key.box()));
            },
        });
    }

    /** Returns an array of the associative array's values, ordered by their keys. */
    private get values(): Callable {
        return new Callable("values", {
            signature: {
                args: [],
                returns: ValueKind.Object,
            },
            impl: (_: Interpreter) => {
                return new RoArray(this.getElements().map((key: BrsString) => this.get(key)));
            },
        });
    }

    /** Returns an array of values from the associative array in lexicographical order */
    private get items(): Callable {
        return new Callable("items", {
            signature: {
                args: [],
                returns: ValueKind.Object,
            },
            impl: (_: Interpreter) => {
                return new RoArray(
                    this.getElements().map((key: BrsString) => {
                        return new RoAssociativeArray([
                            {
                                name: new BrsString("key"),
                                value: key,
                            },
                            {
                                name: new BrsString("value"),
                                value: this.get(key),
                            },
                        ]);
                    })
                );
            },
        });
    }

    /** Given a key, returns the value associated with that key.
     * This method is case insensitive either-or case sensitive, depends on whether `setModeCasesensitive` was called or not.
     */
    private get lookup(): Callable {
        return new Callable("lookup", {
            signature: {
                args: [new StdlibArgument("key", ValueKind.String)],
                returns: ValueKind.Dynamic,
            },
            impl: (_: Interpreter, key: BrsString) => {
                return this.get(key, true);
            },
        });
    }

    /** Given a key, returns the value associated with that key. This method always is case insensitive. */
    private get lookupCI(): Callable {
        return new Callable("lookupCI", {
            signature: {
                args: [new StdlibArgument("key", ValueKind.String)],
                returns: ValueKind.Dynamic,
            },
            impl: (_: Interpreter, key: BrsString) => {
                return this.get(key);
            },
        });
    }

    /** Changes the sensitive case method for lookups */
    private get setModeCaseSensitive(): Callable {
        return new Callable("setModeCaseSensitive", {
            signature: {
                args: [],
                returns: ValueKind.Void,
            },
            impl: (_: Interpreter) => {
                this.modeCaseSensitive = true;
                return BrsInvalid.Instance;
            },
        });
    }
}
