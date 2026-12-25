const fs = require("fs");
const path = require("path");
const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");
const core = require("../../../packages/node/bin/brs.node.js");

const { sgRoot, createNode, getComponentDefinitionMap, setupInterpreterWithSubEnvs } = scenegraph;
const { BrsDevice, Interpreter } = core;

const COMPONENTS = {
    "CasingComponent.xml": `<?xml version="1.0" encoding="utf-8" ?>
<component name="CasingComponent" extends="Node">
    <interface>
        <field id="unquotedKeys" type="stringarray" />
        <field id="quotedKeys" type="stringarray" />
        <field id="mixedKeys" type="stringarray" />
        <field id="matchesLower" type="boolean" />
        <field id="matchesQuoted" type="boolean" />
    </interface>
    <script type="text/brightscript"><![CDATA[
        sub init()
            unquoted = { CamelKey: 1, UPPER_KEY: 2 }
            quoted = { "CamelKey": 1, "UPPER_KEY": 2 }
            mixed = { UnquotedName: 1, "QuotedName": 2 }

            uKeys = []
            for each k in unquoted
                uKeys.push(k)
            end for

            qKeys = []
            for each k in quoted
                qKeys.push(k)
            end for

            mKeys = []
            for each k in mixed
                mKeys.push(k)
            end for

            m.top.unquotedKeys = uKeys
            m.top.quotedKeys = qKeys
            m.top.mixedKeys = mKeys
            m.top.matchesLower = (uKeys[0] = "camelkey") and (uKeys[0] <> "CamelKey")
            m.top.matchesQuoted = (qKeys[0] = "CamelKey") and (qKeys[0] <> "camelkey")
        end sub
    ]]></script>
</component>`,
};

describe("SceneGraph component script AA literal key casing", () => {
    let interpreter;

    beforeAll(() => {
        const commonZip = fs.readFileSync(path.join(__dirname, "../../../packages/scenegraph/assets/common.zip"));
        BrsDevice.fileSystem.setup(commonZip.buffer, new ArrayBuffer(1024 * 1024), new ArrayBuffer(1024 * 1024));
        BrsDevice.fileSystem.mkdirSync("pkg:/components");
        for (const [name, text] of Object.entries(COMPONENTS)) {
            BrsDevice.fileSystem.writeFileSync(`pkg:/components/${name}`, text);
        }
    });

    beforeEach(() => {
        interpreter = new Interpreter();
        const definitions = getComponentDefinitionMap(BrsDevice.fileSystem);
        setupInterpreterWithSubEnvs(interpreter, definitions, new Map());
        sgRoot.setNodeDefMap(definitions);
    });

    afterEach(() => {
        sgRoot.setNodeDefMap(new Map());
    });

    test("lowercases unquoted AA keys and preserves quoted AA keys in component script for-each loops", () => {
        const node = createNode("CasingComponent", interpreter);

        expect(node.getValueJS("unquotedKeys")).toEqual(["camelkey", "upper_key"]);
        expect(node.getValueJS("quotedKeys")).toEqual(["CamelKey", "UPPER_KEY"]);
        expect(node.getValueJS("mixedKeys")).toEqual(["unquotedname", "QuotedName"]);
        expect(node.getValueJS("matchesLower")).toBe(true);
        expect(node.getValueJS("matchesQuoted")).toBe(true);
    });
});
