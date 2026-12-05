const path = require("path");
const { spawnSync } = require("node:child_process");

// A host stop (`terminateApp`) that finds the render thread inside one long node-canvas operation
// used to abort the whole process with "FATAL ERROR: Error::ThrowAsJavaScriptException napi_throw"
// when its forced `worker.terminate()` landed in a native call (see src/node/workerLoad.ts). Runs
// in a child process because the failure kills the process. Requires `npm run build:cli`.
// This end-to-end test only covers the guard while some text measure stays long: its fixture
// ellipsizes a long label, which is slow only while the ellipsis is cut one character at a time. The
// deterministic guard test is test/brsTypes/components/RoFontExitRequested.test.js; that one is the
// real check.
describe("terminating an app stuck in a long canvas operation", { timeout: 60000 }, () => {
    it("lets the render thread unwind and finish instead of aborting the process", () => {
        const script = path.join(__dirname, "resources", "force-terminate-repro.js");
        const child = spawnSync(process.execPath, [script], { encoding: "utf8", timeout: 45000 });
        const output = `${child.stdout}${child.stderr}`;
        expect(output).not.toContain("FATAL ERROR");
        expect(child.signal).toBeNull();
        expect(child.status).toBe(0);
        expect(output).toContain("RESULT EXIT_USER_NAV");
    });
});
