# dim-probe

What an array made by `dim` holds, how `roArray`, `roByteArray` and `roList` enumerate (`IsNext`/`Next`) while they
change, and `Join` with entries never set.

## Results

Device: Roku Express 4K+, OS 16.1.4 (`device-trace.txt`). Engine: `engine-trace.txt`.

- `dim` fills only the outer dimensions; the last one is empty with the capacity reserved.
- A fractional maximum index is truncated (`dim f[2.9]` has capacity 3, `dim t[-0.5]` has 1). A negative one throws
  error 8.
- The enumeration of a `roArray` or `roByteArray` is an index that needs no `Reset` to start and stays at the old
  length when it ends. Entries added there by `Push`, `Append`, an index write (holes included) or new contents
  (`FromHexString`, `FromAsciiString`) resume it at the first new entry (`*.ended.push`: `8,9`). `Clear` sets it to 0.
- On `roByteArray`, `Pop`, `Shift`, `Delete` and `Unshift` set it to 0, also after it ended.
- On `roArray`, `Pop` and `Shift` keep it (`ended.popPush`: nothing, `ended.popPush2`: `9`). `Delete` and `Unshift`
  move it so it stays on the same element, with one exception: `Unshift` keeps the index when it is on the last of
  several entries, so the entry before it is read again (`unshift.false.3`: `3,4`).
- A `roList` enumerates only after `Reset`, and adding entries never resumes an enumeration that ended.
- `Join` returns an empty string if any entry was never set.

The engine trace matches the device.

`test/e2e/resources/components/dim-array.brs` runs the same `source/cases.brs` and pins the device output.

## Running

```sh
ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   # writes device-trace.txt
ENGINE=1 ./run.sh                            # writes engine-trace.txt (after npm run build:cli)
```
