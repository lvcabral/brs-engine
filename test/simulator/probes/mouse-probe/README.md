# mouse-probe

Engine-only probe for the brs-engine mouse controls extension (lvcabral/brs-engine#1395). There is no
device counterpart: real Roku hardware has no mouse.

- `manifest` sets `mouse_controls=1` and `multi_key_events=1`.
- A red crosshair follows `roRemoteInfo.GetMouseMovement()`; a green square moves with WASD
  (keyboard `WD` remote, real key-down/key-up events).
- Mouse buttons are printed as `roUniversalControlEvent`s from `MS:1` (IDs 1114300-1114304).

Run it in the example web app (`npm start`), which enables mouse capture (`enableMouse: true`):
zip this folder and load it with the file button, click the display to capture the mouse, Esc to
release it.
