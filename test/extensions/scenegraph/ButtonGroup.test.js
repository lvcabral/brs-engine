const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot, Button } = scenegraph;
const { BrsDevice, BrsString, BrsBoolean, Float, Int32, RoArray } = core;

/** Minimal interpreter accepted by renderNode → renderChildren (never dereferenced when draw2D is absent). */
const fakeInterpreter = {};

describe("ButtonGroup bounding rect", () => {
    beforeAll(() => {
        // ButtonGroup measures its buttons with fonts from the common: volume; mount it once.
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    test("reports its own measured width even when a child contributes no rect this pass", () => {
        // Regression: the group's bounding rect used to be built from `this.width` BEFORE refreshButtons
        // recomputed it, so on the first render it captured width=0. The child button's rect is normally
        // unioned in and hides this, but a custom button still mid-sizing (its background not yet drawn)
        // contributes nothing that pass — so the group's own width is the only source. With the stale 0,
        // an app centering via `(1920 - boundingRect().width) / 2` placed the group at ~960 (hard right).
        const group = SGNodeFactory.createNode("ButtonGroup");
        const button = SGNodeFactory.createNode("Button");
        button.setValue("text", new BrsString("Manual Login"));
        // Child draws nothing this pass -> no contribution to the parent's unioned bounding rect.
        button.setValue("visible", BrsBoolean.False);
        group.appendChildToParent(button);

        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        // boundingRect() returns rectToParent; it must reflect the group's measured button width, not 0.
        const rect = group.rectToParent;
        expect(rect.width).toBeGreaterThan(100);
        expect(rect.height).toBeGreaterThan(0);
        // Centering must not collapse to the far right (the bug placed it at ~960 on a 1920 screen).
        expect((1920 - rect.width) / 2).toBeLessThan(900);
    });
});

describe("ButtonGroup with custom (non-Button) Group children", () => {
    // Apps use a ButtonGroup as a horizontal layout container for their own focusable button
    // components (Group-based, with a `text` interface field). Roku does not manage such children:
    // the group must behave as a plain LayoutGroup and never reposition, restyle, focus-steal, or
    // consume keys on their behalf.
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    function createCustomButton(text, width) {
        // Label stands in for a custom Group component exposing a `text` field.
        const child = SGNodeFactory.createNode("Label");
        child.setValue("text", new BrsString(text));
        child.setValue("width", new Float(width));
        child.setValue("height", new Float(48));
        child.setValue("focusable", BrsBoolean.True);
        return child;
    }

    function createHorizontalGroup() {
        const group = SGNodeFactory.createNode("ButtonGroup");
        group.setValue("layoutDirection", new BrsString("horiz"));
        group.setValue("itemSpacings", new RoArray([new Float(39)]));
        const left = createCustomButton("Back", 177);
        const right = createCustomButton("Continue", 1149);
        group.appendChildToParent(left);
        group.appendChildToParent(right);
        return { group, left, right };
    }

    test("does not capture custom children into the buttons array", () => {
        const { group } = createHorizontalGroup();
        expect(group.getValueJS("buttons")).toEqual([]);
    });

    test("lays custom children out horizontally and keeps them stable across focus changes", () => {
        const { group, left, right } = createHorizontalGroup();
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(left.getValueJS("translation")[0]).toBeCloseTo(0, 0);
        expect(right.getValueJS("translation")[0]).toBeCloseTo(177 + 39, 0);

        // Focus each child in turn; the layout must not be recomputed to a vertical/origin stack.
        sgRoot.setFocused(right);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);
        sgRoot.setFocused(left);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(left.getValueJS("translation")[0]).toBeCloseTo(0, 0);
        expect(right.getValueJS("translation")[0]).toBeCloseTo(177 + 39, 0);
        // Custom children keep their own text/size — the group must not overwrite them.
        expect(left.getValueJS("text")).toBe("Back");
        expect(right.getValueJS("text")).toBe("Continue");
    });

    test("does not steal focus from a directly focused custom child", () => {
        const { group, right } = createHorizontalGroup();
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        sgRoot.setFocused(right);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(sgRoot.focused).toBe(right);
    });

    test("lets keys bubble to the app instead of consuming them", () => {
        const { group, right } = createHorizontalGroup();
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);
        sgRoot.setFocused(right);

        expect(group.handleKey("OK", true)).toBe(false);
        expect(group.handleKey("down", true)).toBe(false);
        expect(group.handleKey("left", true)).toBe(false);
        // OK must not fire a spurious selection of button index 0.
        expect(sgRoot.focused).toBe(right);
    });

    test("keeps custom children through focus-in/focus-out re-renders", () => {
        const { group, right } = createHorizontalGroup();
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        sgRoot.setFocused(right);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);
        sgRoot.setFocused();
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(group.getNodeChildren().length).toBe(2);
    });
});

