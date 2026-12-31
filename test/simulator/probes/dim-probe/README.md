# dim-probe

What an array made by `dim` holds, and how arrays enumerate (`IsNext`/`Next` without `Reset`) and `Join` once
written by index.

## Results

Device: Roku Express 4K+, OS 16.1.4 (`device-trace.txt`). Engine: `engine-trace.txt`.

- `dim` fills only the outer dimensions; the last one is empty with the capacity reserved.
- A fractional maximum index is truncated (`dim f[2.9]` has capacity 3, `dim t[-0.5]` has 1). A negative one throws
  error 8.
- An index write that grows a `roArray` or `roByteArray` starts an enumeration at the first new entry, holes
  included, also when the enumeration had ended. Overwriting an entry doesn't, and neither
  does the first index write to an empty `roList`, although it adds the entry.
- `Join` returns an empty string if any entry was never set.

The engine differs only in `byteSet`: an index write doesn't start the enumeration of a `roByteArray`.

`test/e2e/resources/components/dim-array.brs` pins the device output.

## Running

```sh
ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   # writes device-trace.txt
ENGINE=1 ./run.sh                            # writes engine-trace.txt (after npm run build:cli)
```
