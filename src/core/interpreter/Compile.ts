import type { Interpreter } from ".";
import { BrsInvalid, BrsType, Uninitialized, deviceNaN, isBrsNumber } from "../brsTypes";
import { Lexeme, Location } from "../lexer";
import { Expr, Stmt } from "../parser";
import { Scope } from "./Environment";

/** An expression compiled to a closure: evaluates it in `interpreter`, as `evaluate` would. */
export type Compiled = (interpreter: Interpreter) => BrsType;

/**
 * Compiles `expression` to a closure and caches it on the node. The closure does what `evaluate` does:
 * it sets the interpreter's location (unless the node has none) and returns the expression's value. Its
 * operands are compiled too, so a tree of them runs as direct calls between closures, without the
 * `accept`/`visitXxx` round trip, the `location` getter or the operator `switch` on every node.
 *
 * Expression types without a case here run their visitor, as before.
 */
export function compileExpression(expression: Expr.Expression): Compiled {
    const compiled = compile(expression);
    expression.compiled = compiled;
    return compiled;
}

function compiledOf(expression: Expr.Expression): Compiled {
    return expression.compiled ?? compileExpression(expression);
}

/** An `accept` set on the node itself (as tests do to spy on it) replaces its visitor, so it isn't compiled. */
function ownAccept(node: object) {
    return Object.hasOwn(node, "accept");
}

function compile(expression: Expr.Expression): Compiled {
    const location = expression.location;
    const track = location.start.line !== -1;
    if (ownAccept(expression)) {
        return (interpreter) => {
            if (track) interpreter.location = location;
            return expression.accept<BrsType>(interpreter as Expr.Visitor<BrsType>);
        };
    }

    if (expression instanceof Expr.Literal) {
        const value = expression.value;
        return track
            ? (interpreter) => {
                  interpreter.location = location;
                  return value;
              }
            : () => value;
    }
    if (expression instanceof Expr.Variable) {
        const name = expression.name;
        return (interpreter) => {
            if (track) interpreter.location = location;
            return interpreter.environment.lookup(name) ?? Uninitialized.Instance;
        };
    }
    if (expression instanceof Expr.Grouping) {
        const inner = compiledOf(expression.expression);
        return (interpreter) => {
            if (track) interpreter.location = location;
            return inner(interpreter);
        };
    }
    if (expression instanceof Expr.Binary) {
        return compileBinary(expression, location, track);
    }
    if (expression instanceof Expr.Unary) {
        const right = compiledOf(expression.right);
        return (interpreter) => {
            if (track) interpreter.location = location;
            return interpreter.unaryOp(expression, right(interpreter));
        };
    }
    if (expression instanceof Expr.DottedGet) {
        const obj = compiledOf(expression.obj);
        const dottedObject = expression.obj instanceof Expr.DottedGet;
        return (interpreter) => {
            if (track) interpreter.location = location;
            if (dottedObject) interpreter.enterDottedObject();
            return interpreter.dottedGetFrom(expression, obj(interpreter));
        };
    }
    if (expression instanceof Expr.Call) {
        const callee = compiledOf(expression.callee);
        const args = expression.args.map(compiledOf);
        return (interpreter) => {
            if (track) interpreter.location = location;
            return interpreter.callCompiled(expression, callee, args);
        };
    }
    if (expression instanceof Expr.IndexedGet) {
        const obj = compiledOf(expression.obj);
        return (interpreter) => {
            if (track) interpreter.location = location;
            return interpreter.indexedGetFrom(expression, obj(interpreter));
        };
    }
    return (interpreter) => {
        if (track) interpreter.location = location;
        return expression.accept<BrsType>(interpreter as Expr.Visitor<BrsType>);
    };
}

/**
 * A binary operator. Number operands of the arithmetic and comparison operators take a direct path; every
 * other operand (boxed, strings, invalid, ...) goes through `binaryOp`, which unboxes and reports errors
 * exactly as `visitBinary` does.
 */
function compileBinary(expression: Expr.Binary, location: Location, track: boolean): Compiled {
    const left = compiledOf(expression.left);
    const lexeme = expression.token.kind;
    if (lexeme === Lexeme.And || lexeme === Lexeme.Or) {
        // `binaryOp` evaluates the right-hand side itself, only when it has to
        return (interpreter) => {
            if (track) interpreter.location = location;
            return interpreter.binaryOp(expression, left(interpreter), BrsInvalid.Instance);
        };
    }
    const right = compiledOf(expression.right);
    const slow = (interpreter: Interpreter, a: BrsType, b: BrsType) => interpreter.binaryOp(expression, a, b);
    switch (lexeme) {
        case Lexeme.Plus:
        case Lexeme.PlusEqual:
            return (interpreter) => {
                if (track) interpreter.location = location;
                const a = left(interpreter);
                const b = right(interpreter);
                return isBrsNumber(a) && isBrsNumber(b) ? deviceNaN(a.add(b), a, b) : slow(interpreter, a, b);
            };
        case Lexeme.Minus:
        case Lexeme.MinusEqual:
            return (interpreter) => {
                if (track) interpreter.location = location;
                const a = left(interpreter);
                const b = right(interpreter);
                return isBrsNumber(a) && isBrsNumber(b) ? deviceNaN(a.subtract(b), a, b) : slow(interpreter, a, b);
            };
        case Lexeme.Star:
        case Lexeme.StarEqual:
            return (interpreter) => {
                if (track) interpreter.location = location;
                const a = left(interpreter);
                const b = right(interpreter);
                return isBrsNumber(a) && isBrsNumber(b) ? deviceNaN(a.multiply(b), a, b) : slow(interpreter, a, b);
            };
        case Lexeme.Slash:
        case Lexeme.SlashEqual:
            return (interpreter) => {
                if (track) interpreter.location = location;
                const a = left(interpreter);
                const b = right(interpreter);
                return isBrsNumber(a) && isBrsNumber(b) ? deviceNaN(a.divide(b), a, b) : slow(interpreter, a, b);
            };
        case Lexeme.Less:
            return (interpreter) => {
                if (track) interpreter.location = location;
                const a = left(interpreter);
                const b = right(interpreter);
                return isBrsNumber(a) && isBrsNumber(b) ? a.lessThan(b) : slow(interpreter, a, b);
            };
        case Lexeme.Greater:
            return (interpreter) => {
                if (track) interpreter.location = location;
                const a = left(interpreter);
                const b = right(interpreter);
                return isBrsNumber(a) && isBrsNumber(b) ? a.greaterThan(b) : slow(interpreter, a, b);
            };
        default:
            return (interpreter) => {
                if (track) interpreter.location = location;
                return slow(interpreter, left(interpreter), right(interpreter));
            };
    }
}

