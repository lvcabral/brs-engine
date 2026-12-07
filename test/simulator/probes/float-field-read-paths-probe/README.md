# Float Field Read Paths Probe

Checks the `type()` of the members of `rect2d`, `vector2d`, `floatarray` and `vector2darray` fields set from whole
numbers, on a real Roku vs. brs-engine, through every way an app can read them (issue #1359, PR #1380).

The fields are `r`, `v`, `fa` and `va` added with `addField`, plus the built-in `translation`, `scale` and
`clippingRect` of a `Group`. Each line is `PROBE|<path>|<field>|<member types>`:

| Path | How the value is read |
| --- | --- |
| `render.direct` | `node[field]` in the scene's `init()` (render thread); `r(array)` sets the rect2d from `[1, 2, 3, 4]`. |
| `render.getField` | `node.getField(field)` |
| `render.getFields` | `node.getFields()[field]` |
| `render.type3` | `type(x, 3)` of a member, direct and via `getFields()`; `literal` compares a Float literal with `box(1.5)`. |
| `fn.getData` | `event.getData()` in a function-name observer |
| `port.getData` | `msg.getData()` from an `roMessagePort` observer in `Main` (main thread, its own `Node`) |
| `task.direct`, `task.getFields` | The same render-owned node read in a `Task` |

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # npm-linked brs-cli, after npm run build:cli; writes engine-trace.txt
diff <(sort -u device-trace.txt) <(sort -u engine-trace.txt)
```

Lines from the Task interleave with the others, so compare sorted. `engine-trace-before.txt` is the engine before
the `rect2d` members were boxed (captured before the `render.type3` lines were added).

## Results (Roku Express 4K+, OS 16.1.4, 2026-12-06)

- The device reports `roFloat` for every member on every path, the Task thread included.
- `type(x, 3)` is `roFloat` too: the members are real `roFloat` objects, not legacy Float literals (which report
  `Float` there), so the engine stores them boxed.
- Before the fix, `getData()` and `getFields()` gave `Float` for `rect2d` members (`r` and `clippingRect`): the
  stored members were unboxed and only a direct read boxes a copy. The engine now stores them boxed.
- Still different in a Task: fields added with `addField` read back as `roInt`, and `getFields()` gives
  `roInteger` for every field, because values that cross threads lose their Float type.
- A Task `functionName` of `run` (the name of the global `Run()`) works on the device; the engine refuses to
  create a function with that name, so the probe uses `runProbe`.
