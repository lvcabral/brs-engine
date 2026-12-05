/**
 * RoFont cuts text between grapheme clusters, but skips Intl.Segmenter for text where every UTF-16
 * unit is a character of its own: everything below U+0300 except CR (SingleUnitCharacters). This
 * pins that assumption against the runtime's segmenter, so a Unicode or ICU change that makes a
 * character in that range join a neighbour fails here instead of silently splitting clusters.
 */
describe("RoFont grapheme fast path", () => {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const count = (text) => [...segmenter.segment(text)].length;

    it("treats every character below U+0300 except CR as a cluster of its own", () => {
        const joining = [];
        for (let code = 0; code < 0x300; code++) {
            if (code === 0x0d) {
                continue;
            }
            const char = String.fromCharCode(code);
            // a Prepend, Extend, SpacingMark or ZWJ character would join "a" on one side
            if (count(`a${char}a`) !== 3 || count(char + char) !== 2) {
                joining.push(code.toString(16));
            }
        }
        expect(joining).toEqual([]);
    });

    it("joins CR with a following LF, which is why CR is excluded", () => {
        expect(count("\r\n")).toBe(1);
    });
});
