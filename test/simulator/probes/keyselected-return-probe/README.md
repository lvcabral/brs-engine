# keyselected-return-probe

Checks which results of a custom keyboard's `keySelected(key)` interface function count as "handled" and
skip the default key handler, for several declared return types. Each case selects one key; an empty `text`
means the default handler was skipped.

## Results

Device: Roku Express 4K+, OS 16.1.4 (`device-trace.txt`). Engine: `engine-trace.txt`.

- On a component extending `DynamicCustomKeyboard`, `true` and `1` are both "handled", whether the function is
  declared `as boolean`, `as object`, `as dynamic` or `as integer`. `false` and `invalid` run the default
  handler. The engine matches.
- The device never calls `keySelected` on a component extending `DynamicKeyboard` or `DynamicMiniKeyboard`,
  so the key is typed. **The engine still calls it**: known difference.
- `callFunc` hands the caller a boxed value (`roBoolean`, `roInt`, `roInvalid`) for every declared type. **The
  engine boxes only `as object` results**: known difference.

## Running

```sh
ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   # writes device-trace.txt
ENGINE=1 ./run.sh                            # writes engine-trace.txt (after npm run build:cli)
```
