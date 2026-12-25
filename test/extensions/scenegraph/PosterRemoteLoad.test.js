const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, Field } = scenegraph;
const { BrsDevice, BrsString, RoMessagePort } = core;

const fakeInterpreter = { environment: {}, inSubEnv: () => {} };

function mountCommonVolume() {
    const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
    BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
}

describe("Poster remote image loading", () => {
    beforeAll(mountCommonVolume);

    beforeEach(() => {
        Field.resetDispatch();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        Field.resetDispatch();
    });

    function observeLoadStatus(poster) {
        const statuses = [];
        const port = new RoMessagePort();
        const originalPush = port.pushMessage.bind(port);
        port.pushMessage = (event) => {
            statuses.push(event.fieldValue.getValue());
            originalPush(event);
        };
        poster.addObserver(fakeInterpreter, "unscoped", new BrsString("loadStatus"), port);
        return statuses;
    }

    test("defers remote http/https loadStatus completion to the message loop", () => {
        const poster = SGNodeFactory.createNode("Poster");
        const localBitmap = poster.loadBitmap("common:/images/icon_options.png");
        const loadSpy = vi.spyOn(poster, "loadBitmap").mockImplementation((uri) => {
            return uri === "https://example.invalid/sample.png" ? localBitmap : undefined;
        });
        const statuses = observeLoadStatus(poster);

        poster.setValue("uri", new BrsString("https://example.invalid/sample.png"));

        // Must stay in "loading" synchronously; ready fires only on the message loop.
        expect(poster.getValueJS("loadStatus")).toBe("loading");
        expect(statuses).toEqual(["loading"]);
        expect(loadSpy).not.toHaveBeenCalledWith("https://example.invalid/sample.png");

        Field.deliverMessageLoopCallbacks();

        expect(loadSpy).toHaveBeenCalledWith("https://example.invalid/sample.png");
        expect(poster.getValueJS("loadStatus")).toBe("ready");
        expect(statuses).toEqual(["loading", "ready"]);
    });

    test("fires failed asynchronously on the message loop when remote load fails", () => {
        const poster = SGNodeFactory.createNode("Poster");
        vi.spyOn(poster, "loadBitmap").mockReturnValue(undefined);
        const statuses = observeLoadStatus(poster);

        poster.setValue("uri", new BrsString("http://example.invalid/missing.png"));
        expect(poster.getValueJS("loadStatus")).toBe("loading");
        expect(statuses).toEqual(["loading"]);

        Field.deliverMessageLoopCallbacks();

        expect(poster.getValueJS("loadStatus")).toBe("failed");
        expect(statuses).toEqual(["loading", "failed"]);
    });

    test("cancels stale remote load when uri changes before message loop drains", () => {
        const poster = SGNodeFactory.createNode("Poster");
        const localBitmap = poster.loadBitmap("common:/images/icon_options.png");
        const loadedUris = [];
        vi.spyOn(poster, "loadBitmap").mockImplementation((uri) => {
            if (uri) {
                loadedUris.push(uri);
            }
            return uri === "https://example.invalid/second.png" ? localBitmap : undefined;
        });
        const statuses = observeLoadStatus(poster);

        poster.setValue("uri", new BrsString("https://example.invalid/first.png"));
        poster.setValue("uri", new BrsString("https://example.invalid/second.png"));

        expect(poster.getValueJS("loadStatus")).toBe("loading");
        Field.deliverMessageLoopCallbacks();

        expect(loadedUris).toEqual(["https://example.invalid/second.png"]);
        expect(poster.getValueJS("loadStatus")).toBe("ready");
        expect(statuses).toEqual(["loading", "ready"]);
    });

    test("preserves synchronous local pkg:/ and common:/ loading and cancels prior remote load", () => {
        const poster = SGNodeFactory.createNode("Poster");
        const statuses = observeLoadStatus(poster);

        poster.setValue("uri", new BrsString("https://example.invalid/stale.png"));
        expect(poster.getValueJS("loadStatus")).toBe("loading");

        poster.setValue("uri", new BrsString("common:/images/icon_options.png"));
        expect(poster.getValueJS("loadStatus")).toBe("ready");
        expect(statuses).toEqual(["loading", "ready"]);

        // Draining the message loop must not let the cancelled remote load overwrite "ready".
        Field.deliverMessageLoopCallbacks();
        expect(poster.getValueJS("loadStatus")).toBe("ready");
        expect(statuses).toEqual(["loading", "ready"]);
    });
});