/** A statement compiled to a closure: runs it in `interpreter`, as its visitor would. */
export type CompiledStatement = (interpreter: Interpreter) => Stmt.ExecResult;

/**
 * Compiles `statement` to a closure and caches it on the node. `execute` still does the per-statement work
 * (goto search, debugger poll, extension ticks) before calling it; the closure sets the location, as
 * `execute` did, and runs the statement with its expressions compiled.
 *
 * Statement types without a case here run their visitor, as before.
 */
export function compileStatement(statement: Stmt.Statement): CompiledStatement {
    const compiled = compileStmt(statement);
    statement.compiled = compiled;
    return compiled;
}

/** Names whose assignment needs the checks in `visitAssignment` (type designators, `global`). */
function plainAssignment(statement: Stmt.Assignment) {
    const name = statement.name;
    return !name.isReserved && !"$%!#&".includes(name.text.at(-1) ?? "$") && name.text.toLowerCase() !== "global";
}

function compileStmt(statement: Stmt.Statement): CompiledStatement {
    const location = statement.location;
    if (ownAccept(statement)) {
        return (interpreter) => {
            interpreter.location = location;
            return statement.accept<BrsType>(interpreter as Stmt.Visitor<BrsType>);
        };
    }

    if (statement instanceof Stmt.Assignment && plainAssignment(statement)) {
        const value = compiledOf(statement.value);
        const name = statement.name;
        const text = name.text;
        return (interpreter) => {
            interpreter.location = location;
            const result = value(interpreter);
            try {
                interpreter.environment.define(Scope.Function, text, result, name.location);
            } catch (err: any) {
                interpreter.addError(err);
            }
            return BrsInvalid.Instance;
        };
    }
    if (statement instanceof Stmt.Expression) {
        const expression = compiledOf(statement.expression);
        return (interpreter) => {
            interpreter.location = location;
            return expression(interpreter);
        };
    }
    if (statement instanceof Stmt.If) {
        const condition = compiledOf(statement.condition);
        const thenBranch = statement.thenBranch;
        const elseIfs = (statement.elseIfs ?? []).map((elseIf) => ({
            condition: compiledOf(elseIf.condition),
            thenBranch: elseIf.thenBranch,
        }));
        const elseBranch = statement.elseBranch;
        return (interpreter) => {
            interpreter.location = location;
            if (interpreter.isTrue(condition(interpreter))) {
                return interpreter.execute(thenBranch);
            }
            for (const elseIf of elseIfs) {
                if (interpreter.isTrue(elseIf.condition(interpreter))) {
                    return interpreter.execute(elseIf.thenBranch);
                }
            }
            return elseBranch ? interpreter.execute(elseBranch) : BrsInvalid.Instance;
        };
    }
    if (statement instanceof Stmt.Return) {
        const value = statement.value ? compiledOf(statement.value) : undefined;
        const returnLocation = statement.tokens.return.location;
        return (interpreter) => {
            interpreter.location = location;
            return new Stmt.ReturnValue(returnLocation, value?.(interpreter));
        };
    }
    if (statement instanceof Stmt.DottedSet) {
        const value = compiledOf(statement.value);
        const obj = compiledOf(statement.obj);
        return (interpreter) => {
            interpreter.location = location;
            const result = value(interpreter);
            return interpreter.dottedSetOn(statement, obj(interpreter), result);
        };
    }
    return (interpreter) => {
        interpreter.location = location;
        return statement.accept<BrsType>(interpreter as Stmt.Visitor<BrsType>);
    };
}

/**
 * An expression that reads the value an `Increment` statement left in its slot, for the set statement it
 * keeps (see `visitIncrement`), so that statement is built and compiled once.
 */
export function valueSlot(statement: Stmt.Increment): Expr.Expression {
    const location = statement.location;
    return {
        location,
        accept: () => statement.slotValue as any,
        compiled: (interpreter: Interpreter) => {
            interpreter.location = location;
            return statement.slotValue!;
        },
    };
}
