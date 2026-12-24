# Remote Control Simulation

The `brs-engine` simulates the Roku remote control, offering customizable mapping and extendable capabilities. The browser libraries support **Keyboard** and **Game Pad** simulation, with the default mapping detailed in the section below. It is also possible to [customize the control buttons mapping](./customization.md#control-mapping) and [enable multi-key support](./customization.md#app-manifest) using a special `manifest` entry.

If you want to create your own control simulation, such as a touch screen control, you can use the [Engine API](./engine-api.md) methods `sendKeyDown`, `sendKeyUp`, and `sendKeyPress`.

When [running under the CLI](./run-as-cli.md) in a terminal (TTY), the keyboard acts as the remote control directly on the main thread while the app runs on a worker thread — see the [keyboard table](./run-as-cli.md#controlling-the-app) in the CLI guide. The NodeJS `brs.ecp.js` library additionally supports sending commands via the [Roku ECP API](https://developer.roku.com/dev/docs/external-control-api) from other devices on the network (`--ecp` option).

## Keyboard and Game Pad Control Reference

The default mapping of the keyboard and game pads to Roku remote control is described below:

| Keyboard           | Game Pad     | Roku Control | Description                                                                              |
| ------------------ | ------------ | ------------ | ---------------------------------------------------------------------------------------- |
| Esc or Del         | 1            | Back         | Return to the previous screen, some apps will close at the main menu.                    |
| Home or Shift+Esc  | 9            | Home         | Close the currently loaded app.                                                          |
| Arrow Keys         | Joys & D-Pad | D-Pad        | Directional controls to navigate on menus and control games.                             |
| Backspace          | 2 or 4       | Replay       | Instant replay button.                                                                   |
| Enter              | 0            | OK           | Select button.                                                                           |
| Insert or Ctrl+8   | 5 or 16      | Info         | Information/Settings button                                                              |
| PageUp or Cmd+⬅️   | 6            | Rewind       | Reverse scan button.                                                                     |
| PageDown or Cmd+➡️ | 7            | Fast Forward | Forward scan button.                                                                     |
| End                | 3 or 8       | Play/Pause   | Play/Pause button.                                                                       |
| Ctrl+A             | 10           | A            | A game button.                                                                           |
| Ctrl+Z             | 11           | B            | B game button.                                                                           |
| F10                | 17           | Volume Mute  | Button to toggle the simulator audio mute on/off.                                        |
| Letters & digits   | n/a          | Text input   | Any other printable key is sent as a literal `lit_<char>` key, used by keyboard dialogs. |

**Note:** There are mappings not listed above, specific for MacOS or Windows, please look at the file [`src/api/control.ts`](../src/api/control.ts) for details.

<p align="center">
<img src="./images/remote-mapping.png"/>
</p>

## Multiple Controllers Support

> [!WARNING]
>
> **Experimental — simulator only.** Multiple-controller support (the `multi_controllers=1` manifest
> entry, the expanded button map, and the `GetValue()` analog extension below) exists only in
> `brs-engine`'s simulated remote control; it has no equivalent on real Roku hardware. This API is
> still evolving and **may change in future engine versions** without following normal deprecation
> timelines — avoid depending on it for anything beyond development/testing convenience, and expect
> to revisit call sites that use it as the feature matures.

With the [`multi_controllers=1` manifest entry](./customization.md#multiple-controllers-support) enabled, connected game pads get an expanded digital button map beyond the table above:

| Game Pad Button | Roku Control | Description                           |
| --------------- | ------------ | ------------------------------------- |
| X               | X            | Face button, sent as key code 24.     |
| Y               | Y            | Face button, sent as key code 25.     |
| L1              | L1           | Left shoulder button, key code 26.    |
| R1              | R1           | Right shoulder button, key code 27.   |
| L2              | L2           | Left trigger (digital), key code 28.  |
| R2              | R2           | Right trigger (digital), key code 29. |

The right analog stick is **not** aliased to the D-pad in this mode (unlike the default mapping, where both sticks send the same directional keys) — it is only available through the analog extension below. Use `setCustomExtendedPadButtons()` (see the [engine API documentation](engine-api.md)) to remap any of these buttons.

### Analog Controller Values (brs-engine extension)

> [!IMPORTANT]
>
> `GetValue()` on `roUniversalControlEvent` has **no equivalent on real Roku hardware** — `roUniversalControlEvent` is a digital-only interface on an actual device. This is a brs-engine-only extension for simulating analog game controllers, only populated when `multi_controllers=1` is set in the app manifest.

Since `GetValue()` doesn't exist on older brs-engine versions (or on a real Roku device), calling it
unconditionally can throw on a runtime that predates it. `roRemoteInfo.hasFeature()` carries a
matching capability flag, `"multi_controllers"`, that's `true` whenever this method is available on
the running engine — independent of whether the app's own manifest currently sets
`multi_controllers=1`. Apps that call `GetValue()` should check it first and fall back to digital
input (`IsPress()`) when it's `false`:

```brightscript
ri = CreateObject("roRemoteInfo")
hasAnalogSupport = ri.HasFeature("multi_controllers", 0)
' ...
if hasAnalogSupport
    value = event.GetValue(axis)
end if
```

When `multi_controllers=1` is enabled, `roUniversalControlEvent` gains an additional method:

```brightscript
value = event.GetValue(axis) ' axis: Integer, returns: Float
```

`axis` selects which analog input to read:

| Axis | Constant     | Range   | Description                |
| ---- | ------------ | ------- | -------------------------- |
| 0    | LeftX        | -1 to 1 | Left stick, horizontal     |
| 1    | LeftY        | -1 to 1 | Left stick, vertical       |
| 2    | RightX       | -1 to 1 | Right stick, horizontal    |
| 3    | RightY       | -1 to 1 | Right stick, vertical      |
| 4    | LeftTrigger  | 0 to 1  | L2 analog trigger pressure |
| 5    | RightTrigger | 0 to 1  | R2 analog trigger pressure |

For an event generated by a digital button or the D-pad (or when `multi_controllers` is off, or the event's remote isn't a tracked game pad), `GetValue()` falls back to `1.0` on a press and `0.0` on a release, matching `IsPress()` — so apps can call `GetValue()` unconditionally without special-casing digital events.

## Mouse Controls

> [!WARNING]
>
> **Experimental — simulator only.** Mouse controls (the `mouse_controls=1` manifest entry, the `MS`
> remote, the mouse button codes and `roRemoteInfo.GetMouseMovement()`) exist only in
> `brs-engine`; there is no equivalent on real Roku hardware. This API **may change in future engine
> versions**.

Games can use the mouse for mouselook, with the keyboard (the normal `WD` remote, with key-down and key-up events) for WASD movement. Both sides opt in:

-   The **host** enables mouse capture with the `enableMouse: true` option of `initialize()` or `setControlMode({ mouse: true })` (see the [engine API](engine-api.md)).
-   The **app** adds `mouse_controls=1` to its `manifest`. Apps without it never capture the mouse.

> [!IMPORTANT]
>
> Also add [`multi_key_events=1`](./customization.md#multiple-key-events-support) to the `manifest` if the app needs more than one key or button held at a time. By default a new press releases the previous one, so clicking while holding `W` stops the movement.

Clicking the display then locks the mouse to it ([pointer lock](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_Lock_API)). Esc, the page losing focus or being hidden, turning the mode off, `releaseMouse()`, a debugger pause, or the app ending releases it. The Esc that releases the mouse is not sent to the app as Back. If the app is still running, it gets a release event for every keyboard key and mouse button still held down, since their own key-up events may never arrive. The engine emits a `mouseCapture` event (`true`/`false`) on each change, so a host can show the capture state.

### Mouse buttons

While captured, the mouse buttons are delivered as `roUniversalControlEvent`s (press and release, like any other key) from the remote `MS:1` (`GetRemoteID()`), with their own IDs (`GetID()`). They sit above the Unicode range, so they never look like characters, and `GetKey()` returns `0` for them. SceneGraph does not send them to `onKeyEvent()`.

| Mouse Button       | `GetID()` |
| ------------------ | --------- |
| Left               | 1114300   |
| Middle             | 1114301   |
| Right              | 1114302   |
| Back (button 4)    | 1114303   |
| Forward (button 5) | 1114304   |

### Mouse movement

Motion does not generate events. Instead, the engine sums the relative movement while the mouse is captured, and the app reads it once per frame:

```brightscript
ri = CreateObject("roRemoteInfo")
hasMouse = ri.HasFeature("mouse_controls", 0) ' true on any engine that has GetMouseMovement()
' ...in the game loop
if hasMouse
    move = ri.GetMouseMovement() ' { x: Float, y: Float, wheel: Float, captured: Boolean }
    yaw = yaw + move.x * sensitivity
    pitch = pitch + move.y * sensitivity
end if
```

Each call returns the movement since the previous call and resets it, so no motion is lost between frames. `x` and `y` are in screen pixels (from the browser's `movementX`/`movementY`, not scaled to the app's display mode); `wheel` is the vertical scroll in pixels (positive scrolls down). Apply your own sensitivity. `captured` is `true` while the display has the mouse captured, so a game can pause or show a "click to resume" message when it is released. No motion is added while the mouse is not captured, but the first read after a release can still return the motion from just before it. Without `mouse_controls=1`, the values are always `0` and `false`.