describe("ButtonGroup with managed Button children", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    test("follows a directly focused Button instead of stealing focus back to the previous index", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const first = SGNodeFactory.createNode("Button");
        first.setValue("text", new BrsString("First"));
        const second = SGNodeFactory.createNode("Button");
        second.setValue("text", new BrsString("Second"));
        group.appendChildToParent(first);
        group.appendChildToParent(second);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        sgRoot.setFocused(second);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(sgRoot.focused).toBe(second);
        expect(group.getValueJS("buttonFocused")).toBe(1);
        // OK selects the button that actually holds focus, not the stale index 0.
        expect(group.handleKey("OK", true)).toBe(true);
        expect(group.getValueJS("buttonSelected")).toBe(1);
    });

    test("redirects focus to the current button when the group itself is focused", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const first = SGNodeFactory.createNode("Button");
        first.setValue("text", new BrsString("First"));
        group.appendChildToParent(first);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        sgRoot.setFocused(group);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(sgRoot.focused).toBe(first);
    });

    test("moves focus between buttons on up/down key navigation", () => {
        // Regression (#1060): handleKey updated `focusButton`/`buttonFocused` but not the live
        // focus, and the next render's refreshFocus snapped focusIndex back to the still-focused
        // button — so a focused ButtonGroup could never move focus between its buttons.
        const group = SGNodeFactory.createNode("ButtonGroup");
        group.setValue("buttons", new RoArray([new BrsString("A"), new BrsString("B"), new BrsString("C")]));
        group.setNodeFocus(true);
        const children = group.getNodeChildren();
        const focusedIndex = () => children.indexOf(sgRoot.focused);
        expect(focusedIndex()).toBe(0);

        group.handleKey("down", true);
        group.handleKey("down", false);
        expect(focusedIndex()).toBe(1);
        // A render pass must not snap focus back to the previous button.
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);
        expect(focusedIndex()).toBe(1);
        expect(group.getValueJS("buttonFocused")).toBe(1);

        group.handleKey("down", true);
        group.handleKey("down", false);
        expect(focusedIndex()).toBe(2);
        // OK selects the button that actually holds focus.
        group.handleKey("OK", true);
        expect(group.getValueJS("buttonSelected")).toBe(2);

        group.handleKey("up", true);
        group.handleKey("up", false);
        expect(focusedIndex()).toBe(1);
    });

    test("setting focusButton on a focused group moves the live focus", () => {
        // App code sets `focusButton` to reposition focus; it must take effect immediately when
        // the group already holds key focus (used by screens returning to a specific action).
        const group = SGNodeFactory.createNode("ButtonGroup");
        group.setValue("buttons", new RoArray([new BrsString("A"), new BrsString("B"), new BrsString("C")]));
        group.setNodeFocus(true);
        const children = group.getNodeChildren();

        group.setValue("focusButton", new Int32(2));
        expect(children.indexOf(sgRoot.focused)).toBe(2);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);
        expect(children.indexOf(sgRoot.focused)).toBe(2);
    });

    test("setting focusButton before the group is focused does not force focus", () => {
        // onVisibleChange sets `focusButton = 0` before setFocus(true); it must not pull global
        // focus onto the group while nothing in it is focused yet.
        const group = SGNodeFactory.createNode("ButtonGroup");
        group.setValue("buttons", new RoArray([new BrsString("A"), new BrsString("B")]));

        group.setValue("focusButton", new Int32(0));
        expect(sgRoot.focused).not.toBe(group);
        expect(group.getNodeChildren().includes(sgRoot.focused)).toBe(false);
    });
});

/**
 * Setting `buttons` on a device (OS 16.0, test/simulator/probes/buttongroup-shrink-probe): a different
 * array removes every child, custom ones included, and creates a new Button per entry; the same
 * array changes nothing. A focused button that goes takes the focus with it.
 */
