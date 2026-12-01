# Region Tint Perf Probe

Times tinted draws of regions from one atlas `roBitmap`, the way a game draws sprite frames out of an atlas. Each
case calls one setting before every draw. None of these settings change any pixels:

- `roRegion`: `SetPretranslation`, `Offset`, `SetScaleMode`, `SetWrap`, `SetAlphaEnable`
- `roBitmap`: `SetAlphaEnable`

Plain Draw2D, no SceneGraph.

Each case draws 400 tinted 64x64 regions of a 2048x1024 atlas into a 1280x720 bitmap, alternating two tints. It runs
three times and prints the time and an MD5 of the drawn bitmap's PNG. Every case draws the same pixels, so within one
engine build every MD5 must match. Across builds the MD5s must also match, which shows a change left the output
alone. The device's PNG encoder writes different bytes, so its MD5 is not comparable to the engine's.

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

For brs-desktop, pack it with `./pack.sh` and sideload the zip.

## Results (2026-12-01)

Roku Ultra 4850CA, OS 16.0.4; brs-desktop 2.7.0 (Electron 43) and brs-cli on an Apple Silicon Mac. Times are for 400
draws, as the median of 3 runs.

| Case | Roku Ultra | brs-desktop before | brs-desktop after | brs-cli before | brs-cli after |
| --- | --- | --- | --- | --- | --- |
| none | 3 ms | 4 ms | 5 ms | 6 ms | 5 ms |
| `SetPretranslation` | 3 ms | 2970 ms | 3 ms | 2153 ms | 4 ms |
| `Offset` | 4 ms | 2967 ms | 3 ms | 2128 ms | 4 ms |
| `SetScaleMode` | 3 ms | 2960 ms | 2 ms | 2133 ms | 3 ms |
| `SetWrap` | 4 ms | 2911 ms | 2 ms | 2141 ms | 3 ms |
| region `SetAlphaEnable` | 3 ms | 2909 ms | 2 ms | 2124 ms | 3 ms |
| bitmap `SetAlphaEnable` | 4 ms | 2943 ms | 2 ms | 2138 ms | 3 ms |

"Before" each of these settings marked every tinted copy of the whole atlas stale. Every tinted draw then read back
the 2M-pixel atlas, multiplied it and uploaded it again. The engine's MD5 is the same before and after, in every case.
