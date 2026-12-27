# Overview, probe placement and the order of the passes

Part of [Light that bounces](../light-that-bounces.md).

Dynamic, on by default (`bounce: false` turns it off, `world.bounce = null` gives it back to the
quality preset; the `bounce` module, on by default, is a
switch over it: off, the image `bounce: false` draws, and nothing of it fetched or held). World probes hold a probe cache: a
per-probe direction map of light, traced through the world field with surface-atlas light
at hits (`bounce/cache/`, `bounce/probeRayWgsl.ts`, `lighting/surfaceAtlas/hitWgsl.ts`), a budget of
probes per frame (level's `radianceProbeBudget` × `viewProbeUpdateSpeed`, `bounce/`). View
probes read it for rays the screen and near scene did not answer, and light pixels (below). Hit
light = cache's final lighting: declared lights' direct light, shadows traced through the field,
sky, cache's own radiosity.

Its code — probes and pool, probe cache, view probes' kernels and passes, diffuse grid,
resampled gather, the translucent light volume's making and its own cache — is the `bounce` family (`modules/bounce/bounceCode.ts`), behind a row of the pass slots
(`modules/bounce/engine.ts`, `BOUNCE_SLOT`): fetched as the preparation starts where an image would
run it (the bounce asked; the reservoirs gather none without it, `bounce: false` drawing the sky
light's image whatever the final gather says); its ask rigs the probes and asks the view probes'
kernels at each frame entry. While it is absent no probe is rigged, the pre-light step tells the
lighting the probes left it nothing and the metrics count none (`castNoProbes`): the image of
`bounce: false`. No image waits for the bounce, the first one included (#1677): the preparation
swaps the code's round in, asks its rig once the programs the first image binds landed
(`startSlotsAhead`) and ends without the code where it has not arrived. A session whose preparation ended without the code wakes for it
(`followBounceCode`), the preparation asking the programs of the module off's images and waiting
for them, so its first image is neither held nor swapped on them, and a round refused is told once (`bounce-unavailable`, the bounce's reason, none
while the module is off), forgotten by the first ask of the code a later round brings, which rigs the
probes (`askBounce`). So does one whose rig comes to be owed after its first image with none in place —
the host's word on with the code loaded, a view that draws light after one that drew none, a lamp, a
sky light or a surface that gives light come later (`wakeForRig`). What the rest reads
whatever the bounce does stays in `lighting/bounce/` — settings, the rules of what casts, the marks'
shapes, the writer of the lighting's words, the holds' releases, the view probes' store
(`screen/store.ts`: the settings' watch, the metrics, the meshes' grid the reflections share, the
stand-ins — the grid and the stand-ins given back at the module's stop, `ViewProbeStore.release`, the
grid kept where the reflections' meshes' stage culls through it: the store its one owner, which gives it
back at a later stop that finds none culling or at its disposal), the meshes' stage the reflections run too (`screen/meshStage.ts`) — and in
`lighting/translucentBounce/` — the volume's texture or its stand-in the blends and the fog bind, its
layout, settings and read texts. Tests, proofs and the bench read the module's interior through its
kit (`modules/bounce/kit.fixture.ts`).

The module's word (`world.modules.set('bounce', …)`, the world's gate read live, `bounceRuns`) folds
into the session's word every image reads (`rt.bounce.wanted` = the host's `bounce` word, while the
module runs, the session is not waking for its code and its probes were not refused). `bounce: false` keeps the pool for a
switch back; the module's stop gives back everything (`modules/bounce/release.ts`): the probes and
their probe cache, the diffuse grid's and the translucent light volume's own caches, each view's
view probes, translucent light volume and reservoirs, the view probes' kernels, the field's
occlusion, the meshes' grid and the stand-ins, retired, the last image's counts and a refused rig's
reason forgotten; the session's close gives them back through the same release. Started again after
the first image, the images are the module off's, no frame held, until the code rigged the probes
again and what the image's gather reads answered — the view probes' kernels, or the near occlusion's and the diffuse grid's probes or the reservoirs' kernels where they gather
(`wakeBounce`, `askViewProbes`, `askGatherAhead`) —, then bounce, converging as after a first rig ([Modules](../modules.md)).

## Where probes are

Four levels, each a 48-cell-per-side cube centred on the eye, snapped to its
cells: first reaches 25 m, cell 1.04 m; each next level twice as far, cell twice as wide: 2.08,
4.17, 8.33 m (`cascadeLevels`, `cascadeSize`, `cascadeHalfExtentMetres`, `cascadeBase`,
`sdk-core/src/bounce/cascades.ts`). A level slides by whole cells with the eye. Beyond the last
level: sky light answers (below).

## Probes only where image reads

A level holds 110 592 cells, four 442 368; a probe is made only
for a cell the image reads, from a 16 384 pool (`probePool`), all GPU (`bounce/pool/`).

- Image casting view probes marks from their points once placed (uniform ones, one per tile, and
  adaptive ones: `bounce/pool/poolMarkWgsl.ts`, `markProbes`). Pool pass runs after placement
  (`frame/render/preLight.ts`: `placeViewProbes`, `encodeQueuedBounce`, `traceViewProbes`);
  placement also asks the probes of their pixels (`screenData`).
- Each point finds the finest level holding it (where two levels share the answer, per-pixel
  per-frame noise marks both in turn) and sets a bit for each of the eight probes around it; sky
  marks nothing.
- Image casting none marks from last image's cast points; if none, a thread takes a pixel of the
  image downsampled by `viewProbeInterpolateDownsampleFactor` (2) then
  `viewProbeMarkDownsampleFactor` (2), one of a four-rooks pattern turning with frame
  (`markImage`).
- Same pass (`modules/bounce/pool/poolWgsl.ts`, kernels in order: `clearIndirection`, marks, `updateProbes`,
  `clearWork`, `allocateProbes`, then choice of probes to trace and dispatch arguments): a probe
  whose cell left its level when it slid is given back, so is one nothing read for
  `viewProbeCacheFramesToKeepProbes` frames (8), unless the pool has room and the probe was read
  since its inputs last moved and the view last moved or turned; an adaptive probe follows the
  same rule; a marked cell with no probe takes one from
  the free-slot stack; given-back probes come first. Pool with none left refuses a mark: cell
  unanswered, next level or sky light answers (`refusedMarks` in diagnostic).
- Counters return to CPU a few images late via a readback ring (`modules/bounce/pool/pool.ts`): probes
  alive, probes holding nothing yet, probes that still owe a trace and the oldest trace among
  them, marks refused, slots given, probes queued, cells marked; series stays open while any probe holds nothing or owes a trace.

Full update (`modules/bounce/pool/pool.ts`, `discard`): gives every probe back, takes new ones for cells the
image marks, traces all in that image, no budget. Happens on pool's first pass, the pass after
probe cache maps were remade, and when sun colour (first directional light giving indirect
light) or sky light colour changes by more than 4× between images (`frame/prepare/globalLighting.ts`;
setting `surfaceAtlasPropagateGlobalLightingChange`, on by default, turns the last off). Any other
light or placement change only reopens the series: probes traced anew at budget.

## What lit passes read

A one-layer table (`bounce/atlas.ts`) names the pool slot holding each
cell of each level (`publishTable` of `modules/bounce/pool/poolWgsl.ts`). Table names a probe once its first
trace is queued, forgets it when given back; probe cache tags say which cell and level a map was
made for, mismatch = none. View probes find eight probes round a point in it, read their maps
(`bounce/viewProbes/cacheReadWgsl.ts`).

## What is traced, in what order

- Probe holding nothing yet precedes every refresh: finest level first, cells nearest the eye first,
  up to frame's queue, not budget. Queue = greater of 1/6 pool and 4× budget, in rows of a power of
  two (`probeQueueFor`, `sdk-core/src/bounce/contracts.ts`: 2752 probes at default budget, 5504 at
  greatest settings ask).
- Already-traced probes take what budget leaves, by priority: frames from probe's trace to last use,
  over its level plus one, log₂ cut to a bucket (lowest first; `modules/bounce/pool/poolWgsl.ts`).
- A still world traces each probe twice, then no more (`judgeMoves`, `refines`). The first round
  follows a change of the lights, of the view or of what the traces read: the surface atlas, a page
  of geometry, clouds that drift (`frame/render/probeInputs.ts`). The second round starts once the
  first is complete: a probe's filter reads its six neighbours, so it reads their new maps. A
  probe's first trace also asks every probe of the six neighbouring cells for one more, adaptive
  ones included. Then the series closes and the
  frame holds.
- While the surface atlas is at work, each drawn image traces the probes again: the atlas reads
  their light back, so it settles on the light they hold. That asks for no image, and once the
  atlas is done the two rounds are traced on its settled light.
- Each view is judged against its own last image (`frame/render/probeView.ts`). Two still views
  drawn in turn, such as a placed view beside the main one, both hold.
- A view holds if and only if its image was drawn since the pass that settled the last change it
  depends on, and no pool it wants has a change still to take (`modules/bounce/pool/poolWaits.ts`).
  It depends on the world, on its own move or turn, and on the cells its own images opened. The
  statistics give the oldest trace among the probes that still owe one: a change is settled once
  none is older, twice over where the light moved.
- A view in flight keeps itself awake alone. Beside it, a still view takes a change of the world,
  then holds. If its jitter opened cells meanwhile, it is drawn once more after the flight.
- A frozen cache keeps no view awake, and a pool keeps awake only the views whose images want it.
- A view that turns on the spot traces nothing again. It traces the cells it newly reads, and the
  probes behind it leave after the frames the pool keeps an unread probe.
- A view's flight ends when its light is settled. A still view held on that flight is then drawn
  once more, for the maps beside the cells its own images opened.
- A view is let go at once when it is released, parked, or held without wanting that light
  (`frame/loop/flightsLeft.ts`): no other view waits for it. A view of `world.addView` has a next image until it is removed, however low its
  `maxFrameRate`: it is never let go between two images, and `besideAwaited` is true till its light
  is settled. The loop has an image at every display tick either way: the views that hold draw
  nothing in those. A host that calls `Engine.addView` itself says so by `scheduled`; without it, a view
  not drawn for 60 main images is let go. So is a view the device refuses
  its targets at more than 60 asks in a row. What a view let go still owes is drawn when it comes back.
- `converged` is false while a view that wants the light waits for it, its own move included.
- A change that only the image shows wakes no probe: a cut read back, the render scale, the clear
  colour (`frame/gate/imageCauses.ts`). Any other change of the resources wakes them.
- A shadow caster's move wakes the probes, with or without a shadow cache. One whose object pins its
  shadow to the static cache wakes them only while no cache holds that shadow: held, it stands
  however the object moves.
- The image that carried a change may be dropped: the pool asks that change again of the next one
  (`modules/bounce/pool/poolChanges.ts`).
- A probe costs a whole map's cost, 1/4 past `viewProbeCacheDownsampleDistance`, 4× within
  `viewProbeCacheSupersampleDistance`.
- Budget = level's `radianceProbeBudget` (100, 150 or 350 probes) × `viewProbeUpdateSpeed` (held
  0.5 to 4): a probe count, not a duration (`passMs` in `metrics.bounce` publishes last pass
  duration).
