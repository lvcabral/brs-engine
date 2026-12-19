# Native Call Scope Probe

What a call to a built-in function leaves behind:

-   **Temporary arguments** (`temp`, `textures`): 100 bitmaps of 1280x720 each for a bitmap made in the call's
    arguments, a region made there over a short-lived sheet, and an array made there around a short-lived bitmap.
    The host reads the texture memory from ECP `query/r2d2-bitmaps` after each case.
-   **Observer callbacks** (`m`, `locals`, `held`): the `m` a callback gets when a component function or an object's
    method called `observeField`, whether its variables outlive a run, and whether bitmaps the component holds still
    have their pixels after 20 runs.
-   **Dispatch cost** (`time`): 20,000 field writes without and with an observer.

## Run

```bash
ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh     # writes device-trace.txt
./run-engine.sh                                 # after npm run build:cli; writes engine-trace.txt
```

## Results (2026-12-02, Roku Express 4K+ 3941X, OS 16.1.4)

-   Every temporary is released: no `CreateObject` fails, and the texture memory returns to where it started. The
    device keeps the source of a draw until the queue is flushed, so each pass calls `SwapBuffers()` (without it the
    device ran out of texture memory after 21 bitmaps).
-   A callback's `m` is the component's, whoever called `observeField`.
-   A callback's variables start uninitialized on every run, and the objects they pointed to stay intact.

The engine matches on all of these. `SetFieldObserved` takes 743 ms on the device and about 125 ms in brs-cli.
