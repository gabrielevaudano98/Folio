# Looks

```board
a: rect "A" {owner: ann; tooltip: Owned by %owner%}
b: rect "**B** and `code`"
c: rect "C"
d: rect "D"
a -> b "go to [docs](https://example.org)" =e1 {startLabel: 1; endLabel: n}
c -> d =e2
```

<!-- board-view
a @0,0 100x60 {underline}
b @300,0 100x60
c @150,-100 100x60
d @150,100 100x60
e1 {jumps; flow; underline} from=0.25,1 to=left labelat=0.35
e2 {route: straight}
-->
