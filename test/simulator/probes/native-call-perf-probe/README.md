# Native Call Perf Probe

Times calls to built-in functions and Draw2D methods in tight loops. There the cost of each call, more than the
drawing, adds up, the way it does in a game drawing thousands of small things a frame. Each case makes 100,000
calls, three times: `DrawRect`, `DrawLine` and `DrawObject` (an 8x8 bitmap) into a 256x256 bitmap,
`roArray.Count()`, and `DrawObject` with an `roRegion` made in the call's arguments (`DrawTempRegion`).

`native-call-scope-probe` checks what these calls leave behind.

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

For brs-desktop, pack it with `./pack.sh` and sideload the zip.

## Results (2026-12-02)

Median of the 3 runs in each trace. "Before" made a sub-environment and defined each argument in it for every
built-in call. "After" calls the built-in directly, holding a reference to each object argument during the call.

| Case | Roku Ultra | Roku Express 4K+ | brs-cli before | brs-cli after |
| --- | --- | --- | --- | --- |
| `DrawRect` | 322 ms | 429 ms | 212 ms | 181 ms |
| `DrawLine` | 311 ms | 440 ms | 212 ms | 184 ms |
| `DrawObject` | 682 ms | 911 ms | 292 ms | 252 ms |
| `Count` | 33 ms | 47 ms | 102 ms | 97 ms |
| `DrawTempRegion` | not run | 1324 ms | 379 ms | 326 ms |

-   Roku Ultra 4850CA, OS 16.0.4: `device-trace.txt`
-   Roku Express 4K+ 3941X, OS 16.1.4: `device-trace-express4k.txt`
-   brs-cli on an Apple Silicon Mac: `engine-trace-before.txt` and `engine-trace.txt`

brs-desktop 2.7.0 (Electron 43), measured on 2026-12-01 before the object arguments were referenced (no trace):

| Case | before | after |
| --- | --- | --- |
| `DrawRect` | 144 ms | 123 ms |
| `DrawLine` | 153 ms | 126 ms |
| `DrawObject` | 207 ms | 153 ms |
| `Count` | 80 ms | 71 ms |
