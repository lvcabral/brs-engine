const fs = require("fs");
const path = require("path");
const { createCanvas } = require("canvas");
const brs = require("../../../packages/node/bin/brs.node");
const { RoBitmap } = brs.types;
const { pixel, countReads } = require("../../testUtils/canvas");

describe("RoBitmap 9-patch parsing", () => {
    it("flags non 9-patch bitmaps and returns no patch sizes", () => {
        const canvas = createCanvas(4, 4);
        const bitmap = new RoBitmap(canvas.toBuffer("image/png"), "pkg:/images/plain.png");

        expect(bitmap.ninePatch).toBe(false);
        expect(bitmap.getPatchSizes()).toBeUndefined();
    });

    it("parses asymmetric stretch markers and content margins (inputField.9.png)", () => {
        const fixture = path.join(__dirname, "../../../src/extensions/scenegraph/common/images/inputField.9.png");
        const bitmap = new RoBitmap(fs.readFileSync(fixture), "pkg:/images/inputField.9.png");

        expect(bitmap.ninePatch).toBe(true);
        // 75x75 image; top marker x:[12,63], left marker y:[13,61] => asymmetric left(11) != right(10)
        // bottom/right padding markers span 25..49 => margins of 24 on every side.
        expect(bitmap.getPatchSizes()).toEqual({
            left: 11,
            right: 10,
            top: 12,
            bottom: 12,
            margins: { left: 24, right: 24, top: 24, bottom: 24 },
        });
    });

    it("parses a single-pixel center marker (pill-style) keeping the caps fixed", () => {
        // 11x11 image: stretch marker is a single pixel at the center of the top row / left column,
        // padding markers span the full content edge (margins of 0) - the pill_button layout.
        const size = 11;
        const canvas = createCanvas(size, size);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "rgba(0, 0, 0, 1)";
        const center = (size - 1) / 2; // 5
        ctx.fillRect(center, 0, 1, 1); // top stretch marker (single pixel)
        ctx.fillRect(0, center, 1, 1); // left stretch marker (single pixel)
        ctx.fillRect(1, size - 1, size - 2, 1); // bottom padding marker (full content)
        ctx.fillRect(size - 1, 1, 1, size - 2); // right padding marker (full content)

        const bitmap = new RoBitmap(canvas.toBuffer("image/png"), "pkg:/images/pill.9.png");

        expect(bitmap.ninePatch).toBe(true);
        // content length = 9; marker at index 5 => fixed inset 4 on each side, center stretch = 1.
        expect(bitmap.getPatchSizes()).toEqual({
            left: 4,
            right: 4,
            top: 4,
            bottom: 4,
            margins: { left: 0, right: 0, top: 0, bottom: 0 },
        });
    });

    it("accepts a single-axis 9-patch (top stretch marker only, no left marker)", () => {
        // A horizontal pill: only the TOP row has a stretch marker (fixed rounded caps, stretch
        // center); the LEFT column is blank because the height is fixed. This must still be a valid
        // 9-patch — the missing axis is fully stretchable (0 fixed insets), so it scales uniformly.
        // Requiring both markers rejected it, and it then drew as a plain stretched bitmap that
        // scaled the black marker border into view (visible edge lines).
        const w = 20;
        const h = 12;
        const canvas = createCanvas(w, h);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "rgba(255, 255, 255, 1)";
        ctx.fillRect(1, 1, w - 2, h - 2);
        ctx.fillStyle = "rgba(0, 0, 0, 1)";
        // Top stretch marker spanning the middle (fixed caps of 8 on each side: content 1..18,
        // marker 9..10 => before/after = 8).
        ctx.fillRect(9, 0, 2, 1);
        // No left column marker. Content-padding markers on bottom/right (full content).
        ctx.fillRect(1, h - 1, w - 2, 1);
        ctx.fillRect(w - 1, 1, 1, h - 2);

        const bitmap = new RoBitmap(canvas.toBuffer("image/png"), "pkg:/images/hpill.9.png");

        expect(bitmap.ninePatch).toBe(true);
        expect(bitmap.getPatchSizes()).toEqual({
            left: 8,
            right: 8,
            // No left marker => the whole height is stretchable: top/bottom fixed insets are 0.
            top: 0,
            bottom: 0,
            margins: { left: 0, right: 0, top: 0, bottom: 0 },
        });
    });

    it("accepts semi-transparent marker pixels", () => {
        // Authored `.9.png`s ship semi-transparent markers — a palette entry of rgba(0,0,0,128) is
        // common, since some optimizers quantize the 1px border. Requiring fully opaque black made
        // the scan miss those edges, so the insets came out wrong and the asset drew pinched at the
        // ends with a bulging middle instead of a uniform bar.
        const size = 10;
        const canvas = createCanvas(size, size);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "rgba(255, 255, 255, 1)";
        ctx.fillRect(1, 1, size - 2, size - 2);
        ctx.fillStyle = "rgba(0, 0, 0, 0.5)"; // 50% alpha markers, not opaque
        ctx.fillRect(4, 0, 2, 1); // top stretch marker
        ctx.fillRect(0, 4, 1, 2); // left stretch marker

        const bitmap = new RoBitmap(canvas.toBuffer("image/png"), "pkg:/images/faint.9.png");

        expect(bitmap.ninePatch).toBe(true);
        // Content spans 1..8; marker at 4..5 => fixed insets of 3 on every side.
        expect(bitmap.getPatchSizes()).toEqual({
            left: 3,
            right: 3,
            top: 3,
            bottom: 3,
            margins: { left: 0, right: 0, top: 0, bottom: 0 },
        });
    });

    it("ignores black corner pixels shared between two edge markers", () => {
        // A marker only ever spans the content range, so a black CORNER belongs to no edge. Counting
        // one dragged the marker's first/last index onto the border and yielded a NEGATIVE inset,
        // which drawNinePatch turned into a center band overlapping the fixed corners. Assets that
        // mark two adjacent edges commonly share the corner pixel, so this is not a malformed asset.
        const size = 10;
        const canvas = createCanvas(size, size);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "rgba(255, 255, 255, 1)";
        ctx.fillRect(1, 1, size - 2, size - 2);
        ctx.fillStyle = "rgba(0, 0, 0, 1)";
        ctx.fillRect(4, 0, 2, 1); // top stretch marker
        ctx.fillRect(0, 4, 1, 2); // left stretch marker
        // Bottom padding marker running into BOTH bottom corners, and a right marker into the
        // bottom-right corner — the shared-corner case.
        ctx.fillRect(0, size - 1, size, 1);
        ctx.fillRect(size - 1, 1, 1, size - 1);

        const bitmap = new RoBitmap(canvas.toBuffer("image/png"), "pkg:/images/corners.9.png");

        expect(bitmap.ninePatch).toBe(true);
        const sizes = bitmap.getPatchSizes();
        // Every inset must be >= 0: a negative one is what produced the deformed render.
        for (const key of ["left", "right", "top", "bottom"]) {
            expect(sizes[key]).toBeGreaterThanOrEqual(0);
        }
        for (const key of ["left", "right", "top", "bottom"]) {
            expect(sizes.margins[key]).toBeGreaterThanOrEqual(0);
        }
        expect(sizes).toEqual({
            left: 3,
            right: 3,
            top: 3,
            bottom: 3,
            margins: { left: 0, right: 0, top: 0, bottom: 0 },
        });
    });

    it("draws a wide bar from a small 9-patch at uniform height", () => {
        // End-to-end shape of the deformed-progress-bar report: a small rounded-bar asset drawn much
        // wider than its source must paint a CONSTANT height across its stretched middle. Wrong
        // insets made the center band taller than the fixed ends — thin at the borders, bulging in
        // the middle.
        const size = 10;
        const src = createCanvas(size, size);
        const sctx = src.getContext("2d");
        sctx.fillStyle = "rgba(255, 255, 255, 1)";
        sctx.fillRect(1, 1, size - 2, size - 2);
        sctx.fillStyle = "rgba(0, 0, 0, 0.5)";
        sctx.fillRect(4, 0, 2, 1);
        sctx.fillRect(0, 4, 1, 2);
        sctx.fillStyle = "rgba(0, 0, 0, 1)";
        sctx.fillRect(0, size - 1, size, 1); // bottom marker through both corners
        const bitmap = new RoBitmap(src.toBuffer("image/png"), "pkg:/images/bar.9.png");
        expect(bitmap.ninePatch).toBe(true);

        const { RoAssociativeArray, BrsString, Int32, BrsBoolean, IfDraw2D } = brs.types;
        const target = new RoBitmap(
            new RoAssociativeArray([
                { name: new BrsString("width"), value: new Int32(60) },
                { name: new BrsString("height"), value: new Int32(30) },
                { name: new BrsString("alphaEnable"), value: BrsBoolean.True },
            ])
        );
        const barHeight = 6;
        new IfDraw2D(target).drawNinePatch(bitmap, { x: 0, y: 0, width: 40, height: barHeight }, undefined, 1);

        const data = target.getContext().getImageData(0, 0, 60, 30).data;
        const paintedHeight = (x) => {
            let count = 0;
            for (let y = 0; y < 30; y++) {
                if (data[(x + y * 60) * 4 + 3] > 8) {
                    count++;
                }
            }
            return count;
        };
        // Sample across the stretched middle (past the 3px fixed caps on each end).
        for (let x = 4; x < 36; x++) {
            expect(paintedHeight(x)).toBe(barHeight);
        }
        // Nothing painted beyond the requested width.
        expect(paintedHeight(41)).toBe(0);
    });
});

