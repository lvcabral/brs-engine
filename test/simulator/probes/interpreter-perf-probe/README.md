# Interpreter Perf Probe

Times common BrightScript operations in tight loops: what a game's per-frame code spends most of its time on. Each
case runs 100,000 iterations, three times, and prints the time.

| Case | What it times |
| --- | --- |
| `loop` | An empty `for` loop. |
| `local` | Arithmetic on local variables. |
| `fieldRead` / `fieldWrite` | Reading two fields of an AA / writing one. |
| `functionCall` | Calling a function with one argument. |
| `methodCall` | Calling a method of an AA that reads `m`. |
| `nativeCall` | `arr.Count()` and `Abs()`. |
| `newObject` | Creating a three-field AA literal. |
| `vectorMath` | A cross product of two `{x, y, z}` AAs: a call, six field reads each, and a new AA. |

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

For brs-desktop, pack it with `./pack.sh` and sideload the zip.

`device-trace.txt` is a Roku Ultra 4850CA on OS 16.0.4. Engine results are in the PRs that change the
interpreter, since each one moves them.
