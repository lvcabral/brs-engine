# ZoomRowList Defaults Probe

Where a ZoomRowList puts its rows and items when an app leaves some or all of the layout fields unset. Each case sets
only the fields in its name. A record lists the `item<r>` sub rects, the line height of `rowTitleFont`, and per row the
decoration's `height` (`r<r>a`) and the first two items' rects (`r<r>i<c>`).

## Run

```
ROKU_IP=<ip> ROKU_PASS=<pw> ./run.sh fhd    # or hd; writes out/trace-<res>.txt
ENGINE=1 ./run.sh fhd                       # engine, after npm run build:cli
```

Committed: `device-trace-{fhd,hd}-os16.1.txt` (Roku Express 4K+, OS 16.1.4) and `engine-trace-{fhd,hd}.txt`.

On the device an item's `sceneBoundingRect` is relative to its row, so `y` is the item offset. In the engine it is the
scene position. The `item<r>` sub rects lay out every row at its zoomed size on the device.

## Findings (device, OS 16.1.4)

- **An unset `rowHeight`/`rowZoomHeight` is the item height plus a band** for the title and counter: the tallest line
  height of the ones shown, plus 9 px unzoomed and 21 px zoomed in FHD (6 and 14 in HD). There is no band when both are
  off for the row. Empty titles and the title and counter offsets don't change it.
- **An unset item offset is `rowHeight - itemHeight`**, negative when the items are taller than the row.
- Explicit row heights are used as they are, even when the items don't fit.
- Default item heights: 204 and 321 (FHD), 136 and 214 (HD).
- `spacingAfterRow` defaults to 42 (FHD) or 28 (HD), also when set to 0. Negative values are used.
- **`spacingAfterRowItem` scales with the item height**: 20 px between 50 px items becomes 40 px at 100 px, whatever
  the row heights are. Values of 0 and below are used. Measured from a screenshot, not part of the trace.

- **Items are cut at the row's left edge, and items, titles and decorations at the top of the list**, at rest too. A
  negative `itemClippingRect` top moves the top cut up by as much. `device-clip.jpg` shows it, left to right: items
  taller than their row, items as tall as their row, `itemClippingRect` `{-10,-30,180,400}`, a title at `[0,-60]` and a
  decoration drawn from -60. Every item draws 20 px outside its left and top. `clip/` holds that app's scene and
  components, to use in place of the ones in `components/`, with `ui_resolutions=hd`.
- A row whose top is below the screen isn't drawn, even when its items would reach into view (`device-clip.jpg`: row 4).

The engine doesn't cut by the other sides of `itemClippingRect`. It matches the rest, except that its system font lines are 1 or 2 px shorter, and so is the band.
The device's `item<r>` sub rects are 1536 px (FHD) or 1024 px (HD) wide by default; the engine's default `rowWidth` differs.
