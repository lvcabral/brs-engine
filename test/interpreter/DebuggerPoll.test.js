const brs = require("../../packages/node/bin/brs.node");
const { BrsDevice, DataType, DataBufferIndex, DebugCommand, createPayloadFromFileMap, executeFile } = brs;
const { allArgs, createMockStreams } = require("../e2e/E2ETests");

describe("interpreter shared-array poll", () => {
    let previousArray;
    let previousWorkerFlag;
    let sharedArray;

    beforeEach(() => {
        previousArray = BrsDevice.sharedArray;
        previousWorkerFlag = BrsDevice.isWorkerThread;
        const buffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * (DataBufferIndex + 64));
        sharedArray = new Int32Array(buffer).fill(-1);
        BrsDevice.setSharedArray(sharedArray);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        BrsDevice.isWorkerThread = previousWorkerFlag;
        BrsDevice.setSharedArray(previousArray);
    });

    /**
     * Runs an app, calling `onArmed` when it prints "armed": the statements after that print are the
     * ones that run before the next counted poll.
     */
    async function run(lines, { onArmed, debugOnCrash = false } = {}) {
        const fileMap = new Map([["main.brs", new Blob([lines.join("\n")], { type: "text/plain" })]]);
        const payload = await createPayloadFromFileMap(fileMap, { debugOnCrash });
        const streams = createMockStreams();
        streams.stdoutSpy.mockImplementation((text) => {
            if (String(text).includes("armed")) {
                onArmed?.();
            }
            return true;
        });
        await executeFile(payload, streams);
        return allArgs(streams.stdoutSpy).join("");
    }

    /** Stands in for the other side of every `Atomics.wait`, recording what this thread waited for. */
    function recordWaits() {
        const waits = [];
        BrsDevice.isWorkerThread = true;
        vi.spyOn(Atomics, "wait").mockImplementation((array, index) => {
            if (index === DataType.DBT) {
                waits.push("other debug session");
                array[DataType.DBT] = -1;
            } else if (index === DataType.DBG) {
                waits.push("prompt");
                const text = "exit";
                for (let i = 0; i <= text.length; i++) {
                    array[DataBufferIndex + i] = i < text.length ? text.charCodeAt(i) : 0;
                }
                array[DataType.DBG] = DebugCommand.EXPR;
            }
            return "ok";
        });
        return waits;
    }

    it("doesn't poll the shared array on every statement", async () => {
        const poll = vi.spyOn(BrsDevice, "checkBreakCommand");
        await run(["sub main()", "    x = 0", "    for i = 1 to 10000", "        x = x + i", "    end for", "end sub"]);
        // 20000+ statements; polling each one put atomics on every statement.
        expect(poll.mock.calls.length).toBeGreaterThan(0);
        expect(poll.mock.calls.length).toBeLessThan(2000);
    });

    it("ends a busy loop on an exit command", async () => {
        // Bounded: an endless loop would hang the run, not fail, if polling broke.
        const output = await run(
            [
                "sub main()",
                `    print "armed"`,
                "    for i = 1 to 10000",
                "        x = i",
                "    end for",
                `    print "finished"`,
                "end sub",
            ],
            { onArmed: () => (sharedArray[DataType.DBG] = DebugCommand.EXIT) }
        );
        expect(output).toContain("armed");
        expect(output).not.toContain("finished");
    });

    it("polls right after a native call that blocks", async () => {
        const output = await run(
            [
                "sub main()",
                `    print "armed"`,
                "    for i = 1 to 10",
                "        sleep(20)",
                `        print "slept"`,
                "    end for",
                "end sub",
            ],
            { onArmed: () => (sharedArray[DataType.DBG] = DebugCommand.EXIT) }
        );
        expect(output.split("slept").length - 1).toBeLessThanOrEqual(1);
    });

    describe.each([
        ["STOP", "    stop"],
        ["a crash", "    x = invalid.field"],
    ])("before %s opens the debugger", (_name, statement) => {
        const app = ["sub main()", `    print "armed"`, statement, "end sub"];

        it("waits for another thread's debug session", async () => {
            const waits = recordWaits();
            await run(app, { debugOnCrash: true, onArmed: () => (sharedArray[DataType.DBT] = 7) });
            expect(waits).toEqual(["other debug session", "prompt"]);
        });

        it("honors a pending exit instead of prompting", async () => {
            const waits = recordWaits();
            await run(app, {
                debugOnCrash: true,
                onArmed: () => (sharedArray[DataType.DBG] = DebugCommand.EXIT),
            });
            expect(waits).toEqual([]);
        });
    });
});
