const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { Task, sgRoot, createNode, getComponentDefinitionMap, setupInterpreterWithSubEnvs } = scenegraph;
const {
    BrsBoolean,
    BrsDevice,
    BrsInvalid,
    BrsString,
    Double,
    Float,
    Int32,
    Int64,
    Interpreter,
    RoInt,
    RuntimeError,
    SharedObject,
    TypeMismatch,
    ValueKind,
} = core;

const COMPONENTS = {
    "ReturnTypes.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="ReturnTypes" extends="Node">
    <interface>
        <function name="intAsFloat" />
        <function name="intAsDouble" />
        <function name="floatAsDouble" />
        <function name="floatAsInt" />
        <function name="negFloatAsInt" />
        <function name="intAsLong" />
        <function name="numAsBool" />
        <function name="intAsObject" />
        <function name="floatAsObject" />
        <function name="boolAsObject" />
        <function name="stringAsObject" />
        <function name="invalidAsObject" />
        <function name="dynamicInt" />
        <function name="dynamicFloat" />
        <function name="dynamicString" />
        <function name="boxedAsObject" />
        <function name="trueAsBool" />
        <function name="typeNames" />
        <function name="useResult" />
        <function name="voidSub" />
        <function name="voidFunc" />
        <function name="voidReturnValue" />
        <function name="branchReturn" />
        <function name="forReturn" />
        <function name="whileReturn" />
        <function name="badStringReturn" />
        <function name="catchBadString" />
    </interface>
    <script type="text/brightscript" uri="pkg:/components/ReturnTypes.brs" />
</component>`,
    "ReturnTypes.brs": `function intAsFloat() as float
    return 5
end function

function intAsDouble() as double
    return 5
end function

function floatAsDouble() as double
    return 1.5!
end function

function floatAsInt() as integer
    return 3.9!
end function

function negFloatAsInt() as integer
    return -1.9!
end function

function intAsLong() as longinteger
    return 42
end function

function numAsBool(n as integer) as boolean
    return n
end function

function intAsObject() as object
    return 7
end function

function floatAsObject() as object
    return 2.5!
end function

function boolAsObject() as object
    return true
end function

function stringAsObject() as object
    return "abc"
end function

function invalidAsObject() as object
    return invalid
end function

function dynamicInt() as dynamic
    return 10
end function

function dynamicFloat() as dynamic
    return 1.25!
end function

function dynamicString() as dynamic
    return "raw"
end function

function boxedAsObject() as object
    return Box(1.5!)
end function

function trueAsBool() as boolean
    return true
end function

function names(x) as string
    return type(x) + "/" + type(x, 3)
end function

function typeNames(name as string) as string
    return names(m.top.callFunc(name))
end function

function floatParam(x as float) as string
    return names(x)
end function

function boolParam(x as boolean) as string
    return names(x)
end function

function floatReturn(x) as float
    return x
end function

function boolReturn(x) as boolean
    return x
end function

function useResult(name as string) as string
    x = m.top.callFunc(name)
    list = [0]
    list[0] = x
    result = names(list[0])
    if type(x) = "roFloat" then return result + "|" + floatParam(x) + "|" + names(floatReturn(x))
    if type(x) = "roBoolean" then return result + "|" + boolParam(x) + "|" + names(boolReturn(x))
    return result
end function

sub voidSub()
    return
end sub

function voidFunc() as void
end function

sub voidReturnValue()
    return 1
end sub

function branchReturn(flag as boolean) as float
    if flag then
        return 3
    else
        return 9
    end if
end function

function forReturn() as double
    for i = 0 to 3
        if i = 2 then
            return i
        end if
    end for
    return 0
end function

function whileReturn() as boolean
    n = 0
    while n < 3
        n = n + 1
        if n = 2 then
            return n
        end if
    end while
    return 0
end function

function badStringReturn() as string
    return 42
end function

function catchBadString() as object
    try
        m.top.callFunc("badStringReturn")
        return { caught: false }
    catch e
        return { caught: true, number: e.number, message: e.message }
    end try
end function`,
};

describe("callFunc return-type coercion", () => {
    let interpreter;
    let definitions;
    let node;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        BrsDevice.fileSystem.mkdirSync("pkg:/components");
        for (const [name, text] of Object.entries(COMPONENTS)) {
            BrsDevice.fileSystem.writeFileSync(`pkg:/components/${name}`, text);
        }
    });

    beforeEach(() => {
        interpreter = new Interpreter();
        definitions = getComponentDefinitionMap(BrsDevice.fileSystem);
        setupInterpreterWithSubEnvs(interpreter, definitions, new Map());
        sgRoot.setNodeDefMap(definitions);
        sgRoot.setInterpreter(interpreter);
        sgRoot.setCurrentThread(0);
        node = createNode("ReturnTypes", interpreter);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        sgRoot.setNodeDefMap(new Map());
        sgRoot.setCurrentThread(0);
    });

    function callFunc(target, name, ...args) {
        return interpreter.call(
            target.getMethod("callfunc"),
            [new BrsString(name), ...args],
            target.m,
            interpreter.location
        );
    }

    test("as Float returning an Integer literal returns Float", () => {
        const result = callFunc(node, "intAsFloat");
        expect(result).toBeInstanceOf(Float);
        expect(result.kind).toBe(ValueKind.Float);
        expect(result.getValue()).toBe(5);
    });

    test("as Double returning Integer and Float returns Double", () => {
        const fromInt = callFunc(node, "intAsDouble");
        expect(fromInt).toBeInstanceOf(Double);
        expect(fromInt.kind).toBe(ValueKind.Double);
        expect(fromInt.getValue()).toBe(5);

        const fromFloat = callFunc(node, "floatAsDouble");
        expect(fromFloat).toBeInstanceOf(Double);
        expect(fromFloat.kind).toBe(ValueKind.Double);
        expect(fromFloat.getValue()).toBe(1.5);
    });

    test("as Integer returning Float truncates to a boxed Integer", () => {
        const pos = callFunc(node, "floatAsInt");
        expect(pos).toBeInstanceOf(RoInt);
        expect(pos.getValue()).toBe(3);

        const neg = callFunc(node, "negFloatAsInt");
        expect(neg).toBeInstanceOf(RoInt);
        expect(neg.getValue()).toBe(-1);
    });

    test("as LongInteger returning Integer returns Int64", () => {
        const result = callFunc(node, "intAsLong");
        expect(result).toBeInstanceOf(Int64);
        expect(result.kind).toBe(ValueKind.Int64);
        expect(result.getValue().toString()).toBe("42");
    });

    test("as Boolean returning a number returns BrsBoolean", () => {
        const truthy = callFunc(node, "numAsBool", new Int32(1));
        expect(truthy).toBeInstanceOf(BrsBoolean);
        expect(truthy.kind).toBe(ValueKind.Boolean);
        expect(truthy.toBoolean()).toBe(true);

        const falsy = callFunc(node, "numAsBool", new Int32(0));
        expect(falsy).toBeInstanceOf(BrsBoolean);
        expect(falsy.kind).toBe(ValueKind.Boolean);
        expect(falsy.toBoolean()).toBe(false);
    });

    test("results report the device's type names, whatever return type is declared", () => {
        // [function, type(x), type(x, 3)]
        const cases = [
            ["floatAsInt", "roInt", "roInt"],
            ["intAsObject", "roInt", "roInt"],
            ["dynamicInt", "roInt", "roInt"],
            ["intAsFloat", "roFloat", "Float"],
            ["floatAsObject", "roFloat", "Float"],
            ["dynamicFloat", "roFloat", "Float"],
            ["boxedAsObject", "roFloat", "Float"],
            ["trueAsBool", "roBoolean", "Boolean"],
            ["boolAsObject", "roBoolean", "Boolean"],
            ["stringAsObject", "roString", "roString"],
            ["dynamicString", "roString", "roString"],
            ["invalidAsObject", "roInvalid", "Invalid"],
            ["voidSub", "roInvalid", "Invalid"],
            ["intAsDouble", "Double", "Double"],
            ["intAsLong", "LongInteger", "LongInteger"],
            ["notDeclared", "Invalid", "Invalid"],
        ];
        for (const [name, plain, version3] of cases) {
            const names = callFunc(node, "typeNames", new BrsString(name)).unbox().getValue();
            expect(`${name}: ${names}`).toBe(`${name}: ${plain}/${version3}`);
        }
    });

    test("a result keeps its type name in a list, and drops it in a typed parameter or return", () => {
        const use = (name) => callFunc(node, "useResult", new BrsString(name)).unbox().getValue();
        // assigned by index | typed parameter | typed return
        expect(use("intAsFloat")).toBe("roFloat/Float|Float/Float|Float/Float");
        expect(use("trueAsBool")).toBe("roBoolean/Boolean|Boolean/Boolean|Boolean/Boolean");
        expect(use("invalidAsObject")).toBe("roInvalid/Invalid");
    });

    test("sub and as Void return Invalid and reject returning a value", () => {
        const subResult = callFunc(node, "voidSub");
        expect(subResult).toBe(BrsInvalid.Legacy);
        expect(subResult.kind).toBe(ValueKind.Invalid);

        const funcResult = callFunc(node, "voidFunc");
        expect(funcResult).toBe(BrsInvalid.Legacy);
        expect(funcResult.kind).toBe(ValueKind.Invalid);

        expect(() => callFunc(node, "voidReturnValue")).toThrow(RuntimeError);
    });

    test("return inside if, for, and while branches is coerced", () => {
        const ifTrue = callFunc(node, "branchReturn", BrsBoolean.True);
        expect(ifTrue).toBeInstanceOf(Float);
        expect(ifTrue.kind).toBe(ValueKind.Float);
        expect(ifTrue.getValue()).toBe(3);

        const ifFalse = callFunc(node, "branchReturn", BrsBoolean.False);
        expect(ifFalse).toBeInstanceOf(Float);
        expect(ifFalse.kind).toBe(ValueKind.Float);
        expect(ifFalse.getValue()).toBe(9);

        const fromFor = callFunc(node, "forReturn");
        expect(fromFor).toBeInstanceOf(Double);
        expect(fromFor.kind).toBe(ValueKind.Double);
        expect(fromFor.getValue()).toBe(2);

        const fromWhile = callFunc(node, "whileReturn");
        expect(fromWhile).toBeInstanceOf(BrsBoolean);
        expect(fromWhile.kind).toBe(ValueKind.Boolean);
        expect(fromWhile.toBoolean()).toBe(true);
    });

    test("uncastable return raises TypeMismatch", () => {
        expect(() => callFunc(node, "badStringReturn")).toThrow(TypeMismatch);
    });

    test("try/catch around callFunc catches uncastable return and leaves stack and location clean", () => {
        const stackDepthBefore = interpreter.stackCopy.length;
        const locationBefore = interpreter.location;
        const caught = callFunc(node, "catchBadString");

        const wasCaught = caught.get(new BrsString("caught"));
        expect(wasCaught).toBeInstanceOf(BrsBoolean);
        expect(wasCaught.kind).toBe(ValueKind.Boolean);
        expect(wasCaught.toBoolean()).toBe(true);
        expect(caught.get(new BrsString("message")).getValue()).toMatch(/Type Mismatch/i);
        expect(interpreter.stackCopy.length).toBe(stackDepthBefore);
        expect(interpreter.location).toBe(locationBefore);
    });

    test("cross-thread Task callFunc reply keeps existing transport behavior", () => {
        const task = new Task([], "ReturnTask");
        task.active = true;
        task.threadId = 1;
        task.inThread = true;
        const callBack = new SharedObject();
        task.setCallBackBuffer(callBack.getBuffer());

        const cases = [
            { fn: "floatAsInt", expectedClass: Int32, expectedKind: ValueKind.Int32, expectedValue: 3 },
            {
                fn: "numAsBool",
                args: [1],
                expectedClass: BrsBoolean,
                expectedKind: ValueKind.Boolean,
                expectedValue: true,
            },
            { fn: "intAsFloat", expectedClass: Int32, expectedKind: ValueKind.Int32, expectedValue: 5 },
        ];

        for (let i = 0; i < cases.length; i++) {
            const c = cases[i];
            const requestId = 20 + i;
            task.handleMethodCallRequest(node, {
                id: 0,
                action: "call",
                type: node.syncType,
                address: node.address,
                key: "callFunc",
                value: {
                    host: node.address,
                    args: c.args ? [c.fn, ...c.args] : [c.fn],
                },
                requestId,
                direct: true,
            });

            task.inThread = false;
            task.fanoutBuffer = new SharedObject();
            task.syncRequestId = requestId;
            const result = task.requestTaskMethodCall(node.syncType, node.address, "callFunc", { args: [] });
            task.inThread = true;

            expect(result).toBeInstanceOf(c.expectedClass);
            expect(result.kind).toBe(c.expectedKind);
            if (c.expectedClass === BrsBoolean) {
                expect(result.toBoolean()).toBe(c.expectedValue);
            } else {
                expect(result.getValue()).toBe(c.expectedValue);
            }
        }
    });
});
