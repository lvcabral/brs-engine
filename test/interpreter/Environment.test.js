const brs = require("../../packages/node/bin/brs.node");
const { Environment, Scope, Lexeme } = brs;
const { BrsString, RoAssociativeArray, Int32 } = brs.types;

describe("Environment", () => {
    let env;
    let lineNumber;

    /** Creates an identifier with the given text. */
    let identifier = (text) => ({ kind: Lexeme.Identifier, text: text, line: lineNumber++ });

    beforeEach(() => {
        env = new Environment(new RoAssociativeArray([]));
        lineNumber = 0;
    });

    it("gets and sets from Function scope", () => {
        let val = new BrsString("functionScope");
        env.define(Scope.Function, "foo", val);

        expect(env.get(identifier("foo"))).toBe(val);
    });

    it("gets and sets from Module scope", () => {
        let val = new BrsString("moduleScope");
        env.define(Scope.Module, "foo", val);

        expect(env.get(identifier("foo"))).toBe(val);
    });

    it("gets and sets from Module scope", () => {
        let val = new BrsString("globalScope");
        env.define(Scope.Global, "foo", val);

        expect(env.get(identifier("foo"))).toBe(val);
    });

    it("gets and sets an m pointer", () => {
        let newM = new RoAssociativeArray([{ name: new BrsString("id"), value: new Int32(1738) }]);
        env.define(Scope.Function, "m", newM);

        expect(env.get(identifier("m"))).toBe(newM);
    });

    it("moves the m variable's reference to the new m pointer", () => {
        const oldM = new RoAssociativeArray([]);
        const newM = new RoAssociativeArray([]);
        env = new Environment(oldM);
        env.setM(newM);
        expect([oldM.getReferenceCount(), newM.getReferenceCount()]).toEqual([0, 1]);

        // the variable keeps the old one, and so does the reference
        env.setM(oldM, false);
        expect([oldM.getReferenceCount(), newM.getReferenceCount()]).toEqual([0, 1]);

        env.removeReferences();
        expect(newM.getReferenceCount()).toBe(0);
    });

    it("gets and sets root m pointer", () => {
        let newM = new RoAssociativeArray([{ name: new BrsString("id"), value: new Int32(1738) }]);
        env.setRootM(newM);

        expect(env.getRootM()).toBe(newM);
    });

    it("gets and sets from Mock scope", () => {
        let val = new BrsString("mockScope");
        env.define(Scope.Mock, "_brs_", val);

        expect(env.get(identifier("_brs_"))).toBe(val);
    });

    it("gets the current line number", () => {
        let lineNum = {
            kind: Lexeme.Identifier,
            text: "line_num",
            isReserved: true,
            location: {
                file: "does-not-exist.brs",
                start: {
                    line: 13,
                    column: 0,
                },
                end: {
                    line: 13,
                    column: 9,
                },
            },
        };

        expect(env.get(lineNum)).toEqual(new Int32(13));
    });

    it("checks all sources for existence", () => {
        let foo = new BrsString("function scope");
        let bar = new BrsString("module scope");
        let baz = new BrsString("global scope");
        let rah = new BrsString("mock scope");

        env.define(Scope.Function, "foo", foo);
        env.define(Scope.Module, "bar", bar);
        env.define(Scope.Global, "baz", baz);
        env.define(Scope.Mock, "rah", rah);

        expect(env.has(identifier("m"))).toBe(true);

        expect(env.has(identifier("foo"))).toBe(true);
        expect(env.has(identifier("bar"))).toBe(true);
        expect(env.has(identifier("baz"))).toBe(true);
        expect(env.has(identifier("rah"))).toBe(true);
    });

    it("removes only from Function scope", () => {
        let foo = new BrsString("function scope");
        let bar = new BrsString("module scope");
        let baz = new BrsString("global scope");
        let rah = new BrsString("mock scope");

        env.define(Scope.Function, "foo", foo);
        env.define(Scope.Module, "bar", bar);
        env.define(Scope.Global, "baz", baz);
        env.define(Scope.Mock, "rah", rah);

        env.remove("foo");
        env.remove("bar");
        env.remove("baz");
        env.remove("rah");

        expect(env.has(identifier("foo"))).toBe(false);
        expect(env.has(identifier("bar"))).toBe(true);
        expect(env.has(identifier("baz"))).toBe(true);
        expect(env.has(identifier("rah"))).toBe(true);
    });

    it("creates sub-environments without Function-scoped variables", () => {
        env.define(Scope.Function, "funcScoped", new BrsString("funcScoped"));
        env.define(Scope.Module, "moduleScoped", new BrsString("module-scoped"));
        env.define(Scope.Global, "globalScoped", new BrsString("global-scoped"));
        env.define(Scope.Mock, "mockScoped", new BrsString("mock-scoped"));
        env.setM(new RoAssociativeArray([{ name: new BrsString("id"), value: new Int32(679) }]));

        let subEnv = env.createSubEnvironment();

        expect(subEnv.has(identifier("funcScoped"))).toBe(false);
        expect(subEnv.has(identifier("moduleScoped"))).toBe(true);
        expect(subEnv.has(identifier("globalScoped"))).toBe(true);
        expect(subEnv.has(identifier("m"))).toBe(true);
        expect(subEnv.has(identifier("mockScoped"))).toBe(true);
    });

    it("maintains root-m scope between subenvironments", () => {
        let rootM = new RoAssociativeArray([]);
        env = new Environment(new RoAssociativeArray([]), rootM);

        expect(env.getRootM()).toBe(env.createSubEnvironment().getRootM());
    });

    it("looks a variable up without throwing when it isn't defined", () => {
        const val = new BrsString("functionScope");
        env.define(Scope.Function, "Foo", val);
        expect(env.lookup(identifier("foo"))).toBe(val);
        expect(env.lookup(identifier("missing"))).toBeUndefined();
        expect(() => env.get(identifier("missing"))).toThrow("Undefined variable 'missing'");
    });

    it("looks up the function scope first, then the module scope, then the global scope", () => {
        const [fn, mod, glob] = [new BrsString("function"), new BrsString("module"), new BrsString("global")];
        env.define(Scope.Global, "x", glob);
        expect(env.lookup(identifier("x"))).toBe(glob);
        env.define(Scope.Module, "x", mod);
        expect(env.lookup(identifier("x"))).toBe(mod);
        env.define(Scope.Function, "x", fn);
        expect(env.lookup(identifier("x"))).toBe(fn);
    });

    it("shares the module and global scopes with sub-environments, unless asked for a new module scope", () => {
        const subEnv = env.createSubEnvironment();
        const location = { file: "later.brs", start: { line: 1, column: 0 }, end: { line: 1, column: 5 } };
        subEnv.define(Scope.Module, "later", new BrsString("later"), location);
        subEnv.define(Scope.Global, "everywhere", new BrsString("everywhere"));
        expect(env.has(identifier("later"))).toBe(true);
        expect(env.getDefinedLocation("later")).toBe(location);

        const isolated = env.createSubEnvironment(false);
        expect(isolated.has(identifier("later"))).toBe(false);
        expect(isolated.has(identifier("everywhere"))).toBe(true);
        isolated.define(Scope.Module, "own", new BrsString("own"));
        expect(env.has(identifier("own"))).toBe(false);
    });

    it("checks only the scopes it's given", () => {
        env.define(Scope.Module, "mod", new BrsString("module"));
        expect(env.has(identifier("mod"), [Scope.Module])).toBe(true);
        expect(env.has(identifier("mod"), [Scope.Function, Scope.Global])).toBe(false);
        expect(env.has(identifier("M"), [Scope.Global])).toBe(true);
    });
});
