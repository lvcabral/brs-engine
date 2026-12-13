/** Helpers for tests that check where text is cut to fit a width. */
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The offsets of `text` that fall between user-perceived characters, in increasing order. */
function graphemeBoundaries(text) {
    return [...segmenter.segment(text)].map((s) => s.index).concat(text.length);
}

/** Expects `pieces`, in order, to be consecutive slices of `text` cut between whole characters. */
function expectWholeCharacterSlices(text, pieces) {
    const boundaries = graphemeBoundaries(text);
    let offset = 0;
    for (const piece of pieces) {
        expect(text.startsWith(piece, offset)).toBe(true);
        offset += piece.length;
        expect(boundaries).toContain(offset);
    }
}

/**
 * Expects `drawn` to be the longest prefix of `text`, cut between whole characters, that fits
 * `width` next to "...", without the spaces at its end, where `widthOf` measures a text with no width limit. widthOf rounds the
 * joined width the cut is chosen on, so a width that fits stays <= width and one that does not
 * rounds to >= width.
 */
function expectLongestEllipsis(text, drawn, width, widthOf) {
    expect(drawn.endsWith("...")).toBe(true);
    const prefix = drawn.slice(0, -3);
    expectWholeCharacterSlices(text, [prefix]);
    expect(widthOf(drawn)).toBeLessThanOrEqual(width);
    const spaces = text.length - prefix.length - text.slice(prefix.length).trimStart().length;
    const next = graphemeBoundaries(text).find((b) => b > prefix.length + spaces);
    expect(widthOf(text.slice(0, next) + "...")).toBeGreaterThanOrEqual(width);
}

module.exports = { graphemeBoundaries, expectWholeCharacterSlices, expectLongestEllipsis };
