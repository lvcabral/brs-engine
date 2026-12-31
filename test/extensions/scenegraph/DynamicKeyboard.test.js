const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot } = scenegraph;
const { BrsDevice, BrsString, Int32, RoArray, RoAssociativeArray } = core;

const fakeInterpreter = {};

/**
 * Builds an RSGPalette node from a name→color map. A number is stored as an integer color, a
 * BrsString as a hex-string color — so a single helper covers both storage forms a palette may use.
 */
function makePalette(colors) {
    const members = Object.entries(colors).map(([name, value]) => ({
        name: new BrsString(name),
        // Colors are 32-bit; store as signed (`| 0`) so a high-alpha value isn't clamped by Int32.
        value: typeof value === "number" ? new Int32(value | 0) : value,
    }));
    const palette = SGNodeFactory.createNode("RSGPalette");
    palette.setValue("colors", new RoAssociativeArray(members));
    return palette;
}

/** Builds a jumpToKey array value [section, row, key]. */
function coords(section, row, key) {
    return new RoArray([new Int32(section), new Int32(row), new Int32(key)]);
}

/** Reads the text currently entered in a keyboard. */
function textOf(node) {
    return node.getValueJS("text");
}

describe("Dynamic voice keyboards", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    describe("factory wiring", () => {
        const types = [
            "DynamicKeyGrid",
            "DynamicKeyboard",
            "DynamicMiniKeyboard",
            "DynamicPinPad",
            "DynamicCustomKeyboard",
        ];
        for (const type of types) {
            test(`creates ${type}`, () => {
                const node = SGNodeFactory.createNode(type);
                expect(node).toBeDefined();
                expect(node.constructor.name).toBe(type);
                expect(node.nodeSubtype).toBe(type);
            });
        }
    });

    describe("DynamicKeyGrid default fields", () => {
        test("exposes the documented fields and defaults", () => {
            const grid = SGNodeFactory.createNode("DynamicKeyGrid");
            const fields = grid.getNodeFields();
            const expected = [
                ["keyDefinitionUri", "uri", ""],
                ["mode", "string", ""],
                ["focusVisible", "boolean", true],
                ["horizWrap", "boolean", false],
                ["vertWrap", "boolean", false],
                ["keyFocused", "string", ""],
                ["keySelected", "string", ""],
            ];
            for (const [name, type, value] of expected) {
                const field = fields.get(name.toLowerCase());
                expect(field).toBeDefined();
                expect(field.getType()).toBe(type);
                expect(grid.getValueJS(name)).toBe(value);
            }
        });
    });

    describe("DynamicKeyboardBase fields", () => {
        test("DynamicKeyboard exposes text, hideTextBox, domain and child nodes", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            expect(kbd.getValueJS("text")).toBe("");
            expect(kbd.getValueJS("hideTextBox")).toBe(false);
            expect(kbd.getValueJS("domain")).toBe("generic");
            expect(kbd.textEditBox.constructor.name).toBe("VoiceTextEditBox");
            expect(kbd.keyGrid.constructor.name).toBe("DynamicKeyGrid");
        });

        test("subclass VoiceTextEditBox defaults match the spec", () => {
            const cases = [
                ["DynamicKeyboard", "alphanumeric", 75],
                ["DynamicMiniKeyboard", "alphanumeric", 75],
                ["DynamicPinPad", "numeric", 4],
                ["DynamicCustomKeyboard", "generic", 75],
            ];
            for (const [type, voiceEntryType, maxLen] of cases) {
                const kbd = SGNodeFactory.createNode(type);
                expect(kbd.textEditBox.getValueJS("voiceEntryType")).toBe(voiceEntryType);
                expect(kbd.textEditBox.getValueJS("voiceEnabled")).toBe(true);
                expect(kbd.textEditBox.getValueJS("maxTextLength")).toBe(maxLen);
            }
        });

        test("all dynamic keyboards expose a palette node field that defaults to invalid", () => {
            for (const type of ["DynamicKeyboard", "DynamicMiniKeyboard", "DynamicPinPad", "DynamicCustomKeyboard"]) {
                const kbd = SGNodeFactory.createNode(type);
                const field = kbd.getNodeFields().get("palette");
                expect(field).toBeDefined();
                expect(field.getType()).toBe("node");
                expect(kbd.getValueJS("palette")).toBeNull();
                expect(kbd.getValue("palette").constructor.name).toBe("RoInvalid");
            }
        });

        test("a palette set on the keyboard themes its key grid via the shared Node resolution", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            const palette = makePalette({ PrimaryTextColor: 0x112233ff, FocusItemColor: 0x445566ff });
            kbd.setValue("palette", palette);
            // The key grid is a child of the keyboard, so Node.resolvePaletteColor walks up from the
            // grid, finds the keyboard-level palette, and returns its colors (integer or hex-string).
            expect(kbd.keyGrid.getNodeParent()).toBe(kbd);
            expect(kbd.keyGrid.resolvePaletteColor("PrimaryTextColor", 0xffffffff)).toBe(0x112233ff);
            expect(kbd.keyGrid.resolvePaletteColor("FocusItemColor", 0xffffffff)).toBe(0x445566ff);
            // A color the palette doesn't define falls back to the caller's default.
            expect(kbd.keyGrid.resolvePaletteColor("KeyboardColor", 0xabcdef12)).toBe(0xabcdef12);
        });

        test("resolvePaletteColor accepts hex-string palette values", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.setValue("palette", makePalette({ FocusColor: new BrsString("#0A0B0CFF") }));
            expect(kbd.keyGrid.resolvePaletteColor("FocusColor", 0xffffffff)).toBe(0x0a0b0cff);
        });

        test("resolvePaletteColor accepts high-alpha hex strings (signed parse) and opaque white", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            // A top-bit color parses negative as a signed 32-bit int; it must still resolve
            // (the focus indicator tint), not fall back.
            kbd.setValue("palette", makePalette({ FocusColor: new BrsString("0xE13100FF") }));
            expect(kbd.keyGrid.resolvePaletteColor("FocusColor", 0x12345678) >>> 0).toBe(0xe13100ff);
            // Opaque white parses to -1, which must not collide with the invalid sentinel.
            kbd.setValue("palette", makePalette({ FocusColor: new BrsString("0xFFFFFFFF") }));
            expect(kbd.keyGrid.resolvePaletteColor("FocusColor", 0x12345678) >>> 0).toBe(0xffffffff);
            // A non-color string still falls back.
            kbd.setValue("palette", makePalette({ FocusColor: new BrsString("nonsense") }));
            expect(kbd.keyGrid.resolvePaletteColor("FocusColor", 0x12345678) >>> 0).toBe(0x12345678);
        });

        test("rendering themes the text box from the resolved palette, with a fallback", () => {
            const draw2D = {
                doDrawRotatedText() {},
                doDrawScaledObject() {},
                doDrawRotatedBitmap() {},
                drawNinePatch() {},
                doDrawRotatedRect() {},
            };
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            const textColor = () => kbd.textEditBox.getValueJS("textColor") >>> 0;

            // No palette anywhere: the text box keeps its own default textColor untouched.
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(textColor()).toBe(0xddddddff);

            // A palette defining PrimaryTextColor themes the typed text to match the keys.
            kbd.setValue("palette", makePalette({ PrimaryTextColor: 0x223344ff }));
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(textColor()).toBe(0x223344ff);

            // A palette present but missing PrimaryTextColor falls back to the default keyboard color.
            kbd.setValue("palette", makePalette({ FocusColor: 0x010203ff }));
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(textColor()).toBe(0xffffffff);
        });

        test("PIN pad digits are themed by the palette PrimaryTextColor", () => {
            const draw2D = {
                doDrawRotatedText() {},
                doDrawScaledObject() {},
                doDrawRotatedBitmap() {},
                drawNinePatch() {},
                doDrawRotatedRect() {},
            };
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            sgRoot.setFocused(pad);
            pad.setValue("palette", makePalette({ PrimaryTextColor: 0x99aabbff }));
            pad.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            // The PIN slots/digits read the same textColor field the palette themes. 0x99AABBFF has a
            // high top byte, so this also covers the signed-color path (no Int32 clamping).
            expect(pad.textEditBox.getValueJS("textColor") >>> 0).toBe(0x99aabbff);
        });
    });

    describe("keySelected custom handler", () => {
        afterEach(() => {
            sgRoot._interpreter = undefined;
        });

        test("a declared keySelected() returning true skips the default handler", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.funcNames.add("keyselected");
            sgRoot._interpreter = fakeInterpreter;
            const calls = [];
            kbd.callFunction = (interpreter, name, mOverride, key) => {
                calls.push([interpreter, name.getValue(), key.getValue()]);
                return core.BrsBoolean.True;
            };
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "a"
            kbd.handleKey("OK", true);
            expect(calls).toEqual([[fakeInterpreter, "keySelected", "a"]]);
            expect(textOf(kbd)).toBe(""); // default insert was skipped
        });

        test("a declared keySelected() returning false falls through to the default handler", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.funcNames.add("keyselected");
            sgRoot._interpreter = fakeInterpreter;
            kbd.callFunction = () => core.BrsBoolean.False;
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "a"
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe("a");
        });

        test.each([
            ["boxed true", () => new core.RoBoolean(core.BrsBoolean.True), ""],
            ["boxed false", () => new core.RoBoolean(core.BrsBoolean.False), "a"],
            ["integer 1", () => new Int32(1), ""],
            ["boxed integer 1", () => new core.RoInt(new Int32(1)), ""],
            ["invalid", () => core.BrsInvalid.Instance, "a"],
        ])("a declared keySelected() returning %s matches the device", (_name, result, expected) => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.funcNames.add("keyselected");
            sgRoot._interpreter = fakeInterpreter;
            kbd.callFunction = result;
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "a"
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe(expected);
        });

        test("no keySelected() declared never calls callFunction and applies the default handler", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot._interpreter = fakeInterpreter;
            let called = false;
            kbd.callFunction = () => {
                called = true;
                return core.BrsBoolean.True;
            };
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "a"
            kbd.handleKey("OK", true);
            expect(called).toBe(false);
            expect(textOf(kbd)).toBe("a");
        });

        test("keySelected() declared but no interpreter set falls back to the default handler", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.funcNames.add("keyselected");
            let called = false;
            kbd.callFunction = () => {
                called = true;
                return core.BrsBoolean.True;
            };
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "a"
            kbd.handleKey("OK", true);
            expect(called).toBe(false);
            expect(textOf(kbd)).toBe("a");
        });
    });

    describe("DynamicPinPad", () => {
        test("key grid matches the legacy keyboard_pinpad size (HD)", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            expect(pad.keyGrid.getValueJS("width")).toBe(272);
            expect(pad.keyGrid.getValueJS("height")).toBe(252);
        });

        test("navigation updates keyFocused across the 3x4 grid", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            const grid = pad.keyGrid;
            expect(grid.getValueJS("keyFocused")).toBe("1");
            pad.handleKey("right", true);
            expect(grid.getValueJS("keyFocused")).toBe("2");
            pad.handleKey("down", true);
            expect(grid.getValueJS("keyFocused")).toBe("5");
        });

        test("selecting digit keys enters numbers and caps at maxTextLength", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            // Focus "1" and select it five times; only four digits should be accepted.
            for (let i = 0; i < 5; i++) {
                pad.keyGrid.setValue("jumpToKey", coords(0, 0, 0)); // key "1"
                pad.handleKey("OK", true);
            }
            expect(textOf(pad)).toBe("1111");
        });

        test("clear and backspace keys edit the entry", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            pad.keyGrid.setValue("jumpToKey", coords(0, 0, 1)); // "2"
            pad.handleKey("OK", true);
            pad.keyGrid.setValue("jumpToKey", coords(0, 1, 0)); // "4"
            pad.handleKey("OK", true);
            expect(textOf(pad)).toBe("24");
            pad.keyGrid.setValue("jumpToKey", coords(0, 3, 2)); // backspace
            pad.handleKey("OK", true);
            expect(textOf(pad)).toBe("2");
            pad.keyGrid.setValue("jumpToKey", coords(0, 3, 0)); // clear
            pad.handleKey("OK", true);
            expect(textOf(pad)).toBe("");
        });

        test("ignores non-digit literal keys", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            expect(pad.handleKey("Lit_a", true)).toBe(false);
            expect(textOf(pad)).toBe("");
            pad.handleKey("Lit_7", true);
            expect(textOf(pad)).toBe("7");
        });
    });

    describe("DynamicMiniKeyboard", () => {
        test("selecting letters, space and clear edits the text", () => {
            const mini = SGNodeFactory.createNode("DynamicMiniKeyboard");
            mini.keyGrid.setValue("jumpToKey", coords(0, 0, 0)); // "a"
            mini.handleKey("OK", true);
            mini.keyGrid.setValue("jumpToKey", coords(0, 0, 1)); // "b"
            mini.handleKey("OK", true);
            expect(textOf(mini)).toBe("ab");
            mini.keyGrid.setValue("jumpToKey", coords(0, 6, 1)); // space
            mini.handleKey("OK", true);
            expect(textOf(mini)).toBe("ab ");
            mini.keyGrid.setValue("jumpToKey", coords(0, 6, 0)); // clear
            mini.handleKey("OK", true);
            expect(textOf(mini)).toBe("");
        });
    });

    describe("DynamicKeyboard", () => {
        test("starts in ABC123Lower mode and inserts lowercase letters", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            expect(kbd.keyGrid.getValueJS("mode")).toBe("ABC123Lower");
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "a"
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe("a");
        });

        test("capslock toggles to uppercase and inserts uppercase letters", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.keyGrid.setValue("jumpToKey", coords(3, 0, 0)); // capslock toggle (section 4)
            kbd.handleKey("OK", true);
            expect(kbd.keyGrid.getValueJS("mode")).toBe("ABC123Upper");
            kbd.keyGrid.setValue("jumpToKey", coords(1, 0, 0)); // "A"
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe("A");
        });

        test("symbols toggle switches the mode", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.keyGrid.setValue("jumpToKey", coords(3, 2, 0)); // symbols toggle
            kbd.handleKey("OK", true);
            expect(kbd.keyGrid.getValueJS("mode")).toBe("SymbolsLower");
        });

        // Device-observed shift / caps-lock semantics (probe `test/simulator/probes/dynamic-keyboard-modes-probe`).
        describe("shift and caps lock", () => {
            const SHIFT = coords(0, 0, 0);
            const SPACE = coords(0, 1, 0);
            const DELETE = coords(0, 2, 0);
            const LEFT = coords(0, 3, 0);
            const CAPS = coords(3, 0, 0);
            const SYMBOLS = coords(3, 2, 0);
            const ACCENTS = coords(3, 3, 0);
            const press = (kbd, at) => {
                kbd.keyGrid.setValue("jumpToKey", at);
                kbd.handleKey("OK", true);
            };
            const modeOf = (kbd) => kbd.keyGrid.getValueJS("mode");

            test("shift is one-shot: it types one uppercase letter, then returns to lowercase", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                press(kbd, SHIFT);
                expect(modeOf(kbd)).toBe("ABC123Shift");
                press(kbd, coords(1, 0, 0));
                expect(textOf(kbd)).toBe("A");
                expect(modeOf(kbd)).toBe("ABC123Lower");
                press(kbd, coords(1, 0, 1));
                expect(textOf(kbd)).toBe("Ab");
            });

            test("shift toggles, and space, delete, cursor and digit keys also clear it", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                press(kbd, SHIFT);
                press(kbd, SHIFT);
                expect(modeOf(kbd)).toBe("ABC123Lower");
                for (const key of [SPACE, DELETE, LEFT, coords(2, 0, 0)]) {
                    press(kbd, SHIFT);
                    expect(modeOf(kbd)).toBe("ABC123Shift");
                    press(kbd, key);
                    expect(modeOf(kbd)).toBe("ABC123Lower");
                }
            });

            test("caps lock is independent of shift", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                press(kbd, SHIFT);
                press(kbd, CAPS);
                expect(modeOf(kbd)).toBe("ABC123Upper");
                // Shift under caps lock keeps uppercase, before and after the next key.
                press(kbd, SHIFT);
                expect(modeOf(kbd)).toBe("ABC123Upper");
                press(kbd, coords(1, 0, 2));
                expect(textOf(kbd)).toBe("C");
                expect(modeOf(kbd)).toBe("ABC123Upper");
                press(kbd, CAPS);
                expect(modeOf(kbd)).toBe("ABC123Lower");
            });

            test("character-set keys keep caps lock and drop shift", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                press(kbd, SHIFT);
                press(kbd, SYMBOLS);
                expect(modeOf(kbd)).toBe("SymbolsLower");
                press(kbd, CAPS);
                press(kbd, ACCENTS);
                expect(modeOf(kbd)).toBe("AccentsUpper");
            });

            test("mode notifies on an unchanged rewrite without rebuilding the layout", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                expect(kbd.keyGrid.getNodeFields().get("mode").isAlwaysNotify()).toBe(true);
                press(kbd, CAPS);
                const keys = kbd.keyGrid.renderedKeys;
                press(kbd, SHIFT); // under caps lock: rewrites ABC123Upper
                expect(modeOf(kbd)).toBe("ABC123Upper");
                expect(kbd.keyGrid.renderedKeys).toBe(keys);
            });

            test("picking a suggestion while shifted keeps the pop-up closed", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                press(kbd, SHIFT);
                press(kbd, coords(2, 3, 0)); // "@": OK opens its suggestions
                kbd.handleKey("OK", true); // picks the first one
                expect(textOf(kbd)).toBe("@gmail.com");
                expect(modeOf(kbd)).toBe("ABC123Lower");
                // The mode change relaid out the same key: the hover pop-up must stay suppressed.
                expect(kbd.keyGrid.popupSuppressed).toBe(true);
            });

            test("the caps-lock key stays off while shifted", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                sgRoot.setFocused(kbd);
                press(kbd, SHIFT);
                const names = [];
                const record = (...args) => {
                    const bmp = args.find((a) => a && typeof a.getImageName === "function");
                    if (bmp) names.push(bmp.getImageName());
                };
                kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, {
                    doDrawRotatedText() {},
                    doDrawRotatedRect() {},
                    doDrawScaledObject: record,
                    doDrawRotatedBitmap: record,
                    drawNinePatch: record,
                });
                expect(names.some((n) => n.includes("icon_caps_off"))).toBe(true);
                expect(names.some((n) => n.includes("icon_caps_on"))).toBe(false);
            });
        });

        describe("shift in a custom layout without <Set>Shift grids", () => {
            const KDF = "pkg:/resources/keyboards/cases.json";
            afterEach(() => BrsDevice.fileSystem.clearSourceOverlay());

            test("shows Upper for one key, then returns to Lower", () => {
                const row = (labels) => ({ keys: labels.map((label) => ({ label })) });
                BrsDevice.fileSystem.setSourceOverlay({
                    [KDF]: JSON.stringify({
                        keyboardWidthFHD: 200,
                        keyboardHeightFHD: 100,
                        keyboardWidthHD: 200,
                        keyboardHeightHD: 100,
                        sections: [
                            {
                                grids: [
                                    {
                                        modes: "NameLower",
                                        rows: [row(["a", "b"]), { keys: [{ label: "Aa", strOut: "shift" }] }],
                                    },
                                    {
                                        modes: "NameUpper",
                                        rows: [row(["A", "B"]), { keys: [{ label: "Aa", strOut: "shift" }] }],
                                    },
                                ],
                            },
                        ],
                    }),
                });
                const kbd = SGNodeFactory.createNode("DynamicCustomKeyboard");
                kbd.keyGrid.setValue("mode", new BrsString("NameLower"));
                kbd.keyGrid.setValue("keyDefinitionUri", new BrsString(KDF));
                const press = (at) => {
                    kbd.keyGrid.setValue("jumpToKey", at);
                    kbd.handleKey("OK", true);
                };
                press(coords(0, 1, 0)); // shift
                expect(kbd.keyGrid.getValueJS("mode")).toBe("NameUpper");
                press(coords(0, 0, 1));
                expect(textOf(kbd)).toBe("B");
                expect(kbd.keyGrid.getValueJS("mode")).toBe("NameLower");
            });
        });

        describe("left/right across sections", () => {
            const KDF = "pkg:/resources/keyboards/uneven.json";
            afterEach(() => BrsDevice.fileSystem.clearSourceOverlay());

            test("a shorter section stays reachable from rows it does not span", () => {
                // Section 0: 4 rows over 100px; section 1: one row over the top 25px only.
                const keys = (labels) => ({ keys: labels.map((label) => ({ label })) });
                BrsDevice.fileSystem.setSourceOverlay({
                    [KDF]: JSON.stringify({
                        keyboardWidthFHD: 200,
                        keyboardHeightFHD: 100,
                        keyboardWidthHD: 200,
                        keyboardHeightHD: 100,
                        sections: [
                            { grids: [{ rows: [keys(["a"]), keys(["b"]), keys(["c"]), keys(["d"])] }] },
                            { grids: [{ gridHeightFHD: 25, gridHeightHD: 25, rows: [keys(["x"])] }] },
                        ],
                    }),
                });
                const grid = SGNodeFactory.createNode("DynamicKeyGrid");
                grid.setValue("keyDefinitionUri", new BrsString(KDF));
                grid.setValue("jumpToKey", coords(0, 3, 0)); // "d"
                expect(grid.handleKey("right", true)).toBe(true);
                expect(grid.getValueJS("keyFocused")).toBe("x");
            });
        });

        // Device-observed (probe `test/simulator/probes/dynamic-keyboard-modes-probe` and Roku's
        // dynamic-voice-enabled-keyboards sample): only DynamicKeyboard turns on horizWrap.
        test("left/right wrap within the row; up/down at the edges propagate", () => {
            const wrapOf = (type) => {
                const grid = SGNodeFactory.createNode(type).keyGrid;
                return [grid.getValueJS("horizWrap"), grid.getValueJS("vertWrap")];
            };
            expect(wrapOf("DynamicKeyboard")).toEqual([true, false]);
            for (const type of ["DynamicMiniKeyboard", "DynamicPinPad", "DynamicCustomKeyboard"]) {
                expect(wrapOf(type)).toEqual([false, false]);
            }
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            const focused = () => kbd.keyGrid.getValueJS("keyFocused");
            expect(focused()).toBe("shift");
            expect(kbd.handleKey("left", true)).toBe(true);
            expect(focused()).toBe("capslock");
            expect(kbd.handleKey("right", true)).toBe(true);
            expect(focused()).toBe("shift");
            // Bottom row: the left column holds two cursor keys; the wrap stays in the row.
            kbd.keyGrid.setValue("jumpToKey", coords(0, 3, 0));
            kbd.handleKey("left", true);
            expect(focused()).toBe("accents");
            kbd.handleKey("right", true);
            expect(focused()).toBe("left");
            kbd.keyGrid.setValue("jumpToKey", coords(3, 2, 0)); // symbols (right edge, row 3)
            kbd.handleKey("right", true);
            expect(focused()).toBe("backspace"); // delete key, left edge of row 3
            expect(kbd.handleKey("up", true)).toBe(true); // space, above delete
            kbd.keyGrid.setValue("jumpToKey", coords(0, 0, 0));
            expect(kbd.handleKey("up", true)).toBe(false);
        });

        // Roku's reference KDF pads short rows with blank keys, so every mode keeps the full grid
        // of the keyboard_full background (device: an empty cell stays an empty cell).
        test("every mode lays out each section as a full grid", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            const shapeOf = (mode) => {
                kbd.keyGrid.setValue("mode", new BrsString(mode));
                const keys = kbd.keyGrid.renderedKeys.filter((k) => k.section === 1 || k.section === 2);
                return keys.map((k) => `${k.section}:${k.x},${k.y},${k.width},${k.height}`).join(" ");
            };
            const reference = shapeOf("ABC123Lower");
            for (const set of ["ABC123", "Symbols", "Accents"]) {
                for (const kind of ["Lower", "Upper", "Shift"]) {
                    expect(shapeOf(set + kind)).toBe(reference);
                }
            }
        });

        test("the @ key opens a suggestions pop-up that can be selected", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // "@" with suggestions
            expect(kbd.keyGrid.getValueJS("keyFocused")).toBe("@");
            // First OK opens the pop-up without inserting; second OK picks the first option.
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe("");
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe("@gmail.com");
        });

        test("the @ suggestions include a plain @ as the last (bottom) option", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0));
            kbd.handleKey("OK", true); // open pop-up (index 0)
            for (let i = 0; i < 5; i++) kbd.handleKey("down", true); // move to the last option
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe("@");
        });

        test("left/right dismiss the pop-up and move the keyboard focus", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // "@"
            kbd.handleKey("OK", true); // open pop-up
            kbd.handleKey("right", true); // should close pop-up and move focus to "."
            expect(textOf(kbd)).toBe("");
            expect(kbd.keyGrid.getValueJS("keyFocused")).toBe(".");
            // With the pop-up dismissed, OK now selects the focused "." key.
            kbd.handleKey("OK", true);
            expect(textOf(kbd)).toBe(".");
        });

        // Opens the @ pop-up and returns the focus-indicator rect and the largest pop-up panel rect.
        function capturePopup(kbd) {
            let focus = null;
            let panel = null;
            const draw2D = {
                doDrawRotatedText() {},
                doDrawRotatedRect(rect) {
                    if (panel === null || rect.height > panel.height) panel = { ...rect };
                },
                drawNinePatch(obj, rect) {
                    const n = obj && typeof obj.getImageName === "function" ? obj.getImageName() : "";
                    if (n && n.includes("focus_keyboard") && focus === null) focus = { ...rect };
                },
                doDrawScaledObject() {},
                doDrawRotatedBitmap() {},
            };
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            return { focus, panel };
        }

        test("the @ pop-up is anchored to the bottom-left of the focus indicator", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0));
            kbd.handleKey("OK", true); // open pop-up
            const { focus, panel } = capturePopup(kbd);
            expect(focus).not.toBeNull();
            expect(panel).not.toBeNull();
            // Pop-up left edge matches the focus indicator's left edge...
            expect(Math.abs(panel.x - focus.x)).toBeLessThanOrEqual(1);
            // ...and the pop-up bottom matches the focus indicator's bottom (covering the key).
            expect(Math.abs(panel.y + panel.height - (focus.y + focus.height))).toBeLessThanOrEqual(1);
            // It extends upward above the key.
            expect(panel.y).toBeLessThan(focus.y);
        });

        test("the @ pop-up width fits the content (much narrower than the keyboard)", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0));
            kbd.handleKey("OK", true);
            const { panel } = capturePopup(kbd);
            expect(panel.width).toBeGreaterThan(0);
            expect(panel.width).toBeLessThan(kbd.keyGrid.getValueJS("width") / 3);
        });

        test("the @ pop-up auto-opens via the hover timer once the focus dwells on the key", () => {
            let now = 1000;
            const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
            try {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                sgRoot.setFocused(kbd);
                kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // focus "@" at t=1000
                expect(capturePopup(kbd).panel).toBeNull(); // no dwell yet
                now = 3000; // dwell past the hover delay
                expect(capturePopup(kbd).panel).not.toBeNull();
            } finally {
                spy.mockRestore();
            }
        });

        test("the pop-up does not handle back (propagates up) and stays open", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // "@"
            kbd.handleKey("OK", true); // open the pop-up
            // back is not consumed by the pop-up: it returns false so an ancestor can handle it,
            // and the pop-up remains open.
            expect(kbd.handleKey("back", true)).toBe(false);
            expect(capturePopup(kbd).panel).not.toBeNull();
        });

        test("after selecting an option the timer is suppressed until focus leaves and returns", () => {
            let now = 1000;
            const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
            try {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                sgRoot.setFocused(kbd);
                kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // focus "@"
                kbd.handleKey("OK", true); // open
                kbd.handleKey("OK", true); // select first option -> closes + suppresses
                expect(textOf(kbd)).toBe("@gmail.com");
                now = 9000; // even well past the dwell, the timer stays suppressed
                expect(capturePopup(kbd).panel).toBeNull();
                // Pressing OK again on the key still re-opens it explicitly.
                kbd.handleKey("OK", true);
                expect(capturePopup(kbd).panel).not.toBeNull();
                kbd.handleKey("left", true); // directional key closes the pop-up and moves focus away

                // Returning to "@" restarts the dwell timer (suppression cleared on focus change).
                kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // back to "@" at t=9000
                expect(capturePopup(kbd).panel).toBeNull(); // dwell restarted
                now = 11000;
                expect(capturePopup(kbd).panel).not.toBeNull();
            } finally {
                spy.mockRestore();
            }
        });
    });

    describe("rendering", () => {
        // A stub draw surface that records nothing but must never be dereferenced incorrectly.
        const draw2D = {
            doDrawRotatedText() {},
            doDrawScaledObject() {},
            doDrawRotatedBitmap() {},
            doDrawRotatedRect() {},
            drawNinePatch() {},
        };

        for (const type of ["DynamicKeyboard", "DynamicMiniKeyboard", "DynamicPinPad"]) {
            test(`${type} renders while focused without throwing`, () => {
                const kbd = SGNodeFactory.createNode(type);
                sgRoot.setFocused(kbd);
                expect(() => kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D)).not.toThrow();
            });
        }

        // Builds a draw2D stub that records the URIs of every bitmap drawn through it.
        function makeCaptureDraw2D() {
            const names = [];
            const record = (...args) => {
                const bmp = args.find((a) => a && typeof a.getImageName === "function");
                if (bmp) names.push(bmp.getImageName());
            };
            return {
                names,
                draw2D: {
                    doDrawRotatedText() {},
                    doDrawRotatedRect() {},
                    doDrawScaledObject: record,
                    doDrawRotatedBitmap: record,
                    drawNinePatch: record,
                },
            };
        }

        // Captures the URIs of every bitmap drawn while rendering `node` as the focused node.
        function drawnImageNames(node) {
            const { names, draw2D } = makeCaptureDraw2D();
            sgRoot.setFocused(node);
            node.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            return names;
        }

        const backgrounds = [
            ["DynamicKeyboard", "keyboard_full"],
            ["DynamicMiniKeyboard", "keyboard_mini"],
            ["DynamicPinPad", "keyboard_pinpad"],
        ];
        for (const [type, bg] of backgrounds) {
            test(`${type} draws the legacy ${bg} background`, () => {
                const names = drawnImageNames(SGNodeFactory.createNode(type));
                expect(names.some((n) => n.includes(bg))).toBe(true);
            });
        }

        test("an app-set textEditBox.visible=false survives rendering (layout unchanged)", () => {
            const kbd = SGNodeFactory.createNode("DynamicCustomKeyboard");
            sgRoot.setFocused(kbd);
            const gridY = () => kbd.keyGrid.getTranslation()[1];
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            const offsetY = gridY();
            expect(offsetY).toBeGreaterThan(0); // key grid sits below the text box
            // The app hides the internal text box directly (not via hideTextBox).
            kbd.textEditBox.setValue("visible", core.BrsBoolean.False);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(kbd.textEditBox.getValueJS("visible")).toBe(false);
            // `visible` hides without re-layout: the key grid keeps its offset.
            expect(gridY()).toBe(offsetY);
        });

        test("bounding rect keeps the hidden text box's slot (intrinsic size, not children union)", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            const fullRect = { ...kbd.rectToParent };
            expect(fullRect.y).toBe(0);
            expect(fullRect.height).toBe(kbd.getValueJS("height"));
            // Hiding the box via `visible` must NOT shrink the reported bounds — on Roku the
            // node still reserves the text-box slot, so a centering LayoutGroup keeps its place.
            kbd.textEditBox.setValue("visible", core.BrsBoolean.False);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(kbd.rectToParent).toEqual(fullRect);
            // Only hideTextBox collapses the slot (key grid moves to the top of the node).
            kbd.setValue("hideTextBox", core.BrsBoolean.True);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(kbd.rectToParent.height).toBeLessThan(fullRect.height);
        });

        test("hideTextBox still hides the text box and moves the key grid up", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            kbd.setValue("hideTextBox", core.BrsBoolean.True);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(kbd.textEditBox.getValueJS("visible")).toBe(false);
            expect(kbd.keyGrid.getTranslation()[1]).toBe(0);
            // Toggling back restores the box and the layout.
            kbd.setValue("hideTextBox", core.BrsBoolean.False);
            kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            expect(kbd.textEditBox.getValueJS("visible")).toBe(true);
            expect(kbd.keyGrid.getTranslation()[1]).toBeGreaterThan(0);
        });

        test("the text-box cursor honors the box's opacity (near-zero opacity hides it)", () => {
            const kbd = SGNodeFactory.createNode("DynamicCustomKeyboard");
            // Apps "hide" the box while keeping it functional via a near-zero opacity;
            // the blinking cursor must fade with it instead of drawing fully opaque.
            kbd.textEditBox.setValue("opacity", new core.Float(0.00001));
            kbd.setValue("text", new BrsString("batman"));
            sgRoot.setFocused(kbd); // focused keyboard -> active text box -> cursor path
            let cursorOpacity = null;
            const capture = {
                doDrawRotatedText() {},
                doDrawRotatedRect() {},
                drawNinePatch() {},
                doDrawRotatedBitmap() {},
                doDrawScaledObject(x, y, sx, sy, obj, rgba, opacity) {
                    const n = obj && typeof obj.getImageName === "function" ? obj.getImageName() : "";
                    if (n.includes("cursor")) cursorOpacity = opacity;
                },
            };
            // Render a few frames to get past cursor blink phases.
            for (let i = 0; i < 3 && cursorOpacity === null; i++) {
                kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, capture);
            }
            expect(cursorOpacity).not.toBeNull();
            expect(cursorOpacity).toBeLessThan(0.001);
        });

        test("DynamicCustomKeyboard draws no keyboard background until a KDF is set", () => {
            const names = drawnImageNames(SGNodeFactory.createNode("DynamicCustomKeyboard"));
            expect(names.some((n) => n.includes("keyboard_"))).toBe(false);
        });

        describe("per-key icon/focusIcon (Key Definition File spec)", () => {
            const KDF_URI = "pkg:/resources/keyboards/custom.json";

            // A single-row, single-grid KDF holding exactly `keys`, sized to (w, h) at both
            // resolutions — the minimal shape every test below needs.
            function customKDF(keys, w = 100, h = 100) {
                return JSON.stringify({
                    keyboardWidthFHD: w,
                    keyboardHeightFHD: h,
                    keyboardWidthHD: w,
                    keyboardHeightHD: h,
                    sections: [{ grids: [{ rows: [{ keys }] }] }],
                });
            }

            afterEach(() => {
                BrsDevice.fileSystem.clearSourceOverlay();
            });

            describe("key-cell background (keyboard_key.9.png)", () => {
                // A key with content that draws nothing (an unmapped theme icon), so only the cell
                // background lands on the canvas.
                const plainKey = (strOut) => ({ icon: "theme:None", strOut });

                // Renders a standalone (unfocused) key grid onto a transparent bitmap of its size and
                // returns a reader for one RGBA pixel.
                function paintGrid(grid) {
                    const bmp = new core.RoBitmap(
                        core.brsValueOf({
                            width: grid.getValueJS("width"),
                            height: grid.getValueJS("height"),
                            alphaEnable: true,
                        })
                    );
                    grid.renderNode(fakeInterpreter, [0, 0], 0, 1, new core.IfDraw2D(bmp));
                    return (x, y) => Array.from(bmp.getContext().getImageData(x, y, 1, 1).data);
                }

                function loadGrid(layout, mode) {
                    BrsDevice.fileSystem.setSourceOverlay({ [KDF_URI]: JSON.stringify(layout) });
                    const grid = SGNodeFactory.createNode("DynamicKeyGrid");
                    grid.setValue("keyDefinitionUri", new BrsString(KDF_URI));
                    if (mode) {
                        grid.setValue("mode", new BrsString(mode));
                    }
                    return grid;
                }

                const board = (w, h, sections) => ({
                    keyboardWidthFHD: w,
                    keyboardHeightFHD: h,
                    keyboardWidthHD: w,
                    keyboardHeightHD: h,
                    sections,
                });

                test("draws a cell under every key (blank keys too) but not under a null row", () => {
                    // 100x60 board: row 0 = a key + a blank key (50px each), row 1 = null row, row 2 = one key.
                    const grid = loadGrid(
                        board(100, 60, [
                            { grids: [{ rows: [{ keys: [plainKey("a"), {}] }, {}, { keys: [plainKey("c")] }] }] },
                        ])
                    );
                    const pixel = paintGrid(grid);
                    // Cell fill matches the bundled keyboard backgrounds (white at alpha 38).
                    expect(pixel(25, 10)).toEqual([255, 255, 255, 38]);
                    expect(pixel(75, 10)).toEqual([255, 255, 255, 38]); // blank key
                    // Neighboring cells share their border: one 1px divider at full weight (~68).
                    const divider = pixel(50, 10);
                    expect(divider.slice(0, 3)).toEqual([0, 0, 0]);
                    expect(divider[3]).toBeGreaterThanOrEqual(67);
                    expect(divider[3]).toBeLessThanOrEqual(70);
                    expect(pixel(49, 10)[3]).toBe(38);
                    expect(pixel(51, 10)[3]).toBe(38);
                    // The keyboard's outline keeps the half-weight border and softened corners.
                    expect(pixel(0, 10)).toEqual([0, 0, 0, 37]);
                    expect(pixel(99, 10)).toEqual([0, 0, 0, 37]);
                    expect(pixel(0, 0)).toEqual([0, 0, 0, 19]);
                    // A cell facing the null row keeps its border inside its own key...
                    expect(pixel(25, 19)).toEqual([0, 0, 0, 37]);
                    // ...and the null row shows no key background.
                    expect(pixel(25, 20)[3]).toBe(0);
                    expect(pixel(25, 30)[3]).toBe(0);
                    expect(pixel(25, 40)).toEqual([0, 0, 0, 37]);
                });

                test("an edge facing a section gap stays inside the key", () => {
                    // Two 40px sections on a 100px board leave a 20px gap between them.
                    const section = {
                        sectionWidthFHD: 40,
                        sectionWidthHD: 40,
                        grids: [{ rows: [{ keys: [plainKey("k")] }] }],
                    };
                    const pixel = paintGrid(loadGrid(board(100, 20, [section, section])));
                    expect(pixel(39, 10)).toEqual([0, 0, 0, 37]);
                    expect(pixel(40, 10)[3]).toBe(0);
                    expect(pixel(59, 10)[3]).toBe(0);
                    expect(pixel(60, 10)).toEqual([0, 0, 0, 37]);
                });

                test("the cells follow mode changes", () => {
                    // Mode "One" has a single key; mode "Two" splits the row into two keys.
                    const grid = loadGrid(
                        board(100, 20, [
                            {
                                grids: [
                                    { modes: "One", rows: [{ keys: [plainKey("a")] }] },
                                    { modes: "Two", rows: [{ keys: [plainKey("a"), plainKey("b")] }] },
                                ],
                            },
                        ]),
                        "One"
                    );
                    expect(paintGrid(grid)(50, 10)).toEqual([255, 255, 255, 38]);
                    grid.setValue("mode", new BrsString("Two"));
                    expect(paintGrid(grid)(50, 10)[3]).toBeGreaterThanOrEqual(67);
                });

                // Device-observed (probe `test/simulator/probes/custom-kdf-width-probe`, a search
                // keyboard KDF): evenly divided sizes are floored to whole pixels, so on a 447px board a row of
                // 6 keys is 6 x 74 = 444 and ends with a row of explicit 3 x 148 keys.
                test("evenly divided key sizes are whole pixels, aligning with explicit-width rows", () => {
                    const six = { keys: ["a", "b", "c", "d", "e", "f"].map(plainKey) };
                    const wide = { ...plainKey("w"), keyWidthFHD: 148, keyWidthHD: 148 };
                    const grid = loadGrid(
                        board(447, 148, [{ grids: [{ rows: [six, { keys: [wide, wide, wide] }] }] }])
                    );
                    const keys = grid.renderedKeys;
                    expect(keys.filter((k) => k.row === 0).map((k) => k.width)).toEqual([74, 74, 74, 74, 74, 74]);
                    expect(keys.map((k) => k.height)).toEqual(Array(9).fill(74));
                    const pixel = paintGrid(grid);
                    // Both rows end at the same column: the outline at 443, nothing at 444.
                    for (const y of [10, 84]) {
                        expect(pixel(443, y)).toEqual([0, 0, 0, 37]);
                        expect(pixel(444, y)[3]).toBe(0);
                    }
                });

                test("keyboards with a bundled background do not draw key cells", () => {
                    for (const type of ["DynamicKeyboard", "DynamicMiniKeyboard", "DynamicPinPad"]) {
                        const names = drawnImageNames(SGNodeFactory.createNode(type));
                        expect(names.some((n) => n.includes("keyboard_key"))).toBe(false);
                    }
                });
            });

            // A labelless key with a real "icon" URI (not the "theme:" special-key convention)
            // must draw that bitmap, per the DynamicCustomKeyboard spec's own worked example
            // ({ "icon": "pkg:/images/Duplicate.png", "strOut": "DuplicateCharacter" }): the icon
            // is the source of what's drawn, decoupled from strOut.
            test("a custom KDF's icon URI is drawn, independent of strOut", () => {
                BrsDevice.fileSystem.setSourceOverlay({
                    [KDF_URI]: customKDF([{ icon: "common:/images/icon_options.png", strOut: "DuplicateCharacter" }]),
                });
                const kbd = SGNodeFactory.createNode("DynamicCustomKeyboard");
                kbd.keyGrid.setValue("keyDefinitionUri", new BrsString(KDF_URI));
                const names = drawnImageNames(kbd);
                expect(names).toContain("common:/images/icon_options.png");
            });

            // Real device KDFs (including Roku's own dynamic-voice-enabled-keyboards sample app,
            // e.g. its CustomAddressKDF.json) reference Roku's documented `theme:DKB_*Bitmap` and
            // `theme:Keyboard*On/OffBitmap` identifiers directly. The engine doesn't ship Roku's
            // actual system theme graphics, so these must resolve to the bundled substitute icons
            // instead of silently drawing nothing.
            test("Roku's documented theme: bitmap identifiers resolve to the bundled substitute icons", () => {
                BrsDevice.fileSystem.setSourceOverlay({
                    [KDF_URI]: customKDF(
                        [
                            {
                                icon: "theme:DKB_SpaceKeyBitmap",
                                focusIcon: "theme:DKB_SpaceKeyFocusBitmap",
                                strOut: "Space",
                            },
                            {
                                icon: "theme:KeyboardDeleteOnBitmap",
                                focusIcon: "theme:KeyboardDeleteOffBitmap",
                                strOut: "Delete",
                            },
                            { icon: "theme:UnknownFutureBitmap", strOut: "Unmapped" },
                        ],
                        300
                    ),
                });
                const kbd = SGNodeFactory.createNode("DynamicCustomKeyboard");
                kbd.keyGrid.setValue("keyDefinitionUri", new BrsString(KDF_URI));
                const names = drawnImageNames(kbd);
                expect(names.some((n) => n.includes("icon_space"))).toBe(true);
                expect(names.some((n) => n.includes("icon_delete"))).toBe(true);
                // An unrecognized theme identifier draws nothing (spec's blank-key behavior),
                // rather than throwing.
                expect(() => kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D)).not.toThrow();
            });

            // Per the KDF spec's Row.keys description, a key is focusable as long as it has
            // "either a label field or an icon/focusIcon field" — a key with only `focusIcon`
            // (no `label`, no `icon`) must still be focusable and still draw something once
            // focused.
            test("a key with only focusIcon (no icon, no label) is still focusable and drawn", () => {
                BrsDevice.fileSystem.setSourceOverlay({
                    [KDF_URI]: customKDF([
                        { focusIcon: "common:/images/icon_options_off.png", strOut: "OnlyFocusIcon" },
                    ]),
                });
                const grid = SGNodeFactory.createNode("DynamicKeyGrid");
                grid.setValue("keyDefinitionUri", new BrsString(KDF_URI));
                expect(grid.getValueJS("keyFocused")).toBe("OnlyFocusIcon");
                sgRoot.setFocused(grid);
                const names = drawnImageNames(grid);
                expect(names).toContain("common:/images/icon_options_off.png");
            });

            test("focusIcon is drawn only while the key has focus; icon is drawn otherwise", () => {
                BrsDevice.fileSystem.setSourceOverlay({
                    [KDF_URI]: customKDF([
                        {
                            icon: "common:/images/icon_options.png",
                            focusIcon: "common:/images/icon_options_off.png",
                            strOut: "Toggle",
                        },
                    ]),
                });
                const grid = SGNodeFactory.createNode("DynamicKeyGrid");
                grid.setValue("keyDefinitionUri", new BrsString(KDF_URI));

                // Not focused (the outer afterEach clears sgRoot's focus): icon only.
                const unfocused = makeCaptureDraw2D();
                grid.renderNode(fakeInterpreter, [0, 0], 0, 1, unfocused.draw2D);
                expect(unfocused.names).toContain("common:/images/icon_options.png");
                expect(unfocused.names).not.toContain("common:/images/icon_options_off.png");

                // Focused: focusIcon takes over from icon.
                sgRoot.setFocused(grid);
                const focused = makeCaptureDraw2D();
                grid.renderNode(fakeInterpreter, [0, 0], 0, 1, focused.draw2D);
                expect(focused.names).toContain("common:/images/icon_options_off.png");
                expect(focused.names).not.toContain("common:/images/icon_options.png");
            });
        });

        describe("built-in keyboard mode-toggle icons", () => {
            test("DynamicKeyboard draws the on/off icon matching the active mode", () => {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                sgRoot.setFocused(kbd);
                let names = drawnImageNames(kbd);
                expect(names.some((n) => n.includes("icon_caps_off"))).toBe(true);
                expect(names.some((n) => n.includes("icon_alphanum_on"))).toBe(true);
                expect(names.some((n) => n.includes("icon_caps_on"))).toBe(false);

                kbd.keyGrid.setValue("jumpToKey", coords(3, 0, 0)); // capslock toggle (section 4)
                kbd.handleKey("OK", true);
                expect(kbd.keyGrid.getValueJS("mode")).toBe("ABC123Upper");
                names = drawnImageNames(kbd);
                expect(names.some((n) => n.includes("icon_caps_on"))).toBe(true);
                expect(names.some((n) => n.includes("icon_caps_off"))).toBe(false);

                kbd.keyGrid.setValue("jumpToKey", coords(3, 2, 0)); // symbols toggle
                kbd.handleKey("OK", true);
                expect(kbd.keyGrid.getValueJS("mode")).toBe("SymbolsUpper");
                names = drawnImageNames(kbd);
                expect(names.some((n) => n.includes("icon_symbols_on"))).toBe(true);
                expect(names.some((n) => n.includes("icon_alphanum_on"))).toBe(false);
            });
        });

        test("DynamicPinPad renders entered digits as underline slots", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            sgRoot.setFocused(pad);
            pad.keyGrid.setValue("jumpToKey", coords(0, 0, 0));
            pad.handleKey("OK", true); // enter "1"
            expect(() => pad.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D)).not.toThrow();
        });

        test("DynamicPinPad text box defaults to secure mode", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            expect(pad.textEditBox.getValueJS("secureMode")).toBe(true);
        });

        test("DynamicPinPad pin slots are a compact group centered in the box", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            sgRoot.setFocused(pad);
            const boxWidth = pad.textEditBox.getValueJS("width");
            const rects = [];
            const cap = {
                doDrawRotatedRect(r) {
                    rects.push({ ...r });
                },
                doDrawRotatedText() {},
                doDrawScaledObject() {},
                doDrawRotatedBitmap() {},
                drawNinePatch() {},
            };
            pad.textEditBox.renderNode(fakeInterpreter, [0, 0], 0, 1, cap);
            expect(rects.length).toBe(4); // one underline per pin slot
            const left = Math.min(...rects.map((r) => r.x));
            const right = Math.max(...rects.map((r) => r.x + r.width));
            // The group is compact (not spread across the whole box) and horizontally centered.
            expect(right - left).toBeLessThan(boxWidth * 0.6);
            expect(Math.abs((left + right) / 2 - boxWidth / 2)).toBeLessThanOrEqual(2);
        });

        test("DynamicKeyboard renders an open suggestions pop-up without throwing", () => {
            const kbd = SGNodeFactory.createNode("DynamicKeyboard");
            sgRoot.setFocused(kbd);
            kbd.keyGrid.setValue("jumpToKey", coords(2, 3, 0)); // "@"
            kbd.handleKey("OK", true); // open the pop-up
            expect(() => kbd.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D)).not.toThrow();
        });
    });

    describe("alignment with legacy keyboards", () => {
        // Renders a node and records each glyph position plus the keyboard background origin.
        function captureLayout(node) {
            const glyphs = {};
            let bg = null;
            const draw2D = {
                doDrawRotatedText(text, x, y) {
                    if (glyphs[text] === undefined) glyphs[text] = { x, y };
                },
                doDrawScaledObject(x, y, sx, sy, obj) {
                    const n = obj && typeof obj.getImageName === "function" ? obj.getImageName() : "";
                    if (n && n.includes("keyboard_")) bg = { x, y };
                },
                doDrawRotatedBitmap() {},
                drawNinePatch() {},
                doDrawRotatedRect() {},
            };
            sgRoot.setFocused(node);
            node.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            return { glyphs, bg };
        }

        // Asserts the dynamic node draws the given chars at the same offset from the
        // background origin as the legacy node (i.e. centered on the same cells).
        function expectAligned(legacyType, dynamicType, chars) {
            const legacy = captureLayout(SGNodeFactory.createNode(legacyType));
            const dynamic = captureLayout(SGNodeFactory.createNode(dynamicType));
            expect(legacy.bg).not.toBeNull();
            expect(dynamic.bg).not.toBeNull();
            for (const ch of chars) {
                expect(legacy.glyphs[ch]).toBeDefined();
                expect(dynamic.glyphs[ch]).toBeDefined();
                const lx = legacy.glyphs[ch].x - legacy.bg.x;
                const ly = legacy.glyphs[ch].y - legacy.bg.y;
                const dx = dynamic.glyphs[ch].x - dynamic.bg.x;
                const dy = dynamic.glyphs[ch].y - dynamic.bg.y;
                expect(Math.abs(lx - dx)).toBeLessThanOrEqual(6);
                expect(Math.abs(ly - dy)).toBeLessThanOrEqual(6);
            }
        }

        test("DynamicKeyboard keys align with the legacy Keyboard cells", () => {
            expectAligned("Keyboard", "DynamicKeyboard", ["a", "g", "m", "5"]);
        });

        test("DynamicMiniKeyboard keys align with the legacy MiniKeyboard cells", () => {
            expectAligned("MiniKeyboard", "DynamicMiniKeyboard", ["a", "m", "5"]);
        });

        test("DynamicPinPad keys align with the legacy PinPad cells", () => {
            expectAligned("PinPad", "DynamicPinPad", ["1", "5", "9", "0"]);
        });

        // Captures the focus-indicator rect and the keyboard background origin.
        function captureFocus(node, prepare) {
            let bg = null;
            let focus = null;
            const draw2D = {
                doDrawRotatedText() {},
                doDrawRotatedRect() {},
                doDrawScaledObject(x, y, sx, sy, obj) {
                    const n = obj && typeof obj.getImageName === "function" ? obj.getImageName() : "";
                    if (n && n.includes("keyboard_full")) bg = { x, y };
                },
                drawNinePatch(obj, rect) {
                    const n = obj && typeof obj.getImageName === "function" ? obj.getImageName() : "";
                    if (n && n.includes("focus_keyboard") && focus === null) focus = { ...rect };
                },
                doDrawRotatedBitmap() {},
            };
            sgRoot.setFocused(node);
            if (prepare) prepare(node);
            node.renderNode(fakeInterpreter, [0, 0], 0, 1, draw2D);
            return { bg, focus };
        }

        test("the left sidebar focus aligns with the legacy Keyboard (default-focused key)", () => {
            // Both nodes default the focus to the top-left sidebar key.
            const legacy = captureFocus(SGNodeFactory.createNode("Keyboard"));
            const dynamic = captureFocus(SGNodeFactory.createNode("DynamicKeyboard"));
            expect(legacy.focus).not.toBeNull();
            expect(dynamic.focus).not.toBeNull();
            expect(Math.abs(legacy.focus.x - legacy.bg.x - (dynamic.focus.x - dynamic.bg.x))).toBeLessThanOrEqual(6);
        });

        test("the focus indicator is drawn on whole pixels at FHD (no 9-patch seam line)", () => {
            // At FHD the row height is fractional (333/4 = 83.25); a fractional 9-patch rect
            // leaves a seam where the stretched center meets the edge, showing a background
            // cell border as a divider line. The focus rect must be rounded to whole pixels.
            const prev = sgRoot.scene;
            const scene = SGNodeFactory.createNode("Scene");
            sgRoot.setScene(scene);
            scene.setResolution("FHD");
            try {
                const kbd = SGNodeFactory.createNode("DynamicKeyboard");
                const { focus } = captureFocus(kbd, (n) => n.keyGrid.setValue("jumpToKey", coords(2, 1, 1))); // "5"
                expect(focus).not.toBeNull();
                for (const v of [focus.x, focus.y, focus.width, focus.height]) {
                    expect(Number.isInteger(v)).toBe(true);
                }
            } finally {
                sgRoot.setScene(prev ?? SGNodeFactory.createNode("Scene")); // restore HD scene
            }
        });

        test("the right toggle focus aligns with the legacy Keyboard", () => {
            // Legacy wraps from col 0 to the right toggle column with one left press.
            const legacy = captureFocus(SGNodeFactory.createNode("Keyboard"), (n) => n.handleKey("left", true));
            const dynamic = captureFocus(SGNodeFactory.createNode("DynamicKeyboard"), (n) =>
                n.keyGrid.setValue("jumpToKey", coords(3, 0, 0))
            );
            expect(legacy.focus).not.toBeNull();
            expect(dynamic.focus).not.toBeNull();
            const legacyRight = legacy.focus.x - legacy.bg.x + legacy.focus.width;
            const dynamicRight = dynamic.focus.x - dynamic.bg.x + dynamic.focus.width;
            expect(Math.abs(legacyRight - dynamicRight)).toBeLessThanOrEqual(6);
        });
    });

    describe("DynamicKeyGrid Key Definition File loading", () => {
        afterEach(() => {
            BrsDevice.fileSystem.clearSourceOverlay();
        });

        test("a Row with no keys (spacer row) renders as blank space instead of throwing", () => {
            // Real-device KDFs use a Row with only rowHeight and no `keys` (or `{}`) as a
            // spacer between rows of keys; the spec calls this a "null Row" (blank space,
            // not focusable). computeLayout() must tolerate the missing `keys` array.
            BrsDevice.fileSystem.setSourceOverlay({
                "pkg:/resources/keyboards/custom.json": JSON.stringify({
                    keyboardWidthFHD: 300,
                    keyboardHeightFHD: 200,
                    keyboardWidthHD: 200,
                    keyboardHeightHD: 133,
                    sections: [
                        {
                            grids: [
                                {
                                    rows: [
                                        { keys: [{ label: "a" }] },
                                        { rowHeightFHD: 4, rowHeightHD: 2 }, // spacer row, no "keys"
                                        { keys: [{ label: "b" }] },
                                    ],
                                },
                            ],
                        },
                    ],
                }),
            });
            const grid = SGNodeFactory.createNode("DynamicKeyGrid");
            expect(() =>
                grid.setValue("keyDefinitionUri", new BrsString("pkg:/resources/keyboards/custom.json"))
            ).not.toThrow();
            expect(grid.getValueJS("width")).toBe(200); // default test scene resolution is HD
            expect(grid.getValueJS("height")).toBe(133);
            expect(grid.getValueJS("keyFocused")).toBe("a");
        });
    });

    describe("DynamicKeyGrid focus management", () => {
        test("disabling the focused key moves focus to an adjacent key", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            const grid = pad.keyGrid;
            expect(grid.getValueJS("keyFocused")).toBe("1");
            grid.setValue("disableKey", new BrsString("1"));
            expect(grid.getValueJS("keyFocused")).not.toBe("1");
        });

        test("horizontal arrows return false at the edge without wrap", () => {
            const pad = SGNodeFactory.createNode("DynamicPinPad");
            // focus is on "1" (top-left); moving left is unhandled and propagates.
            expect(pad.keyGrid.handleKey("left", true)).toBe(false);
        });
    });
});
