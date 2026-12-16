import * as Expr from "./Expression";
import { Token, Identifier, Location, Lexeme } from "../lexer";
import { BrsType, BrsInvalid } from "../brsTypes";
import { BlockEnd, ReturnValue } from "./BlockEndReason";
import type { Interpreter } from "../interpreter";

/** What running a statement yields: a value, or a `return` making its way out of the function. */
export type ExecResult = BrsType | ReturnValue;

/** A set of reasons why a `Block` stopped executing. */
export * from "./BlockEndReason";

export interface Visitor<_T> {
    visitAssignment(statement: Assignment): BrsType;
    visitContinueFor(statement: ContinueFor): never;
    visitContinueWhile(statement: ContinueWhile): never;
    visitDim(statement: Dim): BrsType;
    visitExpression(statement: Expression): BrsType;
    visitExitFor(statement: ExitFor): never;
    visitExitWhile(statement: ExitWhile): never;
    visitPrint(statement: Print): BrsType;
    visitGoto(statement: Goto): never;
    visitIf(statement: If): ExecResult;
    visitBlock(block: Block): ExecResult;
    visitFor(statement: For): ExecResult;
    visitForEach(statement: ForEach): ExecResult;
    visitWhile(statement: While): ExecResult;
    visitNamedFunction(statement: Function): BrsType;
    visitReturn(statement: Return): ReturnValue;
    visitDottedSet(statement: DottedSet): BrsType;
    visitIndexedSet(statement: IndexedSet): BrsType;
    visitStop(statement: Stop): BrsType;
    visitIncrement(expression: Increment): BrsInvalid;
    visitLibrary(statement: Library): BrsInvalid;
    visitTryCatch(statement: TryCatch): ExecResult;
    visitThrow(statement: Throw): never;
}

/** A BrightScript statement */
export interface Statement {
    /**
     * Handles the enclosing `Statement` with `visitor`.
     * @param visitor the `Visitor` that will handle the enclosing `Statement`
     * @returns a BrightScript value (typically `invalid`) and the reason why
     *          the statement exited (typically `StopReason.End`)
     */
    accept<R>(visitor: Visitor<R>): ExecResult;

    /**
     * The starting and ending location of the statement. Nodes spanning several tokens build
     * it once and cache it, since `execute` reads it for every statement it runs.
     */
    location: Location;

    /** This statement compiled to a closure, built on its first run (see `interpreter/Compile.ts`). */
    compiled?: (interpreter: Interpreter) => ExecResult;
}

export class Assignment implements Statement {
    constructor(
        readonly tokens: {
            equals: Token;
        },
        readonly name: Identifier,
        readonly value: Expr.Expression
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitAssignment(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.name.location.file,
            start: this.name.location.start,
            end: this.value.location.end,
        };
        return this.cachedLocation;
    }
}

export class Dim implements Statement {
    constructor(
        readonly tokens: {
            dim: Token;
            closingBrace: Token;
        },
        readonly name: Identifier,
        readonly dimensions: Expr.Expression[]
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitDim(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.dim.location.file,
            start: this.tokens.dim.location.start,
            end: this.tokens.closingBrace.location.end,
        };
        return this.cachedLocation;
    }
}

export class Block implements Statement {
    constructor(readonly statements: Statement[], readonly location: Location) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitBlock(this);
    }
}

export class Expression implements Statement {
    constructor(readonly expression: Expr.Expression) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitExpression(this);
    }

    get location() {
        return this.expression.location;
    }
}

