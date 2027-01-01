# A partitioned scene

A compiled scene's spatially loaded objects lie in cells of its partition scheme's grids
([COMPILER.md](../compiler/the-partitions-grids.md#the-partitions-grids)): main grids (one, or one per
job `partitionGrids` entry) and each HLOD level's. A cell places objects on rows of their meshes:

- static object under its core node;
- instanced skinned object at its skin's frame playing its track
  ([Animation banks](animation-banks.md#animation-banks));
- animated core object at its node, host mesh = row's animation source.

The rows are sized when the session opens and seated, parked, in the placement tree, a member per
row of each primitive; cells take them from each mesh's free list in any order
(`geometry/partition/rows.ts`). The tree seats each row a cell places in a group of 64 member slots
its cell holds, whatever mesh it is of, by trading slots with a parked row
(`geometry/dag/tree/treeSeats.ts`): a group's box is one cell's, which a frustum or a ray passing
elsewhere rejects whole. Key: the model's placement with the cell; an HLOD actor's rows, the
placement with its HLOD cell. A group whose last row of its cell parks is free again, whole. A row
stays among another cell's rows only when no group is free: too few parked rows left to fill one.

The camera is the scene's default streaming source (`geometry/partition/source.ts`): at its eye,
seen from above, a circle of each grid's loading range (scaled, or one radius for all grids), or a
sector of it around the view axis; a page adds its own and may turn the camera off
([Streaming sources](#streaming-sources)). A cell is wished while one source's shape meets its
bounds (`geometry/partition/plan.ts`, `geometry/hlod/hlodCells.ts`), the index walked and the HLOD
cells found around every source's eye:

- `hashSet`, default: bounds within or on the radius, sector around the view axis; on non-flat grids
  a sphere, sector = cone that the box's bounding sphere meets. Load order: higher source priority
  (the highest of the sources meeting it), higher level, lower grid priority (main grid's, each HLOD grid's 0), lower distance ratio: squared eye-to-box distance (on the
  ground for a flat grid, as its cells are wished: the cell under a view high above ranks first) over
  squared radius, at most 1, times half the cosine of view axis with box-to-eye way, plus a half
  (0 from within), the least of the sources meeting it. `sortByExtent`, `sortByPriority`,
  `angleWeight` rank nothing here.
- `spatialHash`: square strictly within the radius, sector around view ground heading, and, under
  `worldStreamingZCulling`, content height range meeting eye's within radius; on a `pullCoarser` grid
  a wished cell pulls in overlapping coarser cells, transitively (`geometry/partition/coarser.ts`,
  `geometry/hlod/hlodPulls.ts`). Load order: higher source priority, wider first (half side, or
  level), lower grid priority (main grid's, each HLOD grid's 100 plus level), nearer: squared
  distance to cell centre times turn angle to it over a half turn, raised to the angle weight —
  several sources meeting it: the least of the highest priority's and of the priority-weighted mean
  (weight `1 - priority / 255`).

At most `worldStreamingMaxLoadingCells` load at once. Always-loaded actors (no cell) make one unit
per level; it ranks before every reached cell — the coarsest stand-ins, shown first —, takes no room
(`geometry/hlod/hlodTops.ts`). A starting cell's reads ask the session queue in a lane ahead of cut
pages (`geometry/streaming/priority.ts`, `geometry/partition/loadOrder.ts`, `geometry/partition/loadSlots.ts`). Unstarted cells are
re-ranked every frame. Initial load holds none back; the first image waits for the cells wished
ahead of the camera within half their grid's reach (`veilReach`) visible, content placed, roots
resident; one ahead past it only while no HLOD actor stands in for it; none beside or behind
(`frame/loop/firstImage.ts`, `holdsVeil`). The ground under the camera is always ahead. Nor does a camera put
elsewhere, its eye past 100 m from the last frame's (`sourceVelocity.ts` `jumped`, the distance that
cuts the view), till the place it was put in has started every cell it wishes — the index's pages
in reach read, no cell waiting for a slot (`cells.ts` `admitCells`) —; no image is held.

A cell is visible once wished and loaded (`geometry/dag/worlds/worldFollow.ts`); an HLOD actor draws
while its cell is visible and the cell it stands for is not.

- Cell file = a main grid cell's part of an HLOD 0 cell: rows draw while its main cell is visible
  (`geometry/dag/worlds/worldFiles.ts`) or while its HLOD 0 cell is, all its files loaded. A file
  loaded while an actor is drawn over its HLOD 0 cell (the cell's own or one above it, built and
  resident, the cell wished and not yet visible) waits for that cell and shows in the image the
  cell does: its sources never draw under an actor that stands for the whole cell. Under no actor,
  it shows once loaded. Its `shown` event (`partition().onCell`) and `isStreamingComplete` come
  then, with its cell's swap, not as its own placements land. A file shown before such an actor
  came (its roots landing after the file's, `hlodEnabled` turned on again) is hidden again as it
  comes (`hidden` event) and shows with its cell. No hold outlasts what can come: a cell waiting
  on an actor that does not come (its hold failed for good, or its rows waiting for room the
  session refused, `geometry/hlod/hlodRows.ts`) or on a file refused for good waits for nothing,
  and its files show at once, their events and `isStreamingComplete` with them. Nor is a file
  held under an actor that draws nothing, every root of it refused for good and no row; one with
  a part of its roots refused holds it. While held, its placements in view ask their geometry as
  a warming actor does (`frame/prepare/heldWarm.ts`: a primitive once, pages of its first 16
  bundles past the root cover, coarsest first, in turn — those asked longest ago first, then the
  nearest —, 16 bundles asked at once at most for all held files), so the swap draws them finer
  than their roots.
- HLOD 0 cell of a non-instanced layer = its main cell's own.
- Each built cell's actor = one root of the cut per placement of its model, its clusters in ranks of
  their own (`geometry/hlod/worldRecords.ts`, `worldSelectionRoots`): culled, refined and drawn as any
  object, gated by its cell's word as its rows are (`geometry/dag/shader/worldGateWgsl.ts`).
- An actor's nodes and records lie on the device only while its cell holds it, in slots of 64
  clusters another cell's actor takes after it (`geometry/dag/pack/packSlots.ts`,
  `geometry/dag/runtime/runtimeSeats.ts`); one always loaded takes none. Slots hold twice what the
  loaded cells take, 65,536 clusters at least; a world no larger is packed whole. Once three quarters
  are taken, the running cut takes more: its tables are made wider beside it, in slices between its
  images, and nothing it holds moves (`geometry/dag/slotGrowth.ts`). A device that refuses is asked
  again once 64 slots more are owed, or once it holds less memory, or its budget admits more, by as
  many. An actor no slot is left for waits as one whose bytes are late, the coarser one drawing.
- An actor's host records come with its cell's head and go with it, in a world of version 41
  (`frame/prepare/lateActors.ts`). They join the catalogue and the page pool before the cell counts as
  holding its actor. They leave once the cell is let go, the slot is free and no request, drawn cut or
  read names a page of them. Its surfaces, their textures and transparent items are made at the open.
  The entries of every cell, the index, are read at the open too (`geometry/hlod/worldIndexed.ts`).
  A head that fails, or that the page pool cannot take, never comes: the coarser actor draws.
- Actor whose layer asks no cluster DAG (`clusterDag`, off by default for a merged, approximated
  or simplified mesh) = level 0 alone, drawn whole, no error cut (`geometry/hlod/worldHlod.ts`).
- Objects standing as themselves in an actor (every `instanced` layer object, any other's marked
  `hlodInstance`, every object that moves) = its rows (`geometry/hlod/hlodRows.ts`): linked to its
  cell (`ACTOR_ROW`, `geometry/dag/worlds/worldLinks.ts`), drawn while that cell draws the actor,
  counted in readiness. A moving object's row hangs where its cell row does (world roots 40): under
  that core node, composed with it as any row under a moved parent: it moves as the node does, its
  motion vectors those of any composed row; its cell shown, its own row draws and the actor's not.
  In a world of version 41 the rows are read once the cell's head is in: it alone says where they lie.
  Rows that cannot be read or decoded are said in the console, once a session.
- A switch drawing an actor whose layer asks a warm-up (every builder's but `instanced`'s) waits
  `hlodWarmupFrames` frames (`frame/prepare/hlodWarm.ts`), counted once a frame (main view's image);
  meanwhile the actor asks its geometry (pages of its first 16 bundles past root page) and its
  textures at the size it covers in the drawn view × `hlodWarmupTextureScale`, at most
  `hlodWarmupTextureClamp` texels a side. Initial load waits on none.
- A see-through item draws while its row's cell file or HLOD 0 cell draws its placements
  (`blend/verdict/verdictWgsl.ts`).

A main grid compiled to block on slow streaming (`blockOnSlowStreaming`,
[COMPILER.md](../COMPILER.md)) waits for near cells after the first image
(`geometry/partition/slowStreaming.ts`): a wished unshown cell file — one held under an actor too —
blocks when its ratio (square
grid: content distance from eye less half side over grid loading range; loose grid: distance to
streamed bounds over view radius) is at most 0 or under `worldStreamingBlockOnSlowStreamingRatio`; a
view radius under 10⁻¹⁰ m blocks nothing. While one blocks, no image is presented; every wished cell
loads at once, the HLOD cells swap as they load, no switch waits on a warm-up, no other file shows
(a held one shows with its cell): the first image after the block draws the sources of the files
it waited for. HLOD grids never block. With `hlodEnabled` off — or the world grid module's
part `hlod` off, a switch over it ([Streaming sources](#streaming-sources)) —: no HLOD cell held or
told, none draws its actor or HLOD 0 actor, every cell file streams on its own main grid alone.

**A model of one cell, copied.** A model a world reads (`scene.load`) whose partition holds one
cell and no HLOD cell — a small model compiled with the defaults — is that cell at every copy of it
(`object.instances`). Its load reads nothing more: the first copies read its one page and its cell
file, once a model (`session/world/models/modelCellRead.ts`), with code fetched then
(`modelCopiesCode.ts`) — a read that failed refuses the copies that waited on it by name, and the
next copies read it again;
they place its every node at each copy, whatever the view,
on rows of its meshes beside the cells' (`geometry/partition/cellCopies.ts`), the rows they hold
counted with every placement's view when the rows are sized (`PartitionShare.copies`). Its own
placements stream it as above.

**Several main grids.** A scene compiled with `partitionGrids`
([COMPILER.md](../compiler/the-partitions-grids.md#several-streaming-grids-partitiongrids)) has a
main grid per entry. A cell file streams within the loading range of the main grid its record names
(`main`), ranks by its priority, is tested flat or in space as it is, and blocks first images if it
was compiled to block.

**One HLOD cell** (`world.diagnostic`, `geometry/hlod/hlodSolo.ts`). `hlodCell = { cell, level, over }`
shows cell `cell` of the chain (its rank; a hit's `hlod` is such a value) whatever its distance,
live. It shows the cell's actor, held while shown wherever the view stands and drawn once loaded —
but at `level: 0` an HLOD 0 cell whose actor is of a level above (an `instanced` layer's) shows its
own rows, which draw only while its files are placed (within its grid's range). Alone by default: every other cell
and cell file draws nothing, objects in no cell (always loaded) still draw; `over: true` draws it over
what the distance rule draws. `null`, the default: the distance rule alone. A cell the chain lacks
shows nothing; with `hlodEnabled` off no actor loads. A value of another shape throws a `TypeError`
naming its field. Kept for every session the world opens (`showHlodCell` on a session).

`hlodCellInfo(cell)` (`diagnostic/world/hlodCellInfo.ts`) resolves to what a cell's stand-in
replaces, `null` for a cell the chain lacks or a world drawing none: `level` (0 an HLOD 0 cell, n a cell of level n actors), `actorLevel` (the
level its own actor draws as, which the HLOD view paints; -1 none built), `parent` (-1 always
loaded), `children` (the cells whose actors lie in it), `leaves` (the HLOD 0 cells under it, itself
for one) and `objects`: the nodes those cells' files hold, each once, named as `world.raycast` names
them. Only the files placed now are read: an object whose file is not placed, past its grid's range,
is not listed.

`hlodCellsOf(actor, level?)` resolves to the cells that stand for one world actor (its `.t3dworld` id,
`extras.actor`) with no ray: read from the lists the cook writes per cell (`world-roots.table` v39 and
v40, `WorldRoots.objects` and `worldActors`; from v41 on the world actors' section, read on
the first call, no head), the HLOD 0 cells whose objects it poured and every cell
above them, each a `{ cell, level }` as `hlodCell` takes it — at the level its actor draws as, an
HLOD 0 cell whose actor is of a level above also at 0, its own rows —; only those of `level` when
given. None for an actor the chain does not name, a table cooked before v39 or a world drawing no
chain.

The chain read is the one the world's session draws, read from the models the scene holds at each
call (`drawnWorldRoots`, `worldChain`): a model added to a running world brings its chain, one
removed takes it away; none before a session opens. `hlodChain` says whether it draws one at all,
in O(1) while no node enters or leaves the scene, cheap enough for every frame. `hlodCellInfo` and `hlodCellsOf` are not: their
code is diagnostic, brought by the diagnostics family on their first call, so both resolve
asynchronously.

```ts
const hit = await world.raycast({ x: event.offsetX, y: event.offsetY })
if (hit?.hlod) {
  world.diagnostic.hlodCell = hit.hlod // the stand-in hit, alone
  const { leaves, objects } = (await world.diagnostic.hlodCellInfo(hit.hlod.cell))!
}
world.diagnostic.hlodCell = { cell: 12, over: true } // over the objects
for (const cell of await world.diagnostic.hlodCellsOf('tower-3', 1))
  world.diagnostic.hlodCell = cell
world.diagnostic.hlodCell = null
```

**When wishes are recomputed**
(`packages/sdk-browser/src/geometry/partition/streamingUpdate.ts`). Each frame the view reduces to a
key: camera world position (before the scene root's frame) cut into squares of
`worldStreamingLocationQuantization` (two ground axes; height too when the key is 3D: `hashSet`, or
`spatialHash` under `worldStreamingZCulling`); yaw (and 3D pitch; no roll) cut into steps of
`worldStreamingRotationQuantization`; the settings shaping wishes. Wishes are replanned when the key
changed, or the scene root's world or a core parent moved, or a page's source moved as far (its
position in the world, yaw and pitch, cut by the same function and the same 2D/3D rule,
`writePose`, `geometry/partition/sourceSet.ts`: on a grid read in 2D a source stepping up or
pitching wishes nothing again), or a source was added, removed or written, or a grid's range was
written, the camera turned on or off as a source (`worldStreamingCameraSource`, in the key), and
every frame while:

- `worldStreamingUpdateOptimization` is off (or both quantizations 0);
- last frame left work (wished cell loading or unshown, index page left over, placed file waiting
  for its HLOD 0 cell to hide);
- a load blocks on slow streaming, or the initial load runs;
- every `worldStreamingForceUpdateFrameCount`th frame (0: never).

**View shape.** `worldStreamingExtraAngle` has no effect without a sector. A shape with radius under
1e-8 centimetres or angle under 1e-8 degrees wishes no cell. `worldStreamingForce2D` has no effect on
a flat or square grid (`spatialHash`).

**Load order.** `worldStreamingPriority` is the camera's priority among the sources: a cell ranks by
the highest priority of the sources meeting it first; the camera alone, it changes no order.
`worldStreamingUseVelocity`:
sort axis = unit axis plus velocity in cm/s, re-normalised; velocity is averaged over the view's last
frames (none after a jump over 100 m of world or an idle over 5 s).

**What the view asks of cells.** `worldStreamingTargetState` `loaded`: every cell file, HLOD 0 actor
and cell-held HLOD actor stays loaded and draws nothing; none holds images back. Always-loaded actors
(no cell) stay activated and drawn. With the page's sources, each cell is activated while a source
that asks it activated meets it, and only loaded while those that meet it all ask it loaded (the camera's state counted while it is a source): a main grid cell, its file placed and drawn as its HLOD 0 actor or nothing; an HLOD
cell (`CELL_TOLD.dormant`), its own content and the actors in it drawn by nothing, its own actor
drawn where its parent is shown, as a loaded runtime cell; a cell a
wished one pulls in, the state of the cells that pull it. A file only loaded keeps its HLOD 0 actor —
the same rows — while a source activates that HLOD 0 cell; without a world DAG, its rows draw nothing
only once no source activates that HLOD 0 cell either.

Defaults are reference's. Each setting is a world option by its field, held over the quality preset,
changed later by `world.worldStreaming` (`packages/sdk-core/src/contracts/worldStreamingOptions.ts`);
unaccepted values are refused:

```ts
const world = createWorld(canvas, {
  worldStreamingMaxLoadingCells: 8,
  worldStreamingRangeScale: 1.5,
  hlodWarmupFrames: 3,
})
world.worldStreaming = { worldStreamingSector: true, worldStreamingSectorAngle: 120 }
world.worldStreaming = { worldStreamingMaxLoadingCells: 0 } // no limit: every cell wished starts at once
world.worldStreaming = { worldStreamingSector: null } // back to the preset's, here the default
// A scene compiled with `partitionGrid: { blockOnSlowStreaming: true }` waits for its near cells
// within a tenth of the main grid's range; the HLOD actors switched off, then on again.
world.worldStreaming = { worldStreamingBlockOnSlowStreamingRatio: 0.1 }
world.worldStreaming = { hlodEnabled: false }
world.worldStreaming = { hlodEnabled: null }
// The stand-ins of HLOD level 3 wherever the view reaches, then the distance rule again.
world.worldStreaming = { hlodForcedLevel: 3 }
world.worldStreaming = { hlodForcedLevel: -1 }
// The view must move 8 m or turn 20 degrees before the wishes are worked out again; a frame forced
// every 120 frames.
world.worldStreaming = {
  worldStreamingLocationQuantization: 8,
  worldStreamingRotationQuantization: 20,
  worldStreamingForceUpdateFrameCount: 120,
}
// Every frame, as before: no quantization.
world.worldStreaming = { worldStreamingUpdateOptimization: false }
// 50 m more around the view, a sector 30 degrees wider, a 3D grid wished by its footprint on the ground.
world.worldStreaming = {
  worldStreamingExtraRadius: 50,
  worldStreamingSector: true,
  worldStreamingSectorAngle: 90,
  worldStreamingExtraAngle: 30,
  worldStreamingForce2D: true,
}
// The cells ahead of where the view is going load first.
world.worldStreaming = { worldStreamingUseVelocity: true }
// Preload only: the cells load and stay in memory, none is activated.
world.worldStreaming = { worldStreamingTargetState: 'loaded' }
```

| Field                                     | Meaning                                                                                                                                                                                                                                                  | Default     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `worldStreamingMaxLoadingCells`           | Whole; 0 or less: no limit                                                                                                                                                                                                                               | `4`         |
| `worldStreamingAngleWeight`               | 0 to 1                                                                                                                                                                                                                                                   | `0.4`       |
| `worldStreamingSortByExtent`              | Wider first; `false`: by level                                                                                                                                                                                                                           | `true`      |
| `worldStreamingSortByPriority`            | Grid priority before distance                                                                                                                                                                                                                            | `true`      |
| `worldStreamingUseGridRange`              | Radius = grid range × `worldStreamingRangeScale`; `false`: `worldStreamingRadius`                                                                                                                                                                        | `true`      |
| `worldStreamingRangeScale`                | From 0                                                                                                                                                                                                                                                   | `1`         |
| `worldStreamingRadius`                    | Metres, from 0                                                                                                                                                                                                                                           | `100`       |
| `worldStreamingSector`                    | Only a sector around view heading streams                                                                                                                                                                                                                | `false`     |
| `worldStreamingSectorAngle`               | Degrees, 0 to 360                                                                                                                                                                                                                                        | `360`       |
| `worldStreamingZCulling`                  | `spatialHash` height culling                                                                                                                                                                                                                             | `false`     |
| `worldStreamingBlockOnSlowStreaming`      | Grids compiled to block hold images back                                                                                                                                                                                                                 | `true`      |
| `worldStreamingBlockOnSlowStreamingRatio` | Ratio under which an unshown cell blocks, from 0                                                                                                                                                                                                         | `0.25`      |
| `hlodEnabled`                             | HLOD actors load and draw                                                                                                                                                                                                                                | `true`      |
| `hlodForcedLevel`                         | HLOD level shown whatever the distance: -1 the distance rule, 0 the objects, n level n's stand-ins; a partition whose chain no cut draws keeps its objects, as do objects in no HLOD layer (their main grid's range); none forced with `hlodEnabled` off | `-1`        |
| `worldStreamingUpdateOptimization`        | `false`: recompute wishes every frame                                                                                                                                                                                                                    | `true`      |
| `worldStreamingLocationQuantization`      | Metres; 0: exact                                                                                                                                                                                                                                         | `4`         |
| `worldStreamingRotationQuantization`      | Degrees; 0: exact                                                                                                                                                                                                                                        | `10`        |
| `worldStreamingForceUpdateFrameCount`     | Whole from 0; 0: never                                                                                                                                                                                                                                   | `0`         |
| `worldStreamingForce2D`                   | `hashSet` 3D grid wishes by ground footprint                                                                                                                                                                                                             | `false`     |
| `worldStreamingExtraRadius`               | Metres, from 0                                                                                                                                                                                                                                           | `0`         |
| `worldStreamingExtraAngle`                | Degrees, from 0, whole turn at most                                                                                                                                                                                                                      | `0`         |
| `worldStreamingTargetState`               | `activated` or `loaded`                                                                                                                                                                                                                                  | `activated` |
| `worldStreamingPriority`                  | 0 (highest) to 255 (lowest)                                                                                                                                                                                                                              | `128`       |
| `worldStreamingUseVelocity`               | Velocity added to loose-grid sort axis                                                                                                                                                                                                                   | `false`     |
| `hlodWarmup`                              | Switch waits on warm-up                                                                                                                                                                                                                                  | `true`      |
| `hlodWarmupFrames`                        | Whole from 0                                                                                                                                                                                                                                             | `5`         |
| `hlodWarmupGeometry`                      | Asks geometry                                                                                                                                                                                                                                            | `true`      |
| `hlodWarmupTextures`                      | Asks textures                                                                                                                                                                                                                                            | `true`      |
| `hlodWarmupTextureScale`                  | From 0                                                                                                                                                                                                                                                   | `2`         |
| `hlodWarmupTextureClamp`                  | Whole from 1                                                                                                                                                                                                                                             | `2048`      |
| `worldStreamingCameraSource`              | The camera is a streaming source; `false`: the page's sources alone, a terrain's too                                                                                                                                                                     | `true`      |

## Streaming sources

`await world.partition()` (`modules/worldGrid/partitionCode.ts`, a family of its own fetched by the first call;
the same handle at every call) is the page's world grid: sources
beside the camera, each grid's loading range at run time, each cell's state changes, and whether the
streaming is complete.

**The world grid module.** This control is the page's, and the world grid module's
(`world.modules`, `'worldGrid'`, on by default, [Modules](modules.md)); the streaming itself
is the engine's, the camera streaming the cells by the compiled ranges whatever it says. Off,
`world.partition()` is refused (`MODULE_OFF`) before its family is fetched, and again where it
arrives after the stop; a partition kept from before refuses what would stream — `addSource`,
`grids`, a grid's `loadingRange` moved (by name too), `isStreamingComplete`, `onCell` — while
`removeSource` answers false and `sources` lists none. Switched off, the page's sources, the ranges
it wrote — every grid of the scene's models back at its compiled range — and its cells' listeners
are let go: the cells stream around the camera alone, as for a page that never asked. Back on,
nothing comes back by itself: the page adds its sources, writes its ranges and listens again, the
same partition answering. Its part `hlod` is a switch over `hlodEnabled`: off, no HLOD cell is
held, read or drawn whatever the setting says — the image `hlodEnabled: false` draws —, and the
HLOD cells held are let go at the next image, asked at the turn; on, the setting decides, and a
saved scene, a quality level or the page that turns it off still does. A session opened while it
is off streams so from its first frame.

```ts
world.modules.set('worldGrid', { hlod: false }) // the main grids alone, whatever hlodEnabled says
world.modules.set('worldGrid', false) // the page's sources and listeners let go
world.modules.set('worldGrid', true)
const partition = await world.partition() // the same handle, empty: the page asks again
partition.addSource({ object: avatar })
```

**Sources.** `addSource(options)` registers one; `removeSource(source)`,
`sources`. A source stands at a node, read at each frame the world draws: its world position is the
source's location, its forward (`-z`) the axis its sectors open along and its cells rank by. A
shape is placed by the node's rotation and position, never its scale; where the first grid lies flat
it is projected in 2D (`geometry/partition/sourcePose.ts`): the
node turned by its yaw alone, the shape's axis by its yaw alone, its location's up part dropped — it
stands at the node's height.
Each
option is the handle's member too, written at run time, checked by one rule
(`sdk-core/src/contracts/streamingSourceOptions.ts`) — the same `TypeError` for an option and a
member, `null` giving a member back its default:

| Option           | Meaning                                                                                     | Default     |
| ---------------- | ------------------------------------------------------------------------------------------- | ----------- |
| `object`         | The node it stands at                                                                       | required    |
| `name`           | A page's own label                                                                          | node's name |
| `enabled`        | Whether it streams                                                                          | `true`      |
| `priority`       | 0 (highest) to 255 (lowest): a cell ranks by the highest priority of the sources meeting it | `128`       |
| `targetState`    | `activated` or `loaded`                                                                     | `activated` |
| `targetGrids`    | Names of the grids it streams (`StreamingGrid.name`), any case, read by `targetBehavior`    | `[]`        |
| `targetBehavior` | `include`: the grids named, every grid when none; `exclude`: every grid but those           | `include`   |
| `shapes`         | each; none: one sphere of each grid's range at the node                                     | `[]`        |

A shape: `useGridRange` (`true`: each grid's range times `rangeScale`, default 1; `false`: `radius`
metres, default 100), `sector` and `sectorAngle` (degrees, default 360), `location` (its centre in
the node's frame, default `[0, 0, 0]`) and `axis` (the way its sector opens in the node's frame,
default `[0, 0, -1]`); a field it takes none of is refused by name.

Each shape of each source that streams is a source of `source.ts`'s own over the session's settings
(`geometry/partition/sourceSet.ts`), its shape's written over them: the extra radius and angle and
the forced HLOD level apply to every source; a page's source asks no velocity and blocks no load: only the camera blocks on slow streaming. A cell is wished while
a source that targets its grid meets it; the walk of the cell index and the HLOD cells read every
source's eye; the rows are sized for one cube per eye, every node at most, grown once more eyes
stream (the distinct eyes of the sources that stream a main grid: a source's shapes at one location
are one eye). A source added, removed or whose setting was written is made again, the others kept;
the cells are wished again only once a source or a grid's range of this model moved. The camera is a source while
`worldStreamingCameraSource` is on: off, the cells stream around the page's sources alone — none
while it adds none — and so do a terrain's components ([Terrain](../sdk/terrain.md)). A main grid
cell is activated while a source asking it activated meets it; one only the sources asking `loaded`
meet is placed and draws nothing. A write that changes nothing (a member set to the value it holds,
the same list of grids or shapes) moves nothing and asks no frame: a game loop may write them at
every frame.

```ts
const partition = await world.partition()
const avatarSource = partition.addSource({ object: avatar, priority: 64 })
// Ahead of a fast vehicle: a long sector, its cells first.
partition.addSource({
  object: car,
  priority: 0,
  shapes: [{ sector: true, sectorAngle: 60, rangeScale: 2 }, { rangeScale: 0.5 }],
})
// Preload where a teleport lands, the main grid alone.
const landing = partition.addSource({
  object: marker,
  targetState: 'loaded',
  targetGrids: ['MainPartition'],
})
world.worldStreaming = { worldStreamingCameraSource: false } // a cinematic camera streams nothing
avatarSource.enabled = false
partition.removeSource(landing)
```

**Loading ranges at run time.** A grid's loading range is the compiled one
(`TablePartition.hlod.grids`, `range`), already read at each test of the shape, but nothing exposed
it nor planned again when it moved. `grids(model)` gives a model's grids (`StreamingGrid`: `name`,
`rank`, `main`, `level`, `cellSize`, `priority`, and `loadingRange`, read and written), the main
grids first in the job's order, then the HLOD grids. A grid's `name` is what a source targets it by (`hlod/grids.rs`): a main grid's the job's (`partitionGrids`;
a first that names none, the default grid's of its scheme, `MainPartition` under `hashSet`,
`MainGrid` under `spatialHash`); an HLOD grid's, under `hashSet`, its main grid's and its first
layer's (`MainPartition:trees`), under
`spatialHash` `HLOD<level>_<cell side>m_<loading range>m` (a fraction of a metre is printed here, `HLOD1_25.6m_51.2m`, so two grids
keep two names).
A model compiled before grids were named (partition versions 13 and 14) has grids of no name
(`null`): a source that names grids streams none of them, one that excludes some streams them all.
`loadingRange` is checked by
the compile's rule (`GRID_RULES.loadingRange`, a number of metres above 0, the same `TypeError`);
`null` gives the compiled one back. A write moves the world's feed: every placement of the model
wishes again at the next frame, a still camera's included. By name:
`(await fields()).partitionGrid.set(grid, 'loadingRange', 400)`, through the same member
(`api/gridByNameCode.ts`). A source's settings are written by name too:
`(await fields()).partitionSource.set(source, 'targetState', 'loaded')` (`api/sourceByNameCode.ts`;
the LLM kit publishes them, `OBJECT_DEFAULTS_SCHEMA.fields.PartitionSourceFields`).

**Cell events.** `onCell(listener)` hears each cell of a partitioned model loaded, shown, hidden or
let go (`StreamingCellEvent`: `model`, `state`, `kind`, `cell`, `grid`, `level`, `coordinates`,
`bounds`): first, at once and to it alone, every cell already told loaded — and shown where it is —,
then each change from the next frame; returns its remover. Coordinates are `[level, x, z]` on a
grid that lies flat, `[level, x, y, z]` otherwise, as the compile writes them
(`geometry/partition/cellEvents.ts`). A `cell` is a cell file of a main grid: `loaded` once placed,
`shown` while the cut shows it as its main cell (its rows drawn, without a world DAG), `hidden`
while its HLOD 0 actor stands for it or its placement is hidden, `unloaded` once it leaves. An
`hlod` cell is the HLOD actor standing for a chain cell: `loaded` once held and read, `shown` while
the cut draws it, its coordinates `null` (the chain names a cell by its rank). A placement
closed tells each of its cells hidden then unloaded. While no listener hears, no frame compares,
keeps nor makes anything.

**Streaming complete.** `isStreamingComplete(sources?)`
answers from the last frame of the session that draws (`geometry/partition/cellsStreamed.ts`):
every cell the sources asked — every source, the camera's among them, when none are given — meet is
in the state they ask (a cell file shown, or placed where they ask only to load; a wished HLOD 0
cell's files placed; a cell above HLOD 0 with its children's actors held and read), and no page of
the cell index waits unopened within their reach. A source added, written or moved off since that
frame waits for one; one disabled or not the world's waits for nothing; with the HLOD actors off no
actor is waited for. No session drawing: false while a partitioned model waits for one. O(cells the
last plan met) a call, nothing a frame. Whether the sources stand where that frame planned for is
asked of that frame's own key (`geometry/partition/streamingUpdate.ts`, `stale`): a source that
moved enough — a square of `worldStreamingLocationQuantization`, a step of
`worldStreamingRotationQuantization`, cut as the update cuts it —, a setting that shapes the wishes
written (`worldStreamingTargetState`, the range scale, the extra radius, the forced level, the
camera as a source…) or the model moved since is not what the frame streamed for: the answer is false
until a frame streamed there; asked with no list, the camera where it stands now counts too, a step
within its square or the dead zone around the origin none — with a quantization of 0, a camera
moved at each tick before the call is never complete until it stands. Of what the cells hang in, the
model's world alone is read again, not a core parent's frame.

```ts
partition.onCell(({ model, state, kind, grid, coordinates }) => log(state, kind, grid, coordinates))
partition.grids(city)[0].loadingRange = 400
marker.position.copy(destination)
const nextFrame = () =>
  new Promise<void>((next) => {
    const stop = world.onFrame(() => (stop(), next()))
  })
while (!partition.isStreamingComplete([landing])) await nextFrame()
```

**Frame cost.** With the camera alone and no listener, the sources' tests and reaches are the
camera's own functions, no call more, and no frame allocates for them (`sourceSetAlloc.test.ts`);
the walks read the camera's eye alone. A page's source costs O(its shapes) a test and a frame,
nothing allocated but when the sources change.
