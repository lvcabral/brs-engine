import { Interpreter } from "../interpreter";
import * as Brs from ".";
import * as Expr from "../parser/Expression";
import { Scope } from "../interpreter/Environment";
import { Location } from "../lexer";
import { tryCoerce } from "./Coercion";
import { generateArgumentMismatchError } from "../error/ArgumentMismatch";
import { ReturnValue } from "../parser/BlockEndReason";

let anonCounter = 0;

/**
 * Registry that lets an anonymous function be resolved back to its `Callable` by the name
 * reported by `Callable.toString()`. Some BrightScript libraries identify a function argument
 * by round-tripping it through `toStr()` and then passing that name to `observeField`
 * (e.g. rokucommunity/promises' `observeFieldScoped(node, field, sub(...))`). Anonymous
 * `Callable`s are minted per evaluation, so this is a fixed ring of the latest ones (`$anon_N` in
 * slot `N % ANON_REGISTRY_MAX`, a newer one replacing the older) to keep memory bounded no matter
 * how many anonymous functions an app creates — resolution only ever needs the most recently
 * created ones, since the lookup happens synchronously right after the function value is produced.
 * A ring rather than a Map: function literals are evaluated in hot loops.
 */
const ANON_REGISTRY_MAX = 1024;
const anonRegistry = new Array<Callable | undefined>(ANON_REGISTRY_MAX);

/** Registers an anonymous `Callable` so it can be looked up by its generated name. */
function registerAnonymousCallable(callable: Callable, id: number) {
    anonRegistry[id % ANON_REGISTRY_MAX] = callable;
}

/** Resolves an anonymous `Callable` previously registered under `name` (case-insensitive). */
export function resolveAnonymousCallable(name: string): Callable | undefined {
    const match = /^\$anon_(\d+)$/i.exec(name);
    if (!match) {
        return undefined;
    }
    const callable = anonRegistry[Number(match[1]) % ANON_REGISTRY_MAX];
    return callable?.getName() === `$anon_${match[1]}` ? callable : undefined;
}

/** An argument to a BrightScript `function` or `sub`. */
export interface Argument {
    /** Where the argument exists in the parsed source file(s). */
    readonly location: Location;

    /** The argument's name. */
    readonly name: {
        text: string;
        location: Location;
    };

    /** The type of the argument expected by the BrightScript runtime. */
    readonly type: {
        kind: Brs.ValueKind;
        location: Location;
    };

    /** The default value to use for the argument if none is provided. */
    readonly defaultValue?: Expr.Expression;
}

/**
 * A variant of the `Argument` interface intended for use only when creating standard library
 * functions.
 */
export class StdlibArgument implements Argument {
    readonly location: Argument["location"];
    readonly name: Argument["name"];
    readonly type: Argument["type"];
    readonly defaultValue: Argument["defaultValue"];

    /**
     * Creates an `Argument` without requiring locations to be specified.
     * @param name the name of the argument, used for presentation to users
     * @param type the type of value accepted at runtime
     * @param defaultValue the optional default value to use for this argument if one isn't
     *                     provided at runtime
     */
    constructor(name: string, type: Brs.ValueKind, defaultValue?: Brs.BrsType) {
        this.location = StdlibArgument.InternalLocation;
        this.name = { text: name, location: StdlibArgument.InternalLocation };
        this.type = { kind: type, location: StdlibArgument.InternalLocation };
        if (defaultValue) {
            this.defaultValue = new Expr.Literal(defaultValue, StdlibArgument.InternalLocation);
        }
    }

    /** A fake location exists only within the BRS runtime. */
    static readonly InternalLocation = {
        file: "(stdlib)",
        start: { line: -1, column: -1 },
        end: { line: -1, column: -1 },
    };
}

/** A BrightScript `function` or `sub`'s signature. */
export interface Signature {
    /** The set of arguments a function accepts. */
    readonly args: Argument[];
    /** Whether the function accepts a variable number of arguments. */
    readonly variadic?: boolean;
    /** The type of BrightScript value the function will return. `sub`s must use `ValueKind.Void`. */
    readonly returns: Brs.ValueKind;
}

/** A BrightScript function signature paired with its implementation. */
export type SignatureAndImplementation = {
    /** A BrightScript function's signature. */
    signature: Signature;
    /** The implementation corresponding to `signature`. */
    impl: CallableImplementation;
};

