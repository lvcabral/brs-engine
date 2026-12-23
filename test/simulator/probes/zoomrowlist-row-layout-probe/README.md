# ZoomRowList Row Layout Probe

How a ZoomRowList sizes, fades and offsets its rows around the focus (`remainZoomedAboveFocus`, `fadeOutAboveFocus`),
and what new content does to the focus. Each case builds a new list and moves it with `animateToRow`. Every record
lists, per row, the decoration's `height`, `rowFocusPercent` (`fp`) and `rowHeightPercent` (`hp`), and the first
item's height and percents.

## Run

```
./pack.sh
curl --digest -u rokudev:<pw> -F mysubmit=Install -F archive=@zoomrowlist-row-layout-probe.zip http://<ip>/plugin_install
ROKU_IP=<ip> ROKU_PASS=<pw> ./drive.sh      # device: trace + screenshots
ENGINE=1 ./drive.sh                         # engine, after npm run build:cli
```

Set `bs_const=motionShots=true` in the manifest to take screenshots during long scrolls instead. The label at the top
shows the `currFocusRow` of the frame.

Committed: `device-trace-os16.1.txt` (Roku Express 4K+, OS 16.1.4), `device-trace-edits-os16.1.txt` (the `edit*` cases, from two runs),
`device-trace-observers-os16.1.txt` (the `band*` and `hook*` cases), `engine-trace.txt`, and the mid-motion shots
`device-fade.jpg` (`remainZoomedAboveFocus="never"`, row 3.18) and `device-fade-never.jpg` (row 6.9).

## Findings (device, OS 16.1.4)

- **Rows above the focus keep their zoomed height** by default: `hp` stays 1 while `fp` falls to 0. This is off with
  `never`, with a non-zero `itemClippingRect` top (unless `always`), and for rows that don't zoom. With `wrap`, a row
  loses its zoom once the move ends.
- **The row leaving the top fades with its focus**, unless `fadeOutAboveFocus` is `never` or the clip top is not 0. The
  focus ring keeps its size and opacity.
- **The focused row shows its counter when `showRowCounter` is unset.** While scrolling, both rows' counters fade with
  their focus.
- **With `rowItemYOffset`/`rowItemZoomYOffset` unset, items sit at the bottom of the row**: 60 px down for a 200 px row
  with 140 px items, 80 px for 320 and 240.
- **New content keeps the focused row and column**, or moves to the last ones left. It publishes `rowFocused`, then
  `rowItemFocused` if the list is focused. An unfocused list publishes `rowItemFocused` when it gains the focus.
  Clearing the content sets `currFocusRow` to -1 and the focus to `[0,0]`.
- **`animateToRow` goes straight to its row**, also on a wrapping list.
- **Rows edited in place (`edit*` cases): the focus follows its row**, at the edit and not at the next frame.
  - An insertion or removal above it publishes `rowUnfocused`, `rowFocused`, `rowItemFocused`. The remembered column
    belongs to the row index: `[2,5]` becomes `[3,0]`, and `[2,5]` again once the inserted row is removed.
  - Removing the focused row moves the focus to row 0. Replacing it, or editing below it, publishes nothing.
  - Moving a row with `insertChild` or `appendChild` acts as a removal, then an insertion.
  - Clearing all rows and adding the first one back publish nothing. A list left with one row publishes only
    `rowItemFocused`.
  - An unfocused list publishes the same, without `rowItemFocused` until it gains the focus.
  - During a scroll the row followed is the one at the top. If an edit shifts it, the scroll lands on its target
    (`rowUnfocused=-1`, `rowFocused`, `rowItemFocused`), then `rowFocused` and `rowItemFocused` report the followed row.
- **The row title never moves the items (`band*` cases).** They sit at the offset even when it is 0 and they overlap it.
- **Moves made by an observer of the focus fields (`hook*` cases):**
  - During a focus gain they work as usual: `animateToRow` scrolls, and both publish `rowUnfocused`.
  - When an edit shifts the focus at rest, a move made on `rowFocused` stands, and one made on `rowUnfocused` is dropped.
  - When an edit interrupts a scroll, a move made on the landing is dropped: the focus ends on the followed row.
  - After new content, `jumpToRow` on `rowFocused` stands.
- A decoration's parents are `Group`, then the ZoomRowList. An item has a `Row` in between.

The engine matches these, except for the parents of the items and the differences below.

## Differences left in the engine

- A write to a row's title makes the device create a second decoration for the row. The first one stays alive and both
  get every later change. The engine keeps one instance per row.
- The device creates a decoration for one row below the visible ones. The engine creates it when the row is drawn.
- `animateToRow` on the `rowFocused` of new content: the device lands at once and then returns to row 0. The engine
  scrolls to the row.
- A move made while `rowFocused` is being published reports `rowUnfocused=-1` on the device and the row left in the
  engine.
- When an edit removes the row a scroll is heading to, the device publishes the landing on the next frame. The engine
  publishes it at the edit.
- `insertChild` with a node that is already an earlier child: the device puts it at the given index, the engine one
  before it (case `editMove`, `["move",0,4]`). This applies to any node, and is
  fixed separately in #1420 (see `move-child-probe`).
- `animateToRow` to the row that already has the focus publishes nothing on the device. The engine publishes
  `rowFocused` and `rowItemFocused`.
- With a large enough negative `itemClippingRect` top, the device also draws the rows above the focus. The engine
  doesn't clip by `itemClippingRect` or draw those rows.
- With `wrap`, `remainZoomedAboveFocus="always"` and room above the focus, the row just above it stays zoomed at rest on
  the device (case `alwaysWrap`). The engine un-zooms it when the move ends.
- `jumpToRowItem` publishes `rowItemFocused` twice on the device, at the row's first item and then at the target. Within
  the focused row the device publishes no `rowFocused`; the engine does.
