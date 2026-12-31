const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { SGNodeFactory, sgRoot } = scenegraph;

/** Calls the node's `isInFocusChain()` BrightScript method. */
function isInFocusChain(node) {
    const interpreter = new core.Interpreter();
    return interpreter.call(node.getMethod("isinfocuschain"), [], node.m, interpreter.location).toBoolean();
}

/**
 * Detaching a node the scene's focus chain runs through leaves nothing focused: removeChild,
 * replaceChild, reparent and a reparenting append alike. A focus taken inside a still-detached tree
 * is not in the scene's chain and survives mounting and reparenting that tree. While the scene holds the
 * focus, it stays there (DEVICE-MEASURED, OS 16.0, test/simulator/probes/buttongroup-shrink-probe).
 */
describe("focus when the focused node leaves its parent", () => {
    beforeAll(() => {
        // Lists need the common: fonts.
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        core.BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
    });

    afterEach(() => {
        sgRoot.setFocused();
    });

    /** An initialized Scene installed as the screen's scene. */
    function newScene() {
        const scene = SGNodeFactory.createNode("Scene");
        scene.setInitState("initialized");
        sgRoot.setScene(scene);
        return scene;
    }

    function build() {
        const scene = newScene();
        const holder = SGNodeFactory.createNode("Group");
        const leaf = SGNodeFactory.createNode("Group");
        scene.appendChildToParent(holder);
        holder.appendChildToParent(leaf);
        leaf.setNodeFocus(true);
        expect(sgRoot.focused).toBe(leaf);
        return { scene, holder, leaf };
    }

    function expectNothingFocused(...nodes) {
        expect(sgRoot.focused).toBeUndefined();
        for (const node of nodes) {
            expect(core.isInvalid(node.getValue("focusedChild"))).toBe(true);
        }
    }

    test("removeChild", () => {
        const { scene, holder, leaf } = build();
        holder.removeChildByReference(leaf);
        expectNothingFocused(scene, holder, leaf);
    });

    test("removing an ancestor of the focused node", () => {
        const { scene, holder, leaf } = build();
        scene.removeChildByReference(holder);
        expectNothingFocused(scene, holder, leaf);
    });

    test("replaceChild", () => {
        const { scene, holder, leaf } = build();
        holder.replaceChildAtIndex(SGNodeFactory.createNode("Group"), 0);
        expectNothingFocused(scene, holder, leaf);
    });

    test.each([
        ["insertChild", (holder, leaf) => holder.insertChildAtIndex(leaf, 0)],
        ["replaceChild", (holder, leaf) => holder.replaceChildAtIndex(leaf, 0)],
        ["appendChild", (holder, leaf) => holder.appendChildToParent(leaf)],
    ])("moving the focused node within its parent with %s", (_name, move) => {
        const { scene, holder, leaf } = build();
        holder.appendChildToParent(SGNodeFactory.createNode("Group"));
        expect(move(holder, leaf)).toBe(true);
        expect(leaf.getNodeParent()).toBe(holder);
        expectNothingFocused(scene, holder, leaf);
    });

    test("appending the focused node to another parent", () => {
        const { scene, holder, leaf } = build();
        const other = SGNodeFactory.createNode("Group");
        scene.appendChildToParent(other);
        other.appendChildToParent(leaf);
        expectNothingFocused(scene, holder, other, leaf);
    });

    test("removing an unrelated sibling keeps the focus", () => {
        const { holder, leaf } = build();
        const sibling = SGNodeFactory.createNode("Group");
        holder.appendChildToParent(sibling);
        holder.removeChildByReference(sibling);
        expect(sgRoot.focused).toBe(leaf);
    });

    test("a focus taken while detached survives the router mount (append, then reparent onto the same parent)", () => {
        const { outlet, view, list } = mountDetachedFocus();
        expect(sgRoot.focused).toBe(list);
        expect(outlet.getNodeChildren()).toContain(view);
    });

    test("once the mounted view is focused, removing it drops the focus", () => {
        // Known difference: the device focuses the view itself (probe `mount-view-focus`); the engine
        // keeps the live focus on the list. Either way the focus now belongs to the scene.
        const { outlet, view } = mountDetachedFocus();
        view.setNodeFocus(true);
        outlet.removeChildByReference(view);
        expect(sgRoot.focused).toBeUndefined();
    });

    test("a focus taken in a detached tree leaves the scene's focus and chain alone", () => {
        // Device (probe `mount2-reparented`): a second view whose list focuses itself in init(), then
        // mounted, leaves the scene's chain on the view focused before it.
        const { scene, holder, leaf } = build();
        const view = SGNodeFactory.createNode("Group");
        const list = SGNodeFactory.createNode("Group");
        view.appendChildToParent(list);
        list.setNodeFocus(true);
        expect(sgRoot.focused).toBe(leaf);
        expect(scene.getValue("focusedChild")).toBe(holder);
        expect(holder.getValue("focusedChild")).toBe(leaf);
        expect(view.getValue("focusedChild")).toBe(list);
        expect(list.getValue("focusedChild")).toBe(list);
        holder.appendChildToParent(view);
        expect(sgRoot.focused).toBe(leaf);
        expect(holder.getValue("focusedChild")).toBe(leaf);
    });

    test.each([false, true])(
        "focusing a mounted view hands the focus to the node it focused while detached (focusable=%s)",
        (focusable) => {
            // Device (detached-init-focus-probe S2/S3/S7): a screen whose keyboard focuses itself in init(),
            // pushed onto a stack and focused, lands the focus on the keyboard, not on the screen.
            const { scene, holder, leaf } = build();
            const view = SGNodeFactory.createNode("Group");
            const col = SGNodeFactory.createNode("Group");
            const target = SGNodeFactory.createNode("Group");
            view.setValue("focusable", core.BrsBoolean.from(focusable), false);
            view.appendChildToParent(col);
            col.appendChildToParent(target);
            target.setNodeFocus(true);
            expect(sgRoot.focused).toBe(leaf);

            holder.appendChildToParent(view);
            view.setNodeFocus(true);
            expect(sgRoot.focused).toBe(target);
            expect(scene.getValue("focusedChild")).toBe(holder);
            expect(holder.getValue("focusedChild")).toBe(view);
            expect(view.getValue("focusedChild")).toBe(col);
            expect(col.getValue("focusedChild")).toBe(target);
            expect(core.isInvalid(leaf.getValue("focusedChild"))).toBe(true);

            // The target owns the chain: focusing elsewhere unsets its whole path.
            leaf.setNodeFocus(true);
            expect(sgRoot.focused).toBe(leaf);
            expect(core.isInvalid(view.getValue("focusedChild"))).toBe(true);
            expect(core.isInvalid(target.getValue("focusedChild"))).toBe(true);

            // Once it has been the live focus, a later focus on the view focuses the view.
            view.setNodeFocus(true);
            expect(sgRoot.focused).toBe(view);
        }
    );

    test("isInFocusChain follows the node's own links, inside a detached tree too", () => {
        // Device (detached-init-focus-probe S3): the view and its target report isInFocusChain() while
        // the scene's focus stays elsewhere, before and after the view is mounted.
        const { holder, leaf } = build();
        const view = SGNodeFactory.createNode("Group");
        const target = SGNodeFactory.createNode("Group");
        view.appendChildToParent(target);
        expect(isInFocusChain(view)).toBe(false);
        target.setNodeFocus(true);
        expect(sgRoot.focused).toBe(leaf);
        expect(isInFocusChain(view)).toBe(true);
        expect(isInFocusChain(target)).toBe(true);
        expect(isInFocusChain(holder)).toBe(true);

        holder.appendChildToParent(view);
        expect(isInFocusChain(view)).toBe(true);

        view.setNodeFocus(true);
        leaf.setNodeFocus(true);
        expect(isInFocusChain(view)).toBe(false);
        expect(isInFocusChain(target)).toBe(false);
    });

    test("a list focused while detached gains the focus when its view is focused", () => {
        // The hand-off runs the list's own setNodeFocus, so its gain publishes itemFocused.
        const { holder } = build();
        const view = SGNodeFactory.createNode("Group");
        const list = SGNodeFactory.createNode("LabelList");
        const content = SGNodeFactory.createNode("ContentNode");
        for (let i = 0; i < 4; i++) {
            content.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
        }
        list.setValue("content", content);
        view.appendChildToParent(list);
        const published = [];
        const port = new core.RoMessagePort();
        port.pushMessage = (event) => published.push(event.fieldValue.getValue());
        list.addObserver({ environment: {}, inSubEnv: () => {} }, "unscoped", new core.BrsString("itemFocused"), port);
        list.setNodeFocus(true);
        expect(published).toEqual([]);

        holder.appendChildToParent(view);
        view.setNodeFocus(true);
        expect(sgRoot.focused).toBe(list);
        expect(published).toEqual([0]);
    });

    test("a node removed after it focused itself while detached doesn't take the focus", () => {
        // Its old parent still links to it, but the link no longer leads below the view.
        const { scene, holder } = build();
        const view = SGNodeFactory.createNode("Group");
        const col = SGNodeFactory.createNode("Group");
        const target = SGNodeFactory.createNode("Group");
        view.appendChildToParent(col);
        col.appendChildToParent(target);
        target.setNodeFocus(true);
        col.removeChildByReference(target);
        expect(col.getValue("focusedChild")).toBe(target);

        holder.appendChildToParent(view);
        view.setNodeFocus(true);
        expect(sgRoot.focused).toBe(view);
        expect(scene.getValue("focusedChild")).toBe(holder);
        expect(holder.getValue("focusedChild")).toBe(view);
    });

    /** A LabelList with `count` items. */
    function labelList(count) {
        const list = SGNodeFactory.createNode("LabelList");
        const content = SGNodeFactory.createNode("ContentNode");
        for (let i = 0; i < count; i++) {
            content.appendChildToParent(SGNodeFactory.createNode("ContentNode"));
        }
        list.setValue("content", content);
        return list;
    }

    test("a list that focused itself while detached takes the focus once mounted with content", () => {
        // Device (detached-focus-adoption-probe E/H/M): the list claims the focus at the first scene pass
        // where it is under the scene with content, whatever holds the focus then, even the view focused
        // after it was mounted.
        const { scene, holder, leaf } = build();
        const view = SGNodeFactory.createNode("Group");
        const list = labelList(0);
        list.setNodeFocus(true);
        view.appendChildToParent(list);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(leaf);

        holder.appendChildToParent(view);
        view.setNodeFocus(true);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(view);

        list.setValue("content", labelList(2).getValue("content"));
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(list);
        expect(scene.getValue("focusedChild")).toBe(holder);
        expect(holder.getValue("focusedChild")).toBe(view);
        expect(view.getValue("focusedChild")).toBe(list);

        // Claimed once: focusing elsewhere afterwards keeps the focus there.
        leaf.setNodeFocus(true);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(leaf);
    });

    test("a list that focused itself while detached isn't held until it is mounted, nor after it is removed", () => {
        // Nothing on the scene's side may refer to a tree the app can still drop: not even a WeakRef, which
        // keeps its target alive for as long as the app thread runs without yielding.
        const { holder, leaf } = build();
        const queue = sgRoot._focusClaims;
        queue.clear();
        const view = SGNodeFactory.createNode("Group");
        const list = labelList(0);
        list.setNodeFocus(true);
        view.appendChildToParent(list);
        expect(queue.size).toBe(0);

        holder.appendChildToParent(view);
        sgRoot.processFocusClaims();
        expect(queue.has(list)).toBe(true);

        holder.removeChildByReference(view);
        sgRoot.processFocusClaims();
        expect(queue.size).toBe(0);

        // Mounted again, it still claims.
        list.setValue("content", labelList(2).getValue("content"));
        holder.appendChildToParent(view);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(list);
        expect(sgRoot.focused).not.toBe(leaf);
        expect(queue.size).toBe(0);
    });

    test.each(["append", "insert", "replace"])("a list mounted by %s claims its detached focus", (how) => {
        const { holder } = build();
        const view = SGNodeFactory.createNode("Group");
        const list = labelList(2);
        list.setNodeFocus(true);
        view.appendChildToParent(list);
        if (how === "append") {
            holder.appendChildToParent(view);
        } else if (how === "insert") {
            holder.insertChildAtIndex(view, 0);
        } else {
            holder.appendChildToParent(SGNodeFactory.createNode("Group"));
            holder.replaceChildAtIndex(view, 1);
        }
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(list);
    });

    test("a view taken out of a detached tree and mounted on its own still claims", () => {
        const { holder } = build();
        const outer = SGNodeFactory.createNode("Group");
        const view = SGNodeFactory.createNode("Group");
        const list = labelList(2);
        list.setNodeFocus(true);
        view.appendChildToParent(list);
        outer.appendChildToParent(view);
        outer.removeChildByReference(view);
        holder.appendChildToParent(view);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(list);
    });

    test("of two lists that focused themselves while detached, the last one to do it ends up focused", () => {
        const { holder } = build();
        const view = SGNodeFactory.createNode("Group");
        const first = labelList(2);
        const second = labelList(2);
        second.setNodeFocus(true);
        first.setNodeFocus(true);
        view.appendChildToParent(first);
        view.appendChildToParent(second);
        holder.appendChildToParent(view);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(first);
    });

    test("a list in a scene that becomes the screen's scene claims its detached focus", () => {
        build();
        const next = SGNodeFactory.createNode("Scene");
        next.setInitState("initialized");
        const list = labelList(2);
        next.appendChildToParent(list);
        list.setNodeFocus(true);
        sgRoot.setScene(next);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(list);
    });

    test.each(["Dialog", "StandardMessageDialog"])("a list in a %s is queued once the dialog is shown", (type) => {
        const { scene } = build();
        const dialog = SGNodeFactory.createNode(type);
        const list = labelList(0);
        list.setNodeFocus(true);
        dialog.appendChildToParent(list);
        expect(sgRoot._focusClaims.has(list)).toBe(false);

        scene.setValue("dialog", dialog);
        sgRoot.processFocusClaims();
        expect(sgRoot._focusClaims.has(list)).toBe(true);

        // A closed dialog keeps the scene as its parent, but isn't on display.
        dialog.setValue("close", core.BrsBoolean.True);
        sgRoot.processFocusClaims();
        expect(sgRoot._focusClaims.has(list)).toBe(false);
    });

    test("a Group that focused itself while detached doesn't claim the focus when mounted", () => {
        // Device (same probe, case A): only lists and grids claim it.
        const { holder, leaf } = build();
        const view = SGNodeFactory.createNode("Group");
        const child = SGNodeFactory.createNode("Group");
        child.setValue("focusable", core.BrsBoolean.True, false);
        child.setNodeFocus(true);
        view.appendChildToParent(child);
        holder.appendChildToParent(view);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(leaf);
    });

    test("a list whose detached focus is taken away doesn't claim it when mounted", () => {
        const { holder, leaf } = build();
        const view = SGNodeFactory.createNode("Group");
        const list = labelList(2);
        list.setNodeFocus(true);
        list.setNodeFocus(false);
        view.appendChildToParent(list);
        holder.appendChildToParent(view);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(leaf);
    });

    test("an open dialog keeps the keys when a list claims, and returns the focus to it on close", () => {
        // Device (detached-focus-adoption-probe N): the claim happens while the dialog is open, but the
        // dialog keeps the keys. Closing it leaves the focus on the list.
        const { scene, holder } = build();
        const view = SGNodeFactory.createNode("Group");
        const list = labelList(0);
        list.setNodeFocus(true);
        view.appendChildToParent(list);
        holder.appendChildToParent(view);
        const dialog = SGNodeFactory.createNode("StandardMessageDialog");
        dialog.setValue("buttons", new core.RoArray([new core.BrsString("OK")]));
        scene.setValue("dialog", dialog);
        dialog.setNodeFocus(true);
        expect(dialog.isFocusWithin(sgRoot.focused)).toBe(true);

        list.setValue("content", labelList(2).getValue("content"));
        sgRoot.processFocusClaims();
        expect(dialog.isFocusWithin(sgRoot.focused)).toBe(true);

        dialog.setValue("close", core.BrsBoolean.True);
        expect(sgRoot.focused).toBe(list);
    });

    test("a list that claimed under a dialog doesn't claim again when its view is moved", () => {
        const { scene, holder, leaf } = build();
        const dialog = SGNodeFactory.createNode("StandardMessageDialog");
        dialog.setValue("buttons", new core.RoArray([new core.BrsString("OK")]));
        scene.setValue("dialog", dialog);
        dialog.setNodeFocus(true);
        const views = [];
        for (let i = 0; i < 2; i++) {
            const view = SGNodeFactory.createNode("Group");
            const list = labelList(2);
            list.setNodeFocus(true);
            view.appendChildToParent(list);
            holder.appendChildToParent(view);
            views.push({ view, list });
        }
        sgRoot.processFocusClaims();
        dialog.setValue("close", core.BrsBoolean.True);
        expect(sgRoot.focused).toBe(views[1].list);

        leaf.setNodeFocus(true);
        scene.appendChildToParent(views[0].view);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(leaf);
    });

    test("a list inside a closed dialog doesn't claim its detached focus", () => {
        // A closed dialog keeps the scene as its parent without being one of its children.
        const { scene, leaf } = build();
        const dialog = SGNodeFactory.createNode("Group");
        const list = labelList(2);
        list.setNodeFocus(true);
        dialog.appendChildToParent(list);
        dialog.setNodeParent(scene);
        sgRoot.processFocusClaims();
        expect(sgRoot.focused).toBe(leaf);
    });

    test("a detached setFocus isn't the last focus target, even when the call mounts its tree", () => {
        // Judged before the call: here the call itself appends the tree, as an observer could.
        const { holder } = build();
        const view = SGNodeFactory.createNode("Group");
        const kbd = SGNodeFactory.createNode("Group");
        view.appendChildToParent(kbd);
        const setNodeFocus = kbd.setNodeFocus.bind(kbd);
        kbd.setNodeFocus = (focusOn) => {
            const result = setNodeFocus(focusOn);
            holder.appendChildToParent(view);
            return result;
        };
        const before = sgRoot.lastFocusTarget;
        const interpreter = new core.Interpreter();
        interpreter.call(kbd.getMethod("setfocus"), [core.BrsBoolean.True], kbd.m, interpreter.location);
        expect(sgRoot.lastFocusTarget).toBe(before);
    });

    test("an overlay that focuses its button before it is appended returns the focus on close", () => {
        // A scene-appended overlay dialog: it focuses its own button while still detached, the opener
        // records the deepest focused node, the overlay is appended and focused, and closing it removes
        // it and focuses the recorded node again. A re-layout after the removal focuses the detached
        // button again, which must not take the focus back.
        const { scene, holder, leaf } = build();
        const dialog = SGNodeFactory.createNode("Group");
        const row = SGNodeFactory.createNode("Group");
        const button = SGNodeFactory.createNode("Group");
        dialog.setValue("focusable", core.BrsBoolean.True, false);
        dialog.appendChildToParent(row);
        row.appendChildToParent(button);
        button.setNodeFocus(true);
        expect(sgRoot.focused).toBe(leaf);

        scene.appendChildToParent(dialog);
        dialog.setNodeFocus(true);
        button.setNodeFocus(true);
        expect(sgRoot.focused).toBe(button);
        expect(scene.getValue("focusedChild")).toBe(dialog);

        scene.removeChildByReference(dialog);
        expect(sgRoot.focused).toBeUndefined();
        leaf.setNodeFocus(true);
        button.setNodeFocus(true);
        expect(sgRoot.focused).toBe(leaf);
        expect(scene.getValue("focusedChild")).toBe(holder);
        expect(holder.getValue("focusedChild")).toBe(leaf);
    });

    /** A view whose list focused itself in init(), mounted the way a router library does it. */
    function mountDetachedFocus() {
        const scene = newScene();
        const outlet = SGNodeFactory.createNode("Group");
        scene.appendChildToParent(outlet);
        const view = SGNodeFactory.createNode("Group");
        const list = SGNodeFactory.createNode("Group");
        view.appendChildToParent(list);
        list.setNodeFocus(true); // a component's init() focusing itself before it is appended
        outlet.appendChildToParent(view);
        outlet.removeChildByReference(view); // reparent(outlet): remove, then append again
        outlet.appendChildToParent(view);
        return { outlet, view, list };
    }
});