describe("ButtonGroup buttons replacement", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    const strings = (...texts) => new RoArray(texts.map((t) => new BrsString(t)));
    const texts = (group) => group.getNodeChildren().map((c) => c.getValueJS("text") ?? c.nodeSubtype);

    test("a different array replaces every child with new Buttons and detaches the old ones", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        group.setValue("buttons", strings("A", "B", "C", "D"));
        const [a, , c] = group.getNodeChildren();
        const rect = SGNodeFactory.createNode("Rectangle");
        group.appendChildToParent(rect);

        group.setValue("buttons", strings("A", "B"));

        expect(texts(group)).toEqual(["A", "B"]);
        expect(group.getNodeChildren()[0]).not.toBe(a);
        for (const removed of [a, c, rect]) {
            expect(removed.getNodeParent()).toBe(core.BrsInvalid.Instance);
        }
    });

    test("the same array keeps the existing Buttons", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        group.setValue("buttons", strings("S", "T"));
        const [s] = group.getNodeChildren();

        group.setValue("buttons", strings("S", "T"));

        expect(group.getNodeChildren()[0]).toBe(s);
    });

    test("removing the focused Button leaves nothing focused and keeps buttonFocused", () => {
        const scene = SGNodeFactory.createNode("Scene");
        scene.setInitState("initialized");
        sgRoot.setScene(scene);
        const group = SGNodeFactory.createNode("ButtonGroup");
        scene.appendChildToParent(group);
        group.setValue("buttons", strings("A", "B", "C", "D"));
        const d = group.getNodeChildren()[3];
        d.setNodeFocus(true);
        expect(group.getValueJS("buttonFocused")).toBe(3);

        group.setValue("buttons", strings("A", "B"));

        expect(sgRoot.focused).toBeUndefined();
        expect(core.isInvalid(group.getValue("focusedChild"))).toBe(true);
        expect(core.isInvalid(scene.getValue("focusedChild"))).toBe(true);
        expect(group.getValueJS("buttonFocused")).toBe(3);
    });

    test("focusButton on a focused group moves the focus chain, not only the live focus", () => {
        const scene = SGNodeFactory.createNode("Scene");
        const group = SGNodeFactory.createNode("ButtonGroup");
        scene.appendChildToParent(group);
        group.setValue("buttons", strings("P", "Q", "R"));
        group.setNodeFocus(true);

        group.setValue("focusButton", new Int32(2));

        const r = group.getNodeChildren()[2];
        expect(sgRoot.focused).toBe(r);
        expect(group.getValue("focusedChild")).toBe(r);
    });
});

