# ZoomRowList Decoration Probe

How a ZoomRowList feeds and layers its `rowDecorationComponentName` instances. The decoration prints every field
the list writes. The list has `wrap=false`, 200 px rows that zoom to 320 px, and an opaque decoration that overlaps
the focused item.

## Run

```
./pack.sh
curl --digest -u rokudev:<pw> -F mysubmit=Install -F archive=@zoomrowlist-decoration-probe.zip http://<ip>/plugin_install
ROKU_IP=<ip> ROKU_PASS=<pw> ./drive.sh      # device: trace + screenshots
ENGINE=1 ./drive.sh                         # engine, after npm run build:cli
```

Set `bs_const=resizeSteps=true` in the manifest to run the in-place item removal steps instead.

Committed: `device-trace-os16.1.txt` (Roku Express 4K+, OS 16.1.4), `engine-trace.txt`, `device-down1.jpg` (at rest)
and `device-hold-Right.jpg` (Right held).

`device-trace-resize-os16.1.txt` and `device-drop7.jpg` are the `resizeSteps` run.

The device killed the app (`EXIT_SYSTEM_KILL`) right after the `after-swap` title write, so its trace has no
`retitled` or `jump30` records.

## Findings (device, OS 16.1.4)

-   **The focus ring at rest is drawn over the decorations**, the next row's included (`device-down1.jpg`). No ring
    is visible in the shot taken while Right is held.
-   **`rowContent` is written last**, after `rowFocusPercent` and `rowHeightPercent`. The reference lists it before them.
-   **`rowFocused` and `rowCounterText` stay within the row's items**: new content with 3 items per row turned column
    7 into `rowFocused=2`, "3 of 3".
-   **A row that loses its focused item in place goes back to column 0**, with the ring on its first item and
    "1 of 7", and OK selects `[1,0]`. `rowItemFocused` isn't published and still reads `[1,7]`. At column 7, cutting
    the row to 10 or 8 items keeps the column; cutting it to 7 resets it.
-   **A row title changed from inside its own `rowContent` notification is delivered** (`nested-done`).
-   **A replaced component gets no more `rowContent`**: after `["DecoB"]`, only DecoB sees the next title.
-   The row being left ends at `rowFocusPercent` ~0.00008.

The engine matches these, and lands the row being left on exactly 0, as it does for items.

## Differences left in the engine

-   The row left above the focus keeps `height=320` and `rowHeightPercent=1` on the device, consistent with
    `remainZoomedAboveFocus="focusIsAtTop"`. The engine doesn't implement that field: the row shrinks to 200 and 0.
-   The device keeps the focus on `[1,2]` when new content is assigned; the engine resets it to row 0.
-   The device creates a new decoration when a row's content changes, and one for a row below the window. The engine
    updates the instance it has, and creates one when the row is first drawn.
-   The device shows the row counter with `showRowCounter` unset; the engine hides it.
-   `getParent()` is a `Group` on the device and the ZoomRowList in the engine.
