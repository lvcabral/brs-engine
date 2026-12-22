# Field Coercion Probe

Checks what a device does when an app writes a value of another type to a SceneGraph field, and what a `Poster` does
when its `uri` is cleared. Written for #1389.

Three passes, printed to the console:

- **sweep** (`PROBE|cv|`): 27 values (numeric and other strings, numbers of each type, booleans, `{}`, arrays, a node)
  written to a field of each of 18 types, added to a plain `Node` with `addField()`, through `node.f = x`, `setField`,
  `setFields` and `update`. Format: `PROBE|cv|<type>|<way>|<value>|ret=<returned>|<value after> <type()>|n=<observer calls>`.
- **posters** (`PROBE|po|`): `uri = ""` on a Poster that never had an image, on loaded ones with and without
  `failedBitmapUri`, on one that failed, and `uri = " "`. The screenshot `device-posters.jpg` shows what each draws.
- **extras** (`PROBE|ex|`): built-in `color`, `uri`, `translation`, `text` and `horizAlign` fields, and strings the sweep
  doesn't write (hex overflow, `"trueabc"`, array literals, `"1.png"`).

A type mismatch message printed by the device sits on the line before the `PROBE` line it belongs to.

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` sideloads the probe, writes `device-trace.txt` and takes the
screenshot. Engine: `brs-cli --root test/simulator/probes/field-coercion-probe` (the app stays open after `PROBE|done`).

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-20)

**Write paths.** Every path stores the same value (except `update` on a `node` field, below). Only the report differs:
`node.f = x` and `setField` log `Type mismatch`, and `setField` returns false; `setFields` returns true and neither it nor
`update` logs anything.

**A string written to a numeric, boolean, color, uri or array field** is read by the number at its start, like C's
`strtod`: `"12abc"` is 12, `"1 "` is 1, `"1e2"` is 100, `"1.5e1x"` is 15, `".5"` is 0.5. `0x`, `&h` and `#` start hex,
and `true`/`false` in any case, also at the start (`"trueabc"`), are 1 and 0. A string with no number at its start
(`""`, `" 1"`, `"abc"`, `"yes"`) is a type mismatch. Then, by type:

| Field type | Result |
| --- | --- |
| integer | truncated: `"1.5"` 1. Hex wraps to 32 bits (`"0xFFFFFFFF"` -1), decimal clamps (`"4294967295"` 2147483647) |
| longinteger, float, double | the number |
| time | the number, a negative one is 0; `""` is 0 |
| boolean | not 0 is true: `"1"`, `"-2"`, `"0x10"`, `"#FF0000"` are true; `"0"`, `"0.0"`, `"-0"`, `"false"` are false |
| color | hex is RGB, or RGBA with 8 digits (`"0x10"` 0x10FF, `"0x"` 255); decimal is the value (`"1"` 1). `true`/`false`, `"#"` and hex without a prefix (`"FF0000"`) are rejected |
| uri | **only a string that doesn't start with a number**: `"abc"`, `""`, `" 1"`, `"-"`, `"pkg:/1.png"`. `"1"`, `"0"`, `"1.png"`, `"true"`, `"#FF0000"` are rejected, and a Poster keeps its image |
| intarray, floatarray, boolarray, stringarray | a one-item array of the number (`stringarray`: `"0x10"` is `["16"]`, `"true"` is `["1"]`), or the array of a `"[...]"` literal (`"[1,2]"`) |
| array | `[1]`, `[1.5]`, `[true]` (a boolean stays one), or a `"[...]"` literal |
| string | the string as written |

Literal strings for the other types: `vector2d` takes `"[1,2]"` but not `"[1, 2, 3, 4]"` or `"[]"`, `rect2d` takes
`"[1, 2, 3, 4]"`, `assocarray` takes `"{}"`. Anything else is rejected.

**Numbers and booleans** convert to the field's type: integer, longinteger, float, double, boolean (not 0 is true),
string (`7` "7", `true` "1"), intarray, floatarray, boolarray (`[1, 2]` is `[true, true]`) and stringarray (`[1, 2]` is
`["1", "2"]`). `time` and `color` reject longinteger and boolean; `uri` and `array` reject both.

Built-in fields follow the same rules: `Rectangle.color` and `Label.color` behave like a declared color field, and
`Poster.uri` like a declared uri field.

**`Poster.uri = ""`** on a Poster with a `uri` (loaded or failed): `loadStatus` goes to "loading", then "failed", in the
same step. The bitmap size reads 0x0 and `failedBitmapUri` is drawn. On a Poster that never had a `uri`, or writing `""`
again, nothing happens and `loadStatus` stays. `uri = " "` also goes to "failed", a frame later. A failed load reports a
0x0 bitmap size while it draws `failedBitmapUri`.

## What still differs in `engine-trace.txt`

- Writing a value equal to the one held doesn't notify on a device for typed arrays (`boolarray`, `floatarray`, `intarray`,
  `stringarray`, `vector2d`), but does for `array`. The engine notifies for every array. See #1412.
- `update({ f: x })` on a `node` field: anything but a node or an AA clears it to `invalid` on a device. The engine keeps
  the node.
- A `color` field takes an AA or array on a device (`{}` and `[]` are 255, `[1, 2]` is 0x010200FF). The engine rejects
  them. See #1413.
- An `array` field takes `"{}"` as `[{}]` on a device.
- A negative integer written to a `time` field wraps to an unsigned millisecond count (`-2` reads 1.84467e+16), and a
  huge number saturates. The engine stores the number.
- Enum-like built-in strings (`Label.horizAlign`) store `""` for an unknown value and reject a boolean on a device.
- Defaults: `Label.color` reads -16843009 (0xFEFEFEFF) and an added `vector2d` reads `[0, 0]` on a device.
- The engine loads images synchronously, so a Poster reads "failed" or "ready" right after the write, not "loading".
- Bitmap sizes: the device scales them to the UI resolution (66.6667x40 for the 100x60 image in an HD app on FHD).
