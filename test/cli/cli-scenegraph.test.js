const path = require("path");
const { exec, brsCliPath } = require("./cli-test-utils");

// SceneGraph-specific CLI runtime behavior: node fields/aliases, observers, focus, Task threads,
// and layout/measurement. Each test spawns its own isolated `node brs.cli.js` child process and
// shares no in-process state, so they run concurrently (capped by `maxConcurrency` in
// vitest.config.mts). See cli.test.js for non-SceneGraph CLI behavior, cli-bpk.test.js for `.bpk`
// packaging/encryption, and cli-ecp.test.js for the ECP endpoints.
//
// Give each test app `splash_min_time=0` in its manifest: without it, the app starts after 1.6 s. End its main
// loop once the result is in, as a waiting app keeps a core busy.
describe.concurrent("cli scenegraph", () => {
    it("SceneGraph App Test", async () => {
        let command = ["node", brsCliPath, "-r scenegraph", "source/Poster.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "Main -----------------------------------------------",
            "MAIN: poster node type:roSGNode",
            "MAIN: poster node subtype:Poster",
            "MAIN: poster node width: 0",
            "MAIN: poster node height: 0",
            "Main -----------------------------------------------",
            "INIT: BaseWidget",
            "EVENT: BaseWidget onUriChange in",
            "EVENT: =====",
            "EVENT:  3",
            "INIT: http://www.example.com/image.jpg",
            "INIT:  100",
            "INIT:  200",
            "INIT: http://www.example.com/base.jpg",
            "INIT: <Component: roAssociativeArray> =",
            "{",
            "    global: <Component: roSGNode:Node>",
            '    something: "in"',
            "    top: <Component: roSGNode:NormalWidget>",
            "}",
            "Change field test start",
            "add:0:0",
            "insert:0:0",
            "remove:1:1",
            "insert:0:0",
            "set:1:1",
            "remove:0:0",
            "remove:0:0",
            "add:0:0",
            "add:1:1",
            "add:2:2",
            "add:3:3",
            "remove:1:3",
            "remove:0:0",
            "add:0:0",
            "add:1:1",
            "add:2:2",
            "set:0:0",
            "set:1:1",
            "set:2:2",
            "Change field test complete",
            "MAIN:  200 100",
            "EVENT: BaseWidget onNormalStringFieldChange     <Component: roAssociativeArray> =",
            "{",
            "    global: <Component: roSGNode:Node>",
            "    node: <Component: roSGNode:Node>",
            '    something: "in"',
            "    top: <Component: roSGNode:NormalWidget>",
            "}",
            "EVENT: Hello World!",
            "EVENT: BaseWidget onUriChange in",
            "EVENT: =====",
            "EVENT:  3",
            "Main -----------------------------------------------",
            "MAIN: poster as child audioGuideText:fake text",
            "MAIN: poster as child uri:/fake/uri",
            "MAIN: poster as child loadWidth: 10.4",
            "------ Finished 'Poster.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("SceneGraph Node Alias Test", async () => {
        let command = ["node", brsCliPath, "-r multi-alias-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Testing Multi-Field Alias ===",
            "Initial state:",
            "label1.text =",
            "label2.text =",
            "label3.text =",
            "",
            "After setting syncedValue to 'Hello, World!':",
            "label1.text = Hello, World!",
            "label2.text = Hello, World!",
            "label3.text = Hello, World!",
            "",
            "After updating label2 to 'Updated Value':",
            "scene.syncedValue = Updated Value",
            "label1.text = Updated Value",
            "label2.text = Updated Value",
            "label3.text = Updated Value",
            "",
            "=== Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("applies an interface field's default value through its alias targets", async () => {
        // Regression: addFields applied a field's XML default only on the non-alias branch, so an
        // aliased field with a default (e.g. `height` value="42" aliased to a child's height) never
        // wrote the default. The aliased child then read 0 — and a background Poster sized this way
        // would fall back to its bitmap's native size instead of the intended height.
        let command = ["node", brsCliPath, "-r alias-default-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Testing Aliased Field Default ===",
            "scene.boxHeight = 42",
            "box1.height = 42",
            "box2.height = 42",
            "scene.boxWidth = 100",
            "box1.width = 100",
            "scene.trailing = present",
            "=== Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("findNode resolves ids breadth-first (shallow sibling wins over a child component's internals)", async () => {
        // Regression: findNodeById was depth-first, so it descended into an earlier sibling's
        // subtree — including a custom component's INTERNAL children — and returned a deep node
        // whose id shadowed a shallower sibling's (different case). Per Roku's ifSGNodeDict spec
        // the search is breadth-first: all nodes at one depth are tested before any deeper node.
        let command = ["node", brsCliPath, "-r find-node-bfs-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Testing findNode Breadth-First Order ===",
            "host findNode result = RowList:Label",
            "deep findNode result = innerLabel",
            "=== Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Resolves aliases and findNode to the scope's own node before another component's internals", async () => {
        // Device-confirmed (test/simulator/probes/alias-component-scope-probe): a same-id node inside a
        // sibling component's XML children never shadows the scope's own node, at any depth, but an id
        // that exists only inside those internals is still found.
        let command = ["node", brsCliPath, "-r alias-component-scope-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout, stderr } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stderr).toEqual("");
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "PROBE|issue.aliasField|5",
            "PROBE|issue.findChild|Child#child:maxHeight=42",
            "PROBE|issue.findOther|Child#other:maxHeight=10",
            "PROBE|issue.findInnerOnly|Label#innerOnly:text=inner",
            "PROBE|issue.other.findChild|Poster#child",
            "PROBE|issue.other.getChild0|Poster#child",
            "PROBE|issue.other.childCount|2",
            "PROBE|deeper.aliasField|5",
            "PROBE|deeper.findChild|Child#child:maxHeight=42",
            "PROBE|deeper.real|Child#child:maxHeight=42",
            "PROBE|internalOnly.aliasField|inner",
            "PROBE|internalOnly.findInnerOnly|Label#innerOnly:text=inner",
            "PROBE|internalOnly.findChild|Poster#child",
            "PROBE|parentChildren.aliasField|outer",
            "PROBE|parentChildren.findOuterLbl|Label#outerLbl:text=outer",
            "PROBE|parentChildren.wrapChildCount|3",
            "PROBE|dynamic.findChild|Poster#child",
            "PROBE|dynamic.findInnerOnly|Label#innerOnly:text=inner",
            "PROBE|dynamic.findAppendedLbl|Label#appendedLbl:text=",
            "PROBE|clone.childCount|2",
            "PROBE|clone.findChild|Child#child:maxHeight=5",
            "PROBE|clone.findInnerOnly|Label#innerOnly:text=inner",
            "PROBE|done",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Keeps a component usable when interface field aliases have unresolvable targets", async () => {
        // Regression: a failed alias target (missing node or missing field) used to abort addFields,
        // dropping every <interface> field declared after it. A device only warns: the remaining
        // alias targets still bind and the trailing fields are still added.
        let command = ["node", brsCliPath, "-r bad-alias-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout, stderr } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Testing Failed Alias Targets ===",
            "scene.trailing = present",
            "label1.text = bound",
            "label2.text = synced",
            "label3.text = synced",
            "hasField allBad = false",
            "=== Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
        // The device-style warnings are still written for each unresolvable target.
        expect(stderr).toContain("-- Interface field alias failed: No node named ghost");
        expect(stderr).toContain('-- Interface field alias failed: Node "label1" has no field named "nosuchfield"');
    }, 30000);

    test("ZoomRowList creates a rowDecorationComponentName instance per row and feeds its fields", async () => {
        // Roku docs (ZoomRowList.rowDecorationComponentName): one instance per visible row, sized to the
        // row width and the ZoomRowItem height, its declared fields set in the documented order.
        let command = ["node", brsCliPath, "-r zoomrowlist-decoration-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== ZoomRowList Row Decoration ===",
            "decoration Row 0: width= 1200 height= 260 focused= 0 counter=1 of 3",
            "decoration Row 1: width= 1200 height= 200 focused= 0 counter=1 of 3",
            "=== Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("SceneGraph Observers Test", async () => {
        let command = ["node", brsCliPath, "-r observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Testing Multi-Field Alias with Observers ===",
            "",
            "Setting scene.syncedValue to 'First Value'",
            "Label1 changed to: First Value",
            "Label2 changed to: First Value",
            "",
            "Setting label1.text to 'Second Value'",
            "Label1 changed to: Second Value",
            "Label2 changed to: Second Value",
            "",
            "=== Observer Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("ContentNode Recursion Repro Test", async () => {
        let command = ["node", brsCliPath, "-r contentnode-recursion-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== ContentNode Recursion Repro ===",
            "Observer registrations: 1200",
            "Triggering ContentNode title update",
            "Callbacks fired: 1200",
            "=== ContentNode Recursion Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("ContentNode ParentField Recursion Repro Test", async () => {
        let command = ["node", brsCliPath, "-r contentnode-parentfield-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== ContentNode ParentField Repro ===",
            "Trigger 1: listActive = true",
            "  Active: 1 ContentNotify: 1",
            "Trigger 2: listActive = false",
            "  Active: 3 ContentNotify: 2",
            "Trigger 3: listActive = true",
            "  Active: 6 ContentNotify: 3",
            "=== ContentNode ParentField Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Shared ContentNode Recursion Repro Test", async () => {
        let command = ["node", brsCliPath, "-r sharedcontent-recursion-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // One ContentNode shared by many fields must fan out to every observer exactly once
        // without overflowing the stack via nested parentField propagation (JellyRock #904).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Shared ContentNode Recursion Repro ===",
            "Shared content fields: 1500",
            "Triggering shared ContentNode update",
            "Callbacks fired: 1500",
            "=== Shared ContentNode Recursion Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Button Label Observer Order Test", async () => {
        let command = ["node", brsCliPath, "-r button-label-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A field observed inside one cascade must be able to notify more than once
        // (clear pass + fill pass); if the second notification is dropped the button's
        // inner Label is left blank.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Button Label Repro ===",
            "label.text = Save",
            "=== Button Label Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Binds an observer callback's parameters the way a device does", async () => {
        let command = ["node", brsCliPath, "-r observer-signature-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-measured on Roku OS 15.2 (see out/observer-signature-probe): an observer registered
        // by name gets the event ONLY when it declares exactly one parameter whose type accepts an
        // object; otherwise it is called with no arguments (every parameter taking its default),
        // which requires that no parameter is required; otherwise it is not called at all. No
        // coercion, and no partial binding. The `stringDefault`/`timerFire` rows are the shape that
        // regressed: binding the event to a `as string` parameter made a later `state = "stop"`
        // raise a Type Mismatch that cannot happen on a device.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Observer Signature Test ===",
            "noargs: no parameters",
            "untyped: p1=roSGNodeEvent",
            "object: p1=roSGNodeEvent field=trigger",
            "objectDefault: p1=roSGNodeEvent",
            "stringRequired: not called",
            "stringDefault: p1=String value=update isStop=false",
            "integerDefault: p1=Integer value=42",
            "twoParamsFirstRequired: not called",
            "twoParamsAllDefaulted: p1=String value=update p2=Invalid",
            "objectThenStringDefault: not called",
            "timerFire: p1=String value=update isStop=false",
            "=== Observer Signature Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Runs a list's focus observers inline, even inside another observer", async () => {
        let command = ["node", brsCliPath, "-r deferred-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // onSelected focuses two lists and moves their focus with jumpToItem BEFORE it assigns
        // dayList.content. Device output (Roku Express 4K+, OS 16.0), matched line for line: each
        // list's itemFocused observer runs inline, inside onSelected, while dayList.content is still
        // invalid. Per list: the focus gain (0), the new content's pending reset to item 0 published
        // before the jump (0), then the jump (3 / 5). See test/simulator/probes/list-focus-dispatch-probe.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Deferred Observer Repro ===",
            "onSelected",
            "onDateFocused index= 0 dayList content invalid",
            "onDateFocused index= 0 dayList content invalid",
            "onDateFocused index= 3 dayList content invalid",
            "onDateFocused index= 0 dayList content invalid",
            "onDateFocused index= 0 dayList content invalid",
            "onDateFocused index= 5 dayList content invalid",
            "Setting dayList content",
            "onSelected done",
            "=== Deferred Observer Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Suspends a Scene under an roScreen and keeps a closed one stopped under a new roSGScreen", async () => {
        let command = ["node", brsCliPath, "-r closed-screen-render-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "timer ticking before roScreen",
            "scene suspended under roScreen: true",
            "closed events:  1",
            "second screen runs through an older port: true",
            "closed scene stays stopped: true",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Ends the app when its last screen closes", async () => {
        let command = ["node", brsCliPath, "-r closed-last-screen-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "close returns",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Fires itemFocused only when a list gains focus, not on content population while unfocused", async () => {
        let command = ["node", brsCliPath, "-r list-initial-focus-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The list is assigned an EMPTY content node, then that same node is populated afterwards
        // (as a content-loading Task does) - all while the list is NOT in the focus chain. Verified
        // on a real Roku: itemFocused only changes when focus moves onto an item, so populating an
        // unfocused list fires no observer and the field stays at its -1 "never focused" sentinel.
        // Only when the list is given focus does the first item gain focus and itemFocused fire
        // (index 0). This guards against re-emitting itemFocused on unfocused content load, which
        // makes list-driven side effects (e.g. a focused-item preview) trigger prematurely.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== List Initial Focus Repro ===",
            "itemFocused before populate = -1",
            "itemFocused after populate (unfocused) = -1",
            "focusing the list",
            "onItemFocused index =  0",
            "=== List Initial Focus Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Defers a focusedChild notification raised during init() so a later-registered observer fires", async () => {
        let command = ["node", brsCliPath, "-r init-focus-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // init() sets focus FIRST, then registers the focusedChild observers AFTER, in the same init.
        // Verified on a real Roku: focus notifications from setFocus() in init() dispatch from the
        // message loop after init returns, so the later-registered observers still fire (once each).
        // Before the fix the simulator dispatched focusedChild synchronously during setFocus() -
        // when no observer existed yet - so the notification was lost. The fix defers the init-time
        // focus notification and delivers it from the message loop after init: the observers
        // therefore fire AFTER "init done".
        //
        // Double-fire guard: onSceneFocus re-focuses `outer` inside its handler, which rewrites
        // `outer.focusedChild` inline. `outer` is still queued for delivery, so without the
        // consume-on-dispatch fix its observer would fire twice. onOuterFocus must appear once.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Init Focus Observer Repro ===",
            "before setFocus",
            "init done",
            "onSceneFocus fired",
            "onOuterFocus fired",
            "=== Init Focus Observer Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("AnimatedImage replays construction-time state transitions once init() unwinds, matching device timing", async () => {
        let command = ["node", brsCliPath, "-r animatedimage-init-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // uri/control are XML attributes, applied during child construction (before init() runs).
        // This engine's load is fully synchronous, so without AnimatedImage.setState's
        // construction-time replay, "init"/"first"/"decode" would all fire (and finish) before
        // init() calls observeField, and the observer would never see them at all. Device-confirmed
        // (real Roku console, same app shape): the async load lets observeField register before any
        // transition happens, so all three fire, in order, from the message loop after init returns.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== AnimatedImage Init Observer Repro ===",
            "init done",
            "state changed: 'init'",
            "state changed: 'first'",
            "state changed: 'decode'",
            "=== AnimatedImage Init Observer Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Poster replays a construction-time loadStatus transition once init() unwinds, matching device timing", async () => {
        let command = ["node", brsCliPath, "-r poster-init-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Same construction-vs-init() timing gap as AnimatedImage (see the test above), applied to
        // Poster.loadStatus: uri is an XML attribute, applied during child construction before
        // init() runs. Without Poster.setLoadStatus's construction-time replay, "ready" would fire
        // (and finish) before init() calls observeField, and the observer would never see it.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Poster Init Observer Repro ===",
            "init done",
            "loadStatus changed: 'ready'",
            "=== Poster Init Observer Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Drains construction-time state/loadStatus replays on a Task thread too, matching device behavior", async () => {
        let command = ["node", brsCliPath, "-r task-media-node-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-confirmed (test/simulator/probes/task-media-node-probe): a rendering node
        // (Poster/AnimatedImage) declared as an XML attribute on a child of a Task-created custom
        // component loads and notifies normally on a real device, observed from that child's own
        // init(). Regression for Field.deliverPendingConstructionCallbacks() only draining on the
        // render thread (src/extensions/scenegraph/index.ts's tick()) -- before the fix, both
        // nodes stayed stuck at their first transition and neither observer ever fired.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Task Media Node Observer Repro ===",
            "poster loadStatus:ready",
            "poster observed:true",
            "anim state:decode",
            "anim observedCount:3",
            "=== Task Media Node Observer Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("A reentrant observer that rewrites its own alwaysNotify field does not loop", async () => {
        let command = ["node", brsCliPath, "-r observer-loop-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // aliasField is alwaysNotify with an onChange (onAlias) that writes the same field back to
        // itself. A direct BrightScript assignment dispatches synchronously even inside another
        // observer (only engine-initiated emissions defer), so onAlias runs nested inside
        // onSelected and the per-field notifying guard suppresses the re-entrant self-write.
        // onAlias must fire exactly once.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Observer Loop Repro ===",
            "onSelected",
            "onAlias count= 1",
            "onSelected done",
            "=== Observer Loop Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Two cross-aliased alwaysNotify fields whose observers write each other do not loop", async () => {
        let command = ["node", brsCliPath, "-r cross-alias-loop-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // fieldF.onChange writes fieldG and fieldG.onChange writes fieldF (both alwaysNotify),
        // reassigned from inside an observer. Direct BrightScript assignments dispatch
        // synchronously/nested even when reentrant (only engine-initiated emissions defer), so the
        // per-field notifying guards (F held while G runs) terminate the cascade in one round.
        // Each observer fires exactly once (the manual field-alias ping-pong flood).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Cross Alias Loop Repro ===",
            "onStart",
            "onF count= 1",
            "onG count= 1",
            "onStart done",
            "=== Cross Alias Loop Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Dispatches a direct field assignment's observer synchronously inside another observer", async () => {
        let command = ["node", brsCliPath, "-r observer-readback-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A panel-creation observer builds a menu by assigning a detached item component's
        // itemContent and immediately reading back the calculatedWidth its observer computes
        // (the fit-to-content list-sizing pattern). The assignment is direct BrightScript, so
        // its observer must run synchronously even one observer level deep — deferring it makes
        // the read-back see 0 and the menu collapses to zero width.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Observer Readback Repro ===",
            "onBuild",
            "widest > 0: true",
            "onBuild done",
            "=== Observer Readback Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Poster preload-and-swap: the loadStatus observer's uri clear is not clobbered", async () => {
        let command = ["node", brsCliPath, "-r poster-preload-swap-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The preloader's loadStatus="ready" observer copies its uri onto the visible poster and then
        // clears its own uri (""). The Poster must commit the uri field BEFORE the synchronous load +
        // loadStatus notification so that clear sticks; otherwise a trailing re-commit reverts the
        // preloader's uri to the loaded image.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Poster Preload Swap Repro ===",
            "visiblePoster.uri = common:/images/icon_options.png",
            "preloadPoster.uri =",
            "=== Poster Preload Swap Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Ignores a redeclared inherited system field but still blocks XML duplicate fields", async () => {
        let command = ["node", brsCliPath, "-r duplicate-system-field-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout, stderr } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A device ignores a <field> that redeclares a field inherited from a built-in base type: its
        // value (opacity stays 1) and its onChange (never runs). A field declared after it is still added.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Duplicate System Field Repro ===",
            "opacity =  1",
            "rotationCalls =  0",
            "customField = hello",
            "sharedField = base",
            "afterField type = Invalid",
            "types = string string",
            "title = base, length = long",
            "changedBy = written",
            "derived title = base",
            "aliasTitle = []",
            "=== Duplicate System Field Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
        // Redeclaring the inherited system field must NOT warn...
        expect(stderr).not.toContain('duplicate field "opacity"');
        // ...but redeclaring a field defined in an ancestor XML component still must.
        expect(stderr).toContain('Attempt to add duplicate field "sharedField" to RokuML component "XmlChildComp"');
        // The same goes for a ContentNode's metadata an ancestor redeclared.
        expect(stderr).toContain('Attempt to add duplicate field "title" to RokuML component "ContentDerived"');
        expect(stderr).not.toContain('to RokuML component "ContentBase"');
    }, 30000);

    it("Normalizes Poster loadDisplayMode on alias, XML and redeclared paths like a device", async () => {
        let command = ["node", brsCliPath, "-r poster-display-mode-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // DEVICE-MEASURED: the same app printed these lines on a Roku (OS 16.1).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Poster Display Mode ===",
            "modeFit = scaletofit thumbFit = scaletofit",
            "modeBogus = [] thumbBogus = []",
            "xmlFill = scaletofill",
            "redeclared = noscale",
            "ScaleToFit -> mode=[scaletofit] loadDisplayMode=[scaletofit]",
            "SCALETOFIT ->",
            "scale to fit ->",
            "Bogus -> mode=[] loadDisplayMode=[]",
            "Other ->",
            "noScale -> mode=[noscale] loadDisplayMode=[noscale]",
            "=== Poster Display Mode Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Restores the m context on a rebuilt custom component so callFunc sees m.top/m.global", async () => {
        let command = ["node", brsCliPath, "-r clone-callfunc-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A custom component subclassing a data node is rebuilt through createFlatNode (the same
        // path a cross-thread Task copy takes; clone() exercises it single-threaded). Before the fix
        // the rebuilt node had an empty `m`, so invoking a public function via callFunc ran with an
        // invalid `m.top` and crashed. Both fields must now resolve.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Clone CallFunc Repro ===",
            "clone subtype = MyData",
            "readTop = MyData",
            "readGlobal = VALID_GLOBAL",
            "=== Clone CallFunc Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Keeps a component's script scope intact when it is read back out of an assocarray/array field or roUtils.DeepCopy", async () => {
        let command = ["node", brsCliPath, "-r aa-field-node-ref-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Copying a container must never clone a SceneGraph node inside it: a clone comes from
        // createFlatNode, which never runs init(), so the component's cached `m` is lost and every
        // value it had cached reads back invalid. All values here are device-confirmed
        // (test/simulator/probes/node-container-copy-probe).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== AA Field Node Ref ===",
            "direct = cached-token",
            "aaField = cached-token",
            "arrayField = cached-token",
            "deepCopy = cached-token",
            "container copied on read = true",
            "container copied on set = true",
            "write reached original = written-through",
            "=== AA Field Node Ref Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Clones own their field storage but SHARE node-valued fields, and moveIntoField carries a node through", async () => {
        let command = ["node", brsCliPath, "-r clone-field-copy-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // `clone` builds its own `Field` per key (via `Field.copyWith`), so a write through the clone
        // cannot reach the original -- but a node-valued field points at the SAME node, and
        // `moveIntoField` likewise carries a node over rather than duplicating it. Both
        // device-confirmed (probe S9/S10); only CHILDREN are duplicated by clone.
        //
        // The `bare clone` lines pin a measured device quirk (probe clone-basetype-probe, D0 vs D1-D4):
        // a custom component whose built-in base is exactly `Node` clones to a BARE `Node` -- subtype,
        // declared/added fields, functions and script scope all dropped. Over any OTHER base
        // (Group/Label/ContentNode/custom) the clone keeps everything, which D1-D4 confirm.
        //
        // The two `canGetRef` lines guard that `Field.copyWith` carries the by-ref flag (a
        // hand-rolled 7-positional-argument `new Field(...)` silently dropped it). They are
        // ENGINE-INTERNAL, not device fidelity: a device answers `false` for the *original* too, so
        // our `setRef`/`canGetRef` diverges upstream of the clone -- see probe S10.6/S10.7.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Clone Field Copy ===",
            "clone plain = orig-plain",
            "orig plain after clone write = orig-plain",
            "orig canGetRef = true",
            "clone canGetRef = true",
            "clone getRef type = roAssociativeArray",
            "clone.kid isSameNode = true",
            "orig kid token after clone write = written-via-clone",
            "moveIntoField readToken = written-via-clone",
            "moveIntoField isSameNode = true",
            "bare clone subtype = Node",
            "bare clone isSubtype(Agent) = false",
            "bare clone hasField(extra) = false",
            "bare clone callFunc = invalid",
            "=== Clone Field Copy Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Copies a container into/out of a field without dropping uncopyable members or looping on cycles", async () => {
        let command = ["node", brsCliPath, "-r field-container-copy-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // All device-confirmed (probe S11/S12 in test/simulator/probes/node-container-copy-probe):
        //  - a member the copy cannot handle (function reference, roDateTime, roByteArray, ...) has its
        //    KEY DROPPED from an assocarray, so `keys` shrinks;
        //  - an ARRAY keeps the slot and stores invalid instead, so Count() is unchanged;
        //  - a nested node is the one non-copyable that is carried, on every path;
        //  - `roUtils.DeepCopy` applies the identical policy -- there is no second behaviour;
        //  - a cycle (`parent.child.parent`) is copied WITH the cycle intact, not flattened and not
        //    stack-overflowing (which it did before `deepCopy` got a `visited` guard).
        // These assert invalid-NESS rather than `type()`, because the probe's helper compared against
        // `invalid`, so the device evidence does not distinguish `invalid` from a boxed `roInvalid`.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Field Container Copy ===",
            "keys = nested,url",
            "onDone invalid = true",
            "when invalid = true",
            "ba invalid = true",
            "nested.k = v",
            "cycle name = p",
            "cycle child.name = c",
            "cycle child.parent.name = p",
            "cycle closed = true",
            "array count =  3",
            "array[0] invalid = true",
            "array[1] invalid = true",
            "array[2] = plain",
            "deepCopy s = keep",
            "deepCopy node = roSGNode",
            "deepCopy when invalid = true",
            "deepCopy onDone invalid = true",
            "=== Field Container Copy Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Boxes a computed string argument crossing callFunc the same way a node field get/set already does", async () => {
        let command = ["node", brsCliPath, "-r callfunc-string-boxing-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A computed string pushed into an array reports type() as "String" until it crosses a node
        // boundary. Node.get()/Field.convertValue already box field reads/writes this way, but
        // callFunc passed its arguments through untouched - device-verified divergence (a real Roku
        // always boxes callFunc arguments, same-thread included).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== CallFunc String Boxing Repro ===",
            "callfunc-plain = roString|roString",
            "tr-hit-callfunc = roString|roString",
            "tr-miss-callfunc = roString|roString",
            "tr-miss-raw = String|String",
            "=== CallFunc String Boxing Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Reparents a node when it is attached to a different parent", async () => {
        let command = ["node", brsCliPath, "-r reparent-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // On Roku a node has exactly one parent: appendChild/insertChild/replaceChild detach the
        // node from its previous parent. Before the fix the old parent kept the node in its
        // children array, so the render traversal drew the subtree twice — once inside the new
        // (translated) container and once at the node's raw position under the old parent.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Reparent Repro ===",
            "root child count =  1",
            "inner child count =  1",
            "moved parent is inner = true",
            "a child count =  0",
            "b child count =  1",
            "c parent is b = true",
            "b child count after insert =  0",
            "c parent is d = true",
            "d child count after replace =  0",
            "c parent is e = true",
            "=== Reparent Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Loads Library statements declared in component scripts into the component scope", async () => {
        let command = ["node", brsCliPath, "-r component-library-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A `Library` statement in a component <script> must load the library's functions
        // into that component's scope (Roku_Ads is required by the manifest), while the
        // manifest gate still keeps out declared-but-not-required libraries (IMA3).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Component Library Repro ===",
            "rafType = roAssociativeArray",
            "adUrl = http://ads.example.com/preroll",
            "podCount =  1",
            "libVersion = 3.5",
            "imaLoaded = not loaded",
            "=== Component Library Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Guards bounding-rect refresh renders against re-entrant measurement", async () => {
        let command = ["node", brsCliPath, "-r grid-measure-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // A bounding-rect query outside a frame render refreshes layout by rendering the whole
        // tree, lazily creating grid item components. An item's field observer calling
        // boundingRect() inside that refresh must reuse the active pass (sgRoot.rendering guard)
        // instead of starting another refresh — item creation would re-enter itself and overflow
        // the JS call stack ('roSGNode.Set: Maximum call stack size exceeded').
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Grid Measure Repro ===",
            "onHeightChange measured height =  72",
            "onHeightChange measured height =  72",
            "onHeightChange measured height =  72",
            "grid rect height =  332",
            "=== Grid Measure Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Applies a Group's scale and rotation pivot to its descendants", async () => {
        let command = ["node", brsCliPath, "-r group-scale-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // A Group's scale and rotation apply to its whole subtree about its scaleRotateCenter: a 64x64
        // child of a [0.5, 0.5] Group covers 32x32 (16x16 under a nested 0.5 Group), and a child of a
        // Group rotated 180 degrees about [32, 32] lands on the far side of the pivot, not of [0, 0]; a
        // node rotated about its own center inside a rotated Group turns its children about it too.
        // A LayoutGroup under a scaled Group spaces its items in unscaled units (device: [0, 120]), and
        // a grid item's subBoundingRect stays in unscaled units (device: 100x100, scene 50x50).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Group Scale Repro ===",
            "scaled child =  416, 316  32x 32",
            "scaled group =  416, 316  32x 32",
            "nested child =  416, 316  16x 16",
            "rotated child =  132, 132  32x 32",
            "turned tile =  1379,-21  141x 141",
            "turned tile child =  1436, 92  28x 28",
            "layout item =  400, 160  25x 25",
            "layout item translation =  0, 120",
            "grid item =  0, 0  100x 100",
            "grid item scene =  100, 420  50x 50",
            "=== Group Scale Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Sets an attached Panel's height from the PanelSet, firing observers registered in init()", async () => {
        let command = ["node", brsCliPath, "-r panel-height-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // Per the Roku spec, Panel.height defaults to -1 and "will be set by the PanelSet";
        // apps observe their panel's height in init() (before appendChild) to size
        // panel-local UI. The attach-time write must be a notifying setValue, and a later
        // PanelSet height change must propagate to attached panels.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Panel Height Repro ===",
            "init height = -1",
            "detached height = -1",
            "observed height =  1080",
            "attached height =  1080",
            "observed height =  720",
            "resized height =  720",
            "=== Panel Height Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Reports a RowList's newly focused item at the settled focus band, not its pre-scroll position", async () => {
        let command = ["node", brsCliPath, "-r rowlist-subrect-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // A RowList lays out its focused row at the fixed focus band (renderNode sets currRow =
        // focusIndex). After a vertical focus change, an app's rowItemFocused observer measures the
        // newly focused item synchronously via subBoundingRect BEFORE the next frame re-lays-out the
        // grid, so the cached item rect is stale (the item still sits at its previous, pre-scroll
        // stacked position). subBoundingRect must refresh layout when a focus change is pending so it
        // reports the settled band position — matching a real device where the observer fires
        // post-layout. Without the refresh, row 1 reads its stacked y (band + one row height).
        //
        // subBoundingRect is measured from the grid's translation origin (device-measured,
        // subrect-space-probe), so the band is y=0; sceneSubBoundingRect is at the translation, 120.
        // An item sub-rect carries NO outset: not the grid's own reported outset (RowList marginY,
        // applied by ArrayGrid.updateRect and cancelled in ArrayGrid.getSubBoundingRect because rectLocal
        // and rectToScene both carry it), and not the drawn focus 9-patch frame. The printed booleans
        // derive from the fixture's declared translation/rowItemSize, so nothing here can drift.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== RowList SubRect Repro ===",
            "band row0 y =  0",
            "focused row1 y =  0",
            "SAME BAND: true",
            "AT GRID ORIGIN: true",
            "ON POSTER: true",
            "SIZE IS POSTER: true",
            "=== RowList SubRect Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);
    it("Measures a freshly-created grid item's content during the render pass that creates it", async () => {
        let command = ["node", brsCliPath, "-r button-measure-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // Repro of a fit-to-content button's pill background collapsing to a circle. An ArrayGrid
        // lazily creates each item component and assigns its itemContent DURING the grid's render
        // pass. The item's itemContent observer sets its label text and then sizes a background from
        // elementsGroup.boundingRect().width (as EnhancedButton.renderButton does). That measurement
        // runs while sgRoot.rendering is true, on a content subtree the pass has not laid out yet.
        // getBoundingRect must render just that unmeasured subtree (not skip and return a stale 0),
        // so the content width is real and the background is not collapsed. Before the fix every
        // measurement read 0 (in the app: a 9-patch pill drawn at its corner sum — a circle).
        // Each of the two items gets its itemContent once (rowlist-content-rewrite-probe).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Button Measure Repro ===",
            "content measured > 0 = true",
            "background wider than padding = true",
            "content measured > 0 = true",
            "background wider than padding = true",
            "grid rect height =  248",
            "=== Button Measure Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);
    it("Builds the layout-pass performance probe (70 self-measuring components)", async () => {
        let command = ["node", brsCliPath, "-r layout-perf-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // Committed form of the synthetic probe from docs/scenegraph-layout-passes.md: 70 custom
        // components in a LayoutGroup, each measuring itself with boundingRect() from its `value`
        // observer, so every append triggers a full-tree layout refresh. Only correctness is
        // asserted (the layout height proves all 70 tiles laid out and stacked); the per-tile
        // timings it prints are for the human device-shape comparison — flat per-component cost —
        // and would be flaky as assertions. Height: 70 tiles * 60 + 69 gaps * 8 = 4752.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Layout Perf Probe ===");
        expect(lines).toContain("tiles =  70");
        // 70 tiles, each 60 (background) + label rows overflow = stacked LayoutGroup height;
        // proves all 70 laid out. Kept exact so tile-content changes are deliberate.
        expect(lines).toContain("layout height =  16652");
        expect(lines).toContain("=== Layout Perf Probe Complete ===");
        for (const marker of ["q1 tile ms = ", "q2 tile ms = ", "q3 tile ms = ", "q4 tile ms = ", "total ms = "]) {
            expect(lines.some((line) => line.startsWith(marker))).toBe(true);
        }
    }, 60000);
    it("Pruned layout refreshes agree with unpruned refreshes (BRS_PRUNE_DISABLE)", async () => {
        // The pruned refresh (default) and a fully unpruned run must produce identical program
        // output across refresh-heavy workloads: 70 self-measuring components whose observers
        // print measured heights, and re-entrant grid item creation printing measured rects. Any
        // rect a pruned pass got wrong would change these printed values.
        for (const app of ["layout-perf-app", "grid-measure-app"]) {
            let command = ["node", brsCliPath, `-r ${app}`, "source/main.brs", "-c 0"].join(" ");
            const pruned = await exec(command, { cwd: path.join(__dirname, "resources") });
            const unpruned = await exec(command, {
                cwd: path.join(__dirname, "resources"),
                env: { ...process.env, BRS_PRUNE_DISABLE: "1" },
            });
            const strip = (stdout) =>
                stdout
                    .split("\n")
                    .map((line) => line.trimEnd())
                    .filter((line) => !/^(q\d tile|total) ms = /.test(line)); // timings vary
            expect(strip(pruned.stdout)).toEqual(strip(unpruned.stdout));
        }
    }, 120000);
    it("Resolves a component method in call position when an XML field shadows its name", async () => {
        let command = ["node", brsCliPath, "-r method-shadow-field-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });

        // A component may declare an <interface> field named after a built-in method
        // (e.g. isInFocusChain). On Roku the field only shadows the method for reads:
        // call syntax still resolves the interface method, while plain reads and
        // observeField target the XML field (a custom progress-bar component relies on this).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Method Shadow Field Repro ===",
            "init call isInFocusChain() = false",
            "observer fired with true",
            "field read = true",
            "method call = false",
            "=== Method Shadow Field Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Runs a SceneGraph Task on a worker thread with cross-thread rendezvous", async () => {
        let command = ["node", brsCliPath, "-r task-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The Task's functionName runs on a dedicated worker thread: reading `input` and
        // writing `result` both rendezvous with the render thread, and the observer fires
        // back on the render thread. Debug lines from the task machinery may interleave,
        // so assert the key lines instead of the exact output.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Thread Repro ===");
        expect(lines).toContain("TASK RESULT: from-task-thread:ping");
        expect(lines).toContain("=== Task Thread Repro Complete ===");
        expect(lines).toContain("------ Finished 'main.brs' execution [EXIT_USER_NAV] ------");
    }, 30000);

    // Retried and pulled out of the file's concurrent scheduling for the same reason as the
    // Timer-hop test below: this exercises real OS-thread scheduling across 3 Task threads plus
    // the render thread, so it competes for CPU with sibling `node brs.cli.js` child processes
    // when run concurrently. Under a loaded CI runner the chain can occasionally miss its
    // (generous) timing budget even though every hop completed correctly - see the widened
    // budgets in task-pool-app's Main.brs/DispatchTask.xml. A genuine regression in the
    // cross-thread delivery this guards (see the mechanism notes below) fails deterministically,
    // so retrying stays safe.
    it.sequential(
        "Delivers a field set from one Task thread to another Task's thread",
        { retry: 2 },
        async () => {
            let command = ["node", brsCliPath, "-r task-pool-app", "source/main.brs", "-c 0"].join(" ");

            let { stdout } = await exec(command, {
                cwd: path.join(__dirname, "resources"),
            });
            // Worker-pool apps park a long-lived Task on a port and dispatch to it from other Task
            // threads. That write was silently dropped: `Task.setValue` synced through the *target*
            // Task as transport, but a foreign Task node is only a deserialized copy with no thread
            // of its own (`threadId < 0`), so `syncRemoteField` returned early and nothing crossed.
            // The coordinator's notification broke separately: `observeField(field, port)` from a task
            // thread rendezvouses to the render thread, where the port is rebuilt as a fresh empty
            // RoMessagePort, so the render side held a dead observer and the task's real port never
            // fired. `task`-domain fan-out was also skipped wholesale, which is what "WATCHER SAW"
            // guards — a coordinator watching a pool slot it does not own.
            const lines = stdout.split("\n").map((line) => line.trimEnd());
            expect(lines).toContain("=== Task Pool Repro ===");
            expect(lines).toContain("SLOT READY");
            expect(lines).toContain("WATCHER READY");
            expect(lines).toContain("DISPATCH: sent");
            expect(lines).toContain("SLOT RESPONSE: echo:ping");
            expect(lines).toContain("WATCHER SAW: echo:ping");
            // The blocking-request pattern: the caller builds a node, port-observes it while it is
            // still task-owned (so that observeField never rendezvouses), then hands it over. The
            // render thread only learns a port is waiting from the `_observed_` data carried across.
            expect(lines).toContain("DISPATCH GOT: echo:ping");
            expect(lines).toContain("DISPATCHER REPLY: echo:ping");
            // One dispatch must raise exactly one event. The owner answers a rendezvous *read* with an
            // update whose action is `set`, and applying it with notification made reading a field
            // indistinguishable from changing it: the slot's own `req = m.top.request` re-fired its port,
            // and an assocarray field always compares unequal so it never settled. A continuous-server
            // loop then re-ran the same work indefinitely, and a coordinator keying completions off such
            // a port credited responses to the wrong caller.
            expect(lines).toContain("SLOT EVENT #1");
            expect(lines).not.toContain("SLOT EVENT #2");
            expect(lines).not.toContain("WATCHER PHANTOM EVENT");
            expect(lines).toContain("=== Task Pool Repro Complete ===");
            expect(lines).toContain("------ Finished 'main.brs' execution [EXIT_USER_NAV] ------");
        },
        40000
    );

    it("Delivers a field change to a port a Task registered during init()", async () => {
        let command = ["node", brsCliPath, "-r task-globalobserve-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The documented Task pattern (docs/limitations.md): the task registers a port observer in
        // init() — which runs on the render thread, so it never goes through the rendezvous
        // observeField path — and consumes events from its own thread. The only record that the task
        // is waiting is the `hostNode` on the observer callback, so cross-thread fan-out has to
        // attribute observers by it. Picking fan-out targets any other way either misses this task or
        // (if it answers "observed" for every scope) broadcasts each update to all of them.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Global Observe Repro ===");
        expect(lines).toContain("TASK READY");
        expect(lines).toContain("OBSERVER GOT: hello");
        expect(lines).toContain("SCENE SAW: hello");
        expect(lines).not.toContain("OBSERVER: timed out");
        expect(lines).toContain("=== Task Global Observe Repro Complete ===");
    }, 30000);

    it("Keeps the declared type of added fields on both sides of a Task", async () => {
        let command = ["node", brsCliPath, "-r task-added-field-types-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // As on a device (invalid-field-probe). A copy typed after its value would reset the color to 0, lose the
        // uri and the rect2d, and cut 0.5 to 0 in the float that held 3.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        for (const where of ["label", "shared", "own"]) {
            expect(lines).toContain(`${where} after the task: [-1,"pkg:/a.png",3,[],0.5]`);
            expect(lines).toContain(`${where} after render: [-1,"pkg:/a.png",3,[],3]`);
        }
        expect(lines).toContain("=== Complete ===");
    }, 30000);

    it("Keeps the owner's value and type of a field a Task adds again", async () => {
        let command = ["node", brsCliPath, "-r task-added-existing-field-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // As on a device (field-append-probe).
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("same = 5 roInt");
        expect(lines).toContain("other = 5 roInt");
        expect(lines).toContain("fresh = 0 roInt");
        expect(lines).toContain("viaFields = 5 roInt");
        expect(lines).toContain("viaAppend = 5 roInt");
        expect(lines).toContain("written = 7 roInt");
        expect(lines).toContain("=== Complete ===");
    }, 30000);

    it("Rendezvouses a m.global field another task added after this task's own launch (#1219)", async () => {
        let command = ["node", brsCliPath, "-r task-global-late-field-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // TaskB launches first and its own m.global mirror is seeded at that point (`sgRoot.mGlobal`,
        // never a `remoteProxy` before this fix). TaskA launches only after TaskB reports ready, and
        // adds/sets a m.global field TaskB never saw at its own launch. A field an unmirrored task
        // hasn't seen yet must still rendezvous to the owner, matching real Roku, instead of
        // short-circuiting to invalid. See Node.get and .claude/docs/threading-and-rendezvous.md.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Global Late Field Repro ===");
        expect(lines).toContain("TASKB READY");
        expect(lines).toContain("TASKA MARKED");
        expect(lines).toContain("TASKB RESULT: set-by-taska");
        expect(lines).not.toContain("TASKB RESULT: INVALID");
        expect(lines).not.toContain("TASKB RESULT: TIMEOUT");
        expect(lines).toContain("=== Task Global Late Field Repro Complete ===");
    }, 30000);

    it("Delivers a field set between control=run and task launch exactly once", async () => {
        let command = ["node", brsCliPath, "-r task-prelaunch-events-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // `control = "run"` activates the task synchronously (turning render->task fan-out on), but
        // the payload that carries the pre-launch port backlog is only posted on the next
        // processTasks pass. A write landing in between used to be captured by both paths and
        // arrive twice. Both sides of that boundary are asserted here: writes issued *before*
        // control=run must still arrive (they have no other carrier), and writes issued after it
        // must arrive exactly once — including one on m.global, which reaches the task by a
        // different fan-out route than the task node's own fields.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Pre-launch Events Repro ===");
        expect(lines).toContain(
            "TASK SAW: request=before-1,request=before-2,request=after-1,request=after-2,ticket=global-1"
        );
        expect(lines).toContain("SCENE REPORT: 5 events");
        expect(lines).toContain("=== Task Pre-launch Events Repro Complete ===");
    }, 30000);

    it("Terminates the app when a Task thread hits an uncaught error", async () => {
        let command = ["node", brsCliPath, "-r task-crash-app", "source/main.brs", "-c 0"].join(" ");

        // The crash makes the CLI exit non-zero, so the output comes off the rejection.
        let stdout = "";
        let stderr = "";
        try {
            ({ stdout, stderr } = await exec(command, {
                cwd: path.join(__dirname, "resources"),
            }));
        } catch (err) {
            stdout = err.stdout ?? "";
            stderr = err.stderr ?? "";
        }
        // An uncaught error in a Task thread terminates the app on a device (device-verified), which
        // is also what the engine does for the app thread and what the browser API already did for a
        // task worker — a task's `end,` reaches the same handler as the app worker's. The Node host
        // relayed it as plain output instead, so the app carried on running with a dead task thread.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Crash Repro ===");
        expect(lines).toContain("STATE: run");
        expect(lines).toContain("TASK CRASHING");
        expect(lines).not.toContain("TASK NOT REACHED");
        expect(stdout + stderr).toContain("'Dot' Operator attempted with invalid BrightScript Component");
        // The app is gone: its own completion print (after the render thread's wait loop) is never
        // reached, and the run ends on the crash reason rather than a normal exit.
        expect(lines).not.toContain("=== Task Crash Repro Complete ===");
        expect(stdout).toContain("[EXIT_BRIGHTSCRIPT_CRASH]");
    }, 30000);

    it("Rendezvouses a callFunc from the render thread onto a Task's own thread", async () => {
        let command = ["node", brsCliPath, "-r task-render-callfunc-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // `m.harvestEvents` (created in init(), see HarvestTask.xml) must round-trip through a
        // render-initiated callFunc; `m.postInitNode` (created in runTask(), after init() returns)
        // must be invisible to it. A nested m.global read inside the call must not deadlock. See
        // .claude/docs/threading-and-rendezvous.md.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Render CallFunc Repro ===");
        expect(lines).toContain("TASK: tag=v1 duration=42");
        expect(lines).toContain("SCENE: callFunc returned 42");
        expect(lines).toContain("TASK: touchPostInitNode m-has-postInitNode=false");
        expect(lines).toContain("SCENE: touchPostInitNode reports m-has-postInitNode=false");
        expect(lines).toContain("=== Task Render CallFunc Repro Complete ===");
        expect(stdout).not.toContain("Invalid value for left-side of expression");
        expect(stdout).not.toContain("Dropped script-scope reference");
    }, 30000);

    it("Rendezvouses a callFunc from the render thread onto a plain Node owned by a Task thread", async () => {
        let command = ["node", brsCliPath, "-r task-owned-node-callfunc-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // AppTask constructs AgentNode (a plain Node, not a Task) on its own thread and publishes
        // it via m.global, matching the real New Relic SDK shape (NRAgent.xml, a plain Node whose
        // nrSetHarvestTime is callFunc-invoked). See .claude/docs/threading-and-rendezvous.md and
        // test/simulator/probes/node-owned-by-task-callfunc-probe/ for the full investigation.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Owned Node CallFunc Repro ===");
        expect(lines).toContain("AGENT: setHarvestTime duration=42");
        expect(lines).toContain("SCENE: callFunc returned 42");
        expect(lines).toContain("=== Task Owned Node CallFunc Repro Complete ===");
        expect(stdout).not.toContain("Invalid value for left-side of expression");
    }, 30000);

    it("A Task's own field-change observer can callFunc back onto that same task without deadlocking", async () => {
        let command = ["node", brsCliPath, "-r task-selfcall-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // SelfCallTask sets its own field and returns (a one-shot function, no wait() loop); render's
        // observer of that field callFunc()s straight back onto the same task before the task's own
        // field-set rendezvous is ack'd. Matches jellyfin-roku's PostTask/postFinished() shape. See
        // .claude/docs/threading-and-rendezvous.md.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task Selfcall Observer Repro ===");
        expect(lines).toContain("SCENE: onResponseCode 42");
        expect(lines).toContain("TASK: reset called, responseCode was 42");
        expect(lines).toContain("SCENE: reset callFunc returned true");
        expect(lines).toContain("=== Task Selfcall Observer Repro Complete ===");
        expect(stdout).not.toContain("Rendezvous timeout");
    }, 30000);

    it("roDataGramSocket performs real UDP send/receive from inside a Task", async () => {
        let command = ["node", brsCliPath, "-r udp-loopback-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Exercises the full SetAddress/SetBroadcast-adjacent bind, SendStr, NotifyReadable, Wait,
        // roSocketEvent, ReceiveStr loop end-to-end through the real interpreter running inside a Task
        // worker thread — matching how real apps (e.g. Jellyfin's server-discovery Task) use
        // roDataGramSocket. The task never calls Close() on its sockets, so this also proves the
        // DatagramBridge helper process cleanup (stdin-close safety net) survives Task worker
        // termination without hanging the CLI process.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== UDP Loopback Repro ===");
        // `print` inserts a leading space before a numeric value's own text (Roku's `;`-separator
        // semantics), so a bound port reads "port= 12345" and the byte count "sent= 14".
        expect(lines.some((line) => /^TASK: bound=true port= \d+$/.test(line))).toBe(true);
        expect(lines).toContain("TASK: sent= 14");
        expect(lines).toContain("TASK: result=ping from task");
        expect(lines).toContain("CONTENT: ping from task");
        expect(lines).toContain("=== UDP Loopback Repro Complete ===");
    }, 30000);

    it("roStreamSocket performs real TCP send/receive from inside a Task", async () => {
        let command = ["node", brsCliPath, "-r tcp-loopback-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Exercises Listen/Connect/Accept/NotifyReadable/Wait/roSocketEvent/Send/Receive end-to-end
        // through the real interpreter running inside a Task worker thread, including a listener and
        // an accepted connection sharing the same roMessagePort as the client (the scenario that needs
        // RoMessagePort's per-instance callback key, not just the type-name key it used before). The
        // task never calls Close() on its sockets, so this also proves the StreamBridge helper process
        // cleanup (stdin-close safety net) survives Task worker termination without hanging the CLI.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== TCP Loopback Repro ===");
        // `print` inserts a leading space before a numeric value's own text (Roku's `;`-separator
        // semantics), so a bound port reads "port= 12345" and the byte count "sent= 14".
        expect(lines.some((line) => /^TASK: listening=true port= \d+$/.test(line))).toBe(true);
        expect(lines).toContain("TASK: connected=true");
        expect(lines.some((line) => /^TASK: accepted= \d+$/.test(line))).toBe(true);
        expect(lines).toContain("TASK: sent= 14");
        expect(lines).toContain("TASK: server received=ping from task");
        expect(lines).toContain("TASK: result=echo: ping from task");
        expect(lines).toContain("CONTENT: echo: ping from task");
        expect(lines).toContain("=== TCP Loopback Repro Complete ===");
    }, 30000);

    it("Notifies a Task's port when it mutates a ContentNode held by an observed field", async () => {
        let command = ["node", brsCliPath, "-r task-contentcache-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // A ContentNode assigned to a node-typed field notifies that field's observers when its own
        // content changes (`ContentNode.notifyParentFields`) — but that path starts from the field,
        // not from the node holding it, so it skipped the cross-thread fan-out `Node.setValue` does.
        // A task mutating such a ContentNode (a rendezvous call, applied on the render thread) then
        // never heard back about its own change and waited forever.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("=== Task ContentCache Repro ===");
        expect(lines).toContain("TASK SAW CACHE CHANGE 1");
        expect(lines).toContain("TASK SAW CACHE CHANGE 2");
        expect(lines).toContain("TASK SAW CACHE CHANGE 3");
        expect(lines).toContain("SCENE SAW ROWS:  3");
        expect(lines).toContain("=== Task ContentCache Repro Complete ===");
    }, 30000);

    it("Clears a node-valued field set to invalid from a Task thread", async () => {
        let command = ["node", brsCliPath, "-r task-clear-node-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Setting a node-valued field to `invalid` from a task sends an update whose value is null.
        // The render side read `_address_` off it to decide whether to reconcile against the node it
        // already held, which threw and aborted the whole task-update pass — the task's later writes
        // never landed and the app hung waiting for them.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("PAYLOAD: Payload");
        expect(lines).toContain("PAYLOAD: invalid");
        expect(lines).toContain("FINISHED: task completed");
        expect(lines).toContain("=== Task Clear Node Repro Complete ===");
    }, 30000);

    it("Keeps script-scope references to global/top alive across a Task launch", async () => {
        let command = ["node", brsCliPath, "-r task-script-scope-ref-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // `m.global` and `m.top` are serialized before the rest of `m`, so any other entry holding
        // the same nodes (a cache, or a transpiled class instance that stored `GetGlobalAA().global`
        // in a field) crosses as a `_circular_` back-reference. The task-side restore rebuilt `m`'s
        // other entries *first*, so those references had nothing to resolve against: they came back
        // `invalid` and the first dot access on one crashed the task thread.
        const lines = stdout.split("\n").map((line) => line.trimEnd());
        expect(lines).toContain("HELPER GLOBAL TYPE: roSGNode");
        expect(lines).toContain("HELPER TOP TYPE: roSGNode");
        expect(lines).toContain("HELPER GLOBAL VERSION: 10.9.0");
        expect(lines).toContain("HELPER TOP LABEL: grid");
        // The same shape one level deeper — references to nodes *inside* the `m.top` subtree.
        // Both must resolve to the one real node, not to a detached copy.
        expect(lines).toContain("FIELD REF TYPE: roSGNode");
        expect(lines).toContain("FIELD REF TITLE: payload-from-init");
        expect(lines).toContain("FIELD REF SAME: true");
        expect(lines).toContain("CHILD REF TYPE: roSGNode");
        expect(lines).toContain("CHILD REF TITLE: child-from-init");
        expect(lines).toContain("CHILD REF SAME: true");
        expect(lines).toContain("TASK RESULT: ok");
        expect(lines).toContain("RENDER SEES TITLE: changed-in-task");
        expect(lines).toContain("=== Task Script Scope Ref Repro Complete ===");
    }, 30000);

    it("Resolves an anonymous function observer registered by its toStr() name", async () => {
        let command = ["node", brsCliPath, "-r anon-observer-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // rokucommunity/promises (used by Rooibos node tests) registers a callback by identifying an
        // anonymous function via the name reported by toStr(), then passing that name to observeField.
        // brs-engine names anonymous functions "$anon_..." but did not make them resolvable by that
        // name, so observeField silently failed and the Timer's "fire" observer never ran (every
        // @SGNode Rooibos suite hung). The anonymous-callable registry makes the name resolve again.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Anon Observer Repro ===",
            "observe ok=true",
            "OBSERVER FIRED",
            "=== Anon Observer Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Dispatches only the observers registered when the field changed", async () => {
        let command = ["node", brsCliPath, "-r observer-dispatch-mutation-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-confirmed by test/simulator/probes/observer-dispatch-mutation-probe: an observer added
        // during a dispatch waits for the next change, one removed is skipped, and a callback that
        // unobserves and re-observes its own field runs once (c1 printed the guard, 5, when it looped).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "PROBE|c1-scoped-self-reobserve|first-set|calls=1",
            "PROBE|c1-scoped-self-reobserve|second-set|calls=2",
            "PROBE|c2-unscoped-self-reobserve|first-set|calls=1",
            "PROBE|c2-unscoped-self-reobserve|second-set|calls=2",
            "PROBE|c3-scoped-add|first-set|a=1 b=0",
            "PROBE|c3-scoped-add|second-set|a=2 b=1",
            "PROBE|c4-unscoped-add|first-set|a=1 b=0",
            "PROBE|c4-unscoped-add|second-set|a=2 b=1",
            "PROBE|c5-scoped-remove-sibling|first-set|a=1 b=0",
            "PROBE|c5-scoped-remove-sibling|second-set|a=1 b=0",
            "PROBE|c6-unscoped-remove-sibling|first-set|a=1 b=0",
            "PROBE|c6-unscoped-remove-sibling|second-set|a=1 b=0",
            "PROBE|c7-scoped-reobserve-then-write|first-set|calls=1 trace=[1]",
            "PROBE|done",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Runs each observer callback in its own scope, with the component's m", async () => {
        let command = ["node", brsCliPath, "-r native-call-scope-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-confirmed by test/simulator/probes/native-call-scope-probe: `m` is the component's even when an
        // object's method called observeField, a callback's variables don't outlive its run, and the objects
        // they point to aren't released by it.
        const locals = "PROBE|locals|leftover=<uninitialized>|fieldName=<uninitialized>|functionName=<uninitialized>";
        const componentM = "name=component|global=roSGNode|GetGlobalAA=component";
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            `PROBE|m|direct|${componentM}`,
            `PROBE|m|helper|${componentM}`,
            `PROBE|m|scoped|${componentM}`,
            `PROBE|m|nested|${componentM}`,
            `PROBE|m|helper|${componentM}`,
            locals,
            locals,
            locals,
            "PROBE|held|local|intact=true",
            "PROBE|held|helper|intact=true",
            "PROBE|held|root|intact=true",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Keeps what a component's m holds after the call that stored it", async () => {
        let command = ["node", brsCliPath, "-r component-m-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device trace: test/simulator/probes/component-m-probe
        const intact = "base init=true|init=true|in array=true|child=true";
        const queue = "leftover=<uninitialized>|keys=roInteger";
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            `PROBE|bitmap|init|${intact}`,
            `PROBE|bitmap|field change|${intact}`,
            `PROBE|bitmap|after callFunc|${intact}`,
            "PROBE|callFunc|before=first|sibling=second|after=first",
            `PROBE|queue|1|${queue}`,
            `PROBE|queue|2|${queue}`,
            `PROBE|queue|3|${queue}`,
            `PROBE|bitmap|after queue|${intact}`,
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Gives a RowList item its itemContent again only when the content really changed", async () => {
        let command = ["node", brsCliPath, "-r rowlist-content-rewrite-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-confirmed by test/simulator/probes/rowlist-content-rewrite-probe: a write the item's own
        // itemContent observer makes, or one that leaves the value unchanged, doesn't call it again; a new
        // value from outside calls it once. Before, an item that wrote back an unchanged value from its
        // observer was given its content again every frame, rebuilding its children until memory ran out.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "PROBE|call|item=same-update calls=1",
            "PROBE|call|item=same-assign calls=1",
            "PROBE|call|item=new-assign calls=1",
            "PROBE|call|item=external-same calls=1",
            "PROBE|call|item=external-new calls=1",
            "PROBE|step|external writes",
            "PROBE|holder|calls=1",
            "PROBE|call|item=external-new calls=2",
            "PROBE|step|external update same",
            "PROBE|done",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Returns the node when a component init() ends on a return, with or without goto", async () => {
        let command = ["node", brsCliPath, "-r init-return-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-confirmed by test/simulator/probes/return-value-probe.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Init Return Repro ===",
            "plain init: roSGNode",
            "goto init: roSGNode",
            "direct goto return: Float 2",
            "=== Init Return Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Keeps rendering the scene whatever port roSGScreen.SetMessagePort() is given", async () => {
        let command = ["node", brsCliPath, "-r set-port-invalid-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device: test/simulator/probes/set-port-invalid-probe
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "attached timer=advancing",
            "set-invalid port=Invalid",
            "after-invalid timer=advancing",
            "switched-wait-old timer=advancing",
            "switched-wait-new timer=advancing",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Exposes the device child layout of Video.trickPlayBar", async () => {
        let command = ["node", brsCliPath, "-r trickplaybar-children-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // jellyfin-roku indexes into the bar (getChild(8) is the position Label), so the internal
        // child order is observable surface. A device builds 12 children (#1294).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "childCount:  12",
            "child3: Poster",
            "child8: Label 0:00",
            "child8 after: 1:10",
            "child9: Label 0:00",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Delivers a burst of writes to a field a Task port-observes, once each and promptly", async () => {
        let command = ["node", brsCliPath, "-r task-port-burst-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // lvcabral/brs-engine#1263 (rooibos code coverage): render->task fan-out handed over one update
        // per frame, so 20000 writes took minutes and the app's bounded loop gave up before the Task
        // reported (no `received=` line). The 5 pre-launch writes also pin that the launch replay and
        // fan-out don't double-deliver.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Task Port Burst ===",
            "received= 20005",
            "=== Task Port Burst Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 60000);

    it("Runs a Task's XML onChange only on render, and keeps the Task's port out of render's m", async () => {
        let command = ["node", brsCliPath, "-r task-onchange-thread-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device-measured on Roku OS 15.3.4 (task-fanout-batch-probe): a Task node is owned by render,
        // so its XML onChange runs there, with render's clone of `m`, whichever thread wrote the field.
        // The port created in init() goes to the first launched thread only: render's clone and the
        // re-run both read it as Invalid, and the re-run's `m.runs` restarts from render's clone.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Task onChange Thread ===",
            "ONCHANGE fromRender=5 inTask=false port=Invalid",
            "ONCHANGE fromTask=7 inTask=false port=Invalid",
            "TASK SAW: run 1: port=roMessagePort event=roSGNodeEvent",
            "TASK SAW: run 1: port=Invalid",
            "=== Task onChange Thread Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Services SceneGraph timers/rendering through a sleep()+getMessage() poll loop, not just wait()", async () => {
        let command = ["node", brsCliPath, "-r sleep-poll-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Some real-world apps drive their main loop with sleep()+getMessage()/peekMessage() instead
        // of wait(timeout, port). getMessage()/peekMessage() used to call updateMessageQueue() with no
        // Interpreter, so roSGScreen's port callback (which needs the live Interpreter to service
        // timers/animations/tasks/rendering) silently no-opped - the scene never ran and "TIMER FIRED"
        // never printed, even though the app didn't crash.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Sleep Poll Main Loop Repro ===",
            "TIMER FIRED",
            "=== Sleep Poll Main Loop Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    // This asserts a ~20ms wall-clock budget around a 125ms Timer chain, so it is opted out of the
    // suite's concurrency (not measured while sibling CLI child processes run) and retried: under a
    // fully loaded machine, scheduler noise alone can push a healthy run past the bound. Retrying is
    // safe because the regression it guards is systematic - the frame-throttle coupling made *every*
    // run ~160ms+ - so a genuine regression still fails all attempts.
    it.sequential(
        "Resolves a chain of near-zero-duration Timer nodes without frame-period latency per hop",
        { retry: 2 },
        async () => {
            let command = ["node", brsCliPath, "-r timer-hop-app", "source/main.brs", "-c 0"].join(" ");

            let { stdout } = await exec(command, {
                cwd: path.join(__dirname, "resources"),
            });
            // Rooibos-promises resolves promises via a chain of "essentially next tick" SGNode Timers
            // (duration ~0). Timer polling used to be coupled to the screen's frame-rate-limiting busy
            // wait, so each hop in the chain could cost up to a full frame period even though its nominal
            // duration was ~0 - a 125ms Timer plus two such hops measured ~160ms+ instead of ~125ms (this
            // is what made a Rooibos test that passes on a real device fail in brs-desktop/brs-cli). With
            // polling decoupled from the frame throttle, the whole chain resolves within a few ms of the
            // Timer's own duration.
            const match = stdout.match(/total elapsed=\s*(\d+)/);
            expect(match).not.toBeNull();
            const elapsedMs = Number(match[1]);
            expect(elapsedMs).toBeGreaterThanOrEqual(125);
            expect(elapsedMs).toBeLessThan(145);
        },
        30000
    );

    it("List item component can read its parent list during init()", async () => {
        let command = ["node", brsCliPath, "-r list-item-parent-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Repro of the JellyRock JRServer item: a custom list item sizes its focus border from
        // m.top.getParent().itemSize in init(). The item must already be attached to its list when
        // init() runs (as on a real device), so getParent() resolves the list and itemSize is read.
        // Before the fix the parent was attached after init(), so getParent() was invalid and the
        // border stayed 0x0 (rendered tiny in the corner).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== List Item Parent Repro ===",
            "ServerItem init: focusBorder = 1520x 100",
            "=== List Item Parent Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Sets list item indexes before itemContent and creates RowList row title components", async () => {
        let command = ["node", brsCliPath, "-r list-item-index-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // DEVICE-MEASURED (test/simulator/probes/rowlist-internals-probe, markupgrid-item-index-probe): an
        // item's index (and a RowList/ZoomRowList item's rowIndex) is already set when its first itemContent
        // arrives (a ZoomRowList's empty row still counts, zoomrowlist-empty-row-probe), a MarkupGrid's index
        // counts across sections, and a RowList creates one
        // rowTitleComponentName instance per row whose content field holds the row's ContentNode.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== List Item Index Repro ===",
            "title Lrow0",
            "item LR0C0 rowIndex=0 index=0",
            "item LR0C1 rowIndex=0 index=1",
            "item LR0C2 rowIndex=0 index=2",
            "title Lrow1",
            "item LR1C0 rowIndex=1 index=0",
            "item LR1C1 rowIndex=1 index=1",
            "item LR1C2 rowIndex=1 index=2",
            "item ZR0C0 rowIndex=0 index=0",
            "item ZR0C1 rowIndex=0 index=1",
            "item ZR0C2 rowIndex=0 index=2",
            "item ZR2C0 rowIndex=2 index=0",
            "item ZR2C1 rowIndex=2 index=1",
            "item ZR2C2 rowIndex=2 index=2",
            "item G0.0 rowIndex=-1 index=0",
            "item G0.1 rowIndex=-1 index=1",
            "item G1.0 rowIndex=-1 index=2",
            "item G1.1 rowIndex=-1 index=3",
            "item M0 rowIndex=-1 index=0",
            "item M1 rowIndex=-1 index=1",
            "item M2 rowIndex=-1 index=2",
            "=== List Item Index Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("StandardDialog forwards focus to a custom component's nested button group", async () => {
        let command = ["node", brsCliPath, "-r dialog-buttongroup-focus-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Repro of the pplus-proxy ThemeDialog: a custom dialog on the StandardDialog framework whose
        // interactive widget is a plain LayoutGroup-based button group (no StdDlgButtonArea). It drives
        // focus via its own focusedChild observer + hasFocus(), with the dialog focused from inside a
        // field-observer callback. setNodeFocus must make the dialog itself the focused node so that
        // observer fires and forwards focus into the button group (otherwise no button is highlighted),
        // and must re-deliver focus when the dialog is explicitly re-focused after focus moved away.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Dialog ButtonGroup Focus Repro ===",
            "  ExButtons received focus -> highlight first button",
            "after show: isInFocusChain = true",
            "  ExButtons received focus -> highlight first button",
            "after refocus: isInFocusChain = true",
            "=== Dialog ButtonGroup Focus Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Focuses a mounted screen itself when its keyboard took the focus in the screen's init()", async () => {
        let command = ["node", brsCliPath, "-r detached-init-focus-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Roku Express 4K+ (OS 16.1), detached-init-focus-probe S11-S14 and a production app's search
        // screen: a focus requested in the screen's init() only links the detached tree, so the screen's
        // setFocus focuses the screen itself and its observer forwards to the keyboard. A focus requested
        // by the opener after creating the screen draws the screen's setFocus down to the keyboard.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Detached Init Focus Repro ===",
            "-- scenario 1 (keyboard focused in init)",
            "   before push: menu=true keyboard=true",
            "  screen has the focus: background reset, forwarding to the keyboard",
            "   after push: screen=false keyboard=true menu=false chain=/stack/search/page/kbd",
            "-- scenario 2 (keyboard focused by the opener)",
            "   before push: menu=true keyboard=true",
            "   after push: screen=false keyboard=true menu=false chain=/stack/search/page/kbd",
            "=== Detached Init Focus Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Applies a focus request raised from a focus notification the way a device does", async () => {
        let command = ["node", brsCliPath, "-r focus-steal-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Repro of the sgRouter/JellyRock shape. Every focus line matches a Roku Express 4K+ (OS 16.0)
        // run of this app (the OS 15.3 focus-probe captures agree):
        //   1. A focusedChild observer reads the COMMITTED chain - the whole focus transaction lands
        //      before any notification goes out ("outlet lost focus" already sees sceneFC = overhang).
        //   2. A node re-grabbing the focus it is losing writes only its own link: the chain stays with
        //      the node the transaction focused, while the grabber reports hasFocus() (its focusedChild
        //      links to itself). The same holds when the restore comes from a setFocus(false)
        //      notification, which leaves nothing focused. A forward to a sibling takes the focus, and
        //      the node it left keeps its stale links (overhangFC stays menuB after the recover).
        // The Button widths are the engine's (the device's Button is 246 wide focused or not): they
        // guard that staging the chain still runs the subclass setValue overrides, so the focused font
        // is applied.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Focus Steal Repro ===",
            "  outlet lost focus: sceneFC = overhang, overhangFC = menuA",
            "after steal: menuA = true, gridA = true",
            "after steal: sceneFC = overhang, outletFC = invalid, overhangFC = menuA",
            "  outlet lost focus: sceneFC = overhang, overhangFC = menuA",
            "after forward: menuB = true, overhangFC = menuB",
            "after recover: gridB = true, pageFC = gridB, sceneFC = outlet",
            "  outlet lost focus: sceneFC = invalid, overhangFC = menuB",
            "after unfocus restore: gridB = true, sceneFC = invalid",
            "button width before:  173",
            "button width after:  247",
            "=== Focus Steal Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Republishes a grid's focus after in-place content changes and notifies an unfocus from the leaf up", async () => {
        let command = ["node", brsCliPath, "-r inplace-focus-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Both shapes come from JellyRock and match a Roku Express 4K+ (OS 16.0) run of
        // test/simulator/probes/focus-populate-buttons-probe:
        //   1. A focus gain on an empty grid publishes itemFocused -1. Children added to or removed from the
        //      content node publish nothing at the write; once the handler returns, a focused grid publishes
        //      itemFocused again for the item it is on (0 after the first fill, 3 after an append).
        //   2. setFocus(false) notifies the chain from the focused button up, so the outlet's restore of the
        //      row (a nested setFocus) finds the row already notified: it doesn't forward back to the button,
        //      and only one button keeps its border.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== In-place Focus Repro ===",
            "  itemFocused = -1 count =  0",
            "populate returned: itemFocused = -1",
            "  itemFocused =  0 count =  6",
            "populated: itemFocused =  0",
            "  itemFocused =  3 count =  6",
            "append returned: itemFocused =  3",
            "  itemFocused =  3 count =  8",
            "appended: itemFocused =  3",
            "setup: b0=true/true b1=false/invalid b2=false/invalid b3=false/invalid",
            "right: b0=false/false b1=true/true b2=false/invalid b3=false/invalid",
            "right: b0=false/false b1=false/false b2=true/true b3=false/invalid",
            "left: b0=false/false b1=true/true b2=false/false b3=false/invalid",
            "=== In-place Focus Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Classifies a focus request raised from a container's redirect settle", async () => {
        let command = ["node", brsCliPath, "-r container-redirect-focus-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The container-redirect shape from `test/simulator/probes/list-refocus-settle-probe` (R7): a
        // container observes its own focusedChild, redirects focus down to an inner list, and the
        // list's focus-gain settle runs an app observer. What that observer may do is the whole test:
        //   1. re-grabbing focus OUTSIDE the container is a backwards steal and is dropped, so the
        //      list keeps focus (honoring it stranded the app on the node it was leaving).
        //   2. focusing a component that focuses itself from init(), or the scene's dialog, is NOT a
        //      steal - neither is parented inside the container when the request is raised, so a
        //      target-subtree test alone would silently swallow both.
        //   3. a focus-LOSS observer re-asserting the node that is TAKING focus is still dropped, so
        //      the transaction is not re-run and itemFocused fires exactly once (a second fire
        //      re-triggers app side effects like starting preview playback).
        //   4. the settle observers run inline inside the container's focusedChild observer, while the
        //      third list's content is still invalid (device output, OS 16.0, matched line for line).
        // Every line but one matches a Roku Express 4K+ (OS 16.0) run: scenario 1's overlay request,
        // raised before the list's setFocus returned, writes only the overlay's own link (it reports
        // hasFocus() while the list keeps the chain); scenario 3's re-assert of the node taking focus
        // is applied, so itemFocused fires twice. Two lines come from the unmodeled dialog focus layer
        // (#1309): scenario 2's last line (the device keeps a shown dialog out of the scene's chain:
        // listInChain=true overlayFocus=false), and scenario 3's first line, where `dialog = invalid`
        // hands the focus back to the list (on the device the list never lost it).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Container Redirect Focus Repro ===",
            "-- scenario 1",
            "   onItemFocused index= 0 fireCount= 1",
            "   steal: listInChain=true overlayFocus=true",
            "   after setFocus: listInChain=true overlayFocus=true",
            "-- scenario 2",
            "   onItemFocused index= 0 fireCount= 1",
            "   selfFocusingPage hasFocus=true",
            "   dialog inFocusChain=true",
            "   after setFocus: listInChain=false overlayFocus=true",
            "-- scenario 3",
            "   onItemFocused index= 0 fireCount= 1",
            "   onItemFocused index= 0 fireCount= 1",
            "   onItemFocused index= 0 fireCount= 2",
            "-- scenario 4",
            "   loader: start",
            "   loader: observer sees loaderC content invalid",
            "   loader: observer sees loaderC content invalid",
            "   loader: observer sees loaderC content invalid",
            "   loader: observer sees loaderC content invalid",
            "   loader: observer sees loaderC content invalid",
            "   loader: observer sees loaderC content invalid",
            "   loader: done",
            "=== Container Redirect Focus Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("ButtonGroup leaves custom (non-Button) children unmanaged", async () => {
        let command = ["node", brsCliPath, "-r buttongroup-custom-children-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Repro of a keyboard screen whose bottom row is a built-in ButtonGroup used purely as a
        // horizontal layout container for custom Group-based button components, with the screen
        // moving focus between them via setFocus(). The group must not manage such children: it
        // used to capture them into `buttons`, re-stack them vertically at x=0 (drawing the right
        // button over the left), steal focus back to index 0 on every render, and consume OK —
        // firing buttonSelected for the wrong (hidden) button.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== ButtonGroup Custom Children Repro ===",
            "left x =  0",
            "right x =  216",
            "left text = Left",
            "right text = Right",
            "right hasFocus = true",
            "left hasFocus = true",
            "right x after focus =  216",
            "children count =  2",
            "=== ButtonGroup Custom Children Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("LayoutGroup re-lays out a child that grew during a boundingRect() query made mid-paint", async () => {
        let command = ["node", brsCliPath, "-r layoutgroup-reentrant-measure-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Buttons size themselves on their first painted "full", and the group centers itself with
        // boundingRect() from that observer, re-entering its own render: both buttons must be laid
        // out at their grown widths, and the centering query must report the full row.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== LayoutGroup Re-entrant Measure Repro ===",
            "centering width =  590",
            "first x =  0",
            "second x =  320",
            "group x =  665",
            "=== LayoutGroup Re-entrant Measure Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("lays a LayoutGroup out again from a child's translation observer, as the device does", async () => {
        let command = ["node", brsCliPath, "-r layoutgroup-reentry-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device trace: test/simulator/probes/layoutgroup-reentry-probe. The observer runs while the
        // group is placing its children (later siblings still at [0,0]), its boundingRect() lays the group
        // out again, and the interrupted pass then finishes from its own running offset with the live
        // itemSpacings (c9/c10 settle with mixed gaps, as on the device). The device's extra [0,0]
        // observer calls in c6-c8 are not replicated (see the probe README).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "PROBE|start",
            "PROBE|c1|config|dir=horiz align=left kids=RWR mode=measure",
            "PROBE|c1|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c1|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0] | rect(lg)={600,400,320,40} | after: k0=[0,0] k1=[120,0] k2=[220,0]",
            "PROBE|c1|settled|k0=[0,0] k1=[120,0] k2=[220,0] | rect(lg)={600,400,320,40}",
            "PROBE|c2|config|dir=horiz align=left kids=RWR mode=log",
            "PROBE|c2|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c2|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0]",
            "PROBE|c2|settled|k0=[0,0] k1=[120,0] k2=[220,0] | rect(lg)={600,400,320,40}",
            "PROBE|c3|config|dir=horiz align=center kids=WRR mode=measure",
            "PROBE|c3|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c3|obs-k0-1|self=[-160,0] before: k0=[-160,0] k1=[0,0] k2=[0,0] | rect(lg)={440,400,320,40} | after: k0=[-160,0] k1=[-60,0] k2=[60,0]",
            "PROBE|c3|settled|k0=[-160,0] k1=[-60,0] k2=[60,0] | rect(lg)={440,400,320,40}",
            "PROBE|c4|config|dir=vert align=top kids=RWR mode=measure",
            "PROBE|c4|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c4|obs-k1-1|self=[0,60] before: k0=[0,0] k1=[0,60] k2=[0,0] | rect(lg)={600,400,100,160} | after: k0=[0,0] k1=[0,60] k2=[0,120]",
            "PROBE|c4|settled|k0=[0,0] k1=[0,60] k2=[0,120] | rect(lg)={600,400,100,160}",
            "PROBE|c5|config|dir=horiz align=left kids=RWR mode=ancestor",
            "PROBE|c5|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c5|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0] | rect(wrap)={600,400,320,40} | after: k0=[0,0] k1=[120,0] k2=[220,0]",
            "PROBE|c5|settled|k0=[0,0] k1=[120,0] k2=[220,0] | rect(lg)={0,0,320,40}",
            "PROBE|c6|config|dir=horiz align=left kids=RWW mode=measure",
            "PROBE|c6|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c6|obs-k2-1|self=[220,0] before: k0=[0,0] k1=[120,0] k2=[220,0] | rect(lg)={600,400,300,40} | after: k0=[0,0] k1=[120,0] k2=[220,0]",
            "PROBE|c6|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0] | rect(lg)={600,400,300,40} | after: k0=[0,0] k1=[120,0] k2=[220,0]",
            "PROBE|c6|settled|k0=[0,0] k1=[120,0] k2=[220,0] | rect(lg)={600,400,300,40}",
            "PROBE|c7|config|dir=horiz align=right kids=WWR mode=measure",
            "PROBE|c7|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c7|obs-k1-1|self=[-200,0] before: k0=[-300,0] k1=[-200,0] k2=[0,0] | rect(lg)={300,400,300,40} | after: k0=[-300,0] k1=[-200,0] k2=[-100,0]",
            "PROBE|c7|obs-k0-1|self=[-300,0] before: k0=[-300,0] k1=[0,0] k2=[0,0] | rect(lg)={300,400,300,40} | after: k0=[-300,0] k1=[-200,0] k2=[-100,0]",
            "PROBE|c7|settled|k0=[-300,0] k1=[-200,0] k2=[-100,0] | rect(lg)={300,400,300,40}",
            "PROBE|c8|config|dir=horiz align=left kids=RWW mode=ancestor",
            "PROBE|c8|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c8|obs-k2-1|self=[220,0] before: k0=[0,0] k1=[120,0] k2=[220,0] | rect(wrap)={600,400,300,40} | after: k0=[0,0] k1=[120,0] k2=[220,0]",
            "PROBE|c8|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0] | rect(wrap)={600,400,300,40} | after: k0=[0,0] k1=[120,0] k2=[220,0]",
            "PROBE|c8|settled|k0=[0,0] k1=[120,0] k2=[220,0] | rect(lg)={0,0,300,40}",
            "PROBE|c9|config|dir=horiz align=left kids=RWR mode=respace",
            "PROBE|c9|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c9|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0] | rect(lg)={600,400,340,40} | after: k0=[0,0] k1=[130,0] k2=[240,0]",
            "PROBE|c9|settled|k0=[0,0] k1=[130,0] k2=[230,0] | rect(lg)={600,400,330,40}",
            "PROBE|c10|config|dir=horiz align=center kids=WRR mode=respace",
            "PROBE|c10|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c10|obs-k0-1|self=[-160,0] before: k0=[-160,0] k1=[0,0] k2=[0,0] | rect(lg)={430,400,340,40} | after: k0=[-170,0] k1=[-60,0] k2=[70,0]",
            "PROBE|c10|settled|k0=[-170,0] k1=[-50,0] k2=[80,0] | rect(lg)={430,400,350,40}",
            "PROBE|c11|config|dir=horiz align=left kids=RWR mode=append",
            "PROBE|c11|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c11|obs-k1-1|self=[120,0] before: k0=[0,0] k1=[120,0] k2=[0,0] | rect(lg)={600,400,440,40} | after: k0=[0,0] k1=[120,0] k2=[220,0] k3=[340,0]",
            "PROBE|c11|settled|k0=[0,0] k1=[120,0] k2=[220,0] k3=[340,0] | rect(lg)={600,400,440,40}",
            "PROBE|c12|config|dir=vert align=top kids=WRR mode=append",
            "PROBE|c12|appended|k0=[0,0] k1=[0,0] k2=[0,0]",
            "PROBE|c12|settled|k0=[0,0] k1=[0,60] k2=[0,120] | rect(lg)={600,400,100,160}",
            "PROBE|done",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("a custom component shadows a built-in node type of the same name", async () => {
        let command = ["node", brsCliPath, "-r shadow-builtin-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Device trace: test/simulator/probes/shadow-builtin-probe (S1, S5, S7).
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== Shadow Built-in Repro ===",
            "MAIN: scene init",
            "node subtype = ButtonGroup",
            "init ran = true",
            "custom field = inited:bg-helper",
            "inherited field = vert",
            "child made in init = true",
            "child count =  1",
            "subclass subtype = LoginButtons",
            "subclass isSubtype(ButtonGroup) = true",
            "subclass isSubtype(LayoutGroup) = true",
            "subclass base init = inited:bg-helper",
            "subclass own init = login:bg-helper",
            "node-rooted clone subtype = Node",
            "node-rooted clone has marker = false",
            "=== Shadow Built-in Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("PanelSet creates the right panel on item focus without hasNextPanel", async () => {
        let command = ["node", brsCliPath, "-r panelset-nextpanel-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Repro of a sliding-panels settings screen showing only its left menu. The right detail
        // panel is created via the createNextPanelOnItemFocus mechanism: focusing a grid item sets
        // createNextPanelIndex, and the app responds by setting nextPanel. That whole chain must be
        // driven by createNextPanelOnItemFocus, NOT gated on hasNextPanel (which only governs the
        // right-arrow indicator / forward navigation to a further panel). Before the fix the menu
        // panel's hasNextPanel was false, so the nextPanel callback was never wired: no second panel
        // was appended and numPanels stayed 1.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== PanelSet NextPanel Repro ===",
            "before focus numPanels =  1",
            "created right panel for index  0",
            "after focus numPanels =  2",
            "=== PanelSet NextPanel Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("PanelSet creates the right panel when a focused menu receives its content later", async () => {
        let command = ["node", brsCliPath, "-r panelset-content-nextpanel-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The menu ListPanel is focused while empty; a Timer handler assigns its content, and Main
        // blocks in wait(0). The content's reset to item 0 is deferred until the handler returns, so it
        // must be delivered from the message loop (no statement runs outside an observer there) AND
        // reach the ListPanel's createNextPanelIndex. Before the fix neither happened: the deferred
        // itemFocused 0 never went out, and even when flushed it bypassed the panel, so numPanels
        // stayed 1 and the detail panel never appeared.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== PanelSet Content NextPanel Repro ===",
            "content assigned, numPanels =  1",
            "created right panel for index  0",
            "numPanels after content =  2",
            "=== PanelSet Content NextPanel Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("PanelSet clears the trailing detail panel when the app supplies no next panel", async () => {
        let command = ["node", brsCliPath, "-r panelset-clearpanel-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // Repro of a sliding-panels settings menu. The left ListPanel uses the
        // createNextPanelOnItemFocus mechanism: focusing a menu item sets createNextPanelIndex and the
        // app responds by assigning a detail Panel to nextPanel. Item 0 supplies a focusable detail
        // panel (numPanels 1 -> 2); item 1 supplies an informational About panel that replaces it
        // (numPanels stays 2); item 2 ("Exit") supplies NO panel — the engine must then clear the
        // trailing detail panel so only the menu remains (numPanels drops back to 1). Before the fix
        // the stale previous detail panel was kept, matching neither Roku nor the app's intent.
        // Returning to item 0 re-creates its detail panel (1 -> 2). Re-focusing the SAME item (as the
        // PanelSet does when focus returns from the left) re-fires createNextPanelIndex for that index;
        // the app re-supplies the same panel and it must NOT be cleared (numPanels stays 2) — the clear
        // only runs on a genuine move to a new item whose app supplies nothing.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== PanelSet ClearPanel Repro ===",
            "item 0 numPanels =  2",
            "item 1 numPanels =  2",
            "item 2 numPanels =  1",
            "back to 0 numPanels =  2",
            "re-focus 0 numPanels =  2",
            "=== PanelSet ClearPanel Repro Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("Mocks every documented ChannelStore node command against the fakeServer data", async () => {
        let command = ["node", brsCliPath, "-r channelstore-node-app", "source/main.brs", "-c 0"].join(" ");

        let { stdout } = await exec(command, {
            cwd: path.join(__dirname, "resources"),
        });
        // The scene's lines come first: a re-entrant start sequence whose `channelCred` observer
        // re-runs the step that issued the command. The result must not be delivered inside the
        // `command` write (it recursed into a stack overflow when it was) — on a device every
        // ChannelStore command completes asynchronously. Nor may it arrive on the next statement of code
        // outside an observer (Main, a Task body): only from the thread's message loop, its wait().
        //
        // Covers the whole command surface documented for the ChannelStore node. Values that come
        // from a generated id are asserted as "present"/"matches" rather than literally, so the test
        // does not pin an id; everything else is pinned by csfake/*.xml or the canned account table.
        //
        // deltaOrder: the reference spells the associative array { code, qty } (NOT { delta, qty }),
        // each write republishes the `order` field, and a negative qty removes the line item.
        // order: one child per line item, with `action` on the top node as order-level metadata.
        // getUserData: `requestedUserData` selects attributes and a "signin" context narrows the
        // result to email/phone only.
        // Republishing keeps the app's own order node and its order-level `action`, and a cart
        // emptied by a negative quantity cannot be ordered.
        // getChannelCred: `json` must be real JSON, since the documented usage is ParseJson() on it;
        // `channel_data` appears only after storeChannelCredData ran, and is then visible to every
        // store on every thread, since the credential lives in the Roku cloud per app rather than on
        // one node — in a store of its own, never the app's registry.
        // confirmPartnerOrder must fail without a preceding requestPartnerOrder billing check.
        // Without fakeServer the store-backed commands report their documented failure payload, but
        // the credential store still works — it holds the app's own artifact, not a mocked store
        // response, and a production app never enables fakeServer.
        // GetRokuCustomerId (generic request framework): requestStatus echoes command/context, works
        // without fakeServer, and the id is stable. The reply shape and the exact (case-sensitive)
        // command match are device-measured (test/simulator/probes/roku-customer-id-probe).
        // The negative-qty semantics and the individual errorCode values are engine choices, not
        // device measurements — a device probe may legitimately overturn them.
        //
        // The lowercased "fields:" names (firstname/lastname, where a device reports firstName/lastName)
        // are a KNOWN engine deviation, not the behavior under test: `ContentNode.getElements` returns
        // the field map's lowercased key rather than the declared field name. The unit suite asserts the
        // documented casing at the associative-array layer. If `getElements` is ever fixed, update these
        // two lines rather than assuming the change broke something.
        expect(stdout.split("\n").map((line) => line.trimEnd())).toEqual([
            "=== ChannelStore Node Test ===",
            "channelCred pending after the command: true",
            "channelCred received: true",
            "start sequence complete",
            "-- message-loop delivery --",
            "pending on the next statement: true",
            "delivered from wait(): true",
            "-- deltaOrder --",
            "order children: 2",
            "  item: TCSMS1 qty=1",
            "  item: TS1 qty=3",
            "after remove: 1",
            "  item: TCSMS1 qty=1",
            "-- order children --",
            "orderStatus: 1 Order Succeeded",
            "  purchased: TS1 $1.99",
            "  purchased: SKUTAX $0.00",
            "-- order republish --",
            "same node: true",
            "action kept: Upgrade",
            "  item: TS1 qty=1",
            "  item: TCSMS1 qty=1",
            "empty cart children: 0",
            "empty cart order: -3 Invalid Order",
            "empty cart items: 0",
            "-- getUserData (all) --",
            "firstName: John",
            "email: john.doe@email.com",
            "street1: 1155 Coleman Ave",
            "gender: Male",
            "fields: birth,city,country,email,firstname,gender,lastname,phone,state,street1,street2,zip",
            "-- getUserData (email,firstname) --",
            "fields: email,firstname",
            "-- getUserData (signin context) --",
            "fields: email",
            "-- getUserRegionData --",
            "region: CA 95110 USA",
            "-- getChannelCred (nothing stored) --",
            "channel_data present: false",
            "pucid present: true",
            "-- storeChannelCredData --",
            "status: 0",
            "response.status: success",
            "response.error: none",
            "-- getChannelCred --",
            "channelID: dev",
            "status: 0",
            "errorCode is empty: true",
            "json parses: true",
            "token_type: urn:roku:pucid:token_type:pucid_token",
            "channel_data: test app cred data",
            "pucid present: true",
            "-- getChannelCred (another store) --",
            "channel_data: test app cred data",
            "-- requestPartnerOrder --",
            "status: Success",
            "tax: 0.00",
            "total matches price: true",
            "orderId present: true",
            "-- confirmPartnerOrder --",
            "status: Success",
            "purchaseId present: true",
            "-- confirmPartnerOrder without request --",
            "status: Failure",
            "errorCode: -3",
            "-- fakeServer off --",
            "userData invalid: true",
            "storeChannelCredDataStatus.status: 0",
            "channelCred.status: 0",
            "channelCred.channel_data: prod token",
            "requestPartnerOrderStatus.status: Failure",
            "requestPartnerOrderStatus.errorCode: -1",
            "-- GetRokuCustomerId --",
            "requestStatus: 1 Success GetRokuCustomerId cid-1",
            "rokuCustomerId length: 32",
            "rokuCustomerId is hex: true",
            "stable across stores: true",
            "context without one sent: 0",
            "requestid: 0",
            "lowercase command: -4 result keys=0",
            "requestid: 1",
            "requestStatus: -4 Invalid request NoSuchCommand bad-1",
            "result keys: 0",
            // A Task thread delivers through its own wait(), and shares the credential store.
            "-- Task thread --",
            "pending: true, channel_data: prod token",
            "=== ChannelStore Node Test Complete ===",
            "------ Finished 'main.brs' execution [EXIT_USER_NAV] ------",
            "",
            "",
        ]);
    }, 30000);

    it("delivers a Task's async transfer on a port that also observes the Task's own fields", async () => {
        // Regression: the Task's port callback blocked in wait(0) until a field update arrived, so a
        // background transfer on the same port (rokanban's uriHandler pattern) never settled.
        const http = require("http");
        const fs = require("fs");
        const os = require("os");
        const server = http.createServer((req, res) => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end('{"ok":true}');
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        const url = `http://127.0.0.1:${server.address().port}/api`;
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "brs-task-transfer-"));
        const write = (file, lines) => {
            fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
            fs.writeFileSync(path.join(root, file), lines.join("\n"));
        };
        write("manifest", ["title=Task Transfer", "major_version=1", "minor_version=0", "build_version=1"]);
        write("source/main.brs", [
            "sub Main()",
            '    screen = CreateObject("roSGScreen")',
            '    port = CreateObject("roMessagePort")',
            "    screen.SetMessagePort(port)",
            '    scene = screen.CreateScene("Scene")',
            "    screen.Show()",
            '    task = CreateObject("roSGNode", "ApiTask")',
            '    task.ObserveField("result", port)',
            '    task.control = "run"',
            "    while true",
            "        msg = wait(5000, port)",
            '        if type(msg) = "roSGNodeEvent"',
            '            print "result: "; msg.GetData()',
            "            return",
            "        else if msg = invalid",
            '            print "timed out"',
            "            return",
            "        end if",
            "    end while",
            "end sub",
        ]);
        write("components/ApiTask.xml", [
            '<?xml version="1.0" encoding="utf-8" ?>',
            '<component name="ApiTask" extends="Task">',
            '  <interface><field id="result" type="string" /><field id="request" type="string" /></interface>',
            '  <script type="text/brightscript"><![CDATA[',
            '    sub init() : m.top.functionName = "fetchData" : end sub',
            "    sub fetchData()",
            '        port = CreateObject("roMessagePort")',
            '        m.top.ObserveField("request", port)',
            '        xfer = CreateObject("roUrlTransfer")',
            "        xfer.SetPort(port)",
            `        xfer.SetUrl("${url}")`,
            "        xfer.AsyncGetToString()",
            "        while true",
            "            msg = wait(0, port)",
            '            if type(msg) = "roUrlEvent"',
            '                m.top.result = msg.GetResponseCode().ToStr() + " " + msg.GetString()',
            "                exit while",
            "            end if",
            "        end while",
            "    end sub",
            "  ]]></script>",
            "</component>",
        ]);
        try {
            const command = ["node", brsCliPath, "-r", root, "source/main.brs", "-c 0"].join(" ");
            const { stdout } = await exec(command, { cwd: root });
            expect(stdout).toContain('result: 200 {"ok":true}');
            expect(stdout).not.toContain("timed out");
        } finally {
            server.closeAllConnections();
            await new Promise((resolve) => server.close(resolve));
            fs.rmSync(root, { recursive: true, force: true });
        }
    }, 30000);
});
