# Invalid Field Probe

Checks what a device does when an app assigns `invalid` to a SceneGraph field: what the field reads afterwards, how
many times an observer runs, and whether the node acts on the new value. Written for #1360 and #1381.

Two passes:

- **sweep** (`PROBE|sw|`): for every field of every built-in node type, plus fields declared in XML, added with
  `addField()`, and `ContentNode` metadata, writes a non-default value and then `invalid`. Format:
  `PROBE|sw|<node>.<field>|<type>|<default>|<after the value>|<after invalid>|n=<observer calls for invalid>`.
- **behave** (`components/behave.brs`): every way to write a field (`PROBE|set|`), and what nodes on screen do after the
  write (`PROBE|bh|`): poster image, label and list rects, list jumps, running timer, animation and task, button focus,
  aliases, and writes from a Task.

## Run

Device: `./pack.sh`, sideload the zip, then `ROKU_IP=<ip> ./drive.sh "skip=<list>"` writes `device-trace.txt`. The skip
list names the fields that kill the app (below), joined by `-`. To look for them again, run with a shorter list: the
last `PROBE|try|` line in the console is the field that killed it. `pass=behave` skips the sweep.

Engine: `brs-cli --root test/simulator/probes/invalid-field-probe` (the app stays open after `PROBE|done`).

The skip list used for `device-trace.txt`:

```
ButtonGroup.buttonsEx
Dialog.buttons
Dialog.focusButton
KeyboardDialog.buttons
KeyboardDialog.focusButton
KeyboardDialog.message
KeyboardDialog.text
PinDialog.buttons
PinDialog.focusButton
PinDialog.pin
ProgressDialog.buttons
ProgressDialog.focusButton
StandardKeyboardDialog.buttonsEx
StandardMessageDialog.buttonsEx
StandardPinPadDialog.buttonsEx
Video.drmHttpAgent
Video.mediaPlayerAgent
BusySpinner.uri
```

A device kills the app (`EXIT_SYSTEM_KILL`) while the probe writes these, either the sample value or `invalid`. The probe
doesn't tell which.

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-04)

`invalid` behaves like writing the **type's** default (not the default the field was declared with), or it is rejected:

| Field type | After `invalid` |
| --- | --- |
| integer, longinteger, float, double, time | 0 |
| boolean | false |
| string (`Label.text` and all `ContentNode` metadata, URLs included) | "" |
| color | -1 (opaque white) |
| floatarray, intarray, boolarray, stringarray | [] |
| colorarray | [-1] |
| timearray | [0] |
| node, array, assocarray | invalid |
| uri (built-in or declared by the app), vector2d, vector2darray, rect2d | rejected, keeps its value |
| built-in strings that only take some values (`horizAlign`, `loadDisplayMode`, `control`, `state`, ...) | rejected |
| built-in unsigned integers (`pinLength`, `maxTextLength`, `cursorPosition`, ...) | rejected |

- A grid's `numRows` and `numColumns` end at 1. The observer runs twice, so a 0 is stored and then clamped.
- The node acts on the stored value: `jumpToItem = invalid` and `animateToItem = invalid` move the focus to item 0,
  `focusButton = invalid` focuses the first button, and an emptied `rowHeights` goes back to `itemSize`.
- A rejected write leaves everything alone: a `Poster` keeps its image, `loadStatus` and bitmap size, and a running
  Timer, Animation or Task keeps running after `control = invalid`.
- A rejected write logs a type mismatch on every path. `setField()` returns `false` for it, `setFields()` returns `true`.
- Aliases follow the field they point to.
- The thread makes no difference (`added` lines): fields added with `addField()` by render or by a Task, on a node of either
  one or on a node in `m.global`, keep their declared type on both, so `invalid` gives the results above everywhere. A Task
  can also write 0.5 to a float or double that render set to 3.

The engine matches all of the above (`valueForInvalid` in `Field.ts`, `assignValue` in `Node.ts`). What still differs in
`engine-trace.txt`:

- Fields the engine declares with another type (`focusRow` and `focusColumn` are integers, `TimeGrid.jumpToTime` is a
  string, ...), so they reset to that type's default. `streamFormat` and `contentType` reset to "" and not to the
  device's "NONE" and 0.
- The observer of `numRows`/`numColumns` runs once.
- `setField()` with a value of another type: a device converts a numeric string for an integer field and returns
  `false` for a real mismatch. The engine rejects numeric strings too, and returns `true`. See #1389.
- `Poster.uri = ""` goes through "loading" to "failed" on a device, and to "none" in the engine. See #1389.
- Text sizes, grid outsets, and the `itemFocused` event a device repeats when a list's layout fields change.
