const scenegraph = require("../../../packages/scenegraph/lib/brs-sg.node.js");

const { SGNodeFactory } = scenegraph;

/** `replaceChild` on a PanelSet replaces only the last panel (DEVICE-MEASURED, move-child-probe). */
describe("PanelSet.replaceChild", () => {
    function build() {
        const panelSet = SGNodeFactory.createNode("PanelSet");
        const panels = {};
        for (const id of "ABCX") {
            panels[id] = SGNodeFactory.createNode("Panel");
            if (id !== "X") {
                panelSet.appendChildToParent(panels[id]);
            }
        }
        const order = () =>
            panelSet
                .getNodeChildren()
                .map((child) => Object.keys(panels).find((id) => panels[id] === child) ?? "")
                .join("");
        return { panelSet, panels, order };
    }

    test.each([
        ["X", 0, "ABC"],
        ["X", 1, "ABC"],
        ["X", 2, "ABX"],
        ["C", 0, "ABC"],
        ["A", 1, "ABC"],
        ["C", 2, "ABC"],
        ["A", 2, "ABA"],
        ["B", 2, "ABB"],
    ])("replaceChild(%s, %i) gives %s", (id, index, expected) => {
        const { panelSet, panels, order } = build();
        expect(panelSet.replaceChildAtIndex(panels[id], index)).toBe(true);
        expect(order()).toBe(expected);
        expect(panelSet.getValueJS("numPanels")).toBe(3);
        for (const name of "ABCX") {
            expect(panels[name].getNodeParent() === panelSet).toBe(expected.includes(name));
        }
    });
});
