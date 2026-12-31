# Label Newline Probe

Checks how `Label` and `MultiStyleLabel` lay out text with newlines and spaces, with and without `wrap`, and how
`width`, `height`, `numLines`, `maxLines`, `displayPartialLines`, `rotation` and the alignment fields act on the lines.
Written for #1398 (a `MultiStyleLabel` without `wrap` stopped at the first newline) and extended for #1400 (the size and
position of a `Label`).

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` writes `device-trace.txt` and `device-page{1..16}.jpg`.
Engine: `./engine.sh` runs `brs-cli` and writes `engine-trace.txt` and `engine-page{1..16}.png`.

Each case shows a `Label` on the left and a `MultiStyleLabel` on the right, in `SmallSystemFont`, over a box with the
case's `width` and `height` (a thin line when there is no `height`). Output format:
`PROBE|<case>|label or msl|x=…|y=…|w=…|h=…|ellipsized=<isTextEllipsized>`, from `boundingRect()` relative to the node.

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-12)

The `LabelBase` reference describes one layout. A device has two.

Both nodes:

- `height` is the height of the label, also when it is smaller than a line. Without it, `numLines` reserves the height of
  that many lines. `vertAlign` works within that height, and text taller than it starts above the label.
- `displayPartialLines` clips the text to the `width` and `height` fields, so without one of them nothing is drawn. The
  label still measures its text. A rotated label is clipped to its upright bounding box (`rotPart`, `rotPart0`).
- `rotation` turns all the lines as one block around the label's origin.
- A wrapped line drops the one space it breaks at (`softSpR`). Spaces that don't fit on it are dropped as well, but leave
  an empty line when a newline follows (`tightSp`, `overSpNl`).
- Spaces at the end don't count when checking if text is too wide (`fitTrim`), or when a `MultiStyleLabel` is cut by
  `height` (`blankCut`). They do count when a `MultiStyleLabel` is aligned, so its text can start left of it (`fitTrimR`). Spaces before an ellipsis are dropped
  (`cutSpaces`).

`Label`:

- Without `wrap`, only the text before the first newline is drawn, also when the label has a `width`.
- Without a `width`, it is as wide as its whole text, with the parts after a newline that are not drawn (`w0`). With
  `wrap` it then draws nothing, but measures the same (`wrapW0`).
- Newlines and spaces at the end of the text are dropped (`wrapTrail2`, `trailSpR`). Without text it is one line tall.
- A cut by `height`, `numLines` or `maxLines` adds an ellipsis. Text with a single line that doesn't fit in `height` is
  not drawn and not ellipsized (`wrapH20one`), but with more lines it is ellipsized (`wrapH20`).
- With `displayPartialLines`, wrapped text keeps the lines that start inside `height` and aligns those. It is not
  ellipsized.

`MultiStyleLabel`:

- Every newline starts a new line, with or without `wrap`, and with or without a `width`. Without `wrap`, each line that
  is wider than `width` is ellipsized on its own. `wrap` without a `width` still draws the text.
- Each line is as tall as its own tallest span, with a fixed gap of 12 FHD / 8 HD between lines (the default
  `lineSpacing` of a `Label`). Empty lines are kept. A newline at the end adds a line without height, after the gap.
- All the lines are aligned as one block, and the lines that end below `height` are not drawn (`h80bot3`, `h80ctr3`). A
  wrapped paragraph is cut with an ellipsis when its next line would end below `height`, and the paragraphs after it are
  kept (`midCutBot`).
- `numLines` and `maxLines` cut lines without an ellipsis. Each line that `numLines` reserves is as tall as the last line.
- Without a `width`, `horizAlign` aligns the lines to the widest one.

The engine matches these rules. A line is as tall as on a device, `ceil(ascent) + ceil(descent) + 1` (35 px for
`SmallSystemFont` in FHD), so `engine-trace.txt` matches `device-trace.txt` in 359 of 364 heights. The others are
`MultiStyleLabel` lines with a `LargeSystemFont` span, 1-2 px taller with the bundled font. Text is laid out in whole
pixels like on a device (see `text-metrics-probe`), and 326 of 364 widths match. The bundled font is a stand-in for the
device's system font, which is wider: the 44-character `LONG` line of a `MultiStyleLabel` is 603 px on the device and 572 here (592 with
fractional advances), so the four `*long` cases hold 124 of the 229 px of width error. Every x, y and
`isTextEllipsized` matches, `fitTrim` and `wrapFitEnd` included. Two more differences remain: a device draws a box for a
tab (`w0tab`), and breaks a `MultiStyleLabel` word that fits when the spaces after it don't (`blankCutNlBot`).
