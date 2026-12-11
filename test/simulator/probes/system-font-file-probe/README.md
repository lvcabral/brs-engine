# System Font File Probe

Checks what a device draws for the system font names in a `Font` node's `uri`, a `SimpleLabel`'s `fontUri` and a
`MultiStyleLabel` style's `fontUri`. It covers the variable-size names (`font:SystemFontFile`,
`font:BoldSystemFontFile`), the fixed-size names (`font:MediumSystemFont`, …), letter case, unknown names, and a
`Font` without a `size`. Written for #1392 (a `Label` with a `font:SystemFontFile` Font child drew no text).

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` sideloads the probe, writes `device-trace.txt` from the console
and saves a screenshot as `device-screen.jpg`.

Engine:

```bash
brs-cli --root test/simulator/probes/system-font-file-probe
```

Output format: `PROBE|<id>|uri=<Font.uri>|size=<Font.size>|w=<width>|h=<height>` for `Label` cases,
`PROBE|<id>|fontUri=…|fontSize=…|w=…|h=…` for `SimpleLabel` cases, read from `boundingRect()` one second after the
scene shows. The `xml*` and `sl*` cases are declared in XML. The `dyn*` cases create the `Font` in BrightScript. The
`ref*` cases are fixed system fonts set by name on the `font` field. `fileAt*` cases use the variable-size names at
the size of the matching `ref*` font.

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-11)

- `font:SystemFontFile` and `font:BoldSystemFontFile` in a `Font.uri` draw the regular and bold system families at the
  node's `size`. At the size of `MediumSystemFont` (36 FHD), `font:SystemFontFile` measures exactly like it, and
  `font:BoldSystemFontFile` like `MediumBoldSystemFont`. `uri` reads back as written.
- The `font:` prefix is case-sensitive and the name after it is not: `font:systemfontfile` and `font:SYSTEMFONTFILE`
  work, `Font:SystemFontFile` and `FONT:SYSTEMFONTFILE` draw nothing.
- A fixed-size name in `Font.uri` (`font:MediumSystemFont`, `font:LargeBoldSystemFont`, `font:SMALLESTSYSTEMFONT`)
  draws that font at its own size. The node's `size` is ignored, but it still reads back as set.
- An unknown name (`font:NoSuchFontFile`) draws nothing and measures 0x0, without a warning.
- Setting a `Label`'s `font` field to the string `"font:SystemFontFile"` (dot assignment or XML attribute) leaves it
  `invalid`, like any other name that is not a fixed system font.
- A `Font` without a `size` reads back `size=1` and draws nothing (as in `font-invalid-probe`).
- `SimpleLabel`: `fontSize` defaults to 24. With a variable-size name the label draws at `fontSize`. A fixed-size name
  ignores `fontSize`. Without a `fontUri` it draws the system default font (the same as a `Label`'s default) and
  ignores `fontSize`.
- `MultiStyleLabel` styles with the variable-size names honor each style's `fontSize`.

Before the fix, the engine drew nothing for every `font:` name in a `Font.uri`. `SimpleLabel` and `MultiStyleLabel`
drew the variable-size names as `MediumSystemFont` and ignored `fontSize`. A `SimpleLabel` without a `fontUri` drew
at `fontSize`, and `fontSize` defaulted to 0.

The engine now matches these rules. `engine-trace.txt` still differs from the device in the font metrics (the engine's
glyphs measure 1-3 px wider or narrower), in a `Label`'s default font size (34 on a device, 36 in the engine) and for
a `Font` without a `size` (the engine draws it at the default size).
