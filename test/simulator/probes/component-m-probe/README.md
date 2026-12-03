# Component M Probe

How long a component's `m` and what it holds live, and which `m` each entry point of a component runs with
([issue #1384](https://github.com/lvcabral/brs-engine/issues/1384)).

-   `bitmap`: whether bitmaps stored in `m` by `init()` (of the scene, of the component it extends, inside an array,
    and of a child) still have their pixels in later field changes, and after `callFunc`, `roRenderThreadQueue`
    handlers and key events. It reads them with `GetPng()` directly: drawing an older bitmap into a new offscreen one
    in a later event usually didn't show up in the device's readback, although the bitmap was intact.
-   `callFunc`, `key|item`: a component's `m.name` before and after it calls a function of a sibling of the same type.
-   `leftover`: whether a handler's variable keeps its value for the next call.

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./drive.sh     # writes device-trace.txt
ENGINE=1 ./drive.sh                        # after npm run build:cli; writes engine-trace.txt
```

`drive.sh` answers the `PROBE|await|<Key>` lines with ECP keypresses.

## Results (2026-12-02, Roku Express 4K+ 3941X, OS 16.1.4, two identical runs)

Every bitmap stays intact, every call keeps its own component's `m`, and no variable outlives its call. The engine
matches. Before the fix it crashed on the first `GetPng()` after `init()`, `onKeyEvent` went on with the sibling's `m`
after the `callFunc`, and its variables kept their values for the next key.
