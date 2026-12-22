# move-child-probe

Where `insertChild`, `replaceChild` and their array versions put a node that is already a child of the same parent. Each
case starts from children `A,B,C,D,E`, makes one call, and prints the result, the new order and the `change` records.
It runs on a `Group` and on a `ContentNode`.

## Findings (Roku Express 4K+, OS 16.1)

- The child is taken out first, and the index then counts the remaining children. `insertChild(A, 3)` gives `BCDAE`, so
  the child ends up at the index given.
- `replaceChild` works the same way: `replaceChild(A, 0)` drops B (`ACDE`), and an index one past the remaining children
  appends (`replaceChild(A, 4)` gives `BCDEA`).
- The array versions apply this node by node.
- The `change` field reports `remove`, then `insert`, `set`, or `add` for a node placed at the end. This is so even when
  the child was already at that index.
- `Group` and `ContentNode` behave the same.

## Differences left in the engine

- `appendChild` of the last child reports no change; the device reports `remove` and `add`.
- The array versions report consecutive additions one by one; the device reports one `add` with the range.
- `replaceChild` with a negative index returns `false`; the device returns `true`. Neither changes anything.

## Running

```
ROKU_IP=<ip> ROKU_PASS=<pw> ./run.sh      # writes device-trace.txt
ENGINE=1 ./run.sh                         # writes engine-trace.txt, after npm run build:cli
```
