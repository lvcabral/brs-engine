const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { Node, ContentNode, Field } = scenegraph;
const { Interpreter } = core;
const { BrsString, BrsBoolean, RoAssociativeArray, RoArray, Int32 } = core;

describe("remote field management mirrors on the local node copy", () => {
    let interpreter;
    beforeEach(() => {
        interpreter = new Interpreter();
    });

    /** Makes the node behave as a remote (render-owned) node: every field-management call
     * rendezvouses. The stub returns the remote result; the local mirror is what's under test. */
    function remoteNode() {
        const node = new Node([], "Node");
        node.rendezvousCall = () => BrsBoolean.True;
        return node;
    }

    test("addField adds the field locally when served via rendezvous", () => {
        const node = remoteNode();

        const addField = node.getMethod("addField");
        addField.call(interpreter, new BrsString("translationAA"), new BrsString("assocarray"), BrsBoolean.False);

        // Without the mirror, hasNodeField is false here — a subsequent local set fails with
        // "Tried to set nonexistent field" and a read returns invalid, even though the
        // authoritative copy on the owning thread has the field.
        expect(node.hasNodeField("translationaa")).toBe(true);
    });

    test("addFields adds the fields locally when served via rendezvous", () => {
        const node = remoteNode();

        const addFields = node.getMethod("addFields");
        addFields.call(interpreter, new RoAssociativeArray([{ name: new BrsString("counter"), value: new Int32(1) }]));

        expect(node.hasNodeField("counter")).toBe(true);
    });

    test.each(["addFields", "append"])("%s mirrors the fields without trusting their values", (method) => {
        const node = new ContentNode();
        node.rendezvousCall = () => BrsBoolean.True;
        const fields = new RoAssociativeArray([
            { name: new BrsString("added"), value: new Int32(1) },
            { name: new BrsString("title"), value: new RoArray([new BrsString("a")]) },
        ]);
        node.getMethod(method).call(interpreter, fields);

        expect(node.getValueJS("added")).toBe(1);
        // The owner rejects an array for title, so the copy must not hold it.
        expect(node.getValueJS("title")).toBe("");
        // The owner may have kept another value, so even `fastFieldReads` asks it on the next read.
        expect(node.consumeFreshField("added")).toBe(false);
    });

    test("addField mirrors the field without trusting its default", () => {
        const node = remoteNode();
        node.getMethod("addField").call(
            interpreter,
            new BrsString("added"),
            new BrsString("integer"),
            BrsBoolean.False
        );

        expect(node.getValueJS("added")).toBe(0);
        expect(node.consumeFreshField("added")).toBe(false);
    });

    test("the owner's type wins over the one this thread added the field with", () => {
        const node = remoteNode();
        node.addNodeField("added", "string", false, true, true);
        node.mirrorOwnerValue("added", new Int32(5), "integer");

        expect(node.getValueJS("added")).toBe(5);
        expect(node.resolveField("added").getType()).toBe("integer");
    });

    test("the add mirror is silent — it does not re-notify observers already fired by the owner", () => {
        // A ContentNode held in a parent's Node-typed field registers that field as a parentField;
        // adding a field to the ContentNode notifies it. When the ContentNode is remote, the owning
        // thread already performed that notification, so the local mirror must NOT fire it again —
        // a double-notify over-counts observers that tally content rows (the #1001 regression).
        const parent = new Node([], "Node");
        const child = new ContentNode();
        parent.addNodeField("content", "node", false); // create the node-typed field
        parent.setValue("content", child); // child.parentFields now includes parent's "content" field

        // Force the child remote so addFields rendezvouses (the mirror branch under test).
        child.rendezvousCall = () => BrsBoolean.True;

        const notifySpy = vi.spyOn(Field.prototype, "notifyObservers");
        try {
            const addFields = child.getMethod("addFields");
            addFields.call(interpreter, new RoAssociativeArray([{ name: new BrsString("0"), value: new Int32(7) }]));

            // Mirror still applied locally so later reads/writes work...
            expect(child.hasNodeField("0")).toBe(true);
            // ...but it did not notify (before the fix the parentField observer fired here).
            expect(notifySpy).not.toHaveBeenCalled();
        } finally {
            notifySpy.mockRestore();
        }
    });

    test("removeField/removeFields remove the fields locally when served via rendezvous", () => {
        const node = remoteNode();
        node.addNodeField("first", "string", false, true);
        node.addNodeField("second", "string", false, true);

        node.getMethod("removeField").call(interpreter, new BrsString("first"));
        node.getMethod("removeFields").call(interpreter, new RoArray([new BrsString("second")]));

        expect(node.hasNodeField("first")).toBe(false);
        expect(node.hasNodeField("second")).toBe(false);
    });
});
