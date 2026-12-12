# Checkout

```board
start: terminator "Start"
cart: rect "Review cart" #critical {owner: web; votes: 3; layer: drafts}
pay: rect "Pay" in backend {status: blocked}
ok: diamond "Paid?"
backend: group "Backend"

start -> cart -> pay          // a chain: two connectors
pay -> ok, start              // fan-out
ok.bottom -> cart "no" =retry // =id names a connector
```

<!-- board-view
layout dagre 3.1.3 LR
start @40,60
cart @230,55 160x60 {fill: #e3e3e3}
pay @430,55 locked
retry {route: orthogonal} from=bottom to=left via 300,200
#critical {stroke: #1c1c1c; width: 2}
when status = blocked {fill: #cccccc}
layer drafts hidden
guides x 315
-->

## Notes

- [pay] Should a failed payment retry automatically? (question)
- [ok, cart] Retries stay manual. (decision)
