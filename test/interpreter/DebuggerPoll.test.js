const brs = require("../../packages/node/bin/brs.node");
const { BrsDevice, DebugCommand } = brs;
const { createMockStreams, executeFromFileMap } = require("../e2e/E2ETests");

function run(source) {
    const fileMap = new Map([["main.brs", new Blob([source], { type: "text/plain" })]]);
    return executeFromFileMap(fileMap, createMockStreams());
}

describe("interpreter shared-array poll", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("doesn't poll the shared array on every statement", async () => {
        const poll = vi.spyOn(BrsDevice, "checkBreakCommand");
        await run(
            ["sub main()", "    x = 0", "    for i = 1 to 10000", "        x = x + i", "    end for", "end sub"].join(
                "\n"
            )
        );
        // 20000+ statements; polling each one put atomics on every statement.
        expect(poll.mock.calls.length).toBeGreaterThan(0);
        expect(poll.mock.calls.length).toBeLessThan(2000);
    });

    it("still ends an endless loop on an exit command", async () => {
        const original = BrsDevice.checkBreakCommand.bind(BrsDevice);
        let calls = 0;
        vi.spyOn(BrsDevice, "checkBreakCommand").mockImplementation((debugSession) => {
            calls++;
            return calls > 3 ? DebugCommand.EXIT : original(debugSession);
        });
        await run(["sub main()", "    while true", "    end while", "end sub"].join("\n"));
        expect(calls).toBeGreaterThan(3);
    });
});