- Probe map traced in 8 by 8 ray tiles. Default (`viewProbeCacheTraceTiles: 'automatic'`):
  view probes add their pixels' cosine lobes to world probes round them (`scatterLobes`), and each
  world probe's tiles are cut by them: first-level tile (half side) cut in four where lobes weigh
  anything in its direction, again where they weigh more than
  `viewProbeCacheSupersampleTileBrdfThreshold` (0.1), as far as probe distance allows (one
  level past downsample distance, two within it, three within supersample distance). No view
  probe lobes, or `'half'`, `'full'`, `'supersampled'` (one level for every probe): uniform tiles.
- New trace replaces probe map's radiance: written whole into raw atlas, then filtered with six
  neighbours' into final.

```ts
const world = createWorld(canvas, {
  // Trace at twice the resolution the directions the pixels read most (lobes weighing above 0.2 rather than 0.1).
  viewProbeCacheSupersampleTileBrdfThreshold: 0.2,
  // The diffuse grid gathers the indirect light; its probes are moved off the surfaces before they are traced.
  finalGatherAlgorithm: 'diffuseGrid',
  probeCacheIrradianceProbeOffsetMode: 'gbuffer', // 'none', 'gbuffer' (the default) or 'worldField'
})
```

Diffuse grid probes need not stay on cell centre (`probeCacheIrradianceProbeOffsetMode`):