type SignatureMismatch = AnonymousMismatch | ArgumentMismatch;
export type SignatureSatisfaction = SignatureAndImplementation & {
    readonly coercedArgs: Brs.BrsType[];
    mismatches: SignatureMismatch[];
};

/** A mismatch between a BrightScript function's signature and its received arguments. */
export interface AnonymousMismatch {
    /** The type of mismatch that was received. */
    reason: MismatchReason.TooFewArguments | MismatchReason.TooManyArguments;
    /** The number of arguments that was expected. */
    expected: string;
    /** The number of arguments that was actually received. */
    received: string;
}

/** A mismatch between a function argument's expected type and its runtime type. */
export interface ArgumentMismatch {
    /** The type of mismatch that was received. */
    reason: MismatchReason.ArgumentTypeMismatch;
    /** The BrightScript type that was expected for argument `argName`. */
    expected: string;
    /** The BrightScript type that was actually received. */
    received: string;
    /** The name of the argument that had a type mismatch. */
    argName: string;
}

/** The set of possible reasons why a signature and runtime arguments don't match. */
export enum MismatchReason {
    /** Not enough arguments were provided to satisfy a signature. */
    TooFewArguments,
    /** Too many arguments were provided to satisfy a signature. */
    TooManyArguments,
    /** An argument's type didn't match the signature's type. */
    ArgumentTypeMismatch,
}

/** A BrightScript function's signature, paired with a set of detected signature mismatches. */
export type SignatureAndMismatches = SignatureAndImplementation & {
    /** A copy of the provided arguments, coerced into `signature`'s types if possible. */
    readonly coercedArgs?: Brs.BrsType[];
    /** The set of mismatches between `signature` and the detected mismatches. */
    mismatches: SignatureMismatch[];
};

/*
 * Note that TypeScript's `--strictFunctionTypes` compiler argument prevents the `args` parameter
 * from being typed as `...args: Brs.BrsType[]` here. See
 * https://www.stephanboyer.com/post/132/what-are-covariance-and-contravariance for a wonderful
 * description of why.
 */
/** The function type required for all concrete Callables to provide. */
export type CallableImplementation = (interpreter: Interpreter, ...args: any[]) => Brs.BrsType | ReturnValue;

/** Required (no default value) argument count per signature, computed once. */
const requiredArgCounts = new WeakMap<Signature, number>();
/** The shared, frozen mismatch list of a satisfied signature. */
const NO_MISMATCHES: SignatureMismatch[] = Object.freeze([]) as unknown as SignatureMismatch[];

/** A `function` or `sub` (either "native" or implemented in BrightScript) that can be called in a BrightScript file. */
export class Callable implements Brs.BrsValue, Brs.Boxable {
    readonly kind = Brs.ValueKind.Callable;
    literal: boolean = false;
    legacy: boolean = false;

    /** The name of this function within the BrightScript runtime. */
    readonly name: string | undefined;

    /** The signature of this callable within the BrightScript runtime. */
    readonly signatures: SignatureAndImplementation[];

    /** The context (m) that this callable is running under (if `undefined` is running on root m) */
    private context: Brs.RoAssociativeArray | undefined;

    /** The location where this callable is on the source code */
    private location: Location | undefined;

    /** Whether this callable was defined by the user (as opposed to being a built-in function). */
    private userDefined: boolean = false;

    /**
     * Calls the function this `Callable` represents with the provided `arg`uments using the
     * provided `Interpreter` instance.
     *
     * @param interpreter the interpreter to execute this callable in.
     * @param args the arguments to pass to the callable routine.
     *
     * @returns the return value of the function, or `invalid` if nothing is explicitly returned.
     */
    call(interpreter: Interpreter, ...args: Brs.BrsType[]): Brs.BrsType {
        const result = this.callRaw(interpreter, args);
        if (result instanceof ReturnValue) {
            return result.value ?? Brs.BrsInvalid.Instance;
        }
        return result;
    }

