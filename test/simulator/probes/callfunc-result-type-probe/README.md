# callfunc-result-type-probe

Records what `callFunc` hands to its caller for each type of result and declared return type, on the render
thread and from a Task, and how the result behaves afterwards. Values are shown as `type(x)/type(x, 3)`.

## Device rules

Roku Express 4K+, OS 16.1.4 (`device-trace.txt`). The declared return type converts the value but never changes
how it is reported, and a Task gets the same answers as the render thread.

| Result | `type(x)` | `type(x, 3)` |
| --- | --- | --- |
| Integer | `roInt` | `roInt` |
| String | `roString` | `roString` |
| Float | `roFloat` | `Float` |
| Boolean | `roBoolean` | `Boolean` |
| `invalid`, or no value (`sub`) | `roInvalid` | `Invalid` |
| Double | `Double` | `Double` |
| LongInteger | `LongInteger` | `LongInteger` |
| Function not in the interface | `Invalid` | `Invalid` |

- The names survive a copy, an untyped parameter or return, and an array index assignment (`a[i] = x`). A parameter
  or return declared `as float`, `as boolean`, `as integer` or `as string` receives a plain value.
- An array index assignment also keeps the legacy name of a member taken from another array (`memberAssign`).
- Operators, conditions, comparisons, methods, `FormatJson` and `print` work as with a plain value.

## Engine

`engine-trace.txt` matches on the render thread, except for the older differences below:

- Integers inside a returned array report `roInteger`, not `roInt`.
- `print` leaves out the space the device adds after a float or double.
- From a Task, the transport loses the numeric type: a whole Float, Double or LongInteger arrives as `roInt`, and a
  fractional Double as `roFloat`. A function not in the interface reports `roInvalid`.

## Running

```sh
ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   # writes device-trace.txt
ENGINE=1 ./run.sh                            # writes engine-trace.txt (after npm run build:cli)
```
