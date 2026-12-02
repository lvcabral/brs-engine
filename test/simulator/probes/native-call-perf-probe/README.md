# Native Call Perf Probe

Times calls to built-in functions and Draw2D methods in tight loops. There the cost of each call, more than the
drawing, adds up, the way it does in a game drawing thousands of small things a frame. Each case makes 100,000
calls, three times: `DrawRect`, `DrawLine` and `DrawObject` (an 8x8 bitmap) into a 256x256 bitmap, and
`roArray.Count()`.

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

For brs-desktop, pack it with `./pack.sh` and sideload the zip.

## Results (2026-12-01)

Roku Ultra 4850CA, OS 16.0.4; brs-desktop 2.7.0 (Electron 43) and brs-cli on an Apple Silicon Mac. Median of 3 runs.
"Before" made a sub-environment and defined each argument in it for every built-in call. "After" calls the
built-in directly.

| Case | Roku Ultra | brs-desktop before | brs-desktop after | brs-cli before | brs-cli after |
| --- | --- | --- | --- | --- | --- |
| `DrawRect` | 322 ms | 144 ms | 123 ms | 174 ms | 146 ms |
| `DrawLine` | 311 ms | 153 ms | 126 ms | 179 ms | 149 ms |
| `DrawObject` | 682 ms | 207 ms | 153 ms | 236 ms | 212 ms |
| `Count` | 33 ms | 80 ms | 71 ms | 85 ms | 77 ms |