export class ContinueFor implements Statement {
    constructor(
        readonly tokens: {
            continueFor: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitContinueFor(this);
    }

    get location() {
        return this.tokens.continueFor.location;
    }
}

export class ContinueWhile implements Statement {
    constructor(
        readonly tokens: {
            continueWhile: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitContinueWhile(this);
    }

    get location() {
        return this.tokens.continueWhile.location;
    }
}

export class ExitFor implements Statement {
    constructor(
        readonly tokens: {
            exitFor: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitExitFor(this);
    }

    get location() {
        return this.tokens.exitFor.location;
    }
}

export class ExitWhile implements Statement {
    constructor(
        readonly tokens: {
            exitWhile: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitExitWhile(this);
    }

    get location() {
        return this.tokens.exitWhile.location;
    }
}

export class Function implements Statement {
    constructor(readonly name: Identifier, readonly func: Expr.Function) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitNamedFunction(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.name.location.file,
            start: this.func.location.start,
            end: this.func.location.end,
        };
        return this.cachedLocation;
    }
}

export interface ElseIf {
    condition: Expr.Expression;
    thenBranch: Block;
}

export class If implements Statement {
    constructor(
        readonly tokens: {
            if: Token;
            then?: Token;
            // TODO: figure a decent way to represent the if/then + elseif/then pairs to enable a
            // linter to check for the lack of `then` with this AST. maybe copy ESTree's format?
            elseIfs?: Token[];
            else?: Token;
            endIf?: Token;
        },
        readonly condition: Expr.Expression,
        readonly thenBranch: Block,
        readonly elseIfs: ElseIf[],
        readonly elseBranch?: Block
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitIf(this);
    }

    private getEndLocation(): Location {
        if (this.tokens.endIf) {
            return this.tokens.endIf.location;
        } else if (this.elseBranch) {
            return this.elseBranch.location;
        } else if (this.elseIfs.length) {
            return this.elseIfs.at(-1)!.thenBranch.location;
        } else {
            return this.thenBranch.location;
        }
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.if.location.file,
            start: this.tokens.if.location.start,
            end: this.getEndLocation().end,
        };
        return this.cachedLocation;
    }
}

export class Increment implements Statement {
    constructor(readonly value: Expr.Expression, readonly token: Token) {}

    /** The set statement `++`/`--` on a member runs, built once (see `visitIncrement`). */
    declare setter?: DottedSet | IndexedSet;
    /** The value the setter stores, read by its value expression. */
    declare slotValue?: BrsType;

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitIncrement(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.value.location.file,
            start: this.value.location.start,
            end: this.token.location.end,
        };
        return this.cachedLocation;
    }
}

/** The set of all accepted `print` statement separators. */
export namespace PrintSeparator {
    /** Used to indent the current `print` position to the next 16-character-width output zone. */
    export interface Tab extends Token {
        kind: Lexeme.Comma;
    }

    /** Used to insert a single whitespace character at the current `print` position. */
    export interface Space extends Token {
        kind: Lexeme.Semicolon;
    }
}

/**
 * Represents a `print` statement within BrightScript.
 */
export class Print implements Statement {
    /**
     * Creates a new internal representation of a BrightScript `print` statement.
     * @param expressions an array of expressions or `PrintSeparator`s to be
     *                    evaluated and printed.
     */
    constructor(
        readonly tokens: {
            print: Token;
        },
        readonly expressions: (Expr.Expression | Token)[]
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitPrint(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.print.location.file,
            start: this.tokens.print.location.start,
            end: (this.expressions.at(-1) ?? this.tokens.print).location.end,
        };
        return this.cachedLocation;
    }
}

export class Goto implements Statement {
    constructor(
        readonly tokens: {
            goto: Token;
            label: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitGoto(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.goto.location.file,
            start: this.tokens.goto.location.start,
            end: this.tokens.label.location.end,
        };
        return this.cachedLocation;
    }
}

export class Label implements Statement {
    constructor(
        readonly tokens: {
            identifier: Token;
            colon: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        // Label is just a marker, it doesn't produce any value
        return BrsInvalid.Instance;
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.identifier.location.file,
            start: this.tokens.identifier.location.start,
            end: this.tokens.colon.location.end,
        };
        return this.cachedLocation;
    }
}

export class Return implements Statement {
    constructor(
        readonly tokens: {
            return: Token;
        },
        readonly value?: Expr.Expression
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitReturn(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.return.location.file,
            start: this.tokens.return.location.start,
            end: this.value?.location.end ?? this.tokens.return.location.end,
        };
        return this.cachedLocation;
    }
}

export class End implements Statement {
    constructor(
        readonly tokens: {
            end: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        throw new BlockEnd("end-statement", this.tokens.end.location);
    }

    get location() {
        return this.tokens.end.location;
    }
}

export class Stop implements Statement {
    constructor(
        readonly tokens: {
            stop: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitStop(this);
    }

    get location() {
        return this.tokens.stop.location;
    }
}

export class For implements Statement {
    constructor(
        readonly tokens: {
            for: Token;
            to: Token;
            step?: Token;
            endFor: Token;
        },
        readonly counterDeclaration: Assignment,
        readonly finalValue: Expr.Expression,
        readonly increment: Expr.Expression,
        readonly body: Block
    ) {}

