import { Identifier, lowerText } from "../lexer";
import { Location } from "../lexer/Token";
import { BrsComponent, BrsType, Int32, RoAssociativeArray } from "../brsTypes";
import type { ISGNode } from "../extensions";

/** The logical region from a particular variable or function that defines where it may be accessed from. */
export enum Scope {
    /** The set of native functions that are always accessible, e.g. `RebootSystem`. */
    Global,
    /** The set of named functions accessible from a set of files compiled together. */
    Module,
    /** The set of variables (including anonymous functions) accessible *only* from within a function body. */
    Function,
}

/** An error thrown when attempting to access an uninitialized variable. */
export class NotFound extends Error {
    constructor(reason: string) {
        super(reason);
    }
}

/** A counter to assign unique IDs to Environment instances. */
let envCounter = 0;

/** The scopes `has` checks by default. */
const AllScopes = [Scope.Global, Scope.Module, Scope.Function];

/** The maps a sub-environment shares with the environment it's created from. */
interface SharedScopes {
    global: Map<string, BrsType>;
    module?: Map<string, BrsType>;
    locations?: Map<string, Location>;
}

/** Holds a set of values in multiple scopes and provides access operations to them. */
export class Environment {
    public readonly id = envCounter++;
    /** `shared` hands a parent's maps down, so a sub-environment doesn't make ones just to replace them */
    constructor(mPointer: RoAssociativeArray, rootM?: RoAssociativeArray, shared?: SharedScopes) {
        this.rootM = rootM ?? mPointer;
        this.global = shared?.global ?? new Map<string, BrsType>();
        this.module = shared?.module ?? new Map<string, BrsType>();
        this.locations = shared?.locations ?? new Map<string, Location>();
        this.function = new Map<string, BrsType>();
        this.function.set("m", mPointer);
        mPointer.addReference();
        this.mPointer = mPointer;
    }
    /**
     * Functions that are always accessible.
     * @see Scope.Global
     */
    private readonly global: Map<string, BrsType>;
    /**
     * Named functions that are compiled together into a single module.
     * @see Scope.Module
     */
    private readonly module: Map<string, BrsType>;
    private readonly locations: Map<string, Location>;
    /**
     * Variables and anonymous functions accessible only within a function's body.
     * @see Scope.Function
     */
    private readonly function: Map<string, BrsType>;
    /** The BrightScript `m` pointer, analogous to JavaScript's `this` pointer. */
    private mPointer: RoAssociativeArray;
    private rootM: RoAssociativeArray;

    /** The node in which field-change observers are registered. */
    public hostNode: ISGNode | undefined;

    /** Properties to support GOTO statement */
    gotoLabel: string = "";
    continueFor: boolean = false;
    continueForEach: number = 0;

    /**
     * Stores a `value` for the `name`d variable in the provided `scope`.
     * @param scope The logical region from a particular variable or function that defines where it may be accessed from
     * @param name the name of the variable to define (in the form of an `Identifier`)
     * @param value the value of the variable to define
     * @param location the location in the source file where this variable was defined (optional)
     */
    public define(
        scope: Scope,
        name: string,
        value: BrsType,
        location?: Location,
        lowercaseName: string = name.toLowerCase()
    ): void {
        let destination: Map<string, BrsType>;
        switch (scope) {
            case Scope.Function: {
                destination = this.function;
                if (value instanceof BrsComponent) {
                    value.addReference();
                }
                const current = destination.get(lowercaseName);
                if (current instanceof BrsComponent) {
                    current.removeReference();
                }
                break;
            }
            case Scope.Module:
                destination = this.module;
                this.locations.set(lowercaseName, location!);
                break;
            case Scope.Global:
                destination = this.global;
                break;
            default:
                destination = this.global;
                break;
        }

        destination.set(lowercaseName, value);
    }

    /**
     * Returns the module function location
     * @param name module function name
     * @returns if exists returns the location
     */
    public getDefinedLocation(name: string): Location | undefined {
        return this.locations.get(name.toLowerCase());
    }

    /**
     * Sets the value of the special `m` variable, which is analogous to JavaScript's `this`.
     * @param newMPointer the new value to be used for the `m` pointer
     * @param updateFunction whether the `m` variable of this environment changes too (and with it the reference
     * the variable holds), or only the one its sub-environments get
     */
    public setM(newMPointer: RoAssociativeArray, updateFunction: boolean = true): void {
        this.mPointer = newMPointer;
        if (updateFunction) {
            this.define(Scope.Function, "m", newMPointer);
        }
    }