describe("RoBitmap tint cache", () => {
    const { RoAssociativeArray, BrsString, Int32, BrsBoolean, RoRegion, sweepIdleTints } = brs.types;
    const RED = 0xff0000ff;
    const GREEN = 0x00ff00ff;
    const BLUE = 0x0000ffff;

    // The cache clock only moves on message-loop passes; tests pass their own times, ahead of any earlier pass.
    let now = performance.now() + 1e6;
    function messageLoopPass(ms = 0) {
        now += ms;
        sweepIdleTints(now);
    }

    function whiteBitmap(size = 8, height = size) {
        const bitmap = new RoBitmap(
            new RoAssociativeArray([
                { name: new BrsString("width"), value: new Int32(size) },
                { name: new BrsString("height"), value: new Int32(height) },
                { name: new BrsString("alphaEnable"), value: BrsBoolean.True },
            ])
        );
        bitmap.clearCanvas(0xffffffff);
        return bitmap;
    }

    function alternate(bitmap) {
        for (let i = 0; i < 3; i++) {
            bitmap.getRgbaCanvas(RED);
            bitmap.getRgbaCanvas(GREEN);
        }
    }

    it("returns the right colour for each tint when tints alternate", () => {
        const bitmap = whiteBitmap();
        // A tinted canvas is drawn right away; it only has to hold until the next tint.
        for (let i = 0; i < 3; i++) {
            expect(pixel(bitmap.getRgbaCanvas(RED))).toEqual([255, 0, 0, 255]);
            expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 255, 0, 255]);
            expect(pixel(bitmap.getRgbaCanvas(BLUE))).toEqual([0, 0, 255, 255]);
        }
    });

    it("reuses the tinted canvas when a tint comes back", () => {
        const bitmap = whiteBitmap();
        const first = bitmap.getRgbaCanvas(RED);
        bitmap.getRgbaCanvas(GREEN);
        expect(bitmap.getRgbaCanvas(RED)).toBe(first);
        expect(pixel(first)).toEqual([255, 0, 0, 255]);
    });

    it("re-tints every cached colour after the bitmap is drawn into", () => {
        const bitmap = whiteBitmap();
        bitmap.getRgbaCanvas(RED);
        bitmap.getRgbaCanvas(GREEN);
        // Grey source: every tint must now come out at half strength.
        bitmap.clearCanvas(0x808080ff);
        expect(pixel(bitmap.getRgbaCanvas(RED))).toEqual([128, 0, 0, 255]);
        expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 128, 0, 255]);
        bitmap.makeDirty();
        bitmap.getContext().fillStyle = "#000000";
        bitmap.getContext().fillRect(0, 0, 8, 8);
        expect(pixel(bitmap.getRgbaCanvas(RED))).toEqual([0, 0, 0, 255]);
    });

    it("re-tints after a compositor draws into the bitmap", () => {
        const bitmap = whiteBitmap();
        bitmap.getRgbaCanvas(RED);
        const black = whiteBitmap();
        black.clearCanvas(0x000000ff);
        // roCompositor writes its sprites into the destination through drawImageToContext.
        bitmap.drawImageToContext(black.getCanvas(), 0, 0);
        expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 0, 0, 255]);
        expect(pixel(bitmap.getRgbaCanvas(RED))).toEqual([0, 0, 0, 255]);
    });

    it("keeps tinting correctly past the cache size", () => {
        const bitmap = whiteBitmap();
        for (let i = 0; i < 600; i++) {
            const level = i % 256;
            const rgba = ((level << 24) | 0xff) >>> 0;
            expect(pixel(bitmap.getRgbaCanvas(rgba))).toEqual([level, 0, 0, 255]);
        }
    });

    function region(bitmap, x, y, width, height) {
        return new RoRegion(bitmap, new Int32(x), new Int32(y), new Int32(width), new Int32(height));
    }

    it("re-tints after a region of the bitmap is drawn tinted into it", () => {
        // Device-checked (test/simulator/probes/bitmap-tint-cache-probe, self.region).
        const bitmap = whiteBitmap(32, 16);
        bitmap.getContext().fillStyle = "#000000";
        bitmap.getContext().fillRect(16, 0, 16, 16);
        bitmap.makeDirty();
        expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 255, 0, 255]);
        bitmap.drawImage(region(bitmap, 16, 0, 16, 16), 0, 0, 1, 1, RED);
        expect(pixel(bitmap.getCanvas())).toEqual([0, 0, 0, 255]);
        expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 0, 0, 255]);
        expect(pixel(bitmap.getRgbaCanvas(RED))).toEqual([0, 0, 0, 255]);
    });

    it("shares one copy between blend colors that differ only in alpha", () => {
        const bitmap = whiteBitmap();
        const opaque = bitmap.getRgbaCanvas(RED);
        expect(bitmap.getRgbaCanvas(0xff000080)).toBe(opaque);
        expect(bitmap.getRgbaCanvas(0xff000000)).toBe(opaque);
        // BrightScript passes &hFF0000FF as a signed Integer.
        expect(bitmap.getRgbaCanvas(RED | 0)).toBe(opaque);
        expect(pixel(opaque)).toEqual([255, 0, 0, 255]);
    });

    it("keeps one copy of a bitmap larger than the cache budget", () => {
        const bitmap = whiteBitmap(2001, 2000);
        const counter = countReads(bitmap);
        const first = bitmap.getRgbaCanvas(RED);
        expect(bitmap.getRgbaCanvas(RED)).toBe(first);
        expect(counter.reads).toBe(1);
        bitmap.dispose();
    });

    it("keeps the source pixels only for a bitmap drawn with several tints", () => {
        const single = whiteBitmap();
        single.getRgbaCanvas(RED);
        single.getRgbaCanvas(RED);
        expect(single.tints.source).toBeUndefined();

        const multi = whiteBitmap();
        const counter = countReads(multi);
        multi.getRgbaCanvas(RED);
        multi.getRgbaCanvas(GREEN);
        expect(counter.reads).toBe(2);
        multi.makeDirty();
        multi.getRgbaCanvas(RED);
        multi.getRgbaCanvas(GREEN);
        multi.getRgbaCanvas(BLUE);
        expect(counter.reads).toBe(3);
        expect(pixel(multi.getRgbaCanvas(BLUE))).toEqual([0, 0, 255, 255]);
    });

    it("gives a tint its own copy only when it comes back", () => {
        const bitmap = whiteBitmap();
        bitmap.getRgbaCanvas(RED);
        // A colour animation: every tint is new.
        for (let level = 0; level < 100; level++) {
            expect(pixel(bitmap.getRgbaCanvas(((level << 16) | 0xff) >>> 0))).toEqual([0, level, 0, 255]);
        }
        expect(bitmap.tints.entries.size).toBe(1);
        // The second draw keeps the scratch canvas it was painted into as its copy.
        const green = bitmap.getRgbaCanvas(GREEN);
        expect(green).toBe(bitmap.tints.scratch);
        expect(bitmap.getRgbaCanvas(GREEN)).toBe(green);
        expect(bitmap.tints.scratch).toBeUndefined();
        expect(bitmap.tints.entries.size).toBe(2);
        expect(bitmap.getRgbaCanvas(GREEN)).toBe(bitmap.getRgbaCanvas(GREEN));
    });

    it("releases idle copies and pixels on a message-loop pass, keeping the latest copy", () => {
        messageLoopPass(10_000);
        const bitmap = whiteBitmap();
        alternate(bitmap);
        expect(bitmap.tints.entries.size).toBe(2);
        expect(bitmap.tints.source).toBeDefined();
        messageLoopPass(500);
        expect(bitmap.tints.entries.size).toBe(2);
        messageLoopPass(1000);
        expect(bitmap.tints.entries.size).toBe(1);
        expect(bitmap.tints.scratch).toBeUndefined();
        expect(bitmap.tints.source).toBeUndefined();
        expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 255, 0, 255]);
        expect(pixel(bitmap.getRgbaCanvas(RED))).toEqual([255, 0, 0, 255]);
    });

    it("keeps copies that are still in use", () => {
        messageLoopPass(10_000);
        const bitmap = whiteBitmap();
        alternate(bitmap);
        for (let frame = 0; frame < 5; frame++) {
            messageLoopPass(600);
            alternate(bitmap);
        }
        expect(bitmap.tints.entries.size).toBe(2);
        expect(bitmap.tints.source).toBeDefined();
    });

    it("draws a tint held in the scratch canvas again without repainting it", () => {
        // Over the per-bitmap budget, so the second tint lives in the scratch canvas.
        const bitmap = whiteBitmap(2001, 2000);
        bitmap.getRgbaCanvas(RED);
        const green = bitmap.getRgbaCanvas(GREEN);
        expect(green).toBe(bitmap.tints.scratch);
        green.getContext("2d").fillStyle = "#123456";
        green.getContext("2d").fillRect(0, 0, 1, 1);
        expect(bitmap.getRgbaCanvas(GREEN)).toBe(green);
        expect(pixel(green)).toEqual([0x12, 0x34, 0x56, 255]);
        bitmap.makeDirty();
        expect(pixel(bitmap.getRgbaCanvas(GREEN))).toEqual([0, 255, 0, 255]);
        bitmap.dispose();
    });

    it("stops keeping the source pixels once the bitmap is tinted one way again", () => {
        const bitmap = whiteBitmap();
        bitmap.getRgbaCanvas(RED);
        bitmap.getRgbaCanvas(GREEN);
        bitmap.makeDirty();
        bitmap.getRgbaCanvas(RED);
        expect(bitmap.tints.source).toBeDefined();
        bitmap.makeDirty();
        bitmap.getRgbaCanvas(RED);
        expect(bitmap.tints.source).toBeUndefined();
    });

    it("re-tints at the new size after the surface is resized", () => {
        const bitmap = whiteBitmap();
        alternate(bitmap);
        const canvas = bitmap.getCanvas();
        canvas.width = 4;
        canvas.height = 4;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 4, 4);
        bitmap.makeDirty();
        const blue = bitmap.getRgbaCanvas(BLUE);
        expect(blue.width).toBe(4);
        expect(pixel(blue, 3, 3)).toEqual([0, 0, 255, 255]);
        const red = bitmap.getRgbaCanvas(RED);
        expect(red.width).toBe(4);
        expect(pixel(red, 3, 3)).toEqual([255, 0, 0, 255]);
    });

    describe("settings that leave the pixels alone keep the tinted copies", () => {
        const { Interpreter } = brs;
        const interpreter = new Interpreter();
        const call = (object, method, ...args) => object.getMethod(method).call(interpreter, ...args);
        const cases = [
            [
                "roRegion.Offset",
                (bmp, rgn) => call(rgn, "offset", new Int32(4), new Int32(0), new Int32(0), new Int32(0)),
            ],
            ["roRegion.Set", (bmp, rgn) => call(rgn, "set", region(bmp, 8, 0, 8, 8))],
            ["roRegion.SetPretranslation", (bmp, rgn) => call(rgn, "setPretranslation", new Int32(-4), new Int32(-4))],
            ["roRegion.SetScaleMode", (bmp, rgn) => call(rgn, "setScaleMode", new Int32(1))],
            ["roRegion.SetWrap", (bmp, rgn) => call(rgn, "setWrap", BrsBoolean.True)],
            ["roRegion.SetAlphaEnable", (bmp, rgn) => call(rgn, "setAlphaEnable", BrsBoolean.False)],
            ["roBitmap.SetAlphaEnable", (bmp) => call(bmp, "setAlphaEnable", BrsBoolean.False)],
        ];
        for (const [name, change] of cases) {
            it(name, () => {
                const bitmap = whiteBitmap(16, 8);
                const rgn = region(bitmap, 0, 0, 8, 8);
                const red = bitmap.getRgbaCanvas(RED);
                const green = bitmap.getRgbaCanvas(GREEN);
                const counter = countReads(bitmap);
                change(bitmap, rgn);
                expect(rgn.getRgbaCanvas(RED)).toBe(red);
                expect(rgn.getRgbaCanvas(GREEN)).toBe(green);
                expect(counter.reads).toBe(0);
                expect(pixel(red)).toEqual([255, 0, 0, 255]);
                expect(pixel(green)).toEqual([0, 255, 0, 255]);
            });
        }
    });

    it("repaints an existing copy instead of adding a scratch canvas past the global budget", () => {
        // Each holds a scratch canvas and its source pixels: 2 x 4M of the 16M budget.
        const full = [whiteBitmap(2000), whiteBitmap(2000)];
        for (const bitmap of full) {
            alternate(bitmap);
            expect(bitmap.tints.scratch).toBeDefined();
        }
        const over = whiteBitmap(2000);
        alternate(over);
        expect(over.tints.scratch).toBeUndefined();
        expect(over.tints.source).toBeUndefined();
        expect(over.tints.entries.size).toBe(1);
        expect(pixel(over.getRgbaCanvas(GREEN))).toEqual([0, 255, 0, 255]);
        expect(pixel(over.getRgbaCanvas(RED))).toEqual([255, 0, 0, 255]);
        for (const bitmap of [...full, over]) {
            bitmap.dispose();
        }
    });
});

