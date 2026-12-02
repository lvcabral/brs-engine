# Screen Swap Perf Probe

Times `roScreen.SwapBuffers` on a double-buffered 1920x1080 `roScreen`. Each frame draws 8000 rects, some of
them translucent, so the frame takes longer than the frame rate cap and the cap's wait doesn't count as swap time.
It runs 120 frames three times and prints the average frame and swap times. Then it holds a fixed final frame for
10s, so screenshots of it can be compared between engine builds. Plain Draw2D, no SceneGraph.

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

For brs-desktop, pack it with `./pack.sh` and sideload the zip. Take a screenshot during the final frame from the
installer's Utilities page (or `plugin_inspect` with `mysubmit=Screenshot`).

## Results (2026-12-01)

Roku Ultra 4850CA, OS 16.0.4; brs-desktop 2.7.0 (Electron 43) and brs-cli on an Apple Silicon Mac. Times are
averages per frame, as the median of 3 runs.

| | Roku Ultra | brs-desktop before | brs-desktop after | brs-cli before | brs-cli after |
| --- | --- | --- | --- | --- | --- |
| frame | 69.2 ms | 35.0 ms | 29.0 ms | 42.2 ms | 40.8 ms |
| `SwapBuffers` | 18.0 ms | 6.1 ms | < 1 ms | 1 ms | 1 ms |

Before this change the browser read every frame back from the GPU with `getImageData`, copied it again with
`postMessage`, and the page uploaded it with `putImageData` and copied it once more with `createImageBitmap`. Now the
worker copies the frame on the GPU into an `ImageBitmap` and transfers it. brs-cli posts `ImageData` as before.

Screenshots of the final frame are identical before and after (1920x1080, every channel equal). So is a SceneGraph
scene with a translucent `Rectangle`.
