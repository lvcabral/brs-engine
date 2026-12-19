const { execute, createMockStreams, resourceFile, allArgs } = require("./E2ETests");

describe("SceneGraph node tests", () => {
    let outputStreams;

    beforeAll(() => {
        outputStreams = createMockStreams();
        outputStreams.root = __dirname + "/resources";
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    test("update-children-test.brs", async () => {
        await execute([resourceFile("scenegraph", "update-children-test.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Parent title: Updated Parent",
            "Parent description: This is the parent",
            "Parent child count: 3",
            "Child 1 title: Child 1",
            "Child 1 description: First child",
            "Child 2 title: Child 2",
            "Child 2 child count: 1",
            "Grandchild title: Grandchild 1",
            "Child 3 title: Child 3",
            "Test completed successfully!",
        ]);
    });

    test("update-children-comprehensive.brs", async () => {
        await execute([resourceFile("scenegraph", "update-children-comprehensive.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Testing update() method with children feature",
            "",
            "Test 1: Basic children creation from AA",
            "  Parent 1 title: Parent 1",
            "  Child count: 2",
            "  Child A title: Child A",
            "  Child B title: Child B",
            "",
            "Test 2: Nested children (multiple levels)",
            "  Root: Root",
            "  Level 1: Level 1 - Child 1",
            "  Level 2: Level 2 - Grandchild 1",
            "  Level 3: Level 3 - Great-grandchild 1",
            "",
            "Test 3: Mixed content with various fields",
            "  Collection title: Video Collection",
            "  Collection type: series",
            "  Episode 1 title: Episode 1",
            "  Episode 1 URL: http://example.com/ep1.mp4",
            "  Episode 1 length: 3600",
            "  Episode 2 title: Episode 2",
            "",
            "Test 4: Empty children array",
            "  Before update, child count: 1",
            "  After update, child count: 1",
            "",
            "Test 5: Update replaces existing children",
            "  Before update, child count: 1",
            "  Original child title: Original Child",
            "  After update, child count: 3",
            "  Original title: Original Child",
            "  New child 1 title: New Child 1",
            "  New child 2 title: New Child 2",
            "",
            "Test 6: Non-array children value",
            "  Parent title: Parent with invalid children",
            "  Child count: 0",
            "",
            "Test 7: Regular update behavior (without children key)",
            "  Parent title: Regular Update",
            "  Parent description: No children here",
            "  Parent URL: http://example.com/video.mp4",
            "  Child count: 0",
            "",
            "Test 8: Non-existent fields should NOT be created (createFields=false)",
            "  Parent title: Valid Field",
            "  Child 1 title: Child with valid field",
            "  Child 1 has customField1: false",
            "  Child 1 url: http://example.com/video.mp4",
            "  Child 2 title: Another child",
            "  Child 2 has nonExistentField: false",
            "  Child 2 has fakeProperty: false",
            "  Grandchild title: Grandchild",
            "  Grandchild has anotherBadField: false",
            "  Grandchild description: But this valid field should work",
            "",
            "Test 9: Non-existent fields SHOULD be created (createFields=true)",
            "  Parent title: Parent with custom fields",
            "  Parent has customParentField: true",
            "  Parent customParentField: This SHOULD be created",
            "  Child title: Child",
            "  Child has customChildField: true",
            "  Child customChildField: This SHOULD also be created",
            "  Child has anotherCustom: true",
            "",
            "All tests completed successfully!",
        ]);
    });

    test("update-children-nodetypes.brs", async () => {
        await execute([resourceFile("scenegraph", "update-children-nodetypes.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Testing update() with children on different node types",
            "",
            "Test 1: Group node with children",
            "  Group ID: myGroup",
            "  Translation: [100, 200]",
            "  Child count: 2",
            "  Child 1 title: Child 1",
            "  Child 1 description: First",
            "",
            "Test 2: Node with existing children structure",
            "  Before update - Child count: 1",
            "  After update - Child count: 4",
            "  Node ID: updatedNode",
            "  Child 1 title: Existing",
            "  Child 2 title: New 1",
            "  Child 3 title: New 2",
            "  Child 4 title: New 3",
            "",
            "Tests completed!",
        ]);
    });

    test("update-children-subtype.brs", async () => {
        await execute([resourceFile("scenegraph", "update-children-subtype.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Testing update() method with children subtype feature",
            "",
            "Test 1: Default subtype inheritance",
            "  Parent subtype: ContentNode",
            "  Child 1 subtype: ContentNode",
            "  Child 2 subtype: ContentNode",
            "",
            "Test 2: Override subtype for individual children",
            "  Parent subtype: ContentNode",
            "  Child 1 subtype: ContentNode",
            "  Child 2 subtype: invalid",
            "  Child 1 title: ContentNode child",
            "",
            "Test 3: Nested children with different subtypes",
            "  Root subtype: Node",
            "  Level 1 subtype: ContentNode",
            "  Level 1 id:",
            "  Level 2 subtype: ContentNode",
            "  Level 2 title: Level 2 - Back to ContentNode",
            "  Level 3 subtype: ContentNode",
            "  Level 3 title: Level 3 - Inherited ContentNode",
            "",
            "Test 4: Group node creates Node children by default",
            "  Group subtype: Group",
            "  Child 1 subtype: Group",
            "  Child 1 id: child1",
            "  Child 2 subtype: Group",
            "  Child 2 id: child2",
            "",
            "Test 5: Group with ContentNode children (explicit subtype)",
            "  Group subtype: Group",
            "  Child 1 subtype: ContentNode",
            "  Child 1 title: Content child 1",
            "  Child 2 subtype: ContentNode",
            "  Child 2 title: Content child 2",
            "",
            "Test 6: Mixed subtypes in sibling nodes",
            "  Parent subtype: Group",
            "  Child 0 subtype: Node",
            "  Child 1 subtype: ContentNode",
            "  Child 2 subtype: Group",
            "  Child 3 subtype: Group",
            "",
            "Test 7: Subtype inheritance through multiple levels",
            "  Root subtype: Group",
            "  Level 1 subtype: Node",
            "  Level 2.1 subtype: Node",
            "  Level 3.1 subtype: Node",
            "  Level 2.2 subtype: ContentNode",
            "  Level 3.2 subtype: ContentNode",
            "",
            "Test 8: Using update() with roArray directly",
            "  Parent subtype: ContentNode",
            "  Child A subtype: ContentNode",
            "  Child B subtype: ContentNode",
            "  Child C subtype: invalid",
            "  Child A title: Child A",
            "",
            "Test 9: Subtype with createFields=false",
            "  Child 1 subtype: ContentNode",
            "  Child 1 title: Valid field",
            "  Child 1 has customField: false",
            "  Child 1 url: http://example.com/valid.mp4",
            "  Child 2 subtype: Node",
            "  Child 2 id: node_child",
            "  Child 2 has fakeField: false",
            "",
            "All subtype tests completed successfully!",
        ]);
    });
    test("update-nested-node-field.brs", async () => {
        await execute([resourceFile("scenegraph", "update-nested-node-field.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "Testing update() with a nested {subtype:...} AA on an arbitrary field",
            "",
            "Test 1: fresh field with a valid subtype",
            "  type(n1.thing): roSGNode",
            "  n1.thing.subtype(): Node",
            "",
            "Test 2: fresh field with an invalid subtype",
            "  n2.hasField(thing): true",
            "  type(n2.thing): roInvalid",
            "",
            "Test 3: fresh field with a plain (non-subtype) AA",
            "  type(n3.meta): roAssociativeArray",
            "  n3.meta.foo: bar",
            "",
            "Test 4: pre-declared placeholder field accepts a real node later",
            "  Pre-declared type(responseNode.result): roSGNode",
            "  After real update, type(responseNode.result): roSGNode",
            "  responseNode.result.code: 200",
            "",
            "Test 5: children[] alongside a sibling subtype-node field",
            "  parent.getChildCount(): 2",
            "  type(parent.linked): roSGNode",
            "",
            "Test completed successfully!",
        ]);
    });
    test("local-port-rendering.brs", async () => {
        await execute([resourceFile("scenegraph", "local-port-rendering.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "=== Local Port Rendering Tests ===",
            "Test 1: Screen and screen port created",
            "Test 2: wait() on local port returned: Invalid",
            "Test 3: getMessage() on local port returned: Invalid",
            "Test 4: peekMessage() on local port returned: Invalid",
            "Test 5: Field change event received on local port: roSGNodeEvent",
            "Test 6: Field change event received on second local port: roSGNodeEvent",
            "=== All Local Port Rendering Tests Passed ===",
        ]);
    });

    test("port-before-screen.brs", async () => {
        await execute([resourceFile("scenegraph", "port-before-screen.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "=== Port Before Screen Tests ===",
            "Test 1: Port created before screen",
            "Test 2: Screen created after port",
            "Test 3: wait() on early port returned: Invalid",
            "Test 4: Field change event on early port: roSGNodeEvent",
            "=== All Port Before Screen Tests Passed ===",
        ]);
    });

    test("maskgroup.brs", async () => {
        await execute([resourceFile("scenegraph", "maskgroup.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "subtype: MaskGroup",
            "isSubtype Node: true",
            "maskUri: []",
            "maskSize: 0,0",
            "maskOffset: 0,0",
            "maskBitmapWidth: 0",
            "maskBitmapHeight: 0",
            "set maskSize: 100,50",
            "set maskOffset: 50,30",
            "set maskUri: [pkg:/images/mask.png]",
            "Test completed successfully!",
        ]);
    });

    test("update-fields.brs", async () => {
        await execute([resourceFile("scenegraph", "update-fields.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "true",
            "true",
            "true",
            "false",
            "true",
            "true",
            "true",
            "<UNINITIALIZED>",
            `<Component: roSGNode:Node> =
{
    id: "TestNode"
    focusable: false
    focusedChild: <Component: roInvalid>
    change: <Component: roAssociativeArray>
    ABC: "abc"
    four: 4
    one: 1
    two: 2
    XYZ: "xyz"
}`,
            "TestNode",
            " 1",
            "invalid",
            "<UNINITIALIZED>",
            "true",
            "TestNode",
            "<UNINITIALIZED>",
            "final",
        ]);
    });

    test("add-field-types.brs", async () => {
        await execute([resourceFile("scenegraph", "add-field-types.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            // addField returns true for every AssocArray spelling
            "true",
            "true",
            "true",
            // every field is actually created on the node
            "true",
            "true",
            "true",
            // the field behaves as a writable AssocArray
            "roAssociativeArray",
            "bar",
        ]);
    });

    test("box-array-content-on-field.brs", async () => {
        await execute([resourceFile("scenegraph", "box-array-content-on-field.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "str (lit): type: String, type3: String",
            "int (lit): type: Integer, type3: Integer",
            "flt (lit): type: Float, type3: Float",
            "dbl (lit): type: Double, type3: Double",
            "lng (lit): type: LongInteger, type3: LongInteger",
            "bool (lit): type: Boolean, type3: Boolean",
            "str (box): type: roString, type3: roString",
            "int (box): type: roInt, type3: roInt",
            "flt (box): type: roFloat, type3: roFloat",
            "dbl (box): type: Double, type3: Double",
            "lng (box): type: LongInteger, type3: LongInteger",
            "bool (box): type: roBoolean, type3: roBoolean",
            "str (aa): type: String, type3: roString",
            "int (aa): type: Integer, type3: Integer",
            "int2 (aa): type: roInteger, type3: Integer",
            "flt (aa): type: Float, type3: Float",
            "bool (aa): type: Boolean, type3: Boolean",
            "str (json.aa): type: roString, type3: roString",
            "int (json.aa): type: roInt, type3: roInt",
            "int2 (json.aa): type: roInt, type3: roInt",
            "flt (json.aa): type: roFloat, type3: Float",
            "bool (json.aa): type: roBoolean, type3: Boolean",
            "str (lit.aa): type: roString, type3: String",
            "int (lit.aa): type: roInteger, type3: Integer",
            "flt (lit.aa): type: roFloat, type3: Float",
            "dbl (lit.aa): type: roFloat, type3: Double",
            "lng (lit.aa): type: LongInteger, type3: LongInteger",
            "str (lit.node): type: roString, type3: String",
            "int (lit.node): type: roInt, type3: roInt", // Roku does box literal integers in AA (exception)
            "flt (lit.node): type: roFloat, type3: Float",
            "dbl (lit.node): type: Double, type3: Double",
            "lng (lit.node): type: LongInteger, type3: LongInteger",
            "str (json.arr): type: roString, type3: roString",
            "int (json.arr): type: roInt, type3: roInt",
            "flt (json.arr): type: roFloat, type3: Float",
            "bool (json.arr): type: roBoolean, type3: Boolean",
            "str (lit.arr): type: roString, type3: roString",
            "int (lit.arr): type: roInt, type3: roInt",
            "flt (lit.arr): type: roFloat, type3: Float",
            "dbl (lit.arr): type: roFloat, type3: Double",
            "lng (lit.arr): type: LongInteger, type3: LongInteger",
            "bool (lit.arr): type: roBoolean, type3: Boolean",
            "nested (lit.arr): type: roInt, type3: roInt",
        ]);
    });

    test("invalid-scalar-field.brs", async () => {
        await execute([resourceFile("scenegraph", "invalid-scalar-field.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            " 0", // integer
            " 0", // float
            "[]", // string
            "false", // boolean
            "true", // assocarray field: still invalid
            "false", // setField: rejected
            "true", // setFields
            " 3 4 0", // translation kept, opacity reset by update()
            "false", // visible, reset by setFields()
            "true", // setField: reset
        ]);
    });
});
