# monospace-grapheme-probe

Checks how MonospaceLabel lays out text that is not plain ASCII: combining marks, precomposed
accented letters, characters outside the BMP and flags. It also checks where the ellipsis cuts
them. Each row is a MonospaceLabel with `characterWidth = 40`. The bounding-rect width printed for
each row shows how many cells the text takes. The cut rows have `width = 280` (7 cells, blue bar). The last two rows set a custom
`ellipsisText`: `…` (U+2026, also 3 UTF-8 bytes) and `~~` (2 ASCII characters).
A plain Label (top right) is a control for when `isTextEllipsized` gets set.

## Running

```bash
ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh
```

It sideloads the probe, saves a screenshot to `device-screen.jpg` and writes the `PROBE|` console
lines to `device-trace.txt`. The engine side, `engine-screen.png` and `engine-trace.txt`, comes from
`brs-cli monospace-grapheme-probe.zip --snapshot` with Ctrl+S.

## Device findings (Roku Express 4K+, OS 16.1.4)

The device lays MonospaceLabel text out per **UTF-8 byte**:

-   **Every byte takes one cell.**
    -   `CaféX` with a precomposed é is 6 cells (240).
    -   `Cafe` + U+0301 + `X` is 7 cells (280).
    -   `A😀B` is 6 cells and `A🇧🇷B` is 10.
-   **Only ASCII bytes draw a glyph.** Bytes of a non-ASCII character are empty cells, so é, the
    combining accent, emoji and flags never appear.
-   **The ellipsis keeps `floor(width / characterWidth) − 3` bytes, then `...`.**
    -   `e` + U+0301 repeated is cut to `e`, two empty cells, `e...`.
    -   A UTF-8 sequence cut short at the end takes no cells. `A😀` repeated keeps `A` and the first 3
        bytes of 😀, and shows `A...` with the dots in cells 1–3.
-   **`ellipsisText` is ignored.** Both custom ellipsis rows draw `abcd...`, exactly like the
    default row, so a MonospaceLabel always ellipsizes with `...`.
-   **`ellipsizeOnBoundary` reserves `" ..."` and matches break bytes.** The `boundary-*` rows
    (four of them in the second column) show the rule:
    -   The device looks for the last break byte in the first `floor(width / characterWidth) − 4`
        bytes. Break bytes are space, `-`, and every byte of `wordBreakChars`, even when that
        byte sits inside another character.
    -   It keeps the text up to that byte, without a space but with any other break, then adds
        `" ..."`. `ab cd…` becomes `ab ...` and `ab-cd…` becomes `ab- ...`.
    -   A matched byte inside a character keeps its sequence's first bytes as empty cells. With
        `wordBreakChars` = U+07DF (DF 9F), `ab😀…` keeps `ab` + F0 9F.
    -   With no break in that range, nothing is kept and only `" ..."` is drawn.
-   **`isTextEllipsized` is `false` until the label renders, then `true`.** The plain Label control
    behaves the same way. The engine sets it as soon as the label is measured, so the trace lines
    printed from `init()` differ. The values read after rendering (`PROBE|rendered|…`) match.

The engine matches every width, every glyph position and every post-render value, in all 19 rows.