describe("RoBitmap area tints for regions", () => {
    const { RoAssociativeArray, BrsString, Int32, BrsBoolean, RoRegion, sweepIdleTints } = brs.types;
    const { drawRotatedObject } = brs.types;
    const TINT = 0xc08040ff;

    function bitmap(width, height) {
        return new RoBitmap(
            new RoAssociativeArray([
                { name: new BrsString("width"), value: new Int32(width) },
                { name: new BrsString("height"), value: new Int32(height) },
                { name: new BrsString("alphaEnable"), value: BrsBoolean.True },
            ])
        );
    }

    // Every pixel different, some translucent, so a shifted or missing neighbour shows up.
    function atlas(width = 512, height = 256) {
        const bmp = bitmap(width, height);
        const ctx = bmp.getContext();
        const image = ctx.createImageData(width, height);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                image.data.set([(x * 7) % 256, (y * 13) % 256, ((x + y) * 5) % 256, (x * y) % 3 ? 255 : 128], i);
            }
        }
        ctx.putImageData(image, 0, 0);
        bmp.makeDirty();
        return bmp;
    }

    // What drawing the region from the whole tinted bitmap gives: the region of a bitmap holding those pixels, untinted.
    function wholeTinted(source) {
        const copy = bitmap(source.width, source.height);
        copy.getContext().drawImage(source.getRgbaCanvas(TINT), 0, 0);
        return copy;
    }

    function region(bmp, x, y, width, height) {
        return new RoRegion(bmp, new Int32(x), new Int32(y), new Int32(width), new Int32(height));
    }

    function target() {
        const bmp = bitmap(256, 256);
        bmp.clearCanvas(0x404040ff);
        return bmp;
    }

    function pixels(bmp) {
        return bmp.getContext().getImageData(0, 0, bmp.width, bmp.height).data;
    }

    // Smooth scaling by a fraction samples from the area's origin rather than the bitmap's, which can round a
    // channel 1 off (measured in brs-desktop too: under 0.05% of the pixels); everything else is exact.
    const cases = [
        ["at 1:1", { rect: [100, 60, 40, 30] }, (dst, rgn, rgba) => dst.drawImage(rgn, 20, 30, 1, 1, rgba)],
        [
            "scaled up, smooth",
            { rect: [100, 60, 40, 30], smooth: true, rounding: 1 },
            (dst, rgn, rgba) => dst.drawImage(rgn, 3, 5, 2.7, 3.1, rgba),
        ],
        [
            "scaled down, smooth",
            { rect: [64, 32, 200, 150], smooth: true },
            (dst, rgn, rgba) => dst.drawImage(rgn, 9, 7, 0.23, 0.31, rgba),
        ],
        [
            "mirrored",
            { rect: [100, 60, 40, 30], smooth: true, rounding: 1 },
            (dst, rgn, rgba) => dst.drawImage(rgn, 200, 90, -1.5, 1.5, rgba),
        ],
        [
            "rotated, smooth",
            { rect: [100, 60, 40, 30], smooth: true },
            (dst, rgn, rgba) => drawRotatedObject(dst, rgn, 128, 64, 33, rgba),
        ],
        [
            "past the bitmap's edge",
            { rect: [490, 230, 64, 64], smooth: true, rounding: 1 },
            (dst, rgn, rgba) => dst.drawImage(rgn, 10, 10, 1.7, 1.7, rgba),
        ],
        [
            "at the bitmap's origin",
            { rect: [0, 0, 24, 24] },
            (dst, rgn, rgba) => dst.drawImage(rgn, 10, 10, 1, 1, rgba),
        ],
        [
            "scaled by a whole number, smooth",
            { rect: [100, 60, 40, 30], smooth: true },
            (dst, rgn, rgba) => dst.drawImage(rgn, 3, 5, 2, 3, rgba),
        ],
        [
            "with a negative width and height",
            { rect: [180, 130, -80, -20] },
            (dst, rgn, rgba) => dst.drawImage(rgn, 60, 50, 1, 1, rgba),
        ],
        [
            "scaled far down, smooth",
            { rect: [64, 32, 128, 128], smooth: true },
            (dst, rgn, rgba) => dst.drawImage(rgn, 9, 7, 0.02, 0.02, rgba),
        ],
        [
            "wrapping",
            { rect: [480, 200, 64, 100], wrap: true },
            (dst, rgn, rgba) => dst.drawImage(rgn, 10, 10, 1, 1, rgba),
        ],
    ];
    for (const [name, { rect, smooth, wrap, rounding = 0 }, draw] of cases) {
        it(`draws the same pixels as the whole tinted bitmap, ${name}`, () => {
            const source = atlas();
            const expected = target();
            const reference = region(wholeTinted(source), ...rect);
            const actual = target();
            const rgn = region(source, ...rect);
            for (const r of [reference, rgn]) {
                r.scaleMode = smooth ? 1 : 0;
                r.wrap = !!wrap;
            }
            draw(expected, reference, undefined);
            draw(actual, rgn, TINT);
            if (rounding === 0) {
                expect(pixels(actual)).toEqual(pixels(expected));
                return;
            }
            const [a, e] = [pixels(actual), pixels(expected)];
            let largest = 0;
            let changed = 0;
            for (let i = 0; i < a.length; i++) {
                largest = Math.max(largest, Math.abs(a[i] - e[i]));
                changed += a[i] === e[i] ? 0 : 1;
            }
            expect(largest).toBeLessThanOrEqual(rounding);
            expect(changed / a.length).toBeLessThan(0.01);
        });
    }

    it("reads back only the area around the region", () => {
        const source = atlas(2048, 1024);
        const ctx = source.getContext();
        const read = ctx.getImageData.bind(ctx);
        const sizes = [];
        ctx.getImageData = (x, y, w, h) => {
            sizes.push(w * h);
            return read(x, y, w, h);
        };
        target().drawImage(region(source, 640, 320, 64, 64), 0, 0, 1, 1, TINT);
        expect(sizes).toEqual([128 * 128]);
    });

    it("re-tints the area after the bitmap is drawn into", () => {
        const source = atlas();
        const rgn = region(source, 100, 60, 40, 30);
        target().drawImage(rgn, 0, 0, 1, 1, TINT);
        source.clearCanvas(0xffffffff);
        const dst = target();
        dst.drawImage(rgn, 0, 0, 1, 1, TINT);
        expect(pixel(dst.getCanvas(), 5, 5)).toEqual([0xc0, 0x80, 0x40, 255]);
    });

    it("keeps the area tints of one bitmap within the bitmap's size", () => {
        const source = atlas(1024, 512);
        const dst = target();
        for (let i = 0; i < 200; i++) {
            dst.drawImage(region(source, (i * 61) % 960, (i * 37) % 448, 64, 64), 0, 0, 1, 1, TINT);
            expect(source.areaTintPixels).toBeLessThanOrEqual(1024 * 512);
        }
        source.dispose();
        expect(source.areaTintPixels).toBe(0);
    });

    it("tints the whole bitmap once instead of cycling through more areas than fit", () => {
        // 64 distinct 32x32 tiles: each pads to a 96x96 area, far more than a 256x256 bitmap's worth.
        const source = atlas(256, 256);
        const dst = target();
        const tiles = [];
        for (let i = 0; i < 64; i++) {
            tiles.push(region(source, (i % 8) * 32, Math.floor(i / 8) * 32, 32, 32));
        }
        for (const tile of tiles) {
            dst.drawImage(tile, 0, 0, 1, 1, TINT);
        }
        expect(source.areaTintPixels).toBeLessThanOrEqual(256 * 256);
        const counter = countReads(source);
        for (let frame = 0; frame < 3; frame++) {
            for (const tile of tiles) {
                dst.drawImage(tile, 0, 0, 1, 1, TINT);
            }
        }
        expect(counter.reads).toBe(0);
    });

    it("draws a region from the whole bitmap's tint when it already has it", () => {
        const source = atlas();
        source.getRgbaCanvas(TINT);
        target().drawImage(region(source, 100, 60, 40, 30), 0, 0, 1, 1, TINT);
        expect(source.areaTints).toBeUndefined();
    });

    it("tints the whole bitmap for a smooth draw scaled below the area's padding", () => {
        for (const smooth of [true, false]) {
            const source = atlas();
            const rgn = region(source, 100, 60, 40, 30);
            rgn.scaleMode = smooth ? 1 : 0;
            target().drawImage(rgn, 0, 0, 0.02, 0.02, TINT);
            expect(source.areaTints?.size).toBe(smooth ? undefined : 1);
        }
    });

    it("releases idle area tints, and makes room for new areas with them", () => {
        let now = performance.now() + 1e7;
        sweepIdleTints(now);
        const source = atlas(256, 256);
        const dst = target();
        // Seven 96x96 areas fill the 256x256 budget.
        const first = [];
        for (let i = 0; i < 7; i++) {
            first.push(region(source, (i % 4) * 64 + 32, Math.floor(i / 4) * 128 + 32, 32, 32));
        }
        for (const tile of first) {
            dst.drawImage(tile, 0, 0, 1, 1, TINT);
        }
        const caches = [...source.areaTints.values()];
        expect(caches.length).toBe(7);
        now += 2000;
        sweepIdleTints(now);
        // The sweep released every copy, the first ones included.
        for (const cache of caches) {
            expect(cache.entries.size).toBe(0);
        }
        // An area at a new place replaces idle ones rather than falling back to the whole bitmap.
        dst.drawImage(region(source, 200, 200, 32, 32), 0, 0, 1, 1, TINT);
        expect(source.tints).toBeUndefined();
        expect(source.areaTints.size).toBeLessThanOrEqual(7);
        source.dispose();
    });

    it("tints a region covering most of its bitmap with the whole bitmap", () => {
        const source = atlas(128, 128);
        target().drawImage(region(source, 8, 8, 100, 100), 0, 0, 1, 1, TINT);
        expect(source.areaTints).toBeUndefined();
        expect(source.tints).toBeDefined();
    });

    it("keeps an atlas's area copies within half the global budget, leaving the rest to others", () => {
        // Release what earlier tests left, so only this test's copies count in the global budget.
        sweepIdleTints(performance.now() + 1e8);
        const source = atlas(2048, 1024);
        const dst = target();
        const tiles = [];
        for (let i = 0; i < 128; i++) {
            tiles.push(region(source, (i % 32) * 64, Math.floor(i / 32) * 256, 64, 64));
        }
        const colors = [0xff0000ff, 0x00ff00ff, 0x0000ffff, 0xffff00ff, 0xff00ffff, 0x00ffffff, 0xff8000ff, 0x8000ffff];
        for (let pass = 0; pass < 2; pass++) {
            for (const color of colors) {
                for (const tile of tiles) {
                    dst.drawImage(tile, 0, 0, 1, 1, color);
                }
            }
        }
        let copies = 0;
        for (const cache of source.areaTints.values()) {
            copies += cache.entries.size * cache.pixels;
        }
        expect(copies).toBeLessThanOrEqual(8_000_000);
        // A bitmap first tinted two ways after the atlas still gets a copy of each.
        const other = bitmap(512, 512);
        for (let i = 0; i < 4; i++) {
            other.getRgbaCanvas(i % 2 ? 0x80ff80ff : 0xff8080ff);
        }
        expect(other.tints.entries.size).toBe(2);
        source.dispose();
        other.dispose();
    });

    it("repaints only the whole tint when a bitmap whose areas overflowed changes", () => {
        // 40 tiles pad to more areas than a 512x512 bitmap's worth, so the last ones use the whole tint.
        const source = atlas(512, 512);
        const dst = target();
        const tiles = [];
        for (let i = 0; i < 40; i++) {
            tiles.push(region(source, (i % 16) * 32, Math.floor(i / 16) * 32, 32, 32));
        }
        const frame = () => {
            for (const tile of tiles) {
                dst.drawImage(tile, 0, 0, 1, 1, TINT);
            }
        };
        frame();
        expect(source.tints).toBeDefined();
        const counter = countReads(source);
        for (let i = 0; i < 3; i++) {
            source.makeDirty();
            frame();
        }
        expect(counter.reads).toBe(3);
        source.dispose();
    });
});