    /**
     * Retrieves the the special `m` variable from the root Environment.
     * @returns the current value used for the root `m` pointer.
     */
    public getRootM(): RoAssociativeArray {
        return this.rootM;
    }

    /**
     * Sets the the special `m` variable from the root Environment.
     * @param newMPointer the new value to be used for the `m` pointer
     */
    public setRootM(newMPointer: RoAssociativeArray): void {
        this.rootM = newMPointer;
    }

    /**
     * Removes a variable from this environment's function scope.
     * @param name the name of the variable to remove (in the form of an `Identifier`)
     * @param scope the scope to remove this variable from (defaults to "function")
     */
    public remove(name: string, scope: Scope = Scope.Function): void {
        const lowercaseName = name.toLowerCase();
        switch (scope) {
            case Scope.Module:
                this.module.delete(lowercaseName);
                break;
            case Scope.Function:
                if (this.function.has(lowercaseName)) {
                    const value = this.function.get(lowercaseName);
                    if (value instanceof BrsComponent) {
                        value.removeReference();
                    }
                    this.function.delete(lowercaseName);
                }
                break;
            default:
                break;
        }
    }

    /**
     * Removes all BrsComponent references from function scope.
     * Typically used when a function execution is complete.
     */
    public removeReferences() {
        for (let [_, value] of this.function) {
            if (value instanceof BrsComponent) {
                value.removeReference();
            }
        }
    }

    /**
     * Retrieves a variable from this environment, checking each internal scope in order of precedence.
     * @param name the name of the variable to retrieve (in the form of an `Identifier`)
     * @returns the value stored for `name` if any exist
     * @throws a `NotFound` error if no value is stored for `name`
     */
    public get(name: Identifier): BrsType {
        const value = this.lookup(name);
        if (value === undefined) {
            throw new NotFound(`Undefined variable '${name.text}'`);
        }
        return value;
    }

    /**
     * Retrieves a variable like `get`, but returns `undefined` when it isn't defined instead of throwing.
     * @param name the name of the variable to retrieve (in the form of an `Identifier`)
     * @returns the value stored for `name`, if any
     */
    public lookup(name: Identifier): BrsType | undefined {
        const lowercaseName = lowerText(name);
        // the special "LINE_NUM" variable always resolves to the line number on which it appears
        if (lowercaseName === "line_num") {
            return new Int32(name.location.start.line);
        }
        return this.function.get(lowercaseName) ?? this.module.get(lowercaseName) ?? this.global.get(lowercaseName);
    }

    /**
     * Determines whether or not a variable exists in this environment.
     * @param name the name of the variable to search for (in the form of an `Identifier`)
     * @param scopeFilter the set of scopes with which to limit searches for `name`
     * @returns `true` if this environment contains `name`, otherwise `false`
     */
    public has(name: Identifier, scopeFilter: Scope[] = AllScopes): boolean {
        const lowercaseName = name.text.toLowerCase();
        if (lowercaseName === "m") {
            return true; // we always have an `m` scope of some sort!
        }
        for (const scope of scopeFilter) {
            if (this.getList(scope)?.has(lowercaseName)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Returns list of variables of a specific in this environment.
     * @param scope the scope to return variables map
     * @returns the map of variables for the requested scope
     */
    public getList(scope: Scope): Map<string, BrsType> {
        switch (scope) {
            case Scope.Global:
                return this.global;
            case Scope.Module:
                return this.module;
            case Scope.Function:
                return this.function;
        }
    }

    /**
     * Creates a clone of the current environment, but without its function-scoped
     * values. Useful for creating sub-environments.
     *
     * The Reference BrightScript Implementation (RBI) doesn't currently create closures when
     * functions are created.  When a function is called, it has access only to:
     *
     * 1. Globally-defined functions (e.g. `RebootSystem`, `UCase`, et. al.)
     * 2. Named functions compiled together into a single "module"
     * 3. Parameters passed into the function
     * 4. The `m` pointer, defined by the way in which a function was called
     *
     * @returns a copy of this environment but with no function-scoped values.
     */
    public createSubEnvironment(includeModuleScope: boolean = true): Environment {
        const shared = includeModuleScope
            ? { global: this.global, module: this.module, locations: this.locations }
            : { global: this.global };
        const newEnvironment = new Environment(this.mPointer, this.rootM, shared);
        newEnvironment.hostNode = this.hostNode;
        return newEnvironment;
    }
}