- `'gbuffer'`: before a queued probe is traced, one workgroup looks at its projected pixel and 63
  more within 16 pixels (`modules/bounce/diffuseGrid/offsets.ts`); each pixel showing a surface at least as
  near as the probe votes for a place 1/5 along its normal and 4/5 toward the eye, 3/4 of 1/4 cell
  off the surface, if within 1/4 cell of cell centre; probe stands at mean of votes (keeps place if
  none voted).
- `'worldField'`: probe within 1/20 cell of a world-field surface tries 64 places
  within 1/4 cell and moves to the one farthest from surfaces.
- `'none'`: every probe on cell centre.
- Offset lasts with probe slot; adaptive probes move like others.
- With `'worldField'` found place is added to the offset the probe
  already had, and the sum is held within 1/4 cell of cell centre, as `'gbuffer'` votes are.

A probe ray leaving the scene reaches sky (`lighting/atmosphere/skyReadWgsl.ts`): share of ray scene
lets through × sky light cube radiance in its direction (sky above horizon, sky light ground colour
below, black default), only where a sky light gives it (sky module's `skyLight` part).

- Pixel view probes read takes sky light diffuse from them; pixel they did not read takes sky
  light's own unoccluded irradiance (`bounce/applyWgsl.ts`).
- Scene with no sky light: environment (ambient, hemisphere) is the pixel's own term.
- Screen's own indirect light (`globalIlluminationMethod: 'screen'`): environment comes only through
  the share of its rays the screen left unanswered (`screenAmbientOpen`): no surface met, or one met from
  behind (`leavesFace`), whose shown face lights the other side. A face met gives its light instead.
- Sky light capturing in real time: probes wait for its first capture.
- A lamp or a sky light that lights the world rigs the probes. Bounce off,
  or the sky's first capture not there yet: sky light lights with unoccluded irradiance everywhere.
- Last lamp gone: rigged probes keep working, on sky light and emissive surfaces, and lamp's light
  leaves. A world with neither lamp nor sky light rigs none, casts no view probe, and its emissive
  surfaces bounce no light.
- A capture of the scene that lights it, no lamp in the world: no global illumination in its view. With a lamp it still reads the probes and its eye moves them.
- Sky light's colour changes, or a cube it was given or captured lands: probes restart, as for a
  lamp. The same colour given again at a relight changes nothing.

A cell no probe holds, or probe never traced for it, answers "not yet": next level reads and, past
last, sky light. A surface hit by a probe ray, view probe ray or reflection is read in surface
atlas (`lighting/surfaceAtlas/hitWgsl.ts`). A hit where cache holds no imprint, or no mesh imprint covers
the point, is dark, fills as imprints are captured. Bounce counts publish probes alive and holding
nothing yet (`liveProbes`, `unfilledProbes`).

Probe ray cut at `viewProbeMaxTraceDistance` (200 m default, the one distance probes and surface
atlas lighting trace to; a reflected ray has its own, `reflectionMaxTraceDistance`), past which sky answers. It leaves the probe centre, at nearest
probe ray start = diagonal of probe cell times its cache's scale (1 for the view probes' cache, which march
the near light themselves; 0.1 for the diffuse grid's, whose pixels march nothing), and marches the world field (`gdfTrace`,
[Distance fields](../distance-fields.md#distance-fields)): at most 256 steps per clipmap, surface
expanded by largest distance march read, ray stopped on a sample no mesh covers by noise; a ray
starting inside a surface brings back no light. Hit light read in surface atlas at march end point
(`scGlobalHit`): field gradient gives face, object grid cell one voxel off it gives objects near (up
to four, nearest first) whose mesh imprints are read, three voxels wide, until weights reach 0.9, ray
cone at hit = radius, coarsest imprint page, no feedback written. Still view whose cut refines or whose
pages arrive marks new surfaces' cells again (`modules/bounce/pool/pool.ts`,
`frame/render/encodeLights.ts`). Frame metrics publish pool state as `metrics.bounce`
(`BounceFrameMetrics`): probes exist, alive, still unfilled, cells marked and refused, probes
queued, placements holding a box (`geometry/dag/placement/placementBoxes.ts`).

## View probes run only where a surface is seen

The placement (`modules/bounce/viewProbes/placeWgsl.ts`) writes four lists from the depth pyramid's
nearest bound. Each kernel is dispatched over its list: a view of nothing runs none of them, and a
full view runs what it ran over the whole image.

- The probes on a lit surface (`spWriteProbe`): the rays, their composite, the filters, the levels.
- The tiles whose samples may stand on a surface (`spTileHasContent`): the adaptive placement.
- The tiles of pixels that showed a surface in this image or the two before (`spContentKept`): the
  temporal pass and the texel picks. The temporal pass writes two textures in turn, so a tile
  leaves the list only once both hold its zeros. A dropped history lists every tile.
- The tiles of the near occlusion that show a surface within a texel of their edge
  (`spListOcclusionTiles`).

A uniform probe takes its own pixel's surface at the jitter's first phase (`canonicalJitter`), and
stays on it at the others. Two worlds that reach one still view by other paths then place their
probes alike.