    /**
     * Same as `call`, but returns the body's `ReturnValue` unresolved, so the interpreter can
     * validate it against the signature.
     * @param interpreter the interpreter to execute this callable in.
     * @param args the arguments to pass to the callable routine.
     * @returns the return value, or the `ReturnValue` produced by the function body
     */
    callRaw(
        interpreter: Interpreter,
        args: Brs.BrsType[],
        satisfied?: SignatureSatisfaction
    ): Brs.BrsType | ReturnValue {
        // The interpreter has already matched (and coerced, boxing "object" arguments) these arguments
        let satisfiedSignature = satisfied ?? this.getFirstSatisfiedSignature(args);
        if (satisfiedSignature == null) {
            interpreter.addError(generateArgumentMismatchError(this, args, interpreter.location));
        }

        let { signature, impl } = satisfiedSignature;

        let mutableArgs = [...satisfiedSignature.coercedArgs];

        if (!this.userDefined) {
            return this.callBuiltIn(interpreter, signature, impl, mutableArgs);
        }

        return interpreter.inSubEnv((subInterpreter): Brs.BrsType | ReturnValue => {
            // first, we need to evaluate all of the parameter default values
            // and define them in a new environment
            for (const [index, param] of signature.args.entries()) {
                if (param.defaultValue && mutableArgs[index] == null) {
                    mutableArgs[index] = subInterpreter.evaluate(param.defaultValue);
                }

                subInterpreter.environment.define(
                    Scope.Function,
                    param.name.text,
                    mutableArgs[index],
                    interpreter.location
                );
            }

            // then return whatever the selected implementation would return
            return impl(subInterpreter, ...mutableArgs);
        });
    }

    /**
     * Calls a built-in, which takes its arguments directly, so there's no environment to define them in.
     * The arguments are still referenced during the call: one made just for it (e.g. an inline `CreateObject`)
     * has no other reference, and is disposed when this one is released.
     * @param interpreter the interpreter to execute this callable in.
     * @param signature the signature the arguments satisfy.
     * @param impl the implementation to call.
     * @param args the coerced arguments, to which the missing default values are added.
     * @returns whatever the implementation returns.
     */
    private callBuiltIn(
        interpreter: Interpreter,
        signature: Signature,
        impl: CallableImplementation,
        args: Brs.BrsType[]
    ): Brs.BrsType | ReturnValue {
        const params = signature.args;
        let referenced = false;
        for (let i = 0; i < params.length; i++) {
            const defaultValue = params[i].defaultValue;
            if (defaultValue && args[i] == null) {
                args[i] = interpreter.evaluate(defaultValue);
            }
            const arg = args[i];
            if (arg instanceof Brs.BrsComponent) {
                arg.addReference();
                referenced = true;
            }
        }
        if (!referenced) {
            return impl(interpreter, ...args);
        }
        try {
            return impl(interpreter, ...args);
        } finally {
            for (let i = 0; i < params.length; i++) {
                const arg = args[i];
                if (arg instanceof Brs.BrsComponent) {
                    arg.removeReference();
                }
            }
        }
    }

    /**
     * Marks this callable as being defined by the user (as opposed to being a built-in function).
     */
    setUserDefined(): void {
        this.userDefined = true;
    }

    /**
     * Returns whether this callable was defined by the user (as opposed to being a built-in function).
     */
    isUserDefined(): boolean {
        return this.userDefined;
    }

    /**
     * Creates a new BrightScript `function` or `sub`.
     * @param name the name this callable should have within the BrightScript runtime.
     * @param signatures the signatures and associated (JavaScript) implementations this callable should
     *                   have within the BrightScript runtime.
     */
    constructor(name: string | undefined, ...signatures: SignatureAndImplementation[]) {
        this.name = name;
        this.signatures = signatures;
        if (this.signatures.length && (!this.name || this.name === "[Function]")) {
            // Anonymous function: give it a unique name and register it so it can be resolved back by
            // that name (see anonRegistry). The name is kept deterministic (a monotonic counter, which
            // costs no memory) so `toStr()` output is stable; unbounded growth is prevented by the
            // capped registry, not by the id scheme.
            this.name = `$anon_${++anonCounter}`;
            registerAnonymousCallable(this, anonCounter);
        }
    }

    lessThan(other: Brs.BrsType): Brs.BrsBoolean {
        return Brs.BrsBoolean.False;
    }

    greaterThan(other: Brs.BrsType): Brs.BrsBoolean {
        return Brs.BrsBoolean.False;
    }

    equalTo(other: Brs.BrsType): Brs.BrsBoolean {
        return Brs.BrsBoolean.from(this === other);
    }

    toString(parent?: Brs.BrsType): string {
        return `<Function: ${this.name?.toLowerCase() ?? "UNDEFINED"}>`;
    }

    box() {
        return new Brs.RoFunction(this);
    }

