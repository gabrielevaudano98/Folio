# Architecture

```board
web: rect "Web" #ui
api: rect "API" #service
db: cylinder "Database" #data
cache: rect "Cache" {layer: data}

web -> api -> db
web -> db "shortcut"
api -- cache
```

<!-- board-view
layout dagre 3.1.3 LR
forbid #ui -> #data // the UI goes through the API
forbid #service -> layer data
-->
