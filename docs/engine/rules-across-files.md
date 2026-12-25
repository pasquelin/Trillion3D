# Rules across files

- **The source contract**: a mesh, material, model, cell or world the scene gains joins the running
  session in place (`addPlacements`, `PlacementGrowth`, `growth/webgpuGrowth.ts`), a world-DAG model
  included (`world/models/modelJoin.ts`), and the cells of a model placed again too: their first
  view grows the rows they share with its other placements under the session's growth
  (`CellPrimeIo.running`), never behind its engines; one the device refuses is said once as `content-refused`
  (`noticeRefused`) and the running cut kept. A placement destroyed — itself or a node above it, each node
  told first (`Object3D._destroying`) — tells every world that lists it (`watchPlacement`,
  `contentsHeld.ts` `createModelWatch`): its cells stand hidden at the world it stood at
  (`placedWorld`), the world drops it from its members and hides its rows at once (`unplace`), then
  forgets it at its next reconcile or opening, a session running or not, its cells closed — asked
  again while a session refuses, gone with a session that closes —, never parked; its rank is given
  back once every such world forgot it, no join of it runs and no cell of it is held
  (`modelFates.ts`, `releasePlacement`), at its destroy when none lists it. A session opens again for a lost device and for an
  option, nothing else.
- **What replaces a drawn source waits until it draws**: a mesh given another batch — another
  geometry, another material entry, the copy of an entry it shared, a material's `side` or
  `transparent` written — draws from the row it holds while the row it moves to is taken hidden and
  joins the session; it is handed over to the newest such row that draws with every page the
  camera asks of it resident — the camera's cut walks the hidden row for the pages its view reads
  and draws none of it, read from a readback cut after its pages last landed, the descent reaching
  one level past the pages resident (`geometry/dag/asking.ts`, `sourceAsked`), the hidden row written
  with the mesh at each move while it waits, or composed with it on the GPU where its drawn row is
  (`session/world/poses/poseSeat.ts`, `writeMoves`) and
  walked no more once the mesh lets it go (`sourceLetGo`); every page while the
  camera keeps moving (`sourceResident`) —, the row it leaves parked in the same write
  (`session/world/seats.ts`, `handOver`): no image draws it nowhere or twice. The row joins the cut
  in the change list of the
  frame that draws it (`session/world/contents.ts`, `handOver`, `joinLanded`), its pages read in
  their pool slots, which that frame flags resident: the new look is in the image of the frame that
  follows its join — the next one for a resource cut, the one after its pipelines compiled for a
  class it brings, a graph's included (`placement/append/classGate.ts`), frames never held
  meanwhile. The batch a hand-over empties then leaves the
  table, and the last of a resource leaves the session with its pages — out of the cover, the pool
  and the catalogue, their bytes with them (`releasePlacements`, `append/webgpuRelease.ts`) —, the
  resource let go as a mesh leaving it lets it go (`cuts.ts`, `release`): a chunk cut again at each
  stroke holds one resource. A mesh whose new batch the session refuses draws
  as it was, the refusal said, until the next opening, which opens on the rows it moved to. A merged
  cell's mesh waits the same way before its placements give way (`assemblies/`), both at most
  `LIVE_MS` of frames (`session/world/residentWait.ts`).
- **A page needs no order with an opening**: whatever it builds, disposes, makes again on its own
  arrays or passes between its meshes, at any stage of a session's opening — waiting for the device
  and the scene's resolution, its plan taken, reading its cover, just opened —, no session is
  handed a page that is gone. A mesh never wears a resource let go: a read that awaited one its last
  mesh left meanwhile reads its content again, cut anew and streamed as new pages
  (`session/world/cuts.ts`, `cutOf`); a resource is let go once, and those a plan hands a session
  stay served until it closes (`Cut.held`). And no page fails an opening (load at best): a page of
  the cover the engine cannot read or load — its geometry let go, its read given up — is dropped
  from what the opening waits for and never streamed again, its geometry left out and said once as
  `content-refused` (`frame/loop/bootstrap.ts`); the session draws the rest, and what joins later
  draws.

- **One mechanism per concern**: one transform tree, one host boundary, one depth convention, one cut
  rule and one residency, one irradiance basis, one fog law, one two-step drawing of physics. A second
  one beside it is a defect.
- **Never per frame**: no pipeline compiled on the frame that first needs it (the frame is held,
  `frame/loop/framePipelines.ts`); no wait on a readback; no allocation in a steady frame; no work in
  a held frame (a view without temporal accumulation where nothing moved, `frame/loop/hold.ts`); no
  bounce pass once converged.
- **No garbage in a frame**: what lives across frames is kept with a count; a number crossing a
  call the optimiser does not inline is boxed, so a loop run every frame calls no function chosen
  at run time and hands a distance in a typed scratch rather than returns it
  (`physics/tiles/tilePlace.ts`, `wantedNear`); a walk run every frame reads its lists by index,
  walks a `Map` by `forEach` with a step made once (never by its pairs or an iterator), makes its
  callbacks once (`physics/followNode.ts`), sorts in place through a kept scratch
  (`math/src/sequence/stableSort.ts`: the built-in sort makes work arrays at each call) and keeps
  a table by slot in typed arrays rather than a map emptied each frame
  (`materials/virtual/slotCoverage.ts`); a function run every frame defines no closure that reads
  its parameters — its context is made at each call, an early return or not
  (`modules/particles/gpu/stepGroups.ts`, `arenaGroups`) —; a record read every frame is made by one
  literal naming every field in one order, each number field a number from its construction — a
  field read over records of several shapes is a generic load, and a fraction stored where
  `undefined` stood first is boxed (`sdk-core/src/modules/particles/spawnRecord.ts`, `ParticlePool.ahead`) —;
  a list refilled every frame is written in place with a count, never emptied by `length = 0`,
  which gives its store back (`modules/particles/gpu/poolCount.ts`) — each proved in bytes by
  `math/src/heapGrowth.fixture.ts` and `modules/particles/gpu/stepAllocation.test.ts`. A record or a list
  a frame writes in place at a module's top is made by `frameRecord` (`frame/frameRecord.ts`):
  between two frames it still names what the last one drew with, and a session's close puts it
  back as its module made it, so a disposed world is not reached through it
  (`tests/gpu/world/dispose.gpu.ts`). Whatever else a module keeps between two calls — a binding,
  a record, a table — outlives every session that wrote it: an object a function writes there is
  let go at a session's close, held weakly or by its owner (a root holds what drives it — its
  mixers, its sequences, its ragdolls —, `rootHeldList`; a key what it names, `weakValues`; a
  manifest the bytes it serves, `served.releaseWith`), or bounded and device-wide by design;
  `pnpm run check:held` reads every such write of the engine's sources — through a local alias, a
  table a module state holds (`map.get(key)!.add`, `state.byKey.set`), a value of a type
  parameter or `this` too, the state a factory called at a module's top keeps in its own scope
  (`contextReader`'s, `skyPass`'s); a `WeakMap`'s values, a `WeakSet`'s entries and a `WeakRef`,
  which keep nothing alive, are not read — and names each one in
  `scripts/check/check-held-baseline.json` with why it may stay.
- **The jitter stays in the image**: the cut reads it only in the render matrix its boxes are
  projected with and the frustum planes of that matrix (a box the raster covers in the half pixel it
  moves is never rejected before it), never in a level of detail or a request; the stochastic terms
  converge in the temporal history, which accumulates them over the jitter's phases.