    getName(): string {
        return this.name ?? "";
    }

    getContext() {
        return this.context;
    }

    setContext(context: Brs.RoAssociativeArray) {
        this.context = context;
    }

    setLocation(location: Location) {
        this.location = location;
    }

    getLocation() {
        return this.location;
    }

    /**
     * Attempts to satisfy each signature of this Callable using the provided arguments, coercing arguments into other
     * types where necessary and possible, returning the first satisfied signature and the arguments.
     * @param args - the arguments to satisfy this Callable with
     * @returns the signature, implementation, type mismatches, and coerced arguments for the first encountered
     *          signature satisfied by the provide arguments.
     */
    getFirstSatisfiedSignature(args: Brs.BrsType[]): SignatureSatisfaction | undefined {
        for (let sigAndImpl of this.signatures) {
            let satisfaction = this.trySatisfySignature(sigAndImpl, args);
            if (satisfaction.mismatches.length === 0) {
                return satisfaction;
            }
        }
        return undefined;
    }

    /**
     * Attempts to satisfy each signature of this Callable using the provided arguments, coercing arguments into other
     * types where necessary and possible.
     * @param args - the arguments to satisfy this Callable with
     * @returns the signature, implementation, type mismatches, and coerced arguments for each signature in this
     *          Callable.
     */
    getAllSignatureMismatches(args: Brs.BrsType[]): SignatureSatisfaction[] {
        return this.signatures.map((sigAndImpl) => this.trySatisfySignature(sigAndImpl, args));
    }

    private trySatisfySignature(sigAndImpl: SignatureAndImplementation, args: Brs.BrsType[]): SignatureSatisfaction {
        const { signature, impl } = sigAndImpl;
        const sigArgs = signature.args;
        let reasons: SignatureMismatch[] | undefined;
        let requiredArgCount = requiredArgCounts.get(signature);
        if (requiredArgCount === undefined) {
            requiredArgCount = sigArgs.filter((arg) => !arg.defaultValue).length;
            requiredArgCounts.set(signature, requiredArgCount);
        }

        if (args.length < requiredArgCount) {
            reasons = [
                {
                    reason: MismatchReason.TooFewArguments,
                    expected: sigArgs.length.toString(),
                    received: args.length.toString(),
                },
            ];
        } else if (!signature.variadic && args.length > sigArgs.length) {
            reasons = [
                {
                    reason: MismatchReason.TooManyArguments,
                    expected: sigArgs.length.toString(),
                    received: args.length.toString(),
                },
            ];
        }

        // Copied only when an argument is coerced into a different value
        let coercedArgs = args;
        const checkCount = Math.min(sigArgs.length, args.length);
        for (let index = 0; index < checkCount; index++) {
            const expected = sigArgs[index];
            const received = args[index];
            const coercedValue = tryCoerce(received, expected.type.kind);
            if (coercedValue === undefined) {
                reasons ??= [];
                reasons.push({
                    reason: MismatchReason.ArgumentTypeMismatch,
                    expected: Brs.ValueKind.toString(expected.type.kind),
                    received: Brs.ValueKind.toString(received.kind),
                    argName: expected.name.text,
                });
            } else if (coercedValue !== received) {
                if (coercedArgs === args) {
                    coercedArgs = args.slice();
                }
                coercedArgs[index] = coercedValue;
            }
        }

        return {
            signature,
            impl,
            coercedArgs,
            mismatches: reasons ?? NO_MISMATCHES,
        };
    }

    /**
     * Creates several copies of the provided signature and implementation pair, simulating variadic types by
     * creating a function that accepts zero args, one that accepts one arg, one that accepts two args, (…).
     *
     * @param signatureAndImpl the base signature and implementation to make variadic
     *
     * @returns an array containing psuedo-variadic versions of the provided signature and implementation
     */
    static variadic(signatureAndImpl: SignatureAndImplementation): SignatureAndImplementation[] {
        let { signature, impl } = signatureAndImpl;
        return [
            signatureAndImpl,
            ...new Array(10).fill(0).map((_, numArgs) => {
                return {
                    signature: {
                        args: [
                            ...signature.args,
                            ...new Array(numArgs)
                                .fill(0)
                                .map((_, i) => new StdlibArgument(`arg${i}`, Brs.ValueKind.Dynamic)),
                        ],
                        returns: signature.returns,
                    },
                    impl: impl,
                };
            }),
        ];
    }
}
