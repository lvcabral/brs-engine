# Poster DisplayMode Probe

Checks what a device stores in `Poster.loadDisplayMode` and how the stored value draws. It writes the field on
every path, counts observer calls, and redeclares built-in fields in XML `<interface>`. Written for #1361 / PR #1382.

Each line is `PROBE|<group>|<case>|...`, with string values printed between `[ ]`:

- `rd`: a runtime write and what reads back (casing, whitespace, unknown values, a boxed `roString`).
- `path`: `setField`, `setFields`, `update`, `clone`, and XML attributes on `<Poster>` children (`xml`).
- `ob`: observer calls on a Poster for each write in a sequence, with the event data.
- `al`: an `AliasHost` whose interface fields alias child Posters' `loadDisplayMode`. It reads the aliased
  defaults, then counts observers on both the alias and the child field for each write.
- `ext`: components that extend Poster, Label or Group and redeclare built-in fields (value, type, `onChange`).
  `controlCalls` is a control: an `onChange` on a field the component declares itself.
- `ai`: `AnimatedImage.loadDisplayMode`, for reference.
- `task`: writes from a Task thread and what the Task and then render read back.
- `vis`: the boxes on screen, a wide 240x60 image in 120x120 Posters: read-back value, `loadStatus` and bitmap size.

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` writes `device-trace.txt`, `device-errors.txt` (warnings in
the console, empty when there are none) and `device-page.jpg`.

Engine: `brs-cli --root test/simulator/probes/poster-displaymode-probe` (the app stays open after `PROBE|done`).
`engine-page.png` was taken with `--snapshot` (see `text-fitting-probe` for the scripted Ctrl+S).

## Findings (Roku Express 4K+, OS 16.1.4)

- The value is stored lowercase with **every** whitespace character removed: `" scaleToFit"`, a tab, a trailing
  newline and `"scale to fit"` all read `scaletofit`. `scaleToFill` is an option (`scaletofill`, drawn stretched
  like `noscale`). Anything else, including `fill`, `zoom` and `scaleToFitX`, reads `""` and draws like `noscale`.
  A rejected write clobbers a valid one. The default is `noscale`.
- Every write path stores the same value: runtime, `setField`/`setFields`/`update`, XML attributes, `clone`,
  aliased defaults, and Task writes (both the Task and render read the normalized value).
- An observer runs only when the **normalized** value changes (`ScaleToFit` then `SCALETOFIT` notifies once), and
  gets the normalized value. A write through an alias notifies the alias and the child field once each.
- A `<field>` that redeclares a built-in field is **ignored**, with no error: its value (a redeclared
  `loadDisplayMode` reads `noscale`, `opacity` stays 1, `width` 0, Label `horizAlign` `left`), its type (a
  boolean redeclared as a string stays a boolean) and its `onChange` (never runs). Fields declared after it are
  still added.
- `AnimatedImage.loadDisplayMode` follows the same rules, with a `noscale` default. The engine doesn't apply them
  yet: it defaults to `scaleToFit` and stores the raw string.
- Unrelated to the display mode: the device reports `bitmapWidth`/`bitmapHeight` as 160x40 for the 240x60 image
  in this HD app, while the engine reports 240x60.

`engine-trace.txt` matches `device-trace.txt` except for the `ai` lines, the bitmap sizes, and line `rd|10`, where
the device console prints the tab as spaces.
