# Residency

Geometry pool, the cut reading it, virtual textures. Paths under `packages/sdk-browser/src/`. Host
budgets: [SDK.md](sdk/memory-budgets.md#memory-budgets); raster drawing the cut:
[ENGINE.md](engine/webgpu-page-raster.md#webgpu-page-raster); shadow page pool:
[SHADOWS.md](SHADOWS.md).

## One cut rule per cluster

| Mechanism                         | Where                                                                |
| --------------------------------- | -------------------------------------------------------------------- |
| Predicate drawing a cluster       | `geometry/cut/rule.ts:drawsCluster`                                  |
| Residency by group, closed upward | `geometry/cut/readiness.ts`                                          |
| GPU kernel's copy, its CPU model  | `geometry/dag/readiness.ts`, `geometry/dag/oracle/oracle.fixture.ts` |
| Whole groups asked                | `geometry/cut/groupClosure.ts`                                       |
| CPU cut, kernel's test oracle     | `geometry/cut/take.fixture.ts`, `geometry/cut/held.fixture.ts`       |

- One predicate on one readiness; threshold is the host's. GPU cut is every view's
  (`geometry/dag/aside.ts`); CPU cut is the test reference. Views share cut tables and re-cut each
  image into their own visible-cluster list.
- Missing page (also: memory short, not uploaded, dependency that does not fit, shadow caster the
  pool lacks) falls back to the nearest resident ancestor, coarsening its neighbourhood one level,
  never its primitive nor the root cover.
- Pruning drops a leaf on its floor only if none of its clusters has a missing finer group: the
  kernel reads its pages' `childResident` bits, whole words at once (`leafClosed`, `bitRange`).
  Cut state follows view and pool, not the catalogue (`geometry/cut/viewBound.test.ts`).
- The cut rule's residency is held once per SHARE — a page array on a node array, every placement
  of one compiled model (`PackedDag.shares`, `geometry/dag/readiness.ts`): its pages are the same
  slots of the pool for all of them, so a million placements hold one readiness state and one bit
  per page, read at the share's cluster records (`infoOf`); the state is kept only while a page of
  the share is resident.

## The geometry pool

| Mechanism                              | Where                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| Split of GPU and CPU totals            | `memory/memoryBudget.ts`, `memory/pools.ts`                                           |
| Root cover                             | `frame/prepare/rootCover.ts`, `geometry/residency/coverHolders.ts`                    |
| WebGPU slots; resize                   | `src/frame/io/memory.ts`, `pages/pool/resize.ts`, `src/frame/render/visibleTables.ts` |
| World HLOD table, DAG, bundles, actors | `hlod/worldRoots.ts`, `hlod/worldBundles.ts`, `hlod/worldHlod.ts`                     |
| LRU eviction                           | `geometry/residency/streamedPages.ts`, `geometry/residency/queue.ts`                  |

- Unit: the STREAMING PAGE, a compiled page of 128 KiB resident, 256 clusters at most
  ([FORMAT.md](format/clustersjson.md#cluster-dag)); a run-time cut's page alone where the cache
  gives none (`geometry/rows/page/pageSlots.ts:pageUnit`, `geometry/residency/pageUnits.ts`). One
  slot, one page (`pages/pool/placement.ts`). Slots = the streaming pages `geometryPoolBytes`
  (512 MiB default) holds, each the widest streaming page's size; then the ROOT REGION of grains,
  each the widest root page's size, 32 KiB at most for a compiled one (`RootSlots`). A ROOT PAGE
  (root cover's, or an HLOD cell's while its actor is loaded) takes a free grain, freed when its cell
  releases it (`residency/pinUpdater.ts`). Region opens at 2048 grains
  (`DEFAULT_INITIAL_ROOT_PAGES`) within the catalogue's root pages, at least the root cover's
  (`frame/prepare/rootCover.ts`, `rootRegionOf`); grows to the grains asked, rounded up to two
  significant bits (`frame/io/memory.ts`, `growWebgpuRootRegion`). A budget with no streaming slot
  says so (`root-cover`).
- A page lands INSTALLED: pool stages the on-disk bytes ([FORMAT.md](format/pages.md#pages));
  compute passes transcode them into the resident page, one write of bytes and one pass a batch. A
  batch stays open across the microtasks of a task, the pages landing a microtask apart; it goes at
  512 pages or the staging's 4 MiB, at the first task after its first page, and ahead of anything
  else the session submits or waits for (`gpu/core/sessionHandle.ts`, `armQueue`), so whatever reads
  the pool finds the page installed. Pass 1 (workgroup per page) unpacks strips, writes every vertex
  the page stores. Pass 2 (a level of pages per dispatch) copies vertices a page names from the
  clusters holding them (`dependencies`: one page of each streaming page of the closed list in the
  page's bundle, installed before it). Files: `geometry/residency/queueInstalls.ts`,
  `geometry/pages/install/installer.ts` (the shell the CDN core holds), and the `pageInstall` family
  it fetches (`installCode.ts`): `installBatch.ts`, `installPasses.ts`, `transcodeWgsl.ts`;
  `pages/pool/commit.ts`. Space taken = resident bytes (`geometry.residentBytes`); a page wider than
  its room is left unwritten (version word zeroed); the source refuses one the manifest does not
  size (`frame/backend/readPage.ts`).
  Voxel brick and index pages are written as is.
- Past the pool the cut keeps the host's screen error: pool holds the most recently asked pages, the
  rest draws by resident parents (`coverage-budget`).
- Runtime pins the world top alone; object roots are view-held pages, counted in the session's CPU
  budget. Resize copies what fits; a refusal keeps the pool. A pool that holds the catalogue at
  its homes grows its buffer to twice its bytes at least, within the room its budget gives it — its
  budget's slots beside its root region (`session/memory/pools.ts`, `geometryRoomBytes`) — and
  keeps it while the layout fills more than a quarter of it (`pages/pool/resize.ts`,
  `bufferBytes`): the pages a join brings land in the room the last growth left, or in the homes a
  release let go — a cell merged again —, the buffer kept, nothing probed nor copied; a layout
  fallen to a quarter gives the room back, to twice itself. What the pool holds is its buffer
  (`GeometryPool.allocatedBytes`), as the admission counts it. A probe asks the device the bytes of
  the buffer the pool is laid out in next (`resizedBytes`), and is let go as it is made
  (`residency/poolGrants.ts`, `probeOnly`): no frame is drawn beside one. A source let go leaves
  the census with its streaming pages (`frame/prepare/catalogueGrowth.ts`, `forgetCatalogueUnits`):
  their homes are holes from the pool's next layout on, which the pages joining after them take
  first fit, holes beside each other one, those at the span's end given back (`pages/pool/homes.ts`,
  `freeHomes`), and the root region comes down to the root pages left: a cell merged again and again
  holds the pool at one cell's bytes.
- A packed rank finds its root (`rootOfPacked`, `geometry/selection/placements.ts`) by one read and a
  short scan, never a search over all the roots: the index keeps each root's first rank and, for
  each 16 packed ranks, the root of the first one (`bucketRoot`, 4 bytes for 16 ranks: 20 KB for
  80 000). The root of a rank is the last whose first rank is not past it, the answer a binary search
  gives; a root of no page is never it. The table is rewritten with the bases (`postPackedBases`) or
  opened as a packing places its roots (`openBuckets`). The virtual textures' tile of a feedback
  rank uses the same helper (`bucketsOf`, `lastAtMostIn`, `math/src/scalar/search.ts`).

### WebGPU: streaming and eviction

| Mechanism                            | Where                                                                                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requests per view, GPU priorities    | `geometry/dag/request/request.ts`, `gpu/core/selection.ts`                                                                                         |
| Requests, dependencies               | `geometry/residency/pageRequests.ts`, `requestedUnits.ts`, `requestReach.ts`                                                                       |
| Update: pages, victims, installs     | `geometry/residency/queue.ts`, `queueStarts.ts`, `queueInstalls.ts`                                                                                |
| Pool-pressure quality                | `geometry/residency/poolPressure.ts`, `frame/render/gpuCut.ts`                                                                                     |
| Nine settings                        | `packages/sdk-core/src/contracts/streamingOptions.ts`                                                                                              |
| Pacing installs                      | `geometry/integration/frameBudget.ts` (`createFrameGate`)                                                                                          |
| Cluster records; visible list        | `geometry/cluster/clusterResidency.ts`, `geometry/cluster/infoWrite.ts`, `geometry/dag/visible/visibleGrowth.ts`, `geometry/dag/visible/layout.ts` |
| Root cover pins                      | `geometry/residency/pinUpdater.ts`, `geometry/pages/pool/eviction.ts`                                                                              |
| What the host keeps, by request rank | `frame/io/hostLists.ts`, `geometry/streaming/hostRanks.ts`, `rankClosures.ts`, `wasm/arenaInts.ts`                                                 |

- A view asks for a LEAF of the culling tree (clusters of one group; consecutive packed pages) in one
  three-word request: first page, page count, priority. Readout holds one request per leaf; its two
  lists start at `streamingMinRequests` (65 536); grow to a quarter over what a readback asked when
  two in a row asked more than held; give back a fiftieth per readback after thirty under half; cap
  `streamingMaxRequests` (1 048 576); both 4 096 to 1 048 576 (`dag/lists/requestSize.ts`,
  `dag/queueGrowth.ts`). A cut past it is read by its head.
- One update per frame; requests re-read when a view's readback is new. Requests: streaming pages of
  the leaves every view asks for, each at the highest priority any view gives one of its pages; plus
  pages they depend on, each at one more than its highest dependent (one per hop). A requested page
  is never a victim; one that stops being requested moves to the use order's end. `prefetch`
  (residency queue's third argument) asks pages at a caller priority, kept up to 0xffffffe0, none at
  0; left out, asked ahead of every view's request, nearer deadline higher.
- What a frame pays for its requests (`requestedUnits.ts`, `requestReach.ts`, `pageRequests.ts`):
  which streaming pages are requested is kept from one update to the next, never rebuilt from the
  whole cut. The pages every readback names (the drawn capture's, every view's, the shadow views',
  the imprints') and the prefetches' are listed, sorted and differenced with the last update's
  (`cut/adoption/delta.ts`); what changed enters a counted group closure of the requests' own
  (`cut/groupClosure.ts`, `apply`); its keys are counted by holder, the root cover apart
  (`cut/adoption/keyUnion.ts`), and a streaming page holding one is requested with the pages it
  depends on. A frame pays its list, O(requests), sorted in place by the readbacks' sort
  (`dag/readoutWords.ts`, `sortCounted`: a radix sort past a few thousand pages); the closure's
  difference; and a walk of every requested streaming page up its parents when one starts or stops
  holding a key, the cover moves or a source files keys. Priorities are read by the starts alone,
  for pages neither started
  nor resident: they are walked only on an update that can start one (room under
  `streamingPendingPageLimit`), from the requests whose closure or lifts reach such a page — marked
  down the groups from its records through `structure.sources`, only through groups the requests'
  closure holds —, or from every request when most requested pages are such (at load), in a table
  dense by streaming page and stamped by an epoch, no page hashed; each started by the record that
  first noted it, ties in the order first noted, as when the table was rebuilt from the whole cut. A
  converged view walks none. Host memory: 14 bytes a streaming page of the catalogue, then tables
  sized by the requests and their closure.
- Unique requests, as percent of the streaming slots the budget pays for (`pressureSlots`), scale the cut's screen error (GPU cut divides
  its pixel threshold by it): over `streamingQualityMaxPoolPercent` (85) two updates running, scale
  falls 3 % an update to `streamingQualityMinScale` (0.3); under `streamingQualityMinPoolPercent`
  (70) thirty updates running, rises 1 % an update to 1.
- New streaming pages (requested, neither started nor resident) start highest priority first, at most
  `streamingPendingPageLimit` (128) less pending. Each takes a free slot, else the first streaming
  page in use order that this update does not request, has landed, holds no root cover page, and that
  no started or resident page depends on; none left, no more starts.
- Started pages install in start order once their bytes are in, at most
  `streamingMaxInstallsPerFrame` (128, never above pending) per frame; one whose object turned
  invalid meanwhile is dropped on arrival.
- A read has first the loader's quick tries (`geometry/cluster/checked.ts`: 6 requests, full-jitter
  waits from 250 ms to 4 s, behind its origin's connectivity gate, `connectivity.ts`). A read the
  network fails never reaches the failure policy: it waits at its gate, holding its place, its
  part drawn by what is resident, till the gate's own probe opens it. What fails by a
  server's refusal that may pass (408, 425, 429, 5xx) is never given up: it waits 30 s, 60 s, at
  most 2 min, spread. An address cut off (its origin reached, its read still fails by the network,
  twice confirmed: CORS, a block, a refusal) is refused at once,
  `cannot read <url>: CORS or refused` or `blocked or refused`, its object invalid. A cause that
  would fail again (404, 403, bytes not those announced) is requeued at once, up to
  `streamingRetryCount` times (3 default; negative = endless). First failure (warning) and give-up
  (the failure) are said once; after give-up the page's object is invalid and none of its pages
  are read. A server's `Retry-After` (10 s at most) is the floor of
  every wait. Baked texture levels: same (`geometry/streaming/failures.ts`).

  ```ts
  const world = createWorld(canvas, { streamingRetryCount: 5 }) // pages and texture levels
  explorer.setStreaming('streamingRetryCount', -1) // without end, from the next failure
  ```

- Simulated bandwidth: `streamingByteRateLimit` in MB/s, negative (`-1`, default) = none. With one,
  each frame gives each page whose bytes are in `seconds · limit · 1 048 576` whole bytes (seconds
  since the previous frame), counted against the page's stored size, before install; a page with
  bytes left makes pages behind it wait. Checks in order: installs per frame, bandwidth, installed
  (or dropped if invalid or failed). `0` installs no streaming page; a root page (HLOD cell's coarse
  page, root-cover page) installs whole, never slowed (`geometry/residency/queueInstalls.ts`).

  ```ts
  const world = createWorld(canvas, { streamingByteRateLimit: 2 }) // 2 MB/s
  explorer.setStreaming('streamingByteRateLimit', -1) // unlimited again, from the next update
  ```

- `DEFAULT_PAGE_WORKERS` 128 reads; `DEFAULT_PAGE_TRANSFER_BYTES` 16 MiB (`session/engine/common.ts`).
- A page made at run time (a mesh's cut, a merged cell, a voxel level's bundle) is no file: the
  worker answers a cut as views on the one buffer it was cut in, transferred, and the pages stay
  there at `held:` addresses — no `Blob`, no object URL, no `fetch`, no digest check, since no byte
  travelled (`geometry/streaming/served.ts`). The streamer reads them in slices of the main thread:
  each slice admits its first read, then reads while `MAIN_THREAD_FRAME_MS` (2 ms) is not spent,
  the work the reads woke counted; the next waits a task (`servedTurns.ts`). Released with the last
  mesh and session that read them (`session/world/cuts.ts`).
- A cut or a merged cell is kept from one opening to the next under the digests of the module that
  cut it and of its packed triangles, and the version of the JavaScript that shapes a cut
  (`CUT_STORE_VERSION`, bumped with any change to it), in the task's own thread: unchanged
  triangles — a terrain reopened — are read back, the digest of the whole entry written with it
  checked (`cutDigest.ts`, about 1 ms for 1.5 MB), never cut again; a damaged entry is cut again in
  its place (`geometry/runtime/cutStore.ts`). In a browser the store is the origin's IndexedDB, the
  least recently used out past `CUT_STORE_BYTES` (512 MiB, declared: a smaller store only cuts again
  sooner; `cutStoreIndexedDb.ts`); a page of an older version holding the database open leaves the
  cuts without the store until it lets go, a newer version is never blocked by this one, and a
  connection closed is opened again; a thread without IndexedDB keeps nothing.
- A streaming page is never a victim while a started or resident page depends on it. Visible-cluster
  list: 12 bytes a cluster.
- What the host's page cache keeps after an image — the root cover, the drawn list, the cut and the
  bundles each cut record is installed after — is a set of request ranks published as a delta
  (`frame/io/hostLists.ts`, `retainedRanks`). The SDK module's kernel marks it (`ranks_mark`,
  `page-codec-wasm/src/ranks.rs`, through `geometry/streaming/hostRanks.ts`) on integer tables in
  its arena, made when the catalogue opens, grows or its cover changes and never in a frame: a rank's
  bundles as request ranks, offsets, ranks and a tabled word by rank (`rankClosures.ts`; a rank a
  compaction gives back is tabled again for the request that takes it, `vacateRanks`), each
  packed page's rank and a row a root-cover record, the bundles of the pages whose rank's records
  disagree, and the pass's stamps (`passes`, `closed`) and marks (4 bytes a rank for each of five
  tables, 4 a bundle of a rank, 8 a packed page). The three lists are read where the engine holds
  them, by offset: the cover's rows, the shown pages' packed ranks (copied into the arena when the
  shown list changes), the asked cut's held list (`createCutDelta`'s lists, in the arena) or past
  the page budget the wanted records' packed pages (`residency/sets.ts`). A moved frame copies no
  list, reads no record and makes nothing; the engine's difference names what entered and left from
  the marked list. A held cut walks nothing. A readback's request lists, and a
  shadow or imprint descent's, are lists read by a count, grown to the longest read and never cut
  (`dag/uniforms.ts`, `residency/descentRequests.ts`); the readbacks the streaming reads are
  written into lists it holds (`residency/queueState.ts`, `freshCuts`).
- The nine settings are world, session and render options; `explorer.setStreaming` changes them
  from the next update.

### Partitioned scenes

A partitioned scene ([FORMAT.md](format/prepared-scene-tables.md#world-grid)) is read as the
camera reaches it (`partition/`, `scene/drive/partitionFrame.ts`).

| Mechanism                       | Where                                                             |
| ------------------------------- | ----------------------------------------------------------------- |
| Reach and margin (`KEEP`)       | `partition/reach.ts:placedReach`, `partition/reach.ts:keepRadius` |
| Cell index walk, decode         | `partition/cellIndex.ts`, `partition/cellDecode.ts`               |
| Rows sized, grown in place      | `partition/sizing.ts`, `growth/growth.ts`                         |
| Bundles HLOD cells hold         | `partition/cellHolds.ts`                                          |
| HLOD cell wished, held, told    | `hlod/hlodCells.ts`, `dag/worlds/worldFollow.ts`                  |
| Instanced HLOD actor placements | `hlod/hlodRows.ts`, `partition/placements.ts:placeActor`          |
| HLOD actor records, by cell     | `hlod/worldHeadReads.ts`, `frame/prepare/lateActors.ts`           |

- Error target never shortens reach: a cell left unread would be missing, not coarser.
- A cell's HLOD actor stays drawn until its replacement is ready (`dag/worlds/worldFollow.ts`).
- First frame reads the view's bytes (`primePartitions`); cells, arrivals, texture tiles spend one
  main-thread clock per frame, in that order (`MAIN_THREAD_FRAME_MS`); streaming pages spend none.
- No image is presented until the main view has loaded once: every wished HLOD cell showing its own
  content, cut waiting on no page, and nothing the world's scene holds still on its way to the
  session — a change not seated, a mesh being cut, a batch whose classes compile (`viewLoading`,
  `EngineContext.arriving`, `WorldCells.shown`; `frame/loop/firstImage.ts`): a terrain made while the
  session opened is in its first image, never the sky's ground where it stands. Only what was on its
  way when the rest had loaded is waited for, not what the scene asks after: a scene that changes at
  every frame shows its first image all the same. A model loading over the network is not waited
  for. Once shown, none is withheld again.
- Loaded, that view waits still while it would be drawn with a part missing
  (`frame/loop/firstImageWaits.ts`): its roots' cut not read back, the list of visible clusters it
  asks not in place, the code of a pass that says this view shows it (`PassSlot.shows`) on its way —
  thin water in the view's cone or under the eye, never water beside or behind it; a pass that says
  nothing joins a later image — or, water in that view, a program compiling.
  Bounds: five seconds past the load in all (`FIRST_IMAGE_WAITS_MS`), never set back before the
  first image, a network cut off included, a gap between two frames counted for a second at most, a
  hidden page's included; for each readback, three images drawn, so that a scene that changes at
  every frame is shown at once. Past them the image is shown as it is, and the rest joins it as it
  lands. With `loadingVeil` off, none of these waits is made.
- Tables grown beside the cut and put in place draw a view at rest again (`joinLandedRoots`).
- Placements are sized by reach, cell size, stretch; outgrown, they grow in place (`growsInPlace`):
  appended into room the cut's tables kept (`dag/pack/pack.ts`, `appendDagRoots`); past it, cut
  remade over every root at twice the capacity, first main cut whole (`growth/webgpuGrowth.ts`;
  `DagCapacity.ahead`). An engine that cannot grow them leaves cells past the placements waiting,
  said by name (`onPartitionOutgrown`, `content-refused`), never opened again.
- Content joining a running session — a mesh, a model's sources, rows grown — is drawn by the image
  that follows its join, as a primitive a scene adds is: the first cut keeps a fixed room past its
  roots (`dag/pack/packCapacity.ts`, `OPEN_ROOM`: 4096 pages, records and primitive nodes, queue
  entries for twice as many, 4096 placements within the depth of the placement tree, 16 levels;
  about a mebibyte, its slots seeding no thread of any descent while empty — `PackedDag.live`,
  `dag/encode.ts`, `liveBlocks`, `dag/flagSections.ts`, `liveQueueZeroEntries`). Its placement tree
  is laid out for that room and asleep — no member, no level — until the placements ask it as a
  growth would (`dag/placement/placementTree.ts`, `treeAsked`: more members than one group in the
  slots it would lay out, twice those held at least), then woken in place at that join
  (`dag/pack/packWake.ts`): whether a world holds a tree follows its placements, never its room. A
  session opened on nothing keeps such a cut beside it (`GrowthInFlight.spare`), the roots taken in
  place join at that image's entry (`growth/grownCutStart.ts`), the join's root cover is loaded into
  the pool before them (`frame/prepare/catalogueGrowth.ts`, `loadCatalogueCover`), and a mesh is
  seated as soon as its resource is cut (`session/world/runtimeParts.ts`, `seatLanded`). A cut made
  beside for fewer roots takes those that came meanwhile in its room before its swap.

## Out of memory

Public contract (refusal codes, `gpu-out-of-memory`, what the page sees):
[SDK.md](sdk/memory-budgets.md#out-of-memory-is-absorbed); shadow pool's:
[SHADOWS.md](shadows/memory.md#memory). Every pool (`memory/outOfMemory.ts:halvedPool`): a refused
pool is redrawn at half its bytes, down to its floor.

- Pools (`geometry/residency/poolGrants.ts`): floor refused at prepare fails the session.
- Frame targets (`src/frame/prepare/targetGrant.ts`): those in place stay drawn into while a new size is
  funded and made beside them; a refusal is said and asked again after its wait, the scale stepped down where
  it can. Frames hold only where no targets in place hold all but the size (#1576).
- Texture pool growth (`src/frame/io/memory.ts`): pool kept, asked again after a wait.
- Lost device: the loss path.

## Coverage counters

Contract: `packages/sdk-core/src/contracts/metrics.ts`.

- `pagesDetached` = cut churn; `cacheEvictions` = pressure signal. `uncoveredTriangles` is `null`.
- `residencyRequestsWalked` = requests the streaming's last update walked for priorities (0 on a
  converged view); `residencyUnitsWalked` = streaming pages it walked (0 when no request moved).
- A URL failed by a cause that would fail again is retried at most 3 times a session, then given
  up, `degraded`, never `fatal`; one failed by a cause that may pass waits and is asked again. A
  cover page prepare cannot read or load leaves the cover (`frame/loop/bootstrap.ts`,
  `leaveRootCover`): no longer awaited nor pinned, never streamed again, its geometry said as
  `content-refused`; prepare goes on and the session draws the rest. Only a stop — the session
  closed, the device lost — rejects prepare.

## Virtual textures

| Mechanism                              | Where                                                                |
| -------------------------------------- | -------------------------------------------------------------------- |
| Tile geometry, layer size, pinned tail | `texture/tiles.ts`                                                   |
| Image feedback                         | `materials/virtual/feedback.ts`, `modules/virtualTextures/reduce.ts` |
| Request priority, prefetch             | `modules/virtualTextures/requests.ts`                                |
| Victim queue, exact LRU                | `materials/virtual/evictSortWgsl.ts`                                 |
| Residency bias                         | `materials/virtual/residencyBias.ts`                                 |
| Streamer                               | `virtual/streamer/streamer.ts`                                       |
| Lanes and pools                        | `geometry/residency/memoryBudgets.ts`                                |
| Pool growth                            | `frame/io/memory.ts` (`followTexturePressure`)                       |
| `flush()` pose                         | `modules/virtualTextures/barrier/converge.ts`                        |

- Only layer count follows budget. Every texture's tail is resident from `prepare()`; a missing tile
  uses its finest resident ancestor.
- The streaming is a module, on by default (`virtualTextures`, [modules](engine/modules.md)): off,
  a world's sessions write, read back and hear no feedback (their programs those of a scene that
  wears no texture), serve no tile, ask no warm-up (answered warm) and grow no pool, and `flush()`
  converges nothing; every texture is drawn from what its pages hold — its tail, and the tiles
  already resident, which stay until the budget or another world's arrivals take their places. The
  read side — the atlases, the page tables, the pools and tails, the sampling, the request text —
  stays in `materials/virtual/`, read whatever the module says.
- The worlds on one device read one set of pages (`materials/virtual/streamer/residency.ts`): a
  texture worn in two worlds is one slot, sent once; each world keeps its own feedback, pump and
  bindings ([the internal session](engine/the-internal-session.md#one-set-of-texture-pages-for-every-world)).
- Each lane's pool starts at its floor (tails + one tile). A lane whose arriving tiles find no place
  grows one layer per image while short, within its budget share (`texture-pool-grown`); `flush()`
  waits for the growth. A refused growth keeps the pool, asked again after a wait.
- Uploads per frame: 32 tiles, then host ceilings in bytes and ms; a pass's first tile goes.
- Image feedback: one pixel per 16 × 16 square, every square pixel once in 256 images. Named tiles
  served by priority: pixels that named a tile times (its level + 1), coarser first. A tile served
  three or more levels coarser also asks the tile two levels finer. For a jitter round of feedbacks
  heard after a tile served or left pending, those pixels name what is missing (a pass hears every
  copy of the feedback that came back since the last, in order, and one that heard none while one is
  on its way back is no quiet one); a barrier asks every pixel, and so does
  a still view (its camera unchanged) on the two images after a pass that landed tiles, tiles left
  on their way or not, or after the pool grew (`hearsEveryPixel`): a pixel names one missing pick at
  a time, and its next one is named at once, not a round of the rows (512 images) later. A tile that
  stays on its way lands nothing: the images after hear their speaking pixels alone until the next
  landing (`sinceLanded`). A tile left
  waiting for its bytes is asked again each pass until it lands (`pump.ts`), a pass that stopped on
  its budget before the ask keeping it for the next, never left for the feedback to name again.
- A barrier at a pose its view converged already draws no image of its own: the image after that
  convergence was the view's final one and is still held, no seat served a tile since, the barrier
  asks no jitter phase more (`convergedBefore`), and an image of the view as it stands is held, drawn
  at the size in the targets the convergence drew at (`drawnAtSize`: the dynamic resolution moves no
  revision) (`converge.ts`). Its round drawn again would hear nothing and void the final image,
  which the next frame draws again: a page waiting for its pages at every frame, or a reference's
  hold, would never hold.
- A place unread for 16 images is free; least recently read leaves first, over the following 31
  images, finer level first within an image.
- A pool with places above 95% in use or pinned adds a level offset to every atlas read (at most 4
  levels, up by a fifth of the gap from 95% per image, down as fast); none when pinned tails fill
  over 65% (`materials/virtual/residencyBias.ts`).
- A texture's lane is set by the compiler's quality gate ([FORMAT.md](format/textures.md#textures)).
  A texture appended past budget is refused (`TEXTURE_BUDGET`); nothing drawn is evicted.
- Dicing's height-map tiles are asked once an image, at the level a view's longest side over the
  dicing rate reads (`visibility/tessellation/warm.ts`). A flushed pose is deterministic
  (`pose-settle`).
