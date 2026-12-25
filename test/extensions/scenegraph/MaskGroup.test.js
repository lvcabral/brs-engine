const fs = require("fs");
const path = require("path");
const { createCanvas } = require("canvas");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot } = scenegraph;
const { BrsDevice, BrsString, BrsBoolean, Float, Int32, RoArray, RoAssociativeArray, RoBitmap, IfDraw2D, Interpreter } =
    core;

function vector(values) {
    return new RoArray(values.map((v) => new Float(v)));
}

/** Creates a solid-white mask PNG with a 2px transparent border so edge-clamping stays transparent. */
function createRectMaskPng(width, height) {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "rgba(255, 255, 255, 1)";
    ctx.fillRect(2, 2, width - 4, height - 4);
    return canvas.toBuffer("image/png");
}

function alphaAt(bitmap, x, y) {
    return bitmap.getContext().getImageData(x, y, 1, 1).data[3];
}

describe("MaskGroup maskSize scaling across display modes", () => {
    const MASK_URI = "tmp:/test_mask_100x50.png";
    let interpreter;
    let originalDisplayMode;
    let originalScene;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        BrsDevice.fileSystem.writeFileSync(MASK_URI, createRectMaskPng(100, 50));
    });

    beforeEach(() => {
        interpreter = new Interpreter();
        originalDisplayMode = BrsDevice.deviceInfo.displayMode;
        originalScene = sgRoot.scene;
    });

    afterEach(() => {
        BrsDevice.deviceInfo.displayMode = originalDisplayMode;
        sgRoot._scene = originalScene;
        sgRoot.setFocused();
    });

    /** Renders a full-scene white Rectangle inside a MaskGroup and returns its RoBitmap. */
    function renderMaskedScene({ sceneResolution, displayMode, maskSize, maskOffset = [0, 0] }) {
        BrsDevice.deviceInfo.displayMode = displayMode;

        const scene = SGNodeFactory.createNode("Scene");
        sgRoot.setScene(scene);
        scene.setResolution(sceneResolution);

        const { width, height } = scene.ui;
        const maskGroup = SGNodeFactory.createNode("MaskGroup");
        maskGroup.setValue("maskUri", new BrsString(MASK_URI));
        maskGroup.setValue("maskSize", vector(maskSize));
        maskGroup.setValue("maskOffset", vector(maskOffset));

        const rect = SGNodeFactory.createNode("Rectangle");
        rect.setValue("width", new Float(width));
        rect.setValue("height", new Float(height));
        rect.setValue("color", new Int32(0xffffffff));
        maskGroup.appendChildToParent(rect);
        scene.appendChildToParent(maskGroup);

        const target = new RoBitmap(
            new RoAssociativeArray([
                { name: new BrsString("width"), value: new Int32(width) },
                { name: new BrsString("height"), value: new Int32(height) },
                { name: new BrsString("alphaEnable"), value: BrsBoolean.True },
            ])
        );
        const draw2D = new IfDraw2D(target);
        maskGroup.renderNode(interpreter, [0, 0], 0, 1, draw2D);
        return target;
    }

    test("scales explicit maskSize by 1.5x for an FHD scene on a 720p display", () => {
        const target = renderMaskedScene({
            sceneResolution: "FHD",
            displayMode: "720p",
            maskSize: [200, 100],
        });

        // [200, 100] scales by 1.5x to [300, 150] in FHD scene space.
        expect(alphaAt(target, 250, 120)).toBe(255);
        expect(alphaAt(target, 320, 120)).toBe(0);
    });

    test("keeps explicit maskSize unscaled for an FHD scene on a 1080p display", () => {
        const target = renderMaskedScene({
            sceneResolution: "FHD",
            displayMode: "1080p",
            maskSize: [200, 100],
        });

        expect(alphaAt(target, 150, 50)).toBe(255);
        expect(alphaAt(target, 250, 50)).toBe(0);
    });

    test("keeps explicit maskSize unscaled for an HD scene on a 720p display", () => {
        const target = renderMaskedScene({
            sceneResolution: "HD",
            displayMode: "720p",
            maskSize: [200, 100],
        });

        expect(alphaAt(target, 150, 50)).toBe(255);
        expect(alphaAt(target, 250, 50)).toBe(0);
    });

    test("uses unscaled bitmap dimensions when maskSize is [0, 0] on FHD + 720p", () => {
        const target = renderMaskedScene({
            sceneResolution: "FHD",
            displayMode: "720p",
            maskSize: [0, 0],
        });

        // Fallback uses the 100x50 bitmap dimensions directly (not scaled to 150x75).
        expect(alphaAt(target, 50, 25)).toBe(255);
        expect(alphaAt(target, 120, 25)).toBe(0);
        expect(alphaAt(target, 50, 60)).toBe(0);
    });

    test("keeps maskOffset in UI coordinates on FHD + 720p", () => {
        const target = renderMaskedScene({
            sceneResolution: "FHD",
            displayMode: "720p",
            maskSize: [200, 100],
            maskOffset: [100, 50],
        });

        // Offset stays at [100, 50] while maskSize scales to [300, 150] -> [100..400, 50..200].
        expect(alphaAt(target, 80, 70)).toBe(0);
        expect(alphaAt(target, 120, 70)).toBe(255);
        expect(alphaAt(target, 380, 180)).toBe(255);
        expect(alphaAt(target, 420, 180)).toBe(0);
    });
});