    /** The loop counter as a variable expression, built once (see `visitFor`). */
    declare counterVariable?: Expr.Variable;
    /** The counter's step statement, built for the last increment the loop ran with. */
    declare step?: { increment: BrsType & { getValue(): any }; statement: Assignment };

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitFor(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.for.location.file,
            start: this.tokens.for.location.start,
            end: this.tokens.endFor.location.end,
        };
        return this.cachedLocation;
    }
}

export class ForEach implements Statement {
    constructor(
        readonly tokens: {
            forEach: Token;
            in: Token;
            endFor: Token;
        },
        readonly item: Token,
        readonly target: Expr.Expression,
        readonly body: Block
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitForEach(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.forEach.location.file,
            start: this.tokens.forEach.location.start,
            end: this.tokens.endFor.location.end,
        };
        return this.cachedLocation;
    }
}

export class While implements Statement {
    constructor(
        readonly tokens: {
            while: Token;
            endWhile: Token;
        },
        readonly condition: Expr.Expression,
        readonly body: Block
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitWhile(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.while.location.file,
            start: this.tokens.while.location.start,
            end: this.tokens.endWhile.location.end,
        };
        return this.cachedLocation;
    }
}

export class DottedSet implements Statement {
    constructor(readonly obj: Expr.Expression, readonly name: Identifier, readonly value: Expr.Expression) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitDottedSet(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.obj.location.file,
            start: this.obj.location.start,
            end: this.value.location.end,
        };
        return this.cachedLocation;
    }
}

export class IndexedSet implements Statement {
    constructor(
        readonly obj: Expr.Expression,
        readonly indexes: Expr.Expression[],
        readonly value: Expr.Expression,
        readonly closingSquare: Token
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitIndexedSet(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.obj.location.file,
            start: this.obj.location.start,
            end: this.value.location.end,
        };
        return this.cachedLocation;
    }
}

export class Library implements Statement {
    constructor(
        readonly tokens: {
            library: Token;
            filePath: Token | undefined;
        }
    ) {}
    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitLibrary(this);
    }

    get location() {
        return {
            file: this.tokens.library.location.file,
            start: this.tokens.library.location.start,
            end: this.tokens.filePath ? this.tokens.filePath.location.end : this.tokens.library.location.end,
        };
    }
}

export class TryCatch implements Statement {
    constructor(
        readonly tryBlock: Block,
        readonly catchBlock: Block,
        readonly errorBinding: Expr.Variable,
        readonly tokens: {
            try: Token;
            catch: Token;
            endtry: Token;
        }
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitTryCatch(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.try.location.file,
            start: this.tokens.try.location.start,
            end: this.tokens.endtry.location.end,
        };
        return this.cachedLocation;
    }
}

export class Throw implements Statement {
    constructor(
        readonly tokens: {
            throw: Token;
        },
        readonly value: Expr.Expression
    ) {}

    accept<R>(visitor: Visitor<R>): ExecResult {
        return visitor.visitThrow(this);
    }

    private declare cachedLocation?: Location;
    get location() {
        this.cachedLocation ??= {
            file: this.tokens.throw.location.file,
            start: this.tokens.throw.location.start,
            end: this.value?.location.end ?? this.tokens.throw.location.end,
        };
        return this.cachedLocation;
    }
}
