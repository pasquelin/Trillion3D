# Dynamic geometry

Geometry rewritten every frame ([SDK.md](../sdk/canvas-camera-and-teardown/geometry-rewritten-every-frame.md#geometry-rewritten-every-frame)) is cut into pages
once and its changed vertices written in place (`world/dynamic/dynamic.ts`) into the float
vertex pool (`pages/pool/geometryPrepare.ts`).

A resource is stamped with the version its lists were read at, before its cut: a rewrite landing
while the cut runs is read once it is made, never taken as read (`make`). Roots that join a session
after a rewrite take its reach and its pages' boxes at the join, as a new session's roots do at its
open (`frame/render/movedGeometry.ts`, `replayRewrites`). A geometry that is, or turns, dynamic
joins a running session as any run-time cut does, the pages of its cover read from the host and
loaded into the pool before its roots join (`placement/append/webgpuAppend.ts`, `joinCatalogued`):
it draws from the frame its roots join the cut — the frame after its cut lands — and every frame
after. A mesh given another material over the same dynamic resource joins as another source of
its pages, whose bytes the session holds: its records take them at the join
(`frame/io/catalogue.ts`, `takeHeldBytes`), as the pages' arrival handed them to every record of
theirs, and it wears its new material at the next frame. A static mesh a page makes is cut once,
with its coarser levels, as a compiled scene's pages are: its cover holds what a compiled mesh's
root page holds — its roots, then whole groups, coarsest first, up to 32 KiB and 64 clusters —,
packed in root pages of 32 KiB at most, each a grain of the root region and widening no streaming
slot (`geometry/runtime/runtimeCover.ts`, `PageRec.rootUnit`), so a small mesh is whole in the image of its
join and a mesh it replaces or a look it takes draws at the next frame, its finer pages stream
under the geometry budget, its tree for the rays and the triangles its roots draw made with
them (`session/world/cutContent.ts`, `refinable`); a blended, line, skinned, morphed or wave-carried one
is cut once on one level. There is no first cut on one level swapped for a second: a dense content
made by code never fills the root region with full-detail pages nor joins twice. A static geometry
written is cut again and keeps drawing its old pages until the new ones are resident (`session/world/seats.ts`,
`handOver`), the old resource then let go, its pages too (`releasePlacements`).

`maxBounds` decides what a rewrite costs, not what is culled: a rewrite whose vertices stay within
the held box — the first vertices joined to `maxBounds` when declared, else grown by half their
size — is written in place; one past it serves the same pages again in a larger box, nothing cut
(`dynamicRead.ts`, `heldBox`). Culling bounds each page by its own vertices where they are, measured
at each rewrite, grown by the farthest any moved from where its page was cut (`pageMotion.ts`).
A geometry added before its page writes its lists, every vertex at one point, has triangles of no
area: the cut links none of their edges — linked, each would run back every other, and the cut
would never end — and holds every one of them, grouped by rank alone
(`page-codec-wasm/src/clusters/links.rs`). The first rewrite that spreads them, within the held box
or past it, cuts them anew where they lie (`dynamicRead.ts`, `fits`, `onePoint`), the mesh drawing
its first pages until the new ones land; a triangle of no area among others, a terrain side
collapsed onto its neighbour's, stays in its pages, free to spread in place.

A geometry turns dynamic itself once changed on two consecutive frames, each change stamped with the
frame it was made on as the world hears it (`session/world/contents.ts`, `stale`; `dynamic.ts`,
`heard`), never when a read reaches it: a read comes once the cut before it landed, frames late for
a large geometry or on a loaded machine, so a stroke judged at its reads went unseen.  A geometry the world turned dynamic itself goes back to the
static path once unchanged for the world's quiet window, half a second on its clock
(`session/world/quietWindow.ts`, the assemblies' too) seen at two steps of its timer, so half a
second to a second after its last change, every rewrite read and uploaded
(`session/world/dynamic/dynamicSettle.ts`): its holders are told it changed, its version the same,
and its meshes are read again and cut static once, with their coarser levels
(`session/world/cutContent.ts`, `refinable`), each drawing its dynamic pages until the static ones are
resident (`session/world/contents.ts`, `handOver`) — the same triangles, no image without them. The
dynamic path had no coarser level, no tree for the rays (so no distance field nor traced
triangles), no run-time assembly, and its rows' `FLAG_DYNAMIC` made the temporal antialiasing read
its pixels as animated; the static path has them all again. Its next change turns it dynamic at
once, said again (`geometry-dynamic`), its stroke going on. The rest is the quiet window's timer's:
no frame and no rewrite pays for it, and a world on the wall clock that draws nothing meanwhile
rests it too (one on a fixed time step rests it as its frames advance its clock). Its code comes
with the page tasks' family (`geometry/work/workCode.ts`), whose tasks cut the geometry, reached by
the first geometry turned: the CDN core holds only the turn (`dynamic.ts`, `wants`). The turn is
the world's that saw the changes, never written on the geometry: another world drawing it reads it
by its own frames, and `usage` keeps what the page declared. A geometry declared
`usage: 'dynamic'`, before or during a stroke, never rests; the rest stops with its world. A primitive is cached as static again once it stopped invalidating, which the shadows do for a
moved node ([SHADOWS.md](../shadows/one-frame.md#one-frame)).
