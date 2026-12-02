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
| `vectorMath` | A cross product of two `{x, y, z}` AAs, then summing the result: a call, 15 field reads, and two new AAs (one operand and the result). |

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

For brs-desktop, pack it with `./pack.sh` and sideload the zip.

`device-trace.txt` is a Roku Ultra 4850CA on OS 16.0.4. `engine-trace.txt` is a baseline from the CLI (development
build, Node.js 22.20, Apple M4) as of PR #1374. Timings depend on the machine, so compare engine builds by running both
on the same one; the PRs that change the interpreter have their own before/after numbers.