describe("ButtonGroup with explicit Button children", () => {
    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    test("lays out explicit Button children with empty initial text at distinct Y positions", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const b1 = SGNodeFactory.createNode("Button");
        const b2 = SGNodeFactory.createNode("Button");
        const b3 = SGNodeFactory.createNode("Button");
        group.appendChildToParent(b1);
        group.appendChildToParent(b2);
        group.appendChildToParent(b3);

        expect(group.getValueJS("buttons")).toEqual([]);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        const y1 = b1.getValueJS("translation")[1];
        const y2 = b2.getValueJS("translation")[1];
        const y3 = b3.getValueJS("translation")[1];
        expect(y1).toBe(0);
        expect(y2).toBeGreaterThan(y1);
        expect(y3).toBeGreaterThan(y2);
        expect(group.rectToParent.height).toBeGreaterThan(y3);
    });

    test("updates layout width and preserves child text when text changes after render", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const b1 = SGNodeFactory.createNode("Button");
        const b2 = SGNodeFactory.createNode("Button");
        group.appendChildToParent(b1);
        group.appendChildToParent(b2);

        group.renderNode(fakeInterpreter, [0, 0], 0, 1);
        const initialWidth = group.rectToParent.width;
        // Simulate settled paint state before mutating child text.
        group.isDirty = false;
        b1.isDirty = false;
        b2.isDirty = false;

        const longLabel = "A Significantly Longer Explicit Button Label Text";
        b1.setValue("text", new BrsString(longLabel));
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        const expandedWidth = group.rectToParent.width;
        expect(expandedWidth).toBeGreaterThan(initialWidth);
        expect(b1.getValueJS("text")).toBe(longLabel);
        expect(b2.getValueJS("minWidth")).toBeCloseTo(expandedWidth, 1);

        // Shrinking text back restores the baseline width without sticking.
        group.isDirty = false;
        b1.isDirty = false;
        b2.isDirty = false;
        b1.setValue("text", new BrsString("OK"));
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(group.rectToParent.width).toBeCloseTo(initialWidth, 1);
        expect(b1.getValueJS("text")).toBe("OK");
    });

    test("preserves per-child styling attributes on explicit Button children", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const button = SGNodeFactory.createNode("Button");
        const customFont = SGNodeFactory.createNode("Font");
        customFont.setValue("size", new Float(28));
        const customFocusedFont = SGNodeFactory.createNode("Font");
        customFocusedFont.setValue("size", new Float(32));

        button.setValue("text", new BrsString("Styled"));
        button.setValue("textColor", new Int32(0x112233ff));
        button.setValue("textFont", customFont);
        button.setValue("focusedTextFont", customFocusedFont);
        button.setValue("iconUri", new BrsString(""));
        group.appendChildToParent(button);

        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(button.getValueJS("text")).toBe("Styled");
        expect(button.getValueJS("textColor")).toBe(0x112233ff);
        expect(button.getValue("textFont")).toBe(customFont);
        expect(button.getValue("focusedTextFont")).toBe(customFocusedFont);
        expect(button.getValueJS("iconUri")).toBe("");
    });

    test("positions custom Button subclass with its own child nodes vertically without clobbering", () => {
        class CustomButton extends Button {
            constructor() {
                super([], "CustomButton");
                this.setExtendsType("CustomButton", "Button");
                this.badge = SGNodeFactory.createNode("Poster");
                this.caption = SGNodeFactory.createNode("Label");
                this.caption.setValue("text", new BrsString("Custom Caption"));
                this.appendChildToParent(this.badge);
                this.appendChildToParent(this.caption);
            }
        }

        const group = SGNodeFactory.createNode("ButtonGroup");
        const first = new CustomButton();
        const second = new CustomButton();
        group.appendChildToParent(first);
        group.appendChildToParent(second);

        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        expect(first.getValueJS("text")).toBe("");
        expect(second.getValueJS("text")).toBe("");
        expect(first.caption.getValueJS("text")).toBe("Custom Caption");
        expect(second.caption.getValueJS("text")).toBe("Custom Caption");
        expect(first.getNodeChildren().includes(first.badge)).toBe(true);
        expect(second.getNodeChildren().includes(second.caption)).toBe(true);
        expect(second.getValueJS("translation")[1]).toBeGreaterThan(first.getValueJS("translation")[1]);
    });

    test("supports up/down/OK key navigation on explicit Button children", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const first = SGNodeFactory.createNode("Button");
        const second = SGNodeFactory.createNode("Button");
        const third = SGNodeFactory.createNode("Button");
        first.setValue("text", new BrsString("One"));
        second.setValue("text", new BrsString("Two"));
        third.setValue("text", new BrsString("Three"));
        group.appendChildToParent(first);
        group.appendChildToParent(second);
        group.appendChildToParent(third);

        group.setNodeFocus(true);
        expect(sgRoot.focused).toBe(first);

        expect(group.handleKey("down", true)).toBe(true);
        group.handleKey("down", false);
        expect(sgRoot.focused).toBe(second);
        expect(group.getValueJS("focusButton")).toBe(1);
        expect(group.getValueJS("buttonFocused")).toBe(1);

        expect(group.handleKey("down", true)).toBe(true);
        group.handleKey("down", false);
        expect(sgRoot.focused).toBe(third);
        expect(group.getValueJS("buttonFocused")).toBe(2);

        expect(group.handleKey("OK", true)).toBe(true);
        group.handleKey("OK", false);
        expect(group.getValueJS("buttonSelected")).toBe(2);

        expect(group.handleKey("up", true)).toBe(true);
        group.handleKey("up", false);
        expect(sgRoot.focused).toBe(second);
        expect(group.getValueJS("buttonFocused")).toBe(1);
    });

    test("setting buttons replaces explicit Button children and lays out generated ones", () => {
        const group = SGNodeFactory.createNode("ButtonGroup");
        const explicit = SGNodeFactory.createNode("Button");
        explicit.setValue("text", new BrsString("Explicit"));
        group.appendChildToParent(explicit);
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        group.setValue("buttons", new RoArray([new BrsString("Gen A"), new BrsString("Gen B")]));
        group.renderNode(fakeInterpreter, [0, 0], 0, 1);

        const children = group.getNodeChildren();
        expect(children.length).toBe(2);
        expect(children.map((c) => c.getValueJS("text"))).toEqual(["Gen A", "Gen B"]);
        expect(explicit.getNodeParent()).toBe(core.BrsInvalid.Instance);
        expect(children[1].getValueJS("translation")[1]).toBeGreaterThan(children[0].getValueJS("translation")[1]);
    });
});
