const { execute, createMockStreams, resourceFile, allArgs } = require("./E2ETests");
const fakeTimer = require("@sinonjs/fake-timers");
const fs = require("fs");
const path = require("path");

describe("end to end brightscript functions", () => {
    let outputStreams;
    let clock;
    const OLD_ENV = process.env;

    beforeAll(() => {
        outputStreams = createMockStreams();
        outputStreams.root = __dirname + "/resources";
    });

    beforeEach(() => {
        clock = fakeTimer.install({ now: 1547072370937, toFake: ["Date", "performance"] });
        process.env = { ...OLD_ENV };
    });

    afterEach(() => {
        clock.uninstall();
        vi.clearAllMocks();
    });

    afterAll(() => {
        vi.restoreAllMocks();
        process.env = OLD_ENV;
    });

    test("components/roArray.brs", async () => {
        await execute([resourceFile("components", "roArray.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "array length:  4",
            "last element: sit",
            "first element: lorem",
            "can delete elements: true",
            "can empty itself: true",
            "array length:  5",
            "array capacity:  5",
            "no change after push:  5",
            "can empty itself: true",
            "same capacity after clear:  5",
            "camel,duck,elephant",
            "camel,duck",
            "bison,camel,duck,elephant",
            "duck,elephant",
            "camel,duck",
            "ant,bison,camel,duck,elephant",
        ]);
    });

    test("components/roAssociativeArray.brs", async () => {
        await execute([resourceFile("components", "roAssociativeArray.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "AA size:  3",
            "AA keys size:  3",
            "AA items size:  3",
            "can delete elements: true",
            "can look up elements: true",
            "can look up elements (brackets): true",
            "can case insensitive look up elements: true",
            "can check for existence: true",
            "items() example key: bar",
            "items() example value:  5",
            "key is not found if sensitive mode is enabledfalse",
            "key exits with correct casingvalue1",
            "lookup uses mode case toovalue1",
            "lookupCI ignore mode casevalue1",
            "can empty itself: true",
            "saved key: DD",
            "saved key after accessing by dot: dd",
            "saved key after accessing by index: Dd",
            "AA keys size:  1",
            "values() count:  3",
            "values() in key order: Los Angeles, Chicago, New York",
            "missing items reads invalid: true",
            "missing keys reads invalid: true",
            "items() still callable:  2",
            "key bracket call still works: passed",
            "methods in bracket returns invalid: invalid",
            "methods in bracket raise error: Function Call Operator ( ) attempted on non-function.",
        ]);
    });

    test("components/ifEnum.brs", async () => {
        await execute([resourceFile("components", "ifEnum.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "testing roArray ifEnum",
            "isNext Not Empty:true",
            "isEmpty:true",
            "isNext Empty:false",
            "isNext before Reset:true",
            "isNext after Reset:true",
            "a",
            "b",
            "c",
            "c", // read again: Unshift with the enumeration on the last entry (dim-probe, unshiftPushed)
            "testing Linked List",
            "isEmpty = true",
            "isNext Empty = false",
            "getIndex() invalid",
            "next() invalid",
            "isEmpty = false",
            "isNext before Reset = false",
            "isNext after ResetIndex() = false",
            "isNext after Reset() = true",
            "a",
            "b",
            "c",
            "d",
            "c",
            "isNext = true",
            "a",
            "b",
            "c",
            "d",
            "testing AA ifEnum",
            "isNext before Reset:true",
            "isNext after Reset:true",
            "a",
            "b",
            "c",
            "d",
            "9",
            "x",
            "isEmpty:false",
            "isNext Empty:false",
            "isNext before Reset:true",
            "isNext after Reset:true",
            "a",
            "b",
            "c",
            "Reset()",
            "a",
            "b",
            "c",
            "d",
            "x",
            "9",
        ]);
    });

    test("components/ifArraySizeInfo.brs", async () => {
        await execute([resourceFile("components", "ifArraySizeInfo.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "roByteArray -------> isResizable = false",
            "start count: 0 capacity: 4000",
            "end count: 4000 capacity: 4000",
            "roByteArray -------> isResizable = true",
            "start count: 0 capacity: 0",
            "count: 1 capacity: 16 diff: 16",
            "count: 17 capacity: 32 diff: 16",
            "count: 33 capacity: 48 diff: 16",
            "count: 49 capacity: 64 diff: 16",
            "count: 65 capacity: 80 diff: 16",
            "count: 81 capacity: 100 diff: 20",
            "count: 101 capacity: 125 diff: 25",
            "count: 126 capacity: 156 diff: 31",
            "count: 157 capacity: 195 diff: 39",
            "count: 196 capacity: 243 diff: 48",
            "count: 244 capacity: 303 diff: 60",
            "count: 304 capacity: 378 diff: 75",
            "count: 379 capacity: 472 diff: 94",
            "count: 473 capacity: 590 diff: 118",
            "count: 591 capacity: 737 diff: 147",
            "count: 738 capacity: 921 diff: 184",
            "count: 922 capacity: 1151 diff: 230",
            "count: 1152 capacity: 1438 diff: 287",
            "count: 1439 capacity: 1797 diff: 359",
            "count: 1798 capacity: 2246 diff: 449",
            "count: 2247 capacity: 2807 diff: 561",
            "count: 2808 capacity: 3508 diff: 701",
            "count: 3509 capacity: 4385 diff: 877",
            "end count: 4001 capacity: 4385",
            "roArray -------> isResizable = false",
            "start count: 0 capacity: 4000",
            "end count: 4000 capacity: 4000",
            "roArray -------> isResizable = true",
            "start count: 0 capacity: 1",
            "count: 2 capacity: 11 diff: 10",
            "count: 12 capacity: 21 diff: 10",
            "count: 22 capacity: 31 diff: 10",
            "count: 32 capacity: 41 diff: 10",
            "count: 42 capacity: 51 diff: 10",
            "count: 52 capacity: 63 diff: 12",
            "count: 64 capacity: 78 diff: 15",
            "count: 79 capacity: 97 diff: 19",
            "count: 98 capacity: 121 diff: 24",
            "count: 122 capacity: 151 diff: 30",
            "count: 152 capacity: 188 diff: 37",
            "count: 189 capacity: 235 diff: 47",
            "count: 236 capacity: 293 diff: 58",
            "count: 294 capacity: 366 diff: 73",
            "count: 367 capacity: 457 diff: 91",
            "count: 458 capacity: 571 diff: 114",
            "count: 572 capacity: 713 diff: 142",
            "count: 714 capacity: 891 diff: 178",
            "count: 892 capacity: 1113 diff: 222",
            "count: 1114 capacity: 1391 diff: 278",
            "count: 1392 capacity: 1738 diff: 347",
            "count: 1739 capacity: 2172 diff: 434",
            "count: 2173 capacity: 2715 diff: 543",
            "count: 2716 capacity: 3393 diff: 678",
            "count: 3394 capacity: 4241 diff: 848",
            "end count: 4001 capacity: 4241",
            "true",
            " 4000",
            "true",
            " 4000",
            "false",
            " 4000",
            "true",
            " 4241",
            "true",
            " 9000",
        ]);
    });

    test("components/roByteArray.brs", async () => {
        await execute([resourceFile("components", "roByteArray.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            " 461707669",
            "0x1b851995",
            "00FFD80100FF",
            "true",
            "00FFD80100FF",
            "count: 0 capacity: 0",
            "count: 1 capacity: 16 diff: 16",
            "count: 17 capacity: 32 diff: 16",
            "count: 33 capacity: 48 diff: 16",
            "count: 49 capacity: 72 diff: 24",
            "count: 73 capacity: 108 diff: 36",
            "count: 109 capacity: 162 diff: 54",
            "count: 163 capacity: 243 diff: 81",
            "count: 244 capacity: 364 diff: 121",
            "count: 365 capacity: 546 diff: 182",
            "count: 547 capacity: 819 diff: 273",
            "count: 820 capacity: 1228 diff: 409",
            "count: 1229 capacity: 1842 diff: 614",
            "count: 1843 capacity: 2763 diff: 921",
            "count: 2764 capacity: 4144 diff: 1381",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            `!"#$%&'()*❤`,
            "can empty itself: true capacity: 13",
            "BA count: 4001 capacity: 4144",
            "BA count: 4 capacity: 4144",
            "count: 0 capacity: 0 resizable: true new",
            "count: 4 capacity: 4 resizable: true fromHexString",
            "count: 4 capacity: 5 resizable: false setResize, 5, false",
            "count: 4 capacity: 7 resizable: false setResize, 7, false",
            "count: 1 capacity: 1 resizable: false bnw.setResize, 1, false",
            "count: 1 capacity: 1 resizable: false bnw.fromHex() 5",
            "count: 1 capacity: 3 resizable: true bnw.setResize, 3, true",
            "count: 7 capacity: 21 resizable: true bnw setup",
            "count: 4 capacity: 7 resizable: false append",
            "count: 5 capacity: 7 resizable: false push",
            "count: 6 capacity: 7 resizable: false push",
            "count: 7 capacity: 7 resizable: false push",
            "count: 7 capacity: 7 resizable: false push",
            "count: 7 capacity: 7 resizable: false unshift",
            "count: 7 capacity: 7 resizable: false append",
            "count: 7 capacity: 7 resizable: false append",
            "count: 2 capacity: 7 resizable: false 5 pop()",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
            "true",
        ]);
    });

    test("components/collection-index.brs", async () => {
        await execute([resourceFile("components", "collection-index.brs")], outputStreams);

        // Device trace: test/simulator/probes/collection-index-probe/device-trace.txt
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "PROBE|start",
            "PROBE|read|ba|int-1|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|float-1.9|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|double-1.9|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|long-1|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|boxInt-1|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|boxFloat-1.9|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|boxDouble-1.9|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|boxLong-1|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|int-neg1|idx=Invalid|entry=Invalid",
            "PROBE|read|ba|float-neg0.5|idx=Integer:10|entry=Integer:10",
            "PROBE|read|ba|float-neg1.5|idx=Invalid|entry=Invalid",
            "PROBE|read|ba|int-3|idx=Invalid|entry=Invalid",
            "PROBE|read|ba|long-big|idx=Integer:20|entry=Integer:20",
            "PROBE|read|ba|double-big|idx=Invalid|entry=Invalid",
            "PROBE|write|ba|int-1|idx|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|int-1|entry|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|float-1.9|idx|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|float-1.9|entry|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|double-1.9|idx|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|double-1.9|entry|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|long-1|idx|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|long-1|entry|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|boxLong-1|idx|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|write|ba|boxLong-1|entry|count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|read|arr|int-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|float-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|double-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|long-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|boxInt-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|boxFloat-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|boxDouble-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|boxLong-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|int-neg1|idx=Invalid|entry=Invalid",
            "PROBE|read|arr|float-neg0.5|idx=roInteger:10|entry=roInteger:10",
            "PROBE|read|arr|float-neg1.5|idx=Invalid|entry=Invalid",
            "PROBE|read|arr|int-3|idx=Invalid|entry=Invalid",
            "PROBE|read|arr|long-big|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|arr|double-big|idx=Invalid|entry=Invalid",
            "PROBE|write|arr|int-1|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|arr|int-1|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|arr|float-1.9|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|arr|float-1.9|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|arr|double-1.9|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|arr|double-1.9|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|arr|long-1|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|arr|long-1|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|arr|boxLong-1|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|arr|boxLong-1|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|read|list|int-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|float-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|double-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|long-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|boxInt-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|boxFloat-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|boxDouble-1.9|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|boxLong-1|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|int-neg1|idx=Invalid|entry=Invalid",
            "PROBE|read|list|float-neg0.5|idx=roInteger:10|entry=roInteger:10",
            "PROBE|read|list|float-neg1.5|idx=Invalid|entry=Invalid",
            "PROBE|read|list|int-3|idx=Invalid|entry=Invalid",
            "PROBE|read|list|long-big|idx=roInteger:20|entry=roInteger:20",
            "PROBE|read|list|double-big|idx=Invalid|entry=Invalid",
            "PROBE|write|list|int-1|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|list|int-1|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|list|float-1.9|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|list|float-1.9|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|list|double-1.9|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|list|double-1.9|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|list|long-1|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|list|long-1|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|write|list|boxLong-1|idx|count=3,roInteger:10,Integer:99,roInteger:30",
            "PROBE|write|list|boxLong-1|entry|count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|read|xml|int-1|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|float-1.9|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|double-1.9|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|long-1|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|boxInt-1|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|boxFloat-1.9|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|boxDouble-1.9|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|boxLong-1|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|int-neg1|idx=Invalid|entry=Invalid",
            "PROBE|read|xml|float-neg0.5|idx=roXMLElement:i0|entry=roXMLElement:i0",
            "PROBE|read|xml|float-neg1.5|idx=Invalid|entry=Invalid",
            "PROBE|read|xml|int-3|idx=Invalid|entry=Invalid",
            "PROBE|read|xml|long-big|idx=roXMLElement:i1|entry=roXMLElement:i1",
            "PROBE|read|xml|double-big|idx=Invalid|entry=Invalid",
            "PROBE|write|xml|int-1|idx|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|int-1|entry|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|float-1.9|idx|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|float-1.9|entry|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|double-1.9|idx|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|double-1.9|entry|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|long-1|idx|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|long-1|entry|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|boxLong-1|idx|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|write|xml|boxLong-1|entry|count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|entryType|type=Integer|type3=Integer|entry=Integer",
            "PROBE|entryCopy|v=11|ba0=10",
            "PROBE|entryArgs|ba|long-big|get=Integer:20|set=count=3,Integer:10,Integer:99,Integer:30",
            "PROBE|entryArgs|ba|string-1|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|ba|invalid|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|ba|bool|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|arr|long-big|get=roInteger:20|set=count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|entryArgs|arr|string-1|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|arr|invalid|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|arr|bool|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|list|long-big|get=roInteger:20|set=count=3,roInteger:10,roInteger:99,roInteger:30",
            "PROBE|entryArgs|list|string-1|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|list|invalid|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|list|bool|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|xml|long-big|get=roXMLElement:i1|set=count=3,roXMLElement:i0,roXMLElement:i0,roXMLElement:i2",
            "PROBE|entryArgs|xml|string-1|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|xml|invalid|get=ERR:24|set=ERR:24",
            "PROBE|entryArgs|xml|bool|get=ERR:24|set=ERR:24",
            "PROBE|stored|arr|invalid|setEntry=roInvalid|index=Invalid",
            "PROBE|stored|arr|bool|setEntry=roBoolean|index=Boolean",
            "PROBE|stored|arr|float|setEntry=roFloat|index=Float",
            "PROBE|stored|arr|double|setEntry=roFloat|index=Double",
            "PROBE|stored|arr|string|setEntry=roString|index=String",
            "PROBE|stored|arr|stringVar|setEntry=roString|index=String",
            "PROBE|stored|arr|computedString|setEntry=String|index=String",
            "PROBE|stored|list|invalid|setEntry=roInvalid|index=Invalid",
            "PROBE|stored|list|bool|setEntry=roBoolean|index=Boolean",
            "PROBE|stored|list|float|setEntry=roFloat|index=Float",
            "PROBE|stored|list|double|setEntry=roFloat|index=Double",
            "PROBE|stored|list|string|setEntry=roString|index=String",
            "PROBE|stored|list|stringVar|setEntry=roString|index=String",
            "PROBE|stored|list|computedString|setEntry=String|index=String",
            "PROBE|done",
        ]);
    });

    test("components/bytearray-enum.brs", async () => {
        await execute([resourceFile("components", "bytearray-enum.brs")], outputStreams);

        // Device trace: test/simulator/probes/bytearray-enum-probe/device-trace.txt
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "PROBE|start",
            "PROBE|ba.each4|Integer:1,Integer:2,Integer:3,Integer:4,",
            "PROBE|ba.each1|Integer:255,",
            "PROBE|ba.each0|",
            "PROBE|ba.eachHigh|Integer:0,Integer:127,Integer:128,Integer:254,",
            "PROBE|ba.eachTwice|Integer:10,Integer:20,Integer:30,|Integer:10,Integer:20,Integer:30,",
            "PROBE|ba.nested|10/10,10/20,10/30,",
            "PROBE|ba.exitFor|10,20,|Integer:10,Integer:20,Integer:30,",
            "PROBE|ba.eachAfterNext|Integer:10,Integer:20,Integer:30,",
            "PROBE|ba.fresh|false|true",
            "PROBE|ba.next1|Integer:10|true",
            "PROBE|ba.next2|Integer:20|false",
            "PROBE|ba.nextPastEnd|invalid:Invalid|false",
            "PROBE|ba.nextPastEnd2|invalid:Invalid|false",
            "PROBE|ba.afterReset|true|Integer:10",
            "PROBE|ba.empty|true|false|invalid:Invalid|false",
            "PROBE|ba.emptyReset|false|invalid:Invalid",
            "PROBE|ba.pushAfterEmpty|true|Integer:7",
            "PROBE|ba.pushThenReset|true|Integer:7|false",
            "PROBE|ba.pushDuring|1,2,9,9,9,|5",
            "PROBE|ba.popDuring|1,1,1,|0",
            "PROBE|ba.setDuring|1,2,99,",
            "PROBE|ba.loopVarCopy|Integer:1,Integer:2,",
            "PROBE|ba.r2.pop|1,2,1,2,3,|3",
            "PROBE|ba.r1.pop|1,1,2,3,|3",
            "PROBE|ba.r2.shift|1,2,2,3,4,|3",
            "PROBE|ba.r1.shift|1,2,3,4,|3",
            "PROBE|ba.r2.delete0|1,2,2,3,4,|3",
            "PROBE|ba.r1.delete0|1,2,3,4,|3",
            "PROBE|ba.r2.deleteLast|1,2,1,2,3,|3",
            "PROBE|ba.r1.deleteLast|1,1,2,3,|3",
            "PROBE|ba.r2.clear|1,2,|0",
            "PROBE|ba.r1.clear|1,|0",
            "PROBE|ba.r2.append|1,2,3,4,5,6,|6",
            "PROBE|ba.r1.append|1,2,3,4,5,6,|6",
            "PROBE|ba.r2.unshift|1,2,9,1,2,3,4,|5",
            "PROBE|ba.r1.unshift|1,9,1,2,3,4,|5",
            "PROBE|ba.r2.push|1,2,3,4,9,|5",
            "PROBE|ba.r1.push|1,2,3,4,9,|5",
            "PROBE|ba.r2.setEntry0|1,2,3,4,|4",
            "PROBE|ba.r1.setEntry0|1,2,3,4,|4",
            "PROBE|ba.r2.setResize|1,2,3,4,|4",
            "PROBE|ba.r1.setResize|1,2,3,4,|4",
            "PROBE|ba.r2.fromHex|1,2,12,13,|4",
            "PROBE|ba.r1.fromHex|1,11,12,13,|4",
            "PROBE|ba.r2.fromAscii|1,2,|2",
            "PROBE|ba.r1.fromAscii|1,66,|2",
            "PROBE|ba.r2.fromBase64|1,2,12,|3",
            "PROBE|ba.r1.fromBase64|1,11,12,|3",
            "PROBE|ba.r2.readFile|1,2,|2",
            "PROBE|ba.r1.readFile|1,31,|2",
            "PROBE|ba.r3.delete1|1,2,3,1,3,4,|3",
            "PROBE|ba.r3.delete2|1,2,3,1,2,4,|3",
            "PROBE|ba.r3.deleteLast|1,2,3,1,2,3,|3",
            "PROBE|ba.unshiftAfterEnd|true|Integer:9",
            "PROBE|ba.unshiftEmpty|true|Integer:9",
            "PROBE|ba.unshiftCleared|true|Integer:9",
            "PROBE|ba.afterEnd.delete0|true|Integer:2",
            "PROBE|ba.afterEnd.pop|true|Integer:1",
            "PROBE|ba.afterEnd.shift|true|Integer:2",
            "PROBE|ba.zeroPopShift|Integer:0|Integer:0|1",
            "PROBE|ba.manualPop|1,2,1,2,3,|3",
            "PROBE|ba.nextThenPop|true|Integer:1",
            "PROBE|arr.each4|roInteger:1,roInteger:2,roInteger:3,roInteger:4,",
            "PROBE|arr.each1|roInteger:255,",
            "PROBE|arr.each0|",
            "PROBE|arr.eachHigh|roInteger:0,roInteger:127,roInteger:128,roInteger:254,",
            "PROBE|arr.eachTwice|roInteger:10,roInteger:20,roInteger:30,|roInteger:10,roInteger:20,roInteger:30,",
            "PROBE|arr.nested|10/10,10/20,10/30,",
            "PROBE|arr.exitFor|10,20,|roInteger:10,roInteger:20,roInteger:30,",
            "PROBE|arr.eachAfterNext|roInteger:10,roInteger:20,roInteger:30,",
            "PROBE|arr.fresh|false|true",
            "PROBE|arr.next1|roInteger:10|true",
            "PROBE|arr.next2|roInteger:20|false",
            "PROBE|arr.nextPastEnd|invalid:Invalid|false",
            "PROBE|arr.nextPastEnd2|invalid:Invalid|false",
            "PROBE|arr.afterReset|true|roInteger:10",
            "PROBE|arr.empty|true|false|invalid:Invalid|false",
            "PROBE|arr.emptyReset|false|invalid:Invalid",
            "PROBE|arr.pushAfterEmpty|true|roInteger:7",
            "PROBE|arr.pushThenReset|true|roInteger:7|false",
            "PROBE|arr.pushDuring|1,2,9,9,9,|5",
            "PROBE|arr.popDuring|1,2,|2",
            "PROBE|arr.setDuring|1,2,99,",
            "PROBE|arr.loopVarCopy|roInteger:1,roInteger:2,",
            "PROBE|arr.r2.pop|1,2,3,|3",
            "PROBE|arr.r1.pop|1,2,3,|3",
            "PROBE|arr.r2.shift|1,2,4,|3",
            "PROBE|arr.r1.shift|1,3,4,|3",
            "PROBE|arr.r2.delete0|1,2,3,4,|3",
            "PROBE|arr.r1.delete0|1,2,3,4,|3",
            "PROBE|arr.r2.deleteLast|1,2,3,|3",
            "PROBE|arr.r1.deleteLast|1,2,3,|3",
            "PROBE|arr.r2.clear|1,2,|0",
            "PROBE|arr.r1.clear|1,|0",
            "PROBE|arr.r2.append|1,2,3,4,5,6,|6",
            "PROBE|arr.r1.append|1,2,3,4,5,6,|6",
            "PROBE|arr.r2.unshift|1,2,3,4,|5",
            "PROBE|arr.r1.unshift|1,2,3,4,|5",
            "PROBE|arr.r2.push|1,2,3,4,9,|5",
            "PROBE|arr.r1.push|1,2,3,4,9,|5",
            "PROBE|arr.r2.setEntry0|1,2,3,4,|4",
            "PROBE|arr.r1.setEntry0|1,2,3,4,|4",
            "PROBE|arr.r3.delete1|1,2,3,4,|3",
            "PROBE|arr.r3.delete2|1,2,3,4,|3",
            "PROBE|arr.r3.deleteLast|1,2,3,|3",
            "PROBE|arr.unshiftAfterEnd|false|invalid:Invalid",
            "PROBE|arr.unshiftEmpty|false|invalid:Invalid",
            "PROBE|arr.unshiftCleared|false|invalid:Invalid",
            "PROBE|arr.afterEnd.delete0|false|invalid:Invalid",
            "PROBE|arr.afterEnd.pop|false|invalid:Invalid",
            "PROBE|arr.afterEnd.shift|false|invalid:Invalid",
            "PROBE|arr.zeroPopShift|roInteger:0|roInteger:0|1",
            "PROBE|arr.manualPop|1,2,3,|3",
            "PROBE|arr.nextThenPop|true|roInteger:3",
            "PROBE|list.each4|roInteger:1,roInteger:2,roInteger:3,roInteger:4,",
            "PROBE|list.each1|roInteger:255,",
            "PROBE|list.each0|",
            "PROBE|list.eachHigh|roInteger:0,roInteger:127,roInteger:128,roInteger:254,",
            "PROBE|list.eachTwice|roInteger:10,roInteger:20,roInteger:30,|roInteger:10,roInteger:20,roInteger:30,",
            "PROBE|list.nested|10/10,10/20,10/30,",
            "PROBE|list.exitFor|10,20,|roInteger:10,roInteger:20,roInteger:30,",
            "PROBE|list.eachAfterNext|roInteger:10,roInteger:20,roInteger:30,",
            "PROBE|list.fresh|false|false",
            "PROBE|list.next1|invalid:Invalid|false",
            "PROBE|list.next2|invalid:Invalid|false",
            "PROBE|list.nextPastEnd|invalid:Invalid|false",
            "PROBE|list.nextPastEnd2|invalid:Invalid|false",
            "PROBE|list.afterReset|true|roInteger:10",
            "PROBE|list.empty|true|false|invalid:Invalid|false",
            "PROBE|list.emptyReset|false|invalid:Invalid",
            "PROBE|list.pushAfterEmpty|false|invalid:Invalid",
            "PROBE|list.pushThenReset|true|roInteger:7|false",
            "PROBE|list.pushDuring|1,2,9,9,9,|5",
            "PROBE|list.popDuring|1,2,|2",
            "PROBE|list.setDuring|1,2,99,",
            "PROBE|list.loopVarCopy|roInteger:1,roInteger:2,",
            "PROBE|list.r2.pop|1,2,3,|3",
            "PROBE|list.r1.pop|1,2,3,|3",
            "PROBE|list.r2.shift|1,2,3,4,|3",
            "PROBE|list.r1.shift|1,2,3,4,|3",
            "PROBE|list.r2.delete0|1,2,3,4,|3",
            "PROBE|list.r1.delete0|1,2,3,4,|3",
            "PROBE|list.r2.deleteLast|1,2,3,|3",
            "PROBE|list.r1.deleteLast|1,2,3,|3",
            "PROBE|list.r2.clear|1,2,|0",
            "PROBE|list.r1.clear|1,|0",
            "PROBE|list.r2.append|1,2,3,4,5,6,|6",
            "PROBE|list.r1.append|1,2,3,4,5,6,|6",
            "PROBE|list.r2.unshift|1,2,3,4,|5",
            "PROBE|list.r1.unshift|1,2,3,4,|5",
            "PROBE|list.r2.push|1,2,3,4,9,|5",
            "PROBE|list.r1.push|1,2,3,4,9,|5",
            "PROBE|list.r2.setEntry0|1,2,3,4,|4",
            "PROBE|list.r1.setEntry0|1,2,3,4,|4",
            "PROBE|list.r3.delete1|1,2,3,4,|3",
            "PROBE|list.r3.delete2|1,2,3,4,|3",
            "PROBE|list.r3.deleteLast|1,2,3,|3",
            "PROBE|list.unshiftAfterEnd|false|invalid:Invalid",
            "PROBE|list.unshiftEmpty|false|invalid:Invalid",
            "PROBE|list.unshiftCleared|false|invalid:Invalid",
            "PROBE|list.afterEnd.delete0|false|invalid:Invalid",
            "PROBE|list.afterEnd.pop|false|invalid:Invalid",
            "PROBE|list.afterEnd.shift|false|invalid:Invalid",
            "PROBE|list.zeroPopShift|roInteger:0|roInteger:0|1",
            "PROBE|list.manualPop|1,2,3,|3",
            "PROBE|list.nextThenPop|true|roInteger:3",
            "PROBE|done",
        ]);
    });

    test("components/sparse-array.brs", async () => {
        await execute([resourceFile("components", "sparse-array.brs")], outputStreams);

        // Device trace: test/simulator/probes/sparse-array-probe/device-trace.txt
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "PROBE|start",
            "PROBE|count|4",
            "PROBE|forEach|invalid:Invalid,Integer:1,invalid:Invalid,Integer:3,",
            "PROBE|manualNext|invalid:Invalid,Integer:1,invalid:Invalid,Integer:3,",
            "PROBE|index|invalid:Invalid|invalid:Invalid|invalid:Invalid",
            "PROBE|getEntry|invalid:Invalid|invalid:Invalid",
            "PROBE|peekShift|Integer:1|invalid:Invalid",
            "PROBE|popTail|invalid:Invalid|4",
            "PROBE|deleteHole|true|3|Integer:1",
            "PROBE|deleteHoleDuring|invalid:Invalid,Integer:1,invalid:Invalid,Integer:3,|3",
            "PROBE|join|String",
            "PROBE|isInvalid|true|Invalid",
            "PROBE|append|3",
            "PROBE|json|[null,1,null,3]",
            "PROBE|done",
        ]);
    });

    test("components/dim-array.brs", async () => {
        const probe = path.join("test", "simulator", "probes", "dim-probe");
        const cases = path.join(probe, "source", "cases.brs");
        await execute([resourceFile("components", "dim-array.brs"), cases], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual(
            fs.readFileSync(path.join(probe, "device-trace.txt"), "utf8").trimEnd().split("\n")
        );
    });

    test("components/boxed-args.brs", async () => {
        await execute([resourceFile("components", "boxed-args.brs")], outputStreams);

        // Device trace: test/simulator/probes/boxed-args-probe/device-trace.txt
        const expected = [
            "5 abc",
            "abc",
            "[5,7,9]",
            "[3,4,5,5]",
            '[5,7,"abc","b",true]',
            "[7,5,4,3]",
            '[{"k":5},{"k":7},{"k":9}]',
            "05",
            "0501",
            "0005",
            "0005",
            "5x5",
            "abc",
            "false",
            "false",
            "true",
        ];
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual(
            expected.map((result) => `${result}|${result}`)
        );
    });

    test("components/numeric-args.brs", async () => {
        await execute([resourceFile("components", "numeric-args.brs")], outputStreams);

        // Device trace: test/simulator/probes/numeric-args-probe/device-trace.txt (the `large` lines are engine-only)
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "PROBE|start",
            "PROBE|slice1|arr|int-1|arr:20,30,40,",
            "PROBE|slice1|ba|int-1|ba:141E28",
            "PROBE|slice1|arr|float-1.9|arr:20,30,40,",
            "PROBE|slice1|ba|float-1.9|ba:141E28",
            "PROBE|slice1|arr|double-1.9|arr:20,30,40,",
            "PROBE|slice1|ba|double-1.9|ba:141E28",
            "PROBE|slice1|arr|long-1|arr:20,30,40,",
            "PROBE|slice1|ba|long-1|ba:141E28",
            "PROBE|slice1|arr|boxLong-1|arr:20,30,40,",
            "PROBE|slice1|ba|boxLong-1|ba:141E28",
            "PROBE|slice1|arr|long-big|arr:20,30,40,",
            "PROBE|slice1|ba|long-big|ba:141E28",
            "PROBE|slice1|arr|double-big|arr:",
            "PROBE|slice1|ba|double-big|ba:",
            "PROBE|slice1|arr|int-neg1|arr:40,",
            "PROBE|slice1|ba|int-neg1|ba:28",
            "PROBE|slice1|arr|float-neg0.5|arr:10,20,30,40,",
            "PROBE|slice1|ba|float-neg0.5|ba:0A141E28",
            "PROBE|slice1|arr|int-9|arr:",
            "PROBE|slice1|ba|int-9|ba:",
            "PROBE|slice1|arr|string-1|ERR:24",
            "PROBE|slice1|ba|string-1|ERR:24",
            "PROBE|slice1|arr|invalid|ERR:24",
            "PROBE|slice1|ba|invalid|ERR:24",
            "PROBE|slice1|arr|bool|ERR:24",
            "PROBE|slice1|ba|bool|ERR:24",
            "PROBE|slice2|arr|int-1-3|arr:20,30,",
            "PROBE|slice2|ba|int-1-3|ba:141E",
            "PROBE|slice2|arr|float-1.9-3.9|arr:20,30,",
            "PROBE|slice2|ba|float-1.9-3.9|ba:141E",
            "PROBE|slice2|arr|double-1.9-3.9|arr:20,30,",
            "PROBE|slice2|ba|double-1.9-3.9|ba:141E",
            "PROBE|slice2|arr|long-1-3|arr:20,30,",
            "PROBE|slice2|ba|long-1-3|ba:141E",
            "PROBE|slice2|arr|long-big|arr:20,30,",
            "PROBE|slice2|ba|long-big|ba:141E",
            "PROBE|slice2|arr|int-1-neg1|arr:20,30,",
            "PROBE|slice2|ba|int-1-neg1|ba:141E",
            "PROBE|slice2|arr|int-neg3-neg1|arr:20,30,",
            "PROBE|slice2|ba|int-neg3-neg1|ba:141E",
            "PROBE|slice2|arr|int-3-1|arr:",
            "PROBE|slice2|ba|int-3-1|ba:",
            "PROBE|slice2|arr|int-1-invalid|ERR:24",
            "PROBE|slice2|ba|int-1-invalid|ERR:24",
            "PROBE|slice2|arr|int-1-string|ERR:24",
            "PROBE|slice2|ba|int-1-string|ERR:24",
            "PROBE|signedByte|int-0|-1",
            "PROBE|signedByte|float-2.9|-128",
            "PROBE|signedByte|double-2.9|-128",
            "PROBE|signedByte|long-2|-128",
            "PROBE|signedByte|boxLong-2|-128",
            "PROBE|signedByte|long-big|-128",
            "PROBE|signedByte|int-neg1|0",
            "PROBE|signedByte|float-neg0.5|-1",
            "PROBE|signedByte|int-4|0",
            "PROBE|signedByte|string-1|ERR:24",
            "PROBE|signedByte|invalid|ERR:24",
            "PROBE|signedLong|int-0|-1",
            "PROBE|signedLong|int-1|1",
            "PROBE|signedLong|float-1.9|1",
            "PROBE|signedLong|double-1.9|1",
            "PROBE|signedLong|long-1|1",
            "PROBE|signedLong|long-big|1",
            "PROBE|signedLong|int-neg1|0",
            "PROBE|signedLong|float-neg0.5|-1",
            "PROBE|signedLong|int-2|0",
            "PROBE|signedLong|string-1|ERR:24",
            "PROBE|crc|none|-1501247546",
            "PROBE|crc1|int-1|ERR:244",
            "PROBE|crc1|float-1.9|ERR:244",
            "PROBE|crc1|long-1|ERR:244",
            "PROBE|crc1|long-big|ERR:244",
            "PROBE|crc1|int-neg1|ERR:244",
            "PROBE|crc1|string-1|ERR:244",
            "PROBE|crc2|int-1-3|-2008521774",
            "PROBE|crc2|float-1.9-3.9|-2008521774",
            "PROBE|crc2|double-1.9-3.9|-2008521774",
            "PROBE|crc2|long-1-3|-2008521774",
            "PROBE|crc2|long-big|-2008521774",
            "PROBE|crc2|int-0-0|0",
            "PROBE|crc2|int-0-neg1|0",
            "PROBE|crc2|int-neg1-3|0",
            "PROBE|crc2|int-8-5|155395596",
            "PROBE|crc2|int-1-invalid|ERR:24",
            "PROBE|resize|int-10|cap=10,resizable=false",
            "PROBE|resize|float-10.9|cap=10,resizable=false",
            "PROBE|resize|double-10.9|cap=10,resizable=false",
            "PROBE|resize|long-10|cap=10,resizable=false",
            "PROBE|resize|boxLong-10|cap=10,resizable=false",
            "PROBE|resize|long-big|cap=10,resizable=false",
            "PROBE|resize|int-neg5|cap=4,resizable=false",
            "PROBE|resize|string-10|ERR:24",
            "PROBE|resize|invalid|ERR:24",
            "PROBE|delete|arr|int-1|ret=true,arr:10,30,40,",
            "PROBE|delete|ba|int-1|ret=true,ba:0A1E28",
            "PROBE|delete|arr|float-1.9|ret=true,arr:10,30,40,",
            "PROBE|delete|ba|float-1.9|ret=true,ba:0A1E28",
            "PROBE|delete|arr|double-1.9|ret=true,arr:10,30,40,",
            "PROBE|delete|ba|double-1.9|ret=true,ba:0A1E28",
            "PROBE|delete|arr|long-1|ret=true,arr:10,30,40,",
            "PROBE|delete|ba|long-1|ret=true,ba:0A1E28",
            "PROBE|delete|arr|boxLong-1|ret=true,arr:10,30,40,",
            "PROBE|delete|ba|boxLong-1|ret=true,ba:0A1E28",
            "PROBE|delete|arr|long-big|ret=true,arr:10,30,40,",
            "PROBE|delete|ba|long-big|ret=true,ba:0A1E28",
            "PROBE|delete|arr|int-neg1|ret=false,arr:10,20,30,40,",
            "PROBE|delete|ba|int-neg1|ret=false,ba:0A141E28",
            "PROBE|delete|arr|float-neg0.5|ret=true,arr:20,30,40,",
            "PROBE|delete|ba|float-neg0.5|ret=true,ba:141E28",
            "PROBE|delete|arr|int-4|ret=false,arr:10,20,30,40,",
            "PROBE|delete|ba|int-4|ret=false,ba:0A141E28",
            "PROBE|delete|arr|string-1|ERR:24",
            "PROBE|delete|ba|string-1|ERR:24",
            "PROBE|delete|arr|invalid|ERR:24",
            "PROBE|delete|ba|invalid|ERR:24",
            "PROBE|exif|int-0-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|float-0.9-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|double-0-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|long-0-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|boxLong-0-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|int-0-float-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|int-0-long-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|long-big-make|aa:tag=roInt:271,value=roString:ProbeMake,",
            "PROBE|exif|int-2-date|aa:tag=roInt:36867,value=roString:2026:10:22 12:00:00,",
            "PROBE|exif|float-2.5-date|aa:tag=roInt:36867,value=roString:2026:10:22 12:00:00,",
            "PROBE|exif|int-3-gps|aa:tag=roInt:1,value=roString:N,",
            "PROBE|exif|float-3.9-gps|aa:tag=roInt:1,value=roString:N,",
            "PROBE|exif|long-3-gps|aa:tag=roInt:1,value=roString:N,",
            "PROBE|exif|int-neg1-make|aa:",
            "PROBE|exif|int-5-make|aa:",
            "PROBE|exif|int-0-missing|aa:",
            "PROBE|exif|string-0-make|ERR:24",
            "PROBE|exif|int-0-string|ERR:24",
            "PROBE|exif|invalid-make|ERR:24",
            "PROBE|exif|raw-make|tag=roInt:271|value=roString:ProbeMake",
            "PROBE|nan|ba-read|nan|10",
            "PROBE|nan|arr-read|nan|10",
            "PROBE|nan|ba-write|nan|count=4,ba:63141E28",
            "PROBE|nan|arr-write|nan|count=4,arr:99,20,30,40,",
            "PROBE|nan|ba-delete|nan|ret=true,count=3,ba:141E28",
            "PROBE|nan|arr-delete|nan|ret=true,count=3,arr:20,30,40,",
            "PROBE|nan|ba-resize|nan|cap=4,count=4,ba:0A141E28",
            "PROBE|nan|ba-slice|nan|ba:0A141E28",
            "PROBE|nan|arr-slice|nan|arr:10,20,30,40,",
            "PROBE|nan|ba-slice-end|nan|ba:",
            "PROBE|nan|ba-signedByte|nan|10",
            "PROBE|nan|ba-crc|nan|-1578357240",
            "PROBE|nan|arr-getEntry|nan|10",
            "PROBE|nan|ba-read|inf|invalid",
            "PROBE|nan|ba-read|-inf|invalid",
            "PROBE|nan|arr-read|inf|invalid",
            "PROBE|nan|arr-read|-inf|invalid",
            "PROBE|nan|ba-delete|inf|ret=false,count=4,ba:0A141E28",
            "PROBE|nan|ba-delete|-inf|ret=false,count=4,ba:0A141E28",
            "PROBE|nan|arr-delete|inf|ret=false,count=4,arr:10,20,30,40,",
            "PROBE|nan|arr-delete|-inf|ret=false,count=4,arr:10,20,30,40,",
            "PROBE|nan|ba-slice|inf|ba:",
            "PROBE|nan|ba-slice|-inf|ba:0A141E28",
            "PROBE|nan|arr-slice|inf|arr:",
            "PROBE|nan|arr-slice|-inf|arr:10,20,30,40,",
            "PROBE|nan|ba-slice-end|inf|ba:141E28",
            "PROBE|nan|ba-slice-end|-inf|ba:",
            "PROBE|nan|ba-signedByte|inf|0",
            "PROBE|nan|ba-signedByte|-inf|0",
            "PROBE|nan|ba-crc|inf|0",
            "PROBE|nan|ba-crc|-inf|0",
            "PROBE|nan|arr-getEntry|inf|invalid",
            "PROBE|nan|arr-getEntry|-inf|invalid",
            "PROBE|negWrite|arr|idx|read=invalid,count=4,arr:10,20,30,40,",
            "PROBE|negWrite|arr|entry|read=invalid,count=4,arr:10,20,30,40,",
            "PROBE|negWrite|arr|long|read=invalid,count=4,arr:10,20,30,40,",
            "PROBE|negWrite|list|idx|read=invalid,count=2,arr:10,20,",
            "PROBE|negWrite|list|entry|read=invalid,count=2,arr:10,20,",
            "PROBE|negWrite|list|long|read=invalid,count=2,arr:10,20,",
            "PROBE|negWrite|ba|idx|read=invalid,count=4,ba:0A141E28",
            "PROBE|negWrite|ba|entry|read=invalid,count=4,ba:0A141E28",
            "PROBE|negWrite|ba|long|read=invalid,count=4,ba:0A141E28",
            "PROBE|fixedWrite|idx|count=4,ba:0A141E28|count=4,arr:1,2,3,4,|cap=4,4",
            "PROBE|fixedWrite|entry|count=4,ba:0A141E28|count=4,arr:1,2,3,4,|cap=4,4",
            "PROBE|fixedWrite|inBounds|count=4,ba:0A071E28|count=4,arr:1,7,3,4,|cap=4,4",
            "PROBE|uninit|arr-slice-end|ERR:233",
            "PROBE|uninit|ba-slice-start|ERR:233",
            "PROBE|uninit|ba-crc-one|ERR:244",
            "PROBE|uninit|ba-crc-length|ERR:233",
            "PROBE|uninit|ba-signedByte|ERR:233",
            "PROBE|large|arr-double-big|ERR:12",
            "PROBE|large|ba-double-big|ERR:12",
            "PROBE|large|ba-inf|ERR:12",
            "PROBE|large|arr-entry-double-big|ERR:12",
            "PROBE|done",
        ]);
        expect(
            allArgs(outputStreams.stderr.write)
                .filter((arg) => arg.includes("set ignored"))
                .map((arg) => arg.trimEnd().replace(/: pkg:\/.*$/, ""))
        ).toEqual([
            "BRIGHTSCRIPT: ERROR: roByteArray.Push: set ignored for index out of bounds on non-resizable array",
            "BRIGHTSCRIPT: ERROR: roArray.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roArray.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roArray.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roList.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roList.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roList.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roByteArray.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roByteArray.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roByteArray.SetEntry: set ignored for invalid index",
            "BRIGHTSCRIPT: ERROR: roByteArray.SetEntry: set ignored for index out of bounds on non-resizable array",
            "BRIGHTSCRIPT: ERROR: roArray.SetEntry: set ignored for index out of bounds on non-resizable array",
            "BRIGHTSCRIPT: ERROR: roByteArray.SetEntry: set ignored for index out of bounds on non-resizable array",
            "BRIGHTSCRIPT: ERROR: roArray.SetEntry: set ignored for index out of bounds on non-resizable array",
        ]);
    });

    test("components/roDateTime.brs", async () => {
        await execute([resourceFile("components", "roDateTime.brs")], outputStreams);

        const today = new Date(Date.now());
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            `Today: ${today.getUTCFullYear()}-${today.getUTCMonth() + 1}-${today.getUTCDate()}`,
            "No Param: Friday November 12, 2010",
            "Long Date: Friday November 12, 2010",
            "Short Week Day: Fri November 12, 2010",
            "No Week Day: November 12, 2010",
            "Short Month: Friday Nov 12, 2010",
            "Short Month Short Weekday: Fri Nov 12, 2010",
            "Short Month No Weekday: Nov 12, 2010",
            "Short Date: 11/12/10",
            "Short Date Dashes: 11-12-10",
            "Weekday: Friday",
            "Day of Week:  5",
            "Day of Month:  12",
            "Month:  11",
            "Year:  2010",
            "Hours:  13",
            "Minutes:  14",
            "Seconds:  15",
            "Last Day of Month:  30",
            "Milliseconds:  160",
            "ISO String UTC: 2010-11-12T13:14:15Z",
            "ISO String UTC with milliseconds: 2010-11-12T13:14:15.160Z",
            "Empty Format: Friday November 12, 2010",
            "Invalid Format: Friday November 12, 2010",
            "------ New asDateStringLoc ------",
            "DateLoc - full: Friday, November 12, 2010",
            "DateLoc - long: November 12, 2010",
            "DateLoc - medium: Nov 12, 2010",
            "DateLoc - short: 11/12/10",
            "DateLoc - custom: 12:November:10",
            "DateLoc - custom: 11.Fri/2010",
            "DateLoc - custom: Before11.Fri/2010",
            "DateLoc - custom: 11.Fri/2010After",
            "DateLoc - EMMANUEL: E 11 ANUEL",
            "DateLoc - EMMANUEL: EMMANUEL",
            "DateLoc - invalid: something",
            "------ New asTimeStringLoc ------",
            "TimeLoc - short: 1:14 pm",
            "TimeLoc - short-h12: 1:14 pm",
            "TimeLoc - short-h24: 13:14",
            "TimeLoc - custom: 1 pm",
            "TimeLoc - custom: 13 pm",
            "TimeLoc - empty: 1:14 pm",
            "TimeLoc - no seconds: 1:14:ss pm",
            "------ New Long Integer support ------",
            "2038-01-19T03:14:07Z",
            "1914-09-25T18:31:44Z",
            "2050-11-01T01:00:00Z",
            " 2147483647",
            " 2550877200",
            " 2550877200000",
        ]);
    });

    test("components/roTimespan.brs", async () => {
        await execute([resourceFile("components", "roTimespan.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "can return seconds from date until now:  373447701",
            "can return seconds from date until now:  373447701",
            "can return seconds from date until now:  373447649",
            "can return seconds from date until now:  373444829",
            "can return seconds from date until now:  373426829",
            "can return seconds from date until now:  373426829",
            "can return seconds from date until now:  372649229",
            "can return seconds from date until now:  346383629",
            "can return 2077252342 for date that can't be parsed:  2077252342",
            "total milliseconds long:  0",
            "total microseconds long:  0",
        ]);
    });

    test("components/roRegex.brs", async () => {
        await execute([resourceFile("components", "roRegex.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "HeLlO_123_WoRlD is match of hello_[0-9]*_world: true",
            "goodbye_123_WoRlD isn't match of hello_[0-9]*_world: true",
            "Replacing ',' in 2019,03,26 by '-' on first occurrence: 2019-03,26",
            "Replacing ',' in 2019,03,26 by '-' on all occurrences: 2019-03-26",
            "Split by ',': [ 2019 03 26 ]",
            "First match: [ 123 ]",
            "All matches: [",
            "[ 123 ]",
            "[ 456 ]",
            "[ 789 ]",
            " ]",
            "Matches with groups: [",
            "[ abx, bx ]",
            "[ aby, by ]",
            " ]",
            "${variable}variable",
            "555-1234 is match of free-spacing phone pattern: true",
        ]);
    });

    test("components/regex-pcre.brs", async () => {
        await execute([resourceFile("components", "regex-pcre.brs")], outputStreams);

        // Device trace: test/simulator/probes/regex-pcre-probe/device-trace.txt
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "PROBE|start",
            "PROBE|issue1255|roRegex|true|false",
            "PROBE|emptyMinus|roRegex|true",
            "PROBE|emptyGroup|roRegex|true",
            "PROBE|inlineIStart|roRegex|true|false",
            "PROBE|inlineIMid|roRegex|true|false",
            "PROBE|inlineIScoped|roRegex|true|false",
            "PROBE|inlineMinusI|roRegex|false|true",
            "PROBE|inlineS|roRegex|true",
            "PROBE|inlineM|roRegex|true",
            "PROBE|inlineX|roRegex|true",
            "PROBE|possessive|roRegex|true",
            "PROBE|atomic|roRegex|true",
            "PROBE|anchorsAz|roRegex|true|false",
            "PROBE|comment|roRegex|true",
            "PROBE|namedP|roRegex|true|false",
            "PROBE|namedK|roRegex|true|false",
            "PROBE|posixClass|roRegex|true|false",
            "PROBE|unicodeProp|roRegex|true|false",
            "PROBE|lookbehind|roRegex|true|false",
            "PROBE|quoteQE|roRegex|true|false",
            "PROBE|hexBrace|roRegex|true",
            "PROBE|classLiteral|roRegex|true|false",
            "PROBE|escapedGroup|roRegex|true|true",
            "PROBE|invalidOpen|Invalid",
            "PROBE|invalidClass|Invalid",
            "PROBE|invalidStar|Invalid",
            "PROBE|invalidRange|Invalid",
            "PROBE|invalidInline|Invalid",
            "PROBE|untried|Invalid",
            "PROBE|done",
        ]);
        expect(
            allArgs(outputStreams.stderr.write)
                .filter((arg) => arg.includes("roRegex"))
                .map((arg) => arg.trimEnd())
        ).toEqual([
            ...Array(5).fill("BRIGHTSCRIPT: ERROR: roRegex: Invalid pattern: pkg:/source/regex-pcre.brs(48)"),
            "BRIGHTSCRIPT: ERROR: roRegex: Invalid pattern: pkg:/source/regex-pcre.brs(41)",
        ]);
    });

    test("roRegex keeps capture groups and replacements intact for possessive and atomic rewrites", async () => {
        await execute([resourceFile("components", "regex-pcre-groups.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "match: aaac|a|c|3",
            "matchAll: 2",
            "replace: [c][a]",
            "replace1: [c][a]",
            "backref: true false",
            "split: a|b|c|3",
            "splitGroup: a|,|b|3",
            "range: true false true",
            "unicodeDash: true",
            "unknownPosix: Invalid",
            "replaceAll: baba",
        ]);
    });

    test("components/roRegistry.brs", () => {
        return execute([resourceFile("components", "roRegistry.brs")], outputStreams).then(() => {
            expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
                "true",
                "true",
                ".value",
                "true",
                `<Component: roList> =\n(\n    "option1"\n    "option2"\n)`,
                "true",
                "true",
                "false",
                `<Component: roAssociativeArray> =\n` +
                    `{\n` +
                    `    option1: ".value"\n` +
                    `    option2: "other"\n` +
                    `}`,
                "false",
                "false",
                "false",
                `<Component: roList> =\n(\n    "Transient"\n)`,
                " 32723",
            ]);
        });
    });

    test("components/roString.brs", async () => {
        await execute([resourceFile("components", "roString.brs")], outputStreams);

        expect(allArgs(outputStreams.stderr.write)).toEqual(["[sg] No SceneGraph components found!"]);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "hello",
            "bar",
            "bar",
            "foo",
            "true", // comparison
            "false", // comparison
            "false", // comparison
            "true", // comparison
            "true", // comparison
            " 5", // length
            "b", // split("/")[1]
            "%F0%9F%90%B6", // dog emoji, uri-encoded
            "🐶", // uri-encoded dog emoji, decoded
            "true", // isEmpty for empty string
            "false", // isEmpty for filled string
            "true", // startsWith no position
            "true", // startsWith with position
            "true", // endsWith no position
            "true", // endsWith with position,
            "%0 %9 %8 %7 %6 %5 d c b a",
            "%0 a b c d e f %7 %8 %9",
        ]);
    });

    test("components/roXMLElement.brs", () => {
        return execute([resourceFile("components", "roXMLElement.brs")], outputStreams).then(() => {
            expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
                "xmlParser = <Component: roXMLElement>",
                "type(xmlParser) = roXMLElement",
                "parse bad xml string, result = false",
                "parse good xml string, result = true",
                "getName() = tag1",
                `getAttributes() = <Component: roAssociativeArray> =\n` +
                    `{\n` +
                    `    attr1: "0"\n` +
                    `    id: "someId"\n` +
                    `}`,
                "children type = roXMLList",
                `getNamedElementsCi("child1") count =  2`,
                "name of first child  = Child1",
                "mame of second child = CHILD1",
                "<Component: roXMLElement>",
            ]);
        });
    });

    test("components/roIntrinsics.brs", async () => {
        await execute([resourceFile("components", "roIntrinsics.brs")], outputStreams);

        expect(allArgs(outputStreams.stderr.write)).toEqual(["[sg] No SceneGraph components found!"]);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Boolean object A true",
            "Boolean object B false",
            "Comparing true = false should be false false",
            "Double value  123.45600128174",
            "Double value * 2  246.91200256348",
            "Float object  789.012",
            "Float object * 10  7890.12",
            "Integer object  23",
            "Integer object times itself  529",
            "Double to string 123.456",
            "Float to string 789.012",
            "Integer to string 23",
            "LongInteger object type LongInteger",
            "LongInteger to string 2000111222333",
            "Integer truncated from LongInteger  2147483647",
            "Integer converted from LongInteger -1343537603",
        ]);
    });

    test("components/roInvalid.brs", async () => {
        await execute([resourceFile("components", "roInvalid.brs")], outputStreams);

        expect(allArgs(outputStreams.stderr.write)).toEqual(["[sg] No SceneGraph components found!"]);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "roInvalid",
            "<Component: roInvalid>",
            "true",
        ]);
    });

    test("components/roPath.brs", async () => {
        await execute([resourceFile("components", "roPath.brs")], outputStreams);
        expect(allArgs(outputStreams.stderr.write)).toEqual(["[sg] No SceneGraph components found!"]);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "appMain",
            ".brs",
            "appMain.brs",
            "pkg:/source/",
            "pkg:",
            "prefix:pkg:/source/appMain.brs",
            "pkg:/source/appMain.brs:suffix",
            "true",
            "true",
            "false",
            "false",
            "calc",
            ".exe",
            "calc.exe",
            "c:/windows/system32/",
            "c:",
            "baby",
            ".zip",
            "baby.zip",
            "http:/www.google.com/",
            "http:",
            "true",
            "www.google",
            ".com",
            "www.google.com",
            "http:/",
            "http:",
            "false",
            "invalid",
            "invalid",
            "invalid",
            "invalid",
            "invalid",
            "String",
        ]);
    });

    test("components/roDeviceInfo.brs", async () => {
        const currTZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
        process.env.LOCALE = "en_US";

        await execute([resourceFile("components", "roDeviceInfo.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "8000X",
            "Roku (8000X)",
            "STB",
            " 5",
            "BrightScript Engine Library",
            " 4",
            "999.99E99999A",
            "f51ac698-bc60-4409-aae3-8fc3abc025c4",
            "true",
            "6c5bf3a5-b2a5-4918-824d-7691d5c85364",
            " 36",
            currTZ,
            "false",
            "true",
            "true",
            "true",
            "false",
            "en_US",
            "US",
            "US",
            "en",
            " 0",
            " 1",
            " 0",
            "true",
            "On",
            "Default",
            "12h",
            "false",
            "false",
            "false",
            "normal",
            "false",
            "true",
            "false",
            "WiredConnection",
            "true",
            " 1",
            "Excellent",
            "HDTV",
            "720p",
            "16x9",
            " 2",
            "720p",
            " 11",
            " 3",
            "true",
            "invalid",
            " 3",
            "opengl",
            "true",
            "false",
            "false",
            "Stereo",
            " 9",
            "true",
            " 50",
            "false",
            "false",
            "false",
            "true",
        ]);
    });

    test("components/roAppInfo.brs", async () => {
        await execute([resourceFile("components", "roAppInfo.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "dev",
            "true",
            "0.0.0",
            "BRS App",
            "",
            "34c6fceca75e456f25e7e99531e2425c6c1de443",
            "0",
        ]);
    });

    test("components/roAppManager.brs", async () => {
        const deepLink = new Map([
            ["contentId", "12345678"],
            ["mediaType", "movie"],
        ]);
        await execute([resourceFile("components", "roAppManager.brs")], outputStreams, deepLink);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Content Id: 12345678",
            "Media Type: movie",
            "Uptime: <Component: roTimespan>",
            "ScreenSaverTimeout: 0",
            "Last Exit Code: EXIT_UNKNOWN",
        ]);
    });

    test("components/roAppMemoryMonitor.brs", async () => {
        await execute([resourceFile("components", "roAppMemoryMonitor.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual(["true", "true", "true"]);
    });

    test("components/roRemoteInfo.brs", async () => {
        await execute([resourceFile("components", "roRemoteInfo.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "--- Remote Info ---",
            "Model:  0",
            "IsAwake: false",
            "--- Remote Features ---",
            "wifi remote? true",
            "bluetooth remote? false",
            "motion remote? false",
            "audio remote? false",
            "voice capture remote? false",
            "find remote remote? false",
            "hasMuteSwitch? false",
            "Mute Switch? true",
            "--- Simulator Only Features ---",
            "Keyboard? false",
            "GamePad? false",
            "Multi Controllers? true",
            "Mouse Controls? true",
            "Mouse Movement:  0 0 0",
        ]);
    });

    test("components/roEvents.brs", async () => {
        await execute([resourceFile("components", "roEvents.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "roCECStatus.isActiveSource() = true",
            "roHdmiStatus.isConnected() = true",
            "roHdmiStatus.GetHdcpVersion() = 1.4",
            "roHdmiStatus.IsHdcpActive() = true",
            "roChannelStoreEvent",
            `<Component: roArray> =\n` + `[\n` + `]`,
            "<Interface: ifChannelStoreEvent>",
            "roDeviceInfoEvent",
            "roDeviceInfoEvent.isCaptionModeChanged = true",
            "roDeviceInfoEvent.isStatusMessage = false",
            `<Component: roAssociativeArray> =\n` + "{\n" + `    Mode: "Off"\n` + `    Mute: false\n` + `}`,
            "<Interface: ifroDeviceInfoEvent>",
            "Invalid",
        ]);
    });

    test("components/roURLTransfer.brs", async () => {
        await execute([resourceFile("components", "roURLTransfer.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "BrightScript Simulation Engine - Run Roku apps on Browsers and Electron",
            "Repository: git+https://github.com/lvcabral/brs-engine.git",
            "Website:    https://lvcabral.com/brs/",
            "The status was:  200",
            "The target IP was: Valid",
            "The response was: Apple iPhone 11, 64GB",
        ]);
    });

    test("components/roSocketAddress.brs", async () => {
        await execute([resourceFile("components", "roSocketAddress.brs")], outputStreams);
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "stream socket test",
            "------ no address ------",
            "socket address - getHostName()   --> 0.0.0.0",
            "socket address - getPort()       -->  0",
            "socket address - isAddressValid()--> true",
            "------ invalid IP with valid port ------",
            "socket address - getHostName()   --> 192.168.1.256",
            "socket address - getPort()       -->  8080",
            "socket address - isAddressValid()--> false",
            "------ invalid address with valid port ------",
            "socket address - getHostName()   --> @#$$%",
            "socket address - getPort()       -->  999",
            "socket address - isAddressValid()--> false",
            "------ invalid address with invalid port ------",
            "socket address - getHostName()   --> @#$$%",
            "socket address - getPort()       -->  777",
            "socket address - isAddressValid()--> false",
            "------ host address no port ------",
            "socket address - getHostName()   --> roku.com",
            "socket address - getPort()       -->  777",
            "socket address - isAddressValid()--> true",
            "------ host address with port ------",
            "socket address - getHostName()   --> lvcabral.com",
            "socket address - getPort()       -->  3070",
            "socket address - isAddressValid()--> true",
            "------ IP address no port ------",
            "socket address - getHostName()   --> 192.168.1.70",
            "socket address - getPort()       -->  3070",
            "socket address - isAddressValid()--> true",
            "------ IP address with port ------",
            "socket address - getHostName()   --> 192.168.1.30",
            "socket address - getPort()       -->  6502",
            "socket address - isAddressValid()--> true",
            "------ Set valid port ------",
            "socket address - getHostName()   --> 192.168.1.30",
            "socket address - getPort()       -->  8080",
            "socket address - isAddressValid()--> true",
            "------ Set negative port ------",
            "socket address - getHostName()   --> 192.168.1.30",
            "socket address - getPort()       -->  65535",
            "socket address - isAddressValid()--> true",
            "------ Set huge port ------",
            "socket address - getHostName()   --> 192.168.1.30",
            "socket address - getPort()       -->  25398",
            "socket address - isAddressValid()--> true",
            "------ Set valid host name ------",
            "socket address - getHostName()   --> github.com",
            "socket address - getPort()       -->  25398",
            "socket address - isAddressValid()--> true",
            "------ Set invalid host name ------",
            "socket address - getHostName()   --> github.com:8080",
            "socket address - getPort()       -->  25398",
            "socket address - isAddressValid()--> false",
        ]);
    });
    test("components/roUtils.brs", async () => {
        await execute([resourceFile("components", "roUtils.brs")], outputStreams);
        // The flipped `isSameObject` lines below are a known deviation (device: false) --
        // IsSameObject compares handles, not nodes. See .claude/docs/scenegraph-invariants.md and
        // test/simulator/probes/node-container-copy-probe.
        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "true",
            "false",
            "true",
            "IsSameObject    false",
            "new_aa.a         1",
            "new_aa.b.b1      42",
            "new_aa.c        invalid",
            "new_aa.d[0]      1",
            "new_aa.d[1]      2",
            "new_aa.d[2].x   y",
            "new_aa.list.count               invalid",
            "new_aa.byteArray.toAsciiString  invalid",
            "arr[0]:  1      roInt",
            "arrCopy[0]:  10 roInt",
            "arr[2]:  30     roInt",
            "arrCopy[2]:  3  roInt",
            "node.link: http://www.example.com/image.jpg",
            "copy.link: http://www.example.com/image.jpg",
            "clone.link: http://www.example.com/image.jpg",
            "node.aa.name: changed",
            "copy.aa.name: changed",
            "clone.aa.name: one",
            "node.boxedInt:  10",
            "copy.boxedInt:  10",
            "clone.boxedInt:  5",
            "isSameObject(node, copy): true", // device: false (handle deviation, see note above)
            "isSameObject(node, clone): false",
            "isSameObject(node.aa, copy.aa): false",
            "isSameObject(node.aa, clone.aa): false",
            "isSameObject(node.nodeField, copy.nodeField): true", // device: false (handle deviation)
            "isSameObject(node.nodeField, clone.nodeField): true", // device: false (handle deviation)
            "isSameObject(node:Child, copy:Child): true", // device: false (handle deviation)
            "isSameObject(node:Child, clone:Child): false",
            "isSameNode(node, copy): true",
            "isSameNode(node, clone): false",
            "isSameNode(node.nodeField, copy.nodeField): true",
            "isSameNode(node.nodeField, clone.nodeField): true",
            "isSameNode(node:Child, copy:Child): true",
            "isSameNode(node:Child, clone:Child): false",
            "isSameNode(node:Grandchild, copy:Grandchild): true",
            " 1",
            "<Component: roAssociativeArray> =\n{\n}",
            "<Component: roArray> =\n[\n    10\n    2\n    3\n]",
            "<Component: roAssociativeArray> =\n" +
                "{\n" +
                "    arr: <Component: roArray>\n" +
                "    bar: <Component: roArray>\n" +
                '    foo: "hello"\n' +
                "}",
            "<Component: roArray> =\n[\n    1\n    2\n    3\n]",
            "<Component: roArray> =\n[\n    4\n    5\n    6\n]",
            '<Component: roAssociativeArray> =\n{\n    key: "value"\n}',
            "<Component: roInvalid>",
            "isNumber int: true",
            "isNumber boxed float: true",
            "isNumber invalid: false",
            "isNumber string: false",
            "isString str: true",
            "isString boxed str: true",
            "isString int: false",
            "isFloatingPoint float: true",
            "isFloatingPoint boxed float: true",
            "isFloatingPoint double: true",
            "isFloatingPoint int: false",
            "hasComponent roArray: true",
            "hasComponent rodeviceinfo: true",
            "hasComponent roSGNode: true",
            "hasComponent roBogus: false",
        ]);
    });
});
