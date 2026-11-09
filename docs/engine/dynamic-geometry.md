# Dynamic geometry

Geometry rewritten every frame ([SDK.md](../sdk/canvas-camera-and-teardown/geometry-rewritten-every-frame.md#geometry-rewritten-every-frame)) is cut into pages
once and its changed vertices written in place (`world/dynamic/dynamic.ts`) into the float
vertex pool (`pages/pool/geometryPrepare.ts`).

A resource is stamped with the version its lists were read at, before its cut: a rewrite landing
while the cut runs is read once it is made, never taken as read (`make`). Roots that join a session
after a rewrite take its reach and its pages' boxes at the join, as a new session's roots do at its
open (`frame/render/movedGeometry.ts`, `replayRewrites`). A static geometry written is cut again
and keeps drawing its old pages until the new ones are resident (`session/world/seats.ts`,
`handOver`).
