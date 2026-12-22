# Field Append Probe

Settles two points `field-coercion-probe` left open (#1389): what a `Poster` notifies when its `uri` is cleared or fails
to load, and what `node.append()` does with the fields a node has.

- **posters** (`PROBE|po|`): observes `uri`, `loadStatus`, `bitmapWidth`, `bitmapHeight` and `bitmapMargins` while a new
  `uri` is written to loaded and failed Posters. Each event line also shows what the fields read at that moment.
- **sweep** (`PROBE|ap|`): 35 values written to a field of each of 18 types through `append` and `update`, then some
  built-in fields.
- **added** (`PROBE|ad|`): `append` and `addFields` with an AA and with a node, over existing and new fields.

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` sideloads the probe and writes `device-trace.txt`. Engine:
`brs-cli --root test/simulator/probes/field-append-probe` (the app stays open after `PROBE|done`).

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-21)

**Poster.** Every new `uri` notifies `loadStatus` "loading", then `bitmapWidth` 0, `bitmapHeight` 0 and `bitmapMargins`,
whether the load then works or not. A load that works notifies the new size, even one equal to the previous image's, then
"ready". A failed one notifies no other size, then "failed". A Poster with no size before notifies no 0. A rejected `uri`
(`"1.png"`) notifies nothing.

**`append`** never writes a field the node has, of any type, even with a value of the right type. It only adds the missing
fields of an AA, with the type of their value (`invalid` adds none). Given a node, it does nothing.

**`addFields`** does the same, and returns false for a node.

## What still differs in `engine-trace.txt`

- `addFields` overwrites a field the node already has, `id` included, and notifies its observers. See #1415.
- `uri = ""` notifies `uri` last on a device, after "failed". The engine notifies it before the load, as for any `uri`.
- The engine loads images synchronously, so the events after "loading" come in the same step.
- `getFieldTypes()` calls an added AA field "associativearray" on a device, "assocarray" in the engine.
- The `update` lines follow `field-coercion-probe`; see its README.
