# Label Newline Probe

Checks how `Label` and `MultiStyleLabel` lay out text with newlines, with and without `wrap`, and how `width`,
`height`, `numLines`, `maxLines`, `displayPartialLines` and the alignment fields act on the lines. Written for #1398
(a `MultiStyleLabel` without `wrap` stopped at the first newline).

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` writes `device-trace.txt` and `device-page{1..7}.jpg`.
Engine: `./engine.sh` runs `brs-cli` and writes `engine-trace.txt` and `engine-page{1..7}.png`.

Each case shows a `Label` on the left and a `MultiStyleLabel` on the right, in `SmallSystemFont`, over a box with the
case's `width` and `height` (a thin line when there is no `height`). Output format:
`PROBE|<case>|label or msl|x=…|y=…|w=…|h=…|ellipsized=<isTextEllipsized>`, from `boundingRect()` relative to the node.

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-12)

The `LabelBase` reference says `wrap=false` draws a single line. That holds for `Label`, but not for `MultiStyleLabel`.

`MultiStyleLabel`:

- Every newline starts a new line, with or without `wrap`, and with or without a `width`. Without `wrap`, each line that
  is wider than `width` is ellipsized on its own. `wrap` without a `width` still draws the text.
- Each line is as tall as its own tallest span, with a fixed gap of 12 FHD / 8 HD between lines (the default
  `lineSpacing` of a `Label`). Empty lines are kept. A newline at the end adds the gap, but no line, so
  text aligned to the bottom or center sits higher, even out of the top of a tight `height`.
- `height` draws only the lines that fit whole, which may be none. It ellipsizes the last one only when it cuts wrapped
  text in the middle of a paragraph. `numLines` and `maxLines` cut lines without an ellipsis.
- `numLines` reserves the height of the lines that are missing, each as tall as the last line, and `vertAlign` acts
  within that height.
- `displayPartialLines` draws all the lines, aligned as one block by `vertAlign`, and clips them to `height`.
- Without a `width`, `horizAlign` aligns the lines to the widest one.
- `rotation` turns all the lines as one block around the label's origin. `displayPartialLines` then clips to the upright
  bounding box of the rotated label, so text can show outside the rotated box (`rotPart`).

`Label` without `wrap` draws only the text before the first newline, also when it has a `width`.
`isTextEllipsized` depends only on that text.

Before the fix, the engine drew only the first line of a `MultiStyleLabel` without `wrap`. It also had no gap between
lines, ellipsized lines cut by `numLines` and `maxLines`, and drew the text about 7 px too low. A `Label` with a
`width` drew the newline as a space, followed by the rest of the text.

The engine's `MultiStyleLabel` now matches on every case. Its line height was 1-2 px shorter than the device's (33
instead of 35 for `SmallSystemFont` in FHD), which made a second line fit in the `h81` case. With the line height a
device uses, `ceil(ascent) + ceil(descent) + 1` (`RoFont.measureTextHeight`), `engine-trace.txt` matches
`device-trace.txt` in 138 of 156 heights, up from 55. These `Label` differences remain:

- Without a `width`, a device measures the width of the whole text, newlines included (`w0` is 227 wide, but only "One"
  is drawn). The engine measures the text it draws.
- A device reserves the height of `numLines` lines, with or without `wrap`, and aligns the text within it.
- A `height` smaller than one line still measures as that `height`, and `displayPartialLines` clips the text to it.
- A newline at the end of wrapped text adds no line.
- `wrap` without a `width` draws nothing, but measures like the unwrapped text.
- A rotated `Label` turns its wrapped lines and its alignment offset around its origin (`rotWrap`, `rotCenter`). The
  engine turns each line in place.
