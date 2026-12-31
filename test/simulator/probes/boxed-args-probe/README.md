# boxed-args-probe

Runs built-in features with plain values and with the same values boxed (`Box(5)`, `Box("abc")`), the form
`callFunc` returns for integers and strings.

## Results

Device: Roku Express 4K+, OS 16.1.4 (`device-trace.txt`). Engine: `engine-trace.txt`.

- On the device, the `plain` and `boxed` lines are identical in every case. The engine matches since PR #1428.
- Older engine differences, the same for plain and boxed values: the number of an error thrown with only a message
  (the device gives 40) and the message of one thrown with an unknown number, `count()`/`capacity()` of a `dim`
  array, `roBitmap.getName()` (engine only), the size of this image with `loadWidth`/`loadHeight`, and the codec list
  of the CLI.

## Running

```sh
ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   # writes device-trace.txt
ENGINE=1 ./run.sh                            # writes engine-trace.txt (after npm run build:cli)
```
