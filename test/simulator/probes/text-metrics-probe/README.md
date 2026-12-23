# Text Metrics Probe

Measures line heights and text widths for the system fonts and six app fonts, two of them with a line gap, and shows
how `ellipsizeOnBoundary` cuts a `Label`. Written for #1405.

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` writes `device-trace.txt` and `device-page{1,2}.jpg`.
Engine: `./engine.sh` runs `brs-cli` and writes `engine-trace.txt` and `engine-page{1,2}.png`.

`pack.sh` takes the app fonts from the engine's own font folders (Roboto, Metropolis, DejaVu Sans Condensed, Colon W01,
Komika Text, SF Cartoonist Hand). Output format:

- `PROBE|reg|<font>|lineHeight=…|ascent=…|descent=…|maxAdvance=…` and `PROBE|reg|<font>|<string>|w=…`: `roFontRegistry`,
  `GetOneLineHeight()`, `GetAscent()`, `GetDescent()` and `GetOneLineWidth()`, from `main.brs` before the scene starts.
- `PROBE|sg|<font>|<string>|w=…|h=…`: `boundingRect()` of a `Label` without a width. `three` is three lines with
  `lineSpacing` 0.
- `PROBE|cut|<case>|boundary or plain|…`: a `Label` in `MediumSystemFont` with `ellipsizeOnBoundary` on (left on the
  pages) and off (right).

## Results (Roku Express 4K, OS 16.0.4, 2026-12-23)

Line height:

- A line is ceil(ascent) + ceil(descent) + 1 pixels tall, and a line gap is not counted. This holds for every app font
  at 24 and 40 px, in a `Label` and in `GetOneLineHeight()`, also for Colon W01 (line gap 0.209 em: 25 px at 24 px,
  where round(lineHeight × size) gives 29). `GetAscent()` and `GetDescent()` are rounded up as well.
- The engine matches all 120 app-font heights and all 15 `roFontRegistry` metrics. The system font is a stand-in, and
  its heights are off by up to 3 px in 20 of 100 cases (`LargeSystemFont`).

`ellipsizeOnBoundary`:

- A boundary is a space, and the text is cut before it, or a hyphen, cut after it: "Well-known world-wide web" becomes
  "Well- ...". A comma is not a boundary, and neither is a no-break space (U+00A0): "BIG CITY\u00a0NIGHTS" becomes
  "BIG ...".
- The spaces before the cut become one space before the ellipsis ("BIG CITY    NIGHTS" becomes "BIG CITY ...").
- With no boundary that fits, only the ellipsis is left, after the space: " ..." (`first`, `firstOnly`, `comma`). On
  wrapped text, this happens when the last line is part of a word too long for a line (`wrapFirst`, `wrapLastLong`).
- `boundingRect()` and `isTextEllipsized` are the same as without `ellipsizeOnBoundary`. The engine matches all 48.

Text widths, for a later change (not in #1405):

- With the app fonts, the device's widths are the sum of each glyph's advance, kerning included, each rounded down to
  whole pixels. With that rule, 90 of 96 `Label` widths and 97 of 105 `GetOneLineWidth()` widths match, all within
  2 px. The engine's current fractional advances match 17 and 8, up to 35 px off.
- The system font widths don't match either way: the bundled font is a different font from the device's.
- Cyrillic text in the system font and DejaVu is drawn wider on the device than its glyphs (`cyr`, `cyrMark`), not
  looked into yet.
