# append-ancestor-probe

What happens when a node is attached to itself or to a node below it, which would make the tree loop.
Each case builds `a > b > c` and a separate `x`, makes one call, and prints its result and the tree. Each runs
in its own launch, so a hang or a crash can't hide the others.

| Case | Call |
| --- | --- |
| A, G | `b.appendChild(a)`, `c.appendChild(a)` |
| B, K | `a.appendChild(a)`, `a.insertChild(a, 0)` |
| C, D | `b.insertChild(a, 0)`, `b.replaceChild(a, 0)` |
| E, J | `a.reparent(b, false)`, `a.reparent(a, false)` |
| F, H, I | `b.appendChildren([x, a])`, `b.insertChildren([x, a], 0)`, `b.replaceChildren([a], 0)` |

The number is the tree: 1 `Group`, 2 `ContentNode`, 3 `Group` under the scene.

## Findings (Roku Express 4K+, OS 16.1)

- The single-node calls and `reparent` return `false` and change nothing. `device-trace.txt` has every case.
- The calls that take an array return `true` and do build the loop (F, H, I).

## Engine

- The single-node calls match. Before, every case hung.
- The array calls also return `true`, but skip the node that would make the tree loop, since no walk of that
  tree would end.
- Unrelated: on the device a node just made with `CreateObject` reports the scene as its parent. In the engine
  it has none.

## Running

```bash
ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   # writes device-trace.txt
ENGINE=1 ./run.sh                            # writes engine-trace.txt
```
