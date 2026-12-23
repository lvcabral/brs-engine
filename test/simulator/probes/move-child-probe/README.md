# move-child-probe

Where `insertChild`, `replaceChild` and their array versions put a node that is already a child of the same parent. Each
case starts from children `A,B,C,D,E`, makes one call, and prints the result, the new order and the `change` records.
It runs on a `Group` and on a `ContentNode`. More cases cover an observer that attaches the
child elsewhere meanwhile, a focused child, and `replaceChild` on a `PanelSet`.

## Findings (Roku Express 4K+, OS 16.1)

- The child is taken out first, and the index then counts the remaining children. `insertChild(A, 3)` gives `BCDAE`, so
  the child ends up at the index given.
- `replaceChild` works the same way: `replaceChild(A, 0)` drops B (`ACDE`), and an index one past the remaining children
  appends (`replaceChild(A, 4)` gives `BCDEA`).
- The array versions apply this node by node.
- The `change` field reports `remove`, then `insert`, `set`, or `add` for a node placed at the end. This is so even when
  the child was already at that index.
- `Group` and `ContentNode` behave the same.
- While the child is out, it has no parent. A focus on it is lost, even when it goes back to the same index.
- An observer of `change` that attaches the child somewhere else during the `remove` doesn't stop the call: the child
  is still placed, and its parent is the node of the call. The observer's place keeps listing it, so it is listed twice.
- On a `PanelSet`, `replaceChild` replaces only the last panel. At any other index it returns `true` and changes
  nothing, whichever panel has the focus. A panel already in the set isn't taken out, so it is listed twice (`ABB`).

## Differences left in the engine

- The array versions report consecutive additions one by one; the device reports one `add` with the range.
- `replaceChild` with a negative index returns `false`; the device returns `true`. Neither changes anything.
- `replaceChild(A, 4)` with an observer that appends A during the `remove` replaces A with itself; the device leaves it
  listed without a parent.
- In a `PanelSet` of 4, replacing the last panel with the first does nothing on the device (it works in sets of 2 and
  3); the engine replaces it.

## Running

```
ROKU_IP=<ip> ROKU_PASS=<pw> ./run.sh      # writes device-trace.txt
ENGINE=1 ./run.sh                         # writes engine-trace.txt, after npm run build:cli
```
