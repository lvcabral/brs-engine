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
    RoBoolean,
    RoFloat,
    RoInt,
    RoInvalid,
    RoString,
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
        <function name="dynamicValue" />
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

function dynamicValue(kind as string) as dynamic
    if kind = "int" then return 10
    if kind = "float" then return 1.25!
    if kind = "string" then return "raw"
    return invalid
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

    test("as Integer returning Float truncates to Int32", () => {
        const pos = callFunc(node, "floatAsInt");
        expect(pos).toBeInstanceOf(Int32);
        expect(pos.kind).toBe(ValueKind.Int32);
        expect(pos.getValue()).toBe(3);

        const neg = callFunc(node, "negFloatAsInt");
        expect(neg).toBeInstanceOf(Int32);
        expect(neg.kind).toBe(ValueKind.Int32);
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

    test("as Object returning primitives boxes them into wrapper components", () => {
        const intObj = callFunc(node, "intAsObject");
        expect(intObj).toBeInstanceOf(RoInt);
        expect(intObj.getComponentName()).toBe("roInt");
        expect(intObj.unbox().getValue()).toBe(7);

        const floatObj = callFunc(node, "floatAsObject");
        expect(floatObj).toBeInstanceOf(RoFloat);
        expect(floatObj.getComponentName()).toBe("roFloat");
        expect(floatObj.unbox().getValue()).toBe(2.5);

        const boolObj = callFunc(node, "boolAsObject");
        expect(boolObj).toBeInstanceOf(RoBoolean);
        expect(boolObj.getComponentName()).toBe("roBoolean");
        expect(boolObj.unbox().toBoolean()).toBe(true);

        const strObj = callFunc(node, "stringAsObject");
        expect(strObj).toBeInstanceOf(RoString);
        expect(strObj.getComponentName()).toBe("roString");
        expect(strObj.unbox().getValue()).toBe("abc");

        const invObj = callFunc(node, "invalidAsObject");
        expect(invObj).toBeInstanceOf(RoInvalid);
        expect(invObj.getComponentName()).toBe("roInvalid");
        expect(invObj.unbox()).toBe(BrsInvalid.Instance);
    });

    test("as Dynamic preserves the original value type", () => {
        const intVal = callFunc(node, "dynamicValue", new BrsString("int"));
        expect(intVal).toBeInstanceOf(Int32);
        expect(intVal.kind).toBe(ValueKind.Int32);
        expect(intVal.getValue()).toBe(10);

        const floatVal = callFunc(node, "dynamicValue", new BrsString("float"));
        expect(floatVal).toBeInstanceOf(Float);
        expect(floatVal.kind).toBe(ValueKind.Float);
        expect(floatVal.getValue()).toBe(1.25);

        const strVal = callFunc(node, "dynamicValue", new BrsString("string"));
        expect(strVal).toBeInstanceOf(BrsString);
        expect(strVal.kind).toBe(ValueKind.String);
        expect(strVal.getValue()).toBe("raw");

        const invVal = callFunc(node, "dynamicValue", new BrsString("other"));
        expect(invVal).toBe(BrsInvalid.Instance);
        expect(invVal.kind).toBe(ValueKind.Invalid);
    });

    test("sub and as Void return Invalid and reject returning a value", () => {
        const subResult = callFunc(node, "voidSub");
        expect(subResult).toBe(BrsInvalid.Instance);
        expect(subResult.kind).toBe(ValueKind.Invalid);

        const funcResult = callFunc(node, "voidFunc");
        expect(funcResult).toBe(BrsInvalid.Instance);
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
