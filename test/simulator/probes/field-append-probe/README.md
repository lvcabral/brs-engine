# Field Append Probe

Settles two points `field-coercion-probe` left open (#1389): what a `Poster` notifies when its `uri` is cleared or fails
to load, and what `node.append()` does with the fields a node has. Extended for `addFields` (#1415).

- **posters** (`PROBE|po|`): observes `uri`, `loadStatus`, `bitmapWidth`, `bitmapHeight` and `bitmapMargins` while a new
  `uri` is written to loaded and failed Posters. Each event line also shows what the fields read at that moment.
- **sweep** (`PROBE|ap|`): 35 values written to a field of each of 18 types through `append` and `update`, then some
  built-in fields.
- **added** (`PROBE|ad|`): `append` and `addFields` with an AA and with a node, over existing and new fields. The passes
  below also run both.
- **built-in** (`PROBE|bi|`, `PROBE|un|`): fields a node has by its type, after reading them and with nothing read before.
- **touched** (`PROBE|to|`): a new ContentNode's `title` after each way to access a node.
- **other types** (`PROBE|ot|`): values of another type written to a new ContentNode's metadata.
- **redeclared** (`PROBE|rd|`): metadata an XML interface redeclares, at one level or two.
- **aliases** (`PROBE|al|`): `append` and `addFields` on an alias to a child's metadata, after each way to access it.
- **holders** (`PROBE|ho|`): how often a field holding the ContentNode notifies.
- **removeFields** (`PROBE|rm|`): what it removes and returns, then what `addFields` writes back.
- **task** (`PROBE|tk|`): a Task adds fields the render thread added after the Task took the nodes.
- **lists** (`PROBE|li|`): `addFields` on items a list has already drawn.

## Run

Device: `ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh` sideloads the probe and writes `device-trace.txt`. Engine:
`brs-cli --root test/simulator/probes/field-append-probe` (the app stays open after `PROBE|done`).

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-21)

**Poster.** Every new `uri` notifies `loadStatus` "loading", then `bitmapWidth` 0, `bitmapHeight` 0 and `bitmapMargins`,
whether the load then works or not. A load that works notifies the new size, even one equal to the previous image's, then
"ready". A failed one notifies no other size, then "failed". A Poster with no size before notifies no 0. A rejected `uri`
(`"1.png"`) notifies nothing.

**`append` and `addFields`** do the same, except that `addFields` returns true, or false for a node. They never write a
field the node has, of any type, even with a value of the right type, and don't notify it. That includes built-in and
`<interface>` fields nothing has written (`Label.text`, `id`). They only add the missing fields of an AA, with the type
of their value (`invalid` adds none). Given a node, they do nothing.

**A ContentNode's metadata** (`title`, `url`, ...) is missing until the app names the field: `hasField`, `doesExist`,
`getField`, a read, `observeField`, `addField` or any write makes it one the node has. Listing the node (`keys`, `count`,
`items`, `getFields`, `getFieldTypes`), cloning it, or a list drawing it doesn't. So `addFields({ title: "x" })` sets the
title of a new ContentNode, and does nothing after `node.title` is read. `doesExist` returns true for unset metadata.

**Redeclared metadata.** An XML interface that declares `title` replaces the metadata: its type, value and onChange
apply, and the node has the field. A component that extends that one and declares `title` again is a duplicate error, and
isn't created. An alias to a child's metadata makes it a field both nodes have, even before anything reads it.

**Holders.** A field holding the ContentNode notifies once for each field `append` or `addFields` adds.

**`removeFields`** removes every field named and skips the others. It always returns true, even for an empty array.
It removes metadata too: `title` is missing again.

**From a Task**, `addField`, `addFields` and `append` keep the value and type of a field the render thread already added.
The Task reads those, even when it asked for another type. `addField` always returns true, even for an unknown type.

## What still differs in `engine-trace.txt`

- A value of another type given for missing metadata creates the field with the value's type on a device
  (`addFields({ title: 5 })` makes `title` an integer). The engine keeps the declared type: it converts the value, or
  leaves the default.
- A component with a duplicate field is created without the rest of its fields. A device doesn't create it.
- `getFieldTypes()` calls a ContentNode's `url` "BrightScript::ScriptUrl" on a device, "string" in the engine.
- `removeFields` doesn't remove a ContentNode's metadata.
- `append` and `addFields` with a ContentNode's `id` notify a field holding it on a device, though `id` doesn't change.
- An AA's keys keep their case in the engine's `items()`; on a device a literal AA's keys are lowercase.
- `uri = ""` notifies `uri` last on a device, after "failed". The engine notifies it before the load, as for any `uri`.
- The engine loads images synchronously, so the events after "loading" come in the same step.
- `getFieldTypes()` calls an added AA field "associativearray" on a device, "assocarray" in the engine.
- The `update` lines follow `field-coercion-probe`; see its README.
