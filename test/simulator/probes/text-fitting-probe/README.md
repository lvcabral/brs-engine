# text-fitting-probe

Checks where a device cuts text that does not fit: single-line ellipsis, ScrollingLabel at rest,
long words broken across wrapped lines, and the ellipsized last line of a wrapped Label. Built for
issue #1390 (cut text between whole characters on every SceneGraph text-fitting path).

## Pages (Play advances)

1. A Label (top) and a ScrollingLabel with `repeatCount = 0` (bottom) at the same width (blue bar),
   for kerned capitals and a plain sentence at 200, 300 and 420 px.
2. Single-line Labels swept in 1 px steps through the widths where `Cafe...` (e without its
   accent) fits but `Café...` does not, with a decomposed é (e + U+0301, left) and a precomposed
   é (U+00E9, right). The console prints the device widths of both cuts.
3. A long unbroken word of é wrapped at 130, 210 and 290 px (top), and the same limited to
   `numLines = 2` (bottom), decomposed (left three) and precomposed (right three).

## Running

```bash
ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh
```

It sideloads the probe, screenshots each page into `device-page{1,2,3}.jpg` and writes the
`PROBE|` console lines to `device-trace.txt`. The `engine-page*.png` captures come from
`brs-cli text-fitting-probe.zip --ecp --snapshot` with Ctrl+S per page, and `engine-trace.txt` is
its console.

## Device findings (Roku Express 4K+, OS 16.1.4)

- A ScrollingLabel at rest is cut exactly where a Label of the same width is cut, kerned text
  included (page 1).
- The ellipsis never splits a base letter from its combining mark. At 123 px, where `Cafe...`
  measures 123 and fits, the decomposed row shows `Caf...`, like the precomposed row. `Café...`
  appears from 124 px, its full width (page 2, `device-trace.txt`).
- A long word wraps at the same places whether its é is decomposed or precomposed, so line breaks
  never split a cluster either. The `numLines = 2` last line is ellipsized between whole characters
  (page 3).

## Engine comparison

The engine matches each rule above. Its glyphs measure 1 to 3 px wider than the device's (`Café...`
is 125 against 124, `éééé...` 133 against 130), so a cut can land one character earlier at the
same width. This is a metrics difference, not a different rule. The 130 px `numLines = 2` row keeps
`ééé...` on the engine and `éééé...` on the device for that reason.
