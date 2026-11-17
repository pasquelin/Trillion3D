# Light that bounces

Dynamic, on by default (`bounce: false` turns it off; the `bounce` module, on by default, is a
switch over it: off, the image `bounce: false` draws, and nothing of it fetched or held). World probes hold a radiance cache: a
per-probe direction map of light, traced through the global distance field with surface-cache light
at hits (`bounce/cache/`, `bounce/probeRayWgsl.ts`, `lighting/surfaceCache/hitWgsl.ts`), a budget of
probes per frame (level's `radianceProbeBudget` × `screenProbeUpdateSpeed`, `bounce/`). Screen
probes read it for rays the screen and near scene did not answer, and light pixels (below). Hit
light = cache's final lighting: declared lights' direct light, shadows traced through the field,
sky, cache's own radiosity.

Its code — probes and pool, radiance cache, screen probes' kernels and passes, irradiance field,
reservoir gather, the translucency volume's making and its own cache — is the `bounce` family (`modules/bounce/bounceCode.ts`), behind a row of the pass slots
(`modules/bounce/engine.ts`, `BOUNCE_SLOT`): fetched as the preparation starts where an image would
run it (the bounce asked; the reservoirs gather none without it, `bounce: false` drawing the sky
light's image whatever the final gather says); its ask rigs the probes and asks the screen probes'
kernels at each frame entry. While it is absent no probe is rigged, the pre-light step tells the
lighting the probes left it nothing and the metrics count none (`castNoProbes`): the image of
`bounce: false`. A session whose preparation ended without the code wakes for it
(`followBounceCode`), the preparation asking the programs of the module off's images and waiting
for them, so its first image is neither held nor swapped on them, and a round refused is told once (`bounce-unavailable`, the bounce's reason, none
while the module is off), forgotten by the first ask of the code a later round brings, which rigs the
probes (`askBounce`). So does one whose rig comes to be owed after its first image with none in place —
the host's word on with the code loaded, a view that draws light after one that drew none, a lamp, a
sky light or a surface that gives light come later (`wakeForRig`). What the rest reads
whatever the bounce does stays in `lighting/bounce/` — settings, the rules of what casts, the marks'
shapes, the writer of the lighting's words, the holds' releases, the screen probes' store
(`screen/store.ts`: the settings' watch, the metrics, the meshes' grid the reflections share, the
stand-ins — the grid and the stand-ins given back at the module's stop, `ScreenProbeStore.release`, the
grid kept where the reflections' meshes' stage culls through it: the store its one owner, which gives it
back at a later stop that finds none culling or at its disposal), the meshes' stage the reflections run too (`screen/meshStage.ts`) — and in
`lighting/translucencyGi/` — the volume's texture or its stand-in the blends and the fog bind, its
layout, settings and read texts. Tests, proofs and the bench read the module's interior through its
kit (`modules/bounce/kit.fixture.ts`).

The module's word (`world.modules.set('bounce', …)`, the world's gate read live, `bounceRuns`) folds
into the session's word every image reads (`rt.bounce.wanted` = the host's `bounce` word, while the
module runs, the session is not waking for its code and its probes were not refused). `bounce: false` keeps the pool for a
switch back; the module's stop gives back everything (`modules/bounce/release.ts`): the probes and
their radiance cache, the irradiance field's and the translucency volume's own caches, each view's
screen probes, translucency volume and reservoirs, the screen probes' kernels, the field's
occlusion, the meshes' grid and the stand-ins, retired, the last image's counts and a refused rig's
reason forgotten; the session's close gives them back through the same release. Started again after
the first image, the images are the module off's, no frame held, until the code rigged the probes
again and what the image's gather reads answered — the screen probes' kernels, or the short-range
occlusion's and the irradiance field's probes or the reservoirs' kernels where they gather
(`wakeBounce`, `askScreenProbes`, `askGatherAhead`) —, then bounce, converging as after a first rig ([Modules](modules.md)).

## Where probes are

Four levels, each a 48-cell-per-side cube centred on the eye, snapped to its
cells: first reaches 25 m, cell 1.04 m; each next level twice as far, cell twice as wide: 2.08,
4.17, 8.33 m (`cascadeLevels`, `cascadeSize`, `cascadeHalfExtentMetres`, `cascadeBase`,
`sdk-core/src/bounce/cascades.ts`). A level slides by whole cells with the eye. Beyond the last
level: sky light answers (below).

## Probes only where image reads

A level holds 110 592 cells, four 442 368; a probe is made only
for a cell the image reads, from a 16 384 pool (`probePool`), all GPU (`bounce/pool/`).

- Image casting screen probes marks from their points once placed (uniform ones, one per tile, and
  adaptive ones: `bounce/pool/poolMarkWgsl.ts`, `markProbes`). Pool pass runs after placement
  (`frame/render/preLight.ts`: `placeScreenProbes`, `encodeQueuedBounce`, `traceScreenProbes`);
  placement also asks the probes of their pixels (`screenData`).
- Each point finds the finest level holding it (where two levels share the answer, per-pixel
  per-frame noise marks both in turn) and sets a bit for each of the eight probes around it; sky
  marks nothing.
- Image casting none marks from last image's cast points; if none, a thread takes a pixel of the
  image downsampled by `screenProbeInterpolateDownsampleFactor` (2) then
  `screenProbeMarkDownsampleFactor` (2), one of a four-rooks pattern turning with frame
  (`markImage`).
- Same pass (`modules/bounce/pool/poolWgsl.ts`, kernels in order: `clearIndirection`, marks, `updateProbes`,
  `clearWork`, `allocateProbes`, then choice of probes to trace and dispatch arguments): a probe
  whose cell left its level when it slid is given back, so is one nothing read for
  `screenProbeRadianceCacheFramesToKeepProbes` frames (8); a marked cell with no probe takes one from
  the free-slot stack; given-back probes come first. Pool with none left refuses a mark: cell
  unanswered, next level or sky light answers (`refusedMarks` in diagnostic).
- Counters return to CPU a few images late via a readback ring (`modules/bounce/pool/pool.ts`): probes
  alive, probes holding nothing yet or not traced since lights last changed, marks refused, probes
  queued, cells marked; series stays open while any are.

Full update (`modules/bounce/pool/pool.ts`, `discard`): gives every probe back, takes new ones for cells the
image marks, traces all in that image, no budget. Happens on pool's first pass, the pass after
radiance cache maps were remade, and when sun colour (first directional light giving indirect
light) or sky light colour changes by more than 4× between images (`frame/prepare/globalLighting.ts`;
setting `surfaceCachePropagateGlobalLightingChange`, on by default, turns the last off). Any other
light or placement change only reopens the series: probes traced anew at budget.

## What lit passes read

A one-layer table (`bounce/atlas.ts`) names the pool slot holding each
cell of each level (`publishTable` of `modules/bounce/pool/poolWgsl.ts`). Table names a probe once its first
trace is queued, forgets it when given back; radiance cache tags say which cell and level a map was
made for, mismatch = none. Screen probes find eight probes round a point in it, read their maps
(`bounce/screen/cacheReadWgsl.ts`).

## What is traced, in what order

- Probe holding nothing yet precedes every refresh: finest level first, cells nearest the eye first,
  up to frame's queue, not budget. Queue = greater of 1/6 pool and 4× budget, in rows of a power of
  two (`probeQueueFor`, `sdk-core/src/bounce/contracts.ts`: 2752 probes at default budget, 5504 at
  greatest settings ask).
- Already-traced probes take what budget leaves, by priority: frames from probe's trace to last use,
  over its level plus one, log₂ cut to a bucket (lowest first; `modules/bounce/pool/poolWgsl.ts`) until every
  probe is traced since lights last changed; then series closes, frame holds.
- A probe costs a whole map's cost, 1/4 past `screenProbeRadianceCacheDownsampleDistance`, 4× within
  `screenProbeRadianceCacheSupersampleDistance`.
- Budget = level's `radianceProbeBudget` (100, 150 or 350 probes) × `screenProbeUpdateSpeed` (held
  0.5 to 4): a probe count, not a duration (`passMs` in `metrics.bounce` publishes last pass
  duration).
- Probe map traced in 8 by 8 ray tiles. Default (`screenProbeRadianceCacheTraceTiles: 'automatic'`):
  screen probes add their pixels' cosine lobes to world probes round them (`scatterLobes`), and each
  world probe's tiles are cut by them: first-level tile (half side) cut in four where lobes weigh
  anything in its direction, again where they weigh more than
  `screenProbeRadianceCacheSupersampleTileBrdfThreshold` (0.1), as far as probe distance allows (one
  level past downsample distance, two within it, three within supersample distance). No screen
  probe lobes, or `'half'`, `'full'`, `'supersampled'` (one level for every probe): uniform tiles.
- New trace replaces probe map's radiance: written whole into raw atlas, then filtered with six
  neighbours' into final.

```ts
const world = createWorld(canvas, {
  // Trace at twice the resolution the directions the pixels read most (lobes weighing above 0.2 rather than 0.1).
  screenProbeRadianceCacheSupersampleTileBrdfThreshold: 0.2,
  // The irradiance field gathers the indirect light; its probes are moved off the surfaces before they are traced.
  finalGatherMethod: 'irradianceField',
  radianceCacheIrradianceProbeOffsetMode: 'gbuffer', // 'none', 'gbuffer' (the default) or 'globalDistanceField'
})
```

Irradiance field probes need not stay on cell centre (`radianceCacheIrradianceProbeOffsetMode`):

- `'gbuffer'`: before a queued probe is traced, one workgroup looks at its projected pixel and 63
  more within 16 pixels (`modules/bounce/irradianceField/offsets.ts`); each pixel showing a surface at least as
  near as the probe votes for a place 1/5 along its normal and 4/5 toward the eye, 3/4 of 1/4 cell
  off the surface, if within 1/4 cell of cell centre; probe stands at mean of votes (keeps place if
  none voted).
- `'globalDistanceField'`: probe within 1/20 cell of a global-distance-field surface tries 64 places
  within 1/4 cell and moves to the one farthest from surfaces.
- `'none'`: every probe on cell centre.
- Offset lasts with probe slot; adaptive probes move like others.
- With `'globalDistanceField'` found place is added to the offset the probe
  already had, and the sum is held within 1/4 cell of cell centre, as `'gbuffer'` votes are.

A probe ray leaving the scene reaches sky (`lighting/atmosphere/skyReadWgsl.ts`): share of ray scene
lets through × sky light cube radiance in its direction (sky above horizon, sky light ground colour
below, black default), only where a sky light gives it (sky module's `skyLight` part).

- Pixel screen probes read takes sky light diffuse from them; pixel they did not read takes sky
  light's own unoccluded irradiance (`bounce/applyWgsl.ts`).
- Scene with no sky light: environment (ambient, hemisphere) is the pixel's own term.
- Sky light capturing in real time: probes wait for its first capture.
- A lamp or a sky light that lights the world rigs the probes: they hold no lamp term. Bounce off,
  or the sky's first capture not there yet: sky light lights with unoccluded irradiance everywhere.
- Last lamp gone: rigged probes keep working, on sky light and emissive surfaces, and lamp's light
  leaves. A world with neither lamp nor sky light rigs none, casts no screen probe, and its emissive
  surfaces bounce no light.
- A capture of the scene that lights it, no lamp in the world: no global illumination in its view.
  With a lamp it still reads the probes and its eye moves them.
- Sky light's colour changes, or a cube it was given or captured lands: probes restart, as for a
  lamp. The same colour given again at a relight changes nothing.

A cell no probe holds, or probe never traced for it, answers "not yet": next level reads and, past
last, sky light. A surface hit by a probe ray, screen probe ray or reflection is read in surface
cache (`lighting/surfaceCache/hitWgsl.ts`). A hit where cache holds no card, or no mesh card covers
the point, is dark, fills as cards are captured. Bounce counts publish probes alive and holding
nothing yet (`liveProbes`, `unfilledProbes`).

Probe ray cut at `screenProbeMaxTraceDistance` (200 m default, the one distance probes and surface
cache lighting trace to; a reflected ray has its own, `reflectionMaxTraceDistance`), past which sky answers. It leaves the probe centre, at nearest
probe ray start = diagonal of probe cell, and marches the global distance field (`gdfTrace`,
[Distance fields](distance-fields.md#distance-fields)): at most 256 steps per clipmap, surface
expanded by largest distance march read, ray stopped on a sample no mesh covers by noise; a ray
starting inside a surface brings back no light. Hit light read in surface cache at march end point
(`scGlobalHit`): field gradient gives face, object grid cell one voxel off it gives objects near (up
to four, nearest first) whose mesh cards are read, three voxels wide, until weights reach 0.9, ray
cone at hit = radius, coarsest card page, no feedback written. Still view whose cut refines or whose
pages arrive marks new surfaces' cells again (`modules/bounce/pool/pool.ts`,
`frame/render/encodeLights.ts`). Frame metrics publish pool state as `metrics.bounce`
(`BounceFrameMetrics`): probes exist, alive, still unfilled, cells marked and refused, probes
queued, placements holding a box (`geometry/dag/placement/placementBoxes.ts`).

## What pixels read of screen probes

Code `bounce/screen/`, settings `screenProbe…` in
`bounce/screenProbeOptions.ts`. A screen probe ray the screen did not answer is answered by one
scene stage (`traceSceneWgsl.ts`, one pass), in order:

- The screen answers first, as far as a ray looks: a far hit it shows keeps the light it was lit
  with, which the world's probes only approach. A still hit is read in the last lit image at the
  pixel it was found at, the change of sub-pixel jitter between the two images taken out
  (`spHitHistory`): a hit stands on the edge of the
  pixel its ray enters, and the change would move it back, one image in two, onto the surface the
  ray passed in front of. Frames drawn with the antialiasing's jitter or a reference sample's offset
  bounce the light of steady ones.
- The screen casts no ray into its probe's own surface, below the probe's plane (`spScreenBegin`,
  #1598; hair excepted, a sheet's back as before): that ray meets the surface at once, a crossing the
  march's untested first step hides, and the march gave it the face the image shows behind it — the
  probe's own a few pixels from a convex edge, the face across the edge a pixel or two from it. The
  pixels across the edge read the probe within their plane's tolerance (`spBehind`), so a tall box's
  lit side bled into its dark front, at rest. The scene stage answers it from its start a bias off
  along the normal and the ray: past a convex edge within that bias, the surface elsewhere.
- No probe ray goes below the horizon of every pixel the probe stands for (`spPdfWanted`, #1598):
  the nine coefficients of the pixels' cosine lobes spill under a pixel's horizon, a fifth of the
  sphere on a flat face at the 0.005 least probability. The screen data keeps a ball round the
  pixels' normals (mean rounded to halves, farthest normal rounded up; two where one asks every
  direction); a texel whose ray this image lies below its horizon is sorted under every other, and
  its place goes to the most probable rays; one the merges leave (they take the lowest by threes)
  is cast nowhere and counted nowhere (`SP_RAY_NONE`). Every normal lies in the ball, so nothing a
  pixel asks is cut; on a flat face the cut is its horizon. Across an edge the ball keeps more, and
  those rays go to the scene stage (above). The furnace (`furnaceHorizon.test.ts`): a radiance of 1
  above a flat probe's plane reads 1 whatever its rays into the surface bring back. Before the cut,
  a fifth of the rays went below (the lobes' spill over the 0.005 minimum) and met the probe's own
  surface, whose light entered through the order-two kernel's positive lobes there: 1 + 0.03 times
  that light, on a lamp-lit floor some 12 % of its bounced light. The cut casts as many rays (the
  merges refine the most probable): it moves them, it saves none.
- Ray marched through global distance field from where screen lost it (two biases back) to range
  radiance cache is trusted (`spLocalReachBiased`); hit gives surface cache final light at point
  (`scGlobalHit`; hit light fades in over first 1.5 voxels).
- Ray leaving probe's surface that the field says meets that same surface again in the fade
  (`spMetOwnSurface` in `spMarch`, #1598): a hit within two of the field's texels of the probe's
  plane, the field's face there within 60° of the probe's normal. A level's field is as thick as
  its texel, so a ray leaving a flat face at a low slant stays within it. On a van's rear face at
  67 m, the 60° and 85° rays met the face again 29–38 cm on, faded to nothing: more than half the
  rays black, the face blotchy. Such a ray is answered as one that met nothing (radiance cache or
  sky). A ray into the surface, a hit past the fade, and a hit on another surface (a wall across a
  corner, its face turned from the probe's) are answered as before. Cost: a few operations per hit
  in the fade, and the radiance cache's read for the rays it frees.
- Radiance cache read (`cacheReadWgsl.ts`), environment where it covers none, for the ray march left,
  distance = ray end; never for a ray march stopped. Of the eight probes round the point, those on
  the surface's side (`spCacheKeepFacing`): one behind stands in the wall, its rays inside it along
  the wall. Each read as standing in the surface's plane: the trilinear shares balance the probes'
  offsets from the point, which one side alone no longer does along the normal. A probe's map is
  read as it holds the light, no factor of solid angle (a radiance is the same along a ray; a
  solid-angle factor averages to one over the sphere only, and a point between probes in an even
  light read up to `(1 ± offset / radius)²` of it). A probe the cell does not hold is left out, the
  others' weights renormalised.
- The level a probe's rays trace to and read is drawn by the probe's number this image
  (`spCacheDither`: its tile's blue noise, under 0.99), one for the reach, the read, the lobes it
  leaves in the cache and its marks (made at nothing and at 0.99, so both levels are marked where a
  level's edge fades). Where two levels share the answer each image's probes take one or the other
  by its share and the pixels' history averages them. Drawn at nothing, a probe took the finer
  level to its very edge: there its rays traced twice as far and read cells twice as wide, a line of
  light round the eye at each level's edge that moved with it.
- `screenProbeSceneTraces` turns march off: screen, then radiance cache alone. Stage asks for surface
  cache (`demandSurfaceCache`) as reflections do.

Pixel keeps one `rgba32uint` texture of four words (`SCREEN_PROBE_FORMATS.history`), written by the
temporal pass (`temporalWgsl.ts`): diffuse light; rough specular reflection light; light at back of
a thin double-sided transmitting sheet; open-sky direction short-range occlusion found, beside its
amount. Lighting's one binding (`screenIndirect`) reads it, the young history's filter's words laid
over it where the temporal pass set a pixel aside.

The memory of the light:

1. The light keeps its memory in one place, each pixel's history (`temporalWgsl.ts`); the probes
   keep none of theirs.
2. A pixel blends this image's read of the probes with its history at `1 / (1 + N)`, `N` the images
   its history holds and this one, `screenProbeMaxFramesAccumulated` at most (10); at `1 / (1 + 4N)`
   where it read no probe. The light, the rough specular and the back alike.
3. The share of its light that moves — its probes' rays that met what moves against them, the mean
   over a probe's texels, the pixel's probes by their weights — cuts `N` to `(1 − fast) · longest`
   (`spFastAmount`: past a fifth over `screenProbeFastUpdateFraction`, `screenProbeMaxFastUpdate` at
   most; the history's own share where it is more). The cut count is the one kept.
4. A ray moves by one test (`spHitMoving`): what it met and its probe differ in speed by more than
   `screenProbeRelativeSpeedThreshold` of the probe's depth, a metre at least.
5. A pixel keeps a history of its short-range occlusion beside its light, with a count of its own.
6. A pixel that read no probe and holds no history keeps nothing; its neighbours' read fills it.

- The moving bit (`spHitWord`, the distance in every bit but the lowest): the screen's hit by the
  vectors' speed, a marched hit and a hit of the meshes' fields by their placement's speed
  (`spHitPlacementMoving`), a traced one by its velocity, the radiance cache's answer never. The
  composite keeps a texel's moving weight as a byte and a probe the mean of its texels' bytes
  (`probeMoving`), which the spatial filter reads (a probe over a hundredth: eight neighbours more,
  no angle test) and the integration hands each pixel by its probes' weights, a four-thousandth at
  least where it read the probes. The meshes' fields answer what the screen cannot see of a mover
  within 1.8 m (its back, its far side), so the rays of the wall and the floor near a moving block
  are told moving too.
- The importance sampling reads the last image's light where `screenProbeProbeRadianceHistory` asks
  it (`spHistoryLighting`): the final filtered radiance of that image (the spatial filter's last
  pass) of the four uniform probes round where the probe stood, in that image's jitter, each on its
  plane, at the same direction; the share they do not give from the radiance cache.
- The pixel's read (`spPickProbes`, `spInterpolation` in `probesWgsl.ts`). The probes stand where
  the tile's jitter at its first index puts them, held (`params.ts`); the rays' directions still
  turn. The place weights are bilinear between the four probes' pixels: whole at a probe's pixel,
  none at the next, so the light is continuous across every tile's border on a surface its probes
  stand on. A uniform probe off the pixel's plane (by the plane alone under the minimum) gives way
  to its tile's adaptive probe nearest the plane, at the corner's own place, coming in as the
  uniform one goes (`ramp`): no step where the pixels leave that tile, a hundredth of the corner at
  most where the plane turns past the minimum. Each set of weights hands the pixel over to the next
  as its sum falls under twice its least (`spHandOver`): the plane's to the gentler plane's under
  twice the minimum, that to the place's alone under twice the least an estimate leans on. A
  downsampled integration lights the same pixel of each 2 × 2 every image, and a pixel reads the
  cell that weighs most (`stochasticWgsl.ts`). What stands in for the jitter is these weights' own
  continuity and the probes' spatial filter, which makes neighbours on a surface agree. Steps left:
  a geometric edge, where the surface itself breaks; the lone probe behind a step (its way is a
  per-pixel test); two adaptive probes of one tile on the same plane, the first taken.
- Two counts a pixel, each up to `screenProbeMaxFramesAccumulated` images (10). The light's is the
  one its light, rough specular and back blend by, cut where the light moves; a young count tells
  the young history's filter a surface newly seen or a light that moves. The occlusion's own takes a
  new sample at the engine's accumulation share (`accumulationShare`). Where the occlusion's 3 × 3 clamp holds its
  history (`screenProbeOcclusionClampScale` above zero: a moved occluder is followed by the clamp,
  not by a cut history) its count is its own, cut by how far the clamp moved the history past a dead
  zone of the box's deviation and a step of the word, which a still view's noise stays under; where
  a mover stands over or beside the pixel (the share of the light that moves at its most, a tenth of
  its probes' rays on moving surfaces, `spFastAmount`) past the step alone. Where no clamp holds
  it, that share cuts its count (`screenProbeMaxFastUpdate`, `screenProbeFastUpdateFraction`), as it
  cuts the short-range illumination's. With the whole zone the darkness a wheel left on the still
  road under a moving body, up to twice the deviation off, was held at the box's edge with all its
  images: a wheel-shaped patch behind each wheel until the car had passed. Taken to the box's mean
  instead and counted as its 4 images, it stayed a wedge where the 3 × 3 straddled the contact's
  edge. Taken wherever motion was seen, the step alone cut a still view's micro-clamps wherever a far
  mover reached a few of the probes' rays: 0.513 % → 0.597 % flicker at the still view.
- Where the 3 × 3 clamp holds the occlusion, its fresh sample is that 3 × 3's mean (the box's
  centre), not the pixel's one texel. A texel is one draw of two slices and three steps a side: under a van at `high` the texels of one
  3 × 3 spread over the whole range (0.41 ± 0.42), and a pixel whose count was cut showed its own
  draw (0.43 where its neighbourhood held 0.18 ± 0.12), a speckle its neighbours did not share; a
  settled history kept a fifth of one draw's deviation.
- A pixel that read no probe leans on its history (`1 / (1 + 4N)`); one that read none and holds none
  keeps nothing, and the young history's filter fills it. The
  integration clears the cells of a tile with no lit pixel at every image (16 bytes a cell, sky tiles
  only), which a downsampled integration's pixel may read.
- The integration leaves its light (its 11-11-10 word), the moving share and, below zero, that the
  probes only estimated it (half floats), rough specular and back in one `rgba32uint` texel
  (`SCREEN_PROBE_FORMATS.integrated`), and a downsampled integration's offsets are read as a sampled
  texture: the temporal pass binds 9 sampled textures (10 with the offsets; 15 with the reflection
  group's) and 3 storage ones; 6 storage with the short-range illumination (opt-in).
- Young history's filter (`youngWgsl.ts`), after the temporal pass: a pixel whose surface has been
  seen 8 images and whose occlusion holds 8 or more (the longest history where shorter) is read as
  written, bit for bit. Else each young term is the mean of the pixel's history and its neighbours' over a disc of
  probe tile / √(n + 1) pixels (16 at no image, 8 at three), 16 / (n + 1) taps from 4 to 16, turned by
  the pixel's blue noise; a neighbour weighs 2^(−5000 · (distance to the pixel's plane / depth)²) ·
  (1 − angle / half angle)², half angle a radian at no image down to 0.35 at the longest, same kind
  only, times (1 − n / 8)² and its own history's images plus one; its occlusion's amount, from the
  first image, also 2^(−((amount − reference) / deviation)²).
  - The reference holds still: the pixel's own occlusion history where it holds an image of its
    own, the mean of its own 3 × 3 this image only at its first. The deviation is that 3 × 3's;
    the temporal pass keeps both beside the counts wherever the occlusion is young.
  - A settled neighbour weighs its 11 images. A pixel the wheel just uncovered in its contact shadow
    took the open sky of the road round the car, and printed a lighter disc for every image its
    count took to grow.
  - Held to one image's 3 × 3 at every age, the neighbours a young pixel took changed with that
    image's noise: a dark grain on the road along a passing car.

  The material's occlusion is taken out of each light and the pixel's put back; the light averaged
  tonemapped. The rough specular is filtered with the light: past the roughness the probes sample (a dark rough road's) it is the diffuse light
  over pi, up to half that surface's light at a grazing view, and kept as written it showed a young history's grain under
  and behind every moving car beside the filtered diffuse. The result is never written back: the history keeps its own samples. A lit pixel that
  read nothing and holds nothing takes its neighbours' four words (no black hole), and keeps them as
  its history — it has no sample of its own — so a still one counts up, settles and costs nothing.

- One bit of the pixel's frames word (`SP_ASIDE`), written by the temporal pass where a count is
  young, is the one predicate every later pass reads. The temporal pass lists the 8 × 8 tiles that
  hold such a pixel; over that list alone the filter writes the pixel's history words into the
  history's other turn (free once read) and its filtered words into a texture of their own, a copy
  lays those over the history the lighting reads, and the next image, before its temporal pass, lays
  the history words back. A settled pixel loads and stores nothing more (a compare in the temporal
  pass), the lighting reading the history bit for bit; a settled image, three empty indirect
  dispatches and a 16-byte copy a closure. A young one: a 4-byte atomic in the temporal pass, the filter's
  taps and two 16-byte stores, two copies of 40 bytes each (shading word and words read, words
  written). Memory: one `rgba32uint` texture whatever the closures (24.1 MB at 1497 × 1007: each
  closure's filter and copy run before the next closure's) and two words a tile a closure. The
  texture is admitted on its own after the probes: refused by the budget, the probes are drawn as
  without the filter (no pixel set aside; the occlusion keeps its own count near movers, the view of
  the history's frames shows the bounced light), said once, and it comes in when room does.
- View `screen-probe-history-frames` rides the same path: every lit pixel is set aside, and the
  filter gives the lighting its counts in place of its words (light's frames red, occlusion's green,
  over the longest; blue where the filter stands in), under the exposure the bounced light's view
  (`BOUNCE_LIGHT_VIEW`) multiplies back; the history is left as it is. No pass, binding or program
  more.
- Spatial filter (`spatialWgsl.ts`, `screenProbeSpatialFilterPasses` passes): a probe's texel
  averages the same texel of the four probes beside it, each by its depth and by the angle of its
  hit seen from the probe. A disoccluded probe drops the angle test. A probe over a hundredth of its
  rays moving drops it too and takes eight probes more (the diagonals, two tiles off), but on its
  own surface alone (`spSameSurface`: the neighbour's distance to its plane over its depth and the
  angle between their normals, the pixels' one edge weight); one with backface diffuse light keeps
  them all. Weighed by depth alone, a moving car's rear face took the light of the road under its
  rear bumper, at its depth, in its shadow. A probe under that hundredth is filtered bit for bit as
  before. Cost: a probe's normal word and about 25 operations a neighbour, on moving probes only.
  The moving probe's neighbour must also stand on its surface as the image shows it
  (`spSeenOnSurface`, the way test of "Probe behind a step"). The plane test weighs a distance over
  the depth. A van's wheel 47 cm behind its rear face at 47 m weighed a fifth of the face's own
  light, at each of the three passes, so the face's probes kept 0.82 of their light a pass and
  0.55 after three: dark slate where the truth is grey. The face's adaptive probes are no probe's
  neighbours, so nothing offset it. What two probes give each other alone (the neighbour's record,
  its depth's weight, its surface's and its way's) is made once for each pair of the probes a
  workgroup's texels lie in (`spFillPairs`, workgroup memory), not at every texel of every pass; the
  angle to a neighbour's hit stays the texel's. Cost: a probe's pairs, a depth read each on the
  plane and a walk off it, per workgroup and pass; each texel reads its neighbour's gathered texel
  alone, where it read the neighbour's record too.

- Rough specular: four samples of pixel's GGX lobe (visible normals, Hammersley points, the same
  at every pixel and image: no pixel history averages a draw) of radiance of probes pixel reads,
  each weighed by share of its direction pixel's
  open sky leaves, tone-mapped, bilinear in probe octahedron, mixed toward diffuse light over pi by
  roughness (`integrateWgsl.ts`, `SP_ROUGH_SPECULAR`), for pixel at or under
  `screenProbeMaxRoughnessToEvaluateRoughSpecular` (0.8; `…ForFoliage` for transmitting sheets,
  reflections' level row: 0.4 at `high`, 0.8 above and where off). World probes no longer light
  specular of opaque pixels whose reflection ray is not traced; reflections' resolve reads it
  (`screenRoughAt`, under `screenSpecularOcclusion`).
- Pixel with physical lobes (clear coat) never takes the whole-traced-reflection shortcut: rough
  specular is evaluated on base normal and roughness.
- Sheet back: irradiance of probes along opposite hemisphere, gathered where
  `screenProbeTwoSidedFoliageBackfaceDiffuse` on and level allows (`high` not; `ultra`, `cinematic`
  yes), pixel's own side otherwise (`screenBackAt`).
- Short-range occlusion keeps bent normal (mean unoccluded horizon-search directions, in pixel
  frame, 11 + 11 + 10 bits, amount in fourth word) where `screenProbeBentNormal` on and level allows
  (`ultra`, `cinematic`); specular occlusion = share of reflection cone covered by open-sky cone.
  Thin double-sided sheet pixels: amount mixed toward 1 by `screenProbeOcclusionFoliageStrength`
  (level row default, 0.7; `balanced` preset writes 1) before blending with history.
- Short-range occlusion's noise (its slices' angle, its steps' offset, the hemisphere's rays) is the
  blue noise of its texel, not of the pixel the texel stands for: at half size (`high`) that pixel
  is two apart from its neighbours' and moves among its cell's four every image, so the mask read
  there was blue neither across the texels nor in time, and a texel's neighbourhood and images drew
  their few samples as they fell.
- Pixel no probe stands for (none on its plane, none by the gentler plane: a small surface the tile's
  probe and its adaptive samples all missed, or one the adaptive probes' room ran out for), no
  setting (`spPickProbes`): its light is estimated from the probes nearest its plane, the gentler
  plane's weights however little they weigh, else the probes on a lit surface round it by their
  place alone, handed over to as the weights before them fall (`spHandOver`). The integration writes
  it with a noise of -1; the temporal pass shows it as this image's light, and the short-range
  illumination's history leans on it as on no reading. Before, it read nothing: with no history it was written
  black, and a car's rear face a few dozen pixels wide went black and speckled on the images its
  probe was missed, grey on the others. Cost: none where a probe stands for the pixel (a select per
  pixel for the place weights).
- Probe behind a step of the pixel's surface, no setting (`spWay` in `probesWgsl.ts`). The plane
  test weighs a probe's distance to the pixel's plane over the depth, never the way to it. A van's
  rear face at 47 m therefore read the probe of its wheel, 47 cm behind it under the bumper, at half
  weight. Its other corners stood on the road and weighed nothing, so normalisation made that probe
  the face's whole light: the black of the wheel's nook. The way test reads the depth at 16 points from the pixel to the probe's pixel, the
  probe's point last (`spOnSurfaceOnScreen`). The probe stands on the pixel's surface only where
  that surface moves off the pixel's plane by at most two of the pixel's footprints per pixel of the
  way from one point to the next (a surface turned under some 63°), and the way crosses no sky. Any
  pixel or sample whose probes all stand on its surface reads as before, bit for bit. Three places
  use it:
  - The one probe a pixel's weights rest on (`spPickProbes`; the others hold at most a 256th of the
    sum, and the pixel is not foliage). Behind a step it is no reading of the pixel: the pixel is
    estimated from the probes round it, that one left out. If no other probe on a lit surface is
    round it, the pixel reads as before. Its way is always read: such pixels are few.
  - The adaptive placement (`spCoversSample`, `spCovered` in `placeWgsl.ts`; not foliage). A probe
    behind a step covers no sample, so a face only such a probe covered gets an adaptive probe of
    its own.
  - The spatial filter of a moving probe (`spSeenOnSurface` in `spatialWgsl.ts`): a neighbour
    behind a step of its surface gives none (see "Spatial filter").

  In the last two, a way is read only for a probe off the pixel's plane by more than one step's
  limit (`spWayCanFail`): a probe on the plane cannot fail. In the placement, the probe must also
  lie off the image's own plane (`spDepthNormal`: the depth's tangents toward the neighbours on the
  pixel's surface; `spWayCanFailSeen`). A relief map's normal, or that of a surface seen at a
  slant, puts the probes of the pixel's own surface off its shading plane, and on a road seen far
  off the shading normal's slant failed the walk. That made the road's probes look like probes
  behind a step, and its samples took adaptive probes up to the atlas's room. Where the shading
  normal is the image's own, the answer is the walk's, as before. Cost: one walk per such probe of
  a covered sample, and per lone pixel; a point of the walk on the texel of the one before it is
  not read again.

- Probe behind the pixel's surface, no setting (`spBehind` in `probesWgsl.ts`). Beside the probes
  of the van's rear face, its wheel's probe darkened the face by its share. The plane weight of a probe now takes a term more where the probe lies on the far
  side of the image's own plane by more than half a hundredth of the depth (`SP_BEHIND_TOLERANCE`).
  The plane is the depth's (`spEyeNormal`: `spDepthNormal` turned to the eye), not the shading
  normal's, which a relief map turns. The term is 32 times the square of what the probe lies past the
  tolerance, over the depth, added to the plane's own (`SP_BEHIND_SCALE`). The wheel's probe, a
  hundredth of the depth behind, weighed half of the face's own; it now weighs 2^-9 of it, so its
  corner falls under the minimum and its tile's adaptive probes are searched. Both the uniform
  corners (`spInterpolation`) and the adaptive probes (`spPlaneWeights`) take it, in the
  integration alone (`spPickProbes`). The gentler plane's weights a pixel falls back to do not take
  it, so a pixel the term leaves bare reads as it did. These probes weigh as before, bit for bit:
  - a probe in front of the plane (a wall over the floor, the face's probe for a pixel of the
    wheel);
  - a probe on the plane (a slanted road's, a relief-mapped face's own);
  - a probe behind it within the tolerance (a gently rounded body);
  - a sheet's pixel, and the placement's samples.

  A probe behind a convex edge, past the tolerance, weighs less, as the wheel's does. No way is
  walked: a walk cost the integration about 0.27 ms an image even out of its kernel (the gates and
  the list in it, batch 141), and a pass of its own as much again. Cost: the four depths of the
  image's normal at a pixel, and a few products a probe.

- Pixel no probe round it on a lit surface stands for: zero alpha; the lighting gives it none while
  the probes gather light, the sky light's irradiance where they gather none.

## Reflection rays

Code `lighting/reflections/` (the view, what the lighting, the probes and the forward programs
read whatever the trace does) and `modules/reflections/` (the trace, its kernels and its
accumulation), settings `contracts/reflectionOptions.ts`, levels
`contracts/reflectionLevels.ts`. Level (`reflectionQuality`) sets the pixel-block side one grid
texel traces one ray for: one pixel at default and cinematic, 2 × 2 at `medium` and `high`; `medium` marches the screen alone (no scene march, far trace or radiance cache).
The trace is the `reflections` module, on by default, a switch over `reflectionQuality`: off, the
settings resolve as `'off'` whatever the level says, the see-through surfaces are drawn by the
raster, and the trace's code is never fetched ([Modules](modules.md)).

- Classification pass lists each image: 8 × 8-texel tracing tiles where a pixel lobe is under the
  roughness a ray is cast for (`reflectionMaxRoughnessToTrace`) and 8 × 8-pixel resolve tiles where
  one traces (`block` of them a side in a tracing tile); field alone answers others.
- Ray generation pass over tracing tiles: each texel picks the block pixel casting this image and,
  where its lobe traces, draws its ray (direction, cone angle, inverse ray pdf at least 10⁻⁵,
  negative for first-person object pixel) into the ray texture beside pixel depth (negated where it
  casts none). Ray goes as far as longest ray whatever pixel roughness.
- A ray the screen missed marches the global distance field, which melts what is thin.
- A sharp ray goes whole to the scene's triangles where this image traces them (`REFLECTION_SCENE_TRIANGLES`: the scene holds its
  acceleration structures without a read — `rayTracingHeld`, the meshes cut at run time always, a compiled scene's file only once
  the page or the level read it, nothing fetched — and the meshes' fields are traced, or the project asks, `reflectionHardwareRayTracing`;
  and their program is compiled): a ray of the opaque layer whose pixel roughness is at most 0.1 (none past 0.15), its pixel within
  50 m of the eye (none past 150 m), drawn by the noise between (`reflectionShownSharp`, `reflectionTrianglesWhole`). The ray
  generation marks it (its depth's lowest bit, `REFLECTION_RAY_WHOLE`) and lists it for them, one append a tracing tile: the screen,
  the meshes' fields stage and the field's scene stage never see it, the triangles answer it from its start, their walk whole; its light is
  the lit image's where the image shows the point they met (on the screen, its depth there within the threshold, facing the eye,
  shown by the last image), else the cards' (`reflectionLitHolds`, `reflectionHardwareHit`). The outline of what a mirror
  shows is thus one stage's at every pixel and every image: the screen's raster — a pixel off the shape as the jitter moves its
  samples, a ray passing behind an edge within the thickness taken for a hit, one clipping it between two samples sent past it —
  no longer takes turns with the triangles along an edge, which toothed a moving block's reflection where the block seen
  directly had none. Every other ray — a rough lobe, a far mirror, an image without the triangles — goes through the screen,
  the meshes' fields and the field. Cost: a sharp ray spends a tree walk of the scene (a compute program on WebGPU) and one
  projection, one depth read and the last image's test for its light, in place of the screen's march, the radiance cache shortening
  none of it, whatever the roughness a project starts the cache at (`cacheLimits`); the cards are read only
  where the lit image does not show the point whole. Listed by the ray generation, it holds no entry of the rays the screen missed,
  no thread of the meshes' fields stage's compaction nor of the field's scene stage, and no append of its own (the field's scene
  stage appended each with an atomic of its own): the field's scene stage holds seven storage buffers, eight where it counts.
- Own rays of the outlines (`modules/reflections/trace/ownRaysWgsl.ts`), where a grid texel stands for a block of pixels (2 × 2 at
  `high`, or the 2 × 1 checkerboard) and the triangles answer the image's sharp rays (`ownRaysRun`: the front layer's blocks no finer
  than the opaque one's), under the hit lighting as without it, once their kernels are compiled (asked apart from the triangles' stage,
  only where a block is larger than a pixel, on its program and with its key — with the hit lighting of a round where it marks the hits
  to light again —; an image casts none until they are, never waits for them): the resolve blends the four nearest blocks' rays at a pixel, each cast from its block's jitter pixel, a 2×
  upscale of jittered rays that steps the outline of what a sharp lobe shows by a block as the jitter turns — a moving block's
  reflection toothed (on the chart of a block sliding over a mirror, rows an image whose edge stands 2 px or more off the median of
  nine, left / right: 0.45 / 0.63 at `high` with the triangles answering, 0.02 / 0.09 at `cinematic`). In a pass of their own between
  the clear and the resolve (`Trillion3D reflection own rays`), a thread a ray they answered whole marks its block (`markOwnRays`, `reflectionOwnWanted`) where its hit and the hit of
  one of the 8 blocks round it whose ray went whole too show two surfaces (`reflectionOneSurface`: one met a triangle and the other
  nothing, or either point stands off the other's plane by more than a quarter of their distance apart, `REFLECTION_ONE_SURFACE`) and
  the lobe, of the picked pixel's roughness, spreads under the block's side at the nearer of the two hits (`reflectionLobeFootprint`).
  Points of one plane stand on each other's however far apart (a wall met at a grazing angle); two hits on a surface whose normal
  turns by α between them stand off by sin(α / 2) of their distance apart where they lie alike about the turn (a curve's, a crease's),
  by up to sin α where one lies at a crease's edge — one surface under a turn of 14.5° to 29° —; a block and the wall behind it stand
  off by about their distance apart. The test reads the same from either side, so both sides of an outline are marked, and nothing
  inside the reflection of one plane is, whatever placements or textures it holds. A lobe that spreads wider than a block at its hit
  blurs the step away: in the band where a lobe turns rough (0.1 to 0.15) only a contact's outline is marked, its nearer hit a few
  hundredths of the eye's way past the mirror, the block's ray sent whole by its noise as before. The marking writes the block's mark,
  its distance layer's word (`REFLECTION_RAY_OWN`: its ray answered, no stage reads that word after it), and lists the block. Then, in
  rounds — one a pixel of a block but one: three at 2 × 2, one at 2 × 1, the round a uniform bound for each dispatch
  (`reflectionOwnRound`) —, a thread a marked block serves one other pixel of it, the round's place past its picked pixel's: that pixel
  draws its own ray from its own point (its lobe sampled from a hash of the pixel and the image's turn), where it traces and its lobe
  shows sharp by its block's noise, the triangles trace it (`traceOwnHit`) into the block's own record of the hits' buffer — the grid
  texel's, which the marking has read — and answer it as a sharp ray (`traceOwnAnswer`), its draws seeded by the pixel; where the image
  lights hits again (`hardwareRayTracingLightingMode: 'hitLighting'`), the round then lights its hits as the block's ray's were, by the
  hit lighting's own passes over the round's list (its head emptied by `litReset`, the marked records collected by `litCompact`, sorted
  or handed on, `litDirectOwn` and `litFinishOwn`: the same path, light, translucent rule and masks, the round's pixel and its own texel
  in place of the block's picked pixel and texel, a pixel that cast no ray this round lit not at all) — all before the next round's
  trace writes the record again, so the four pixels of a block show one light law; while the hit lighting's kernels compile nothing is
  lit, the own rays' hits no more than the grid's. Every marked block is served, the same way every image, whatever their count. The resolve
  gives it that ray alone (`resolveOwnRay`: no texel of the grid, no neighbour's ray), the block's picked pixel the block's ray alone
  as well (blended, a neighbour's ray that met a mover made its light a mover's in part, and the accumulation kept what the mover left
  at one pixel of an outline in four), told so (`resolvedOwn`, the green half's sign of the resolved texel), and the accumulation and the last filter treat it as a pixel of a block of one (no reconstructed sample's wide
  window nor slow blend, the short law). All in the image the blocks were answered in: a mesh that jumps or appears is outlined on its
  first image. Storage: none of its own but a 16-byte uniform a round. The grid's textures hold a texel a pixel whatever the block; an
  own ray and its answer take the texel its pixel owns past the grid (`reflectionOwnSlot`: along each axis the pixels of the places in
  their blocks before its own, then its block's rank, a block's first pixel in the place of its picked pixel); the marked blocks are
  listed in the list of the rays the screen missed, emptied again; an own ray's triangle is kept in its block's record of the hits'
  buffer; under the hit lighting a round's lit hits take their block's entry of its list, sorted copy, radiance and materials' texel,
  which the grid's rays' hit lighting has done with. Cost: a thread a sharp ray, its record and ray and those of the 8 round it read
  (57 loads at most); a tree walk and an answer a pixel of a marked block but one; one indirect dispatch, and two a round, of no
  workgroup where no block is marked; under the hit lighting six dispatches a round more (seven where the materials are sorted: the
  emptying and the list's arguments a workgroup each, the rest indirect, of no workgroup where no hit of the round is lit) and the
  paths of the round's lit hits alone; no pass where the image traces a ray a pixel or the triangles do not run. The resolve reads a pixel's block texel's mark
  (its depth, which its blend reads too, and its distance where its ray went whole) only on an image that casts own rays (the view's
  `REFLECTION_OWN_RAYS`), and a pixel with its own ray reads one texel in place of four.
- Transparents' front layer traced like an opaque surface only where level allows and level or
  project asks (`reflectionFrontLayer`, true default: on from `high`, always at `cinematic`), a ray
  for `reflectionFrontLayerDownsample` pixels a side over opaque block (1).
  Without it a transparent surface reflects, along mirror direction, screen probes' radiance cache
  where it covers its point (`reflectionTranslucencyRadianceCache`, true), else environment, and,
  asked, last lit image via 12-step depth-pyramid march (`reflectionTranslucencyScreenQuality`, 0) on a
  device granting 23 sampled textures per stage (`grantsTranslucentReflection`), environment alone
  otherwise. Its front pass writes covering depth alone.
- Front pass draws only where a feature reads what it writes: `reflectionFrontLayer`, depth
  pyramid's transparents fold (`hizFoldTransparents`) or shadow pages translucent surfaces mark
  (`shadowTranslucentQuality` 1, `markingFrontLayer`).
- Front layer lit by the sampled lighting (`sampledLightsFrontLayer`) writes five targets, 40 colour
  bytes a sample. A device holding fewer (WebGPU's default 32) draws it in two passes over the same
  runs: covering depth, flags, normal and lobes first, depth written; then base colour alone, depth
  tested equal, one module, clip position `@invariant`. Same image, one more pass over the
  transparents; said once a session on the diagnostic channel (`front-layer-split`, a warning with
  `bytes` and `limit`). Chosen once when the device's programs are made; a device holding 40 keeps
  one pass.

Screen's answer to a ray = last lit image at the texel hit lands in, one level-0 point
(`reflectionSeenAnswer`), denoiser averaging rays (`litImage.ts`: `holdLitImage`, `adoptLitImage`).
A hit the screen cannot vouch for — the ray comes out in front of the nearest depth within four texels of the pyramid's first
level past it (`reflectionHitCertain`) — on a surface the fields
hold, the scene traced, is handed on told at the point it met (`reflectionHitHanded`, as `reflectionSceneAnswers`'s): the
thickness is taken along the eye's line, a millimetre across a face seen edge-on, and a mirror's ray skimming such a face's plane
past its edge took the face's light, a horn of a block's colour off its reflected corner. The meshes' fields stage traces such a
ray from twice the screen's thickness short of that point, so a plate thinner than it is met; where no stage vouches for what the
screen met its light stands (`reflectionMetAnswers`); a surface no field holds stays the screen's. +4 nearest-depth loads a hit.
Traced pixel accumulates the history read from its surface or, for a narrow lobe (dominant-direction
factor past ½), from its hit, whichever lies nearer this image's neighbourhood: the hit's image across
a flat mirror's plane, a hit distance on along the pixel's view ray (`temporalHitPoint`). Each texel a
read weighs is kept where it holds the surface the read expects: the pixel's own at its depth (threshold
widened by 1 / cos θ, the texel's centre up to a pixel off), or, for the hit's history, its mirror — the
depth at which the last eye (third column of the last view-projection's inverse,
`ReflectionView.radianceInverse`) saw the mirror's plane at that texel (`temporalPlaneDepth`, affine on
the screen), the plane its neighbours' points span (not its normal map's), the threshold not widened: a
car's sill a fifth of the eye's height over a lake, 20 % nearer than the water behind it, is refused at
any angle, the water kept; a rougher lobe's plane faces the eye through its point (the surface's
depth, never its lobe's normal, which a normal map may turn edge-on), its threshold widened as the
surface's. An occluder's or another surface's texel there is refused, and a pixel left with no history
is young. Where the surface keeps no history the hit's is taken alone, never weighed against that one's
black. A point within 1/256 of a pixel of a texel's centre (a still view) reads that texel alone, one
load, not four; where that texel holds another surface (an edge the change of jitter moves the pixel
across: a window's frame under one image's jitter, its glass under the next's), the four round where
the last image drew the point, bilinearly, four loads more at those pixels alone — such a pixel lost
its history at every image the jitter moved it across. Any other point reads its four, bilinearly.
A reflecting pixel that traces nothing this image hands on, at rest (its point drawn at its texel's
centre in the last image, moved by nothing of its own; the front surface, which has no vector, only
where its layer moves by nothing of its own, `frontStillAt`), the history its texel holds, whole, where it wrote none
(`temporalHeld`): a grazing facade's pixel, a rough frame under one image's jitter and the glass under
the next's, lost the glass's history at every image the frame came round; the last pass reflects it
as a pixel with none (no filter run). +1 depth, vector and history load at those pixels alone.
The front surface hands its history on so too where it reflects nothing at the pixel this image —
the jitter put the pixel on a tower's mullion beside the pane it showed the image before —, its place
told by the opaque surface's point there, the front layer holding none: a pixel on a mullion's edge,
on the pane one image in two, read its history back from none every time it came back to the pane,
never past a count of one or two — the readback's `glass-pixel` of `stillRun200` (#1598) —, where it
now grows as at a standing view. The last pass reads no history of a neighbour with no surface's
normal (the front absent there, `bilateralTop`): its depth is none.
The front surface stands where no see-through surface moves by itself (`layerMovers`, the view's
third bit of `ReflectionView.temporal.w`): no transparent item's pose moved this image (the walk of
the poses stamps the image, `posesMovedAt`, sky surfaces aside, as does a whole write of the
records), and none is deformed or offset (`unposed`) while a deformation or an offset that reads a
clock moves — whatever else moves. A car driving below a glass tower leaves the tower's panes
standing: their hits are read as the opaque surface's, their histories hand on and settle, where
they kept the short law and never settled while anything in the image moved (#1598). A pane that
moves keeps them so, as before. Where a see-through surface does move — a car's window: on a street
under traffic, at nearly every image — the front surface stands pixel by pixel (`frontStillAt`):
where the layers' motion the last image drew is their own at this image's pixels
(`layersOwnMotion`, the view's fourth bit: drawn whole by the view's last image, the camera standing
at it and at this one, without jitter, to the bit, on the same grid), at a pixel whose covering layer
drew none of its own there, within a 64th of a pixel (`LAYER_APART`); an unknown motion or no layer
(`NO_LAYER_MOTION`) moves. The accumulation runs before this image's blend pass draws its own, so it
reads the last image's (`layerMotionTarget`, bound to it; one texel of none where the set holds no
target, `noLayerMotion`): a layer that begins to move, or stops, is told an image late, its history
then held to the box as any other. The tower's panes beside the window settle as at a standing view;
the window keeps the short law. Under a camera that moves, the motion drawn holds the camera's of the
image before, which no view keeps: the image's word alone, as before. +1 load at a front pixel, only
where a see-through surface moves.
History holds `reflectionMaxFramesAccumulated` images; at full resolution — a ray a pixel, or a pixel whose light is its own ray's
(`resolvedOwn`) — the short law, two widening to it with the traced top-layer roughness over 0.05 (`reflectionHistoryLaw`). A near mirror's
(0 < r < 0.05) hit whose motion is known (`temporalHitMotion`: still — on a still image, or one where
nothing moves by itself (`imageMovers`), no vector read, on the screen or off it; elsewhere where its pixel's vector moves by the camera alone
— on the front surface, which has no vector, where its layer moves by nothing of its own (`frontStillAt`) —, or its
ray met nothing — or followed — the screen shows it moving: where it stood is its pixel's past by `screenPast`,
taken back to the world through the last view's inverse, mirrored across the mirror's plane, its
history read where its image stood) holds the setting's images read at rest alone (`temporalMostImages`):
a still view's one texel softens nothing. Whatever the lobe whose hit is read, a hit whose motion is known
is read where its image stood, and a history written from a hit followed moving says so (the count's
sign bit, `historyMover`): the surface's history, which follows the road and not the car, never stands
for it, the hit's only where this image's hit is followed too; where a car's reflection left the pixel
neither is kept, and no dark smear trails each wheel's reflection on the road. Where it left is told by the
rays: a ray that entered a box a mover stood in at the
last image and left it before what answered it (`reflectionThroughLeft`) tells the pixel that weighed it,
and a pixel reads its whole window of such pixels (`temporalLeftAround`), so a rough lobe's tail, which its
own few rays cross by chance, is told as its axis is. A pixel whose light is a mover's holds one image on a
true mirror, lerped up to the setting's by the roughness over 0.05 (`temporalMostImages`): its ray is exact,
and its history a moving reflection resampled or read where it no longer stands, whose blurred edges the
image after the mover stopped kept a third of. In motion every history is resampled and keeps the short law:
a sharper kernel keeps more noise at every frequency it keeps more content at (twelve images through a
five-tap Catmull-Rom keep 32 % more noise power at 0.3 of Nyquist than the short law's ten read
bilinearly, roughness 0.04), so no longer law read through it is as near the 64-sample reference as the
short one for every share of noise. A mirror's lobe (r < 0.05) in motion reads where a curved mirror's
image stood (`temporalMirrorOf`, `temporalCurvedRead`): along each screen axis its neighbours — the
side nearer flat, lobe normal against lobe normal, a coat's with a coat's — give the curvature, the
power g = 2 · curvature · hit, and the image of that power lies 1 / (1 + g) of the way from the mirror's
point to the flat image, its clip position g · P + F through the last view (exact under either
projection): astigmatic, one read point, x from the x axis's image, y from the y axis's. Ripples of a
normal map count; a bump's glint (g ≫ 1) reads at its own point. The powers are a normal incidence's;
the true one lies between g · cos θ and g / cos θ (Coddington), so the read's place is known to within e
pixels and the count is held to 1 + 0.5 / e, continuously, whichever history is carried: a flat pane e
nil (the short law); a car door of 2 m at 70°, 8 m off, a facade 30 m on, walking: 2.5 images (its short
law 3.3 at r 0.03; the flat-image read without the curved one held it to 1.3); a chrome ball of 0.3 m
at 60°: 13, unbound. One image where the image may cross the last eye's plane between the two ends. A
still image (`reflectionImageStill`, the velocity stage's `imageStill` in `ReflectionView.temporal.w`)
reads no neighbour, nor a mirror whose point and flat image the last eye saw along one line of sight
(`temporalAligned`, within 1/256 of a pixel: an eye that stood still or turned, though cars drive
elsewhere in the image): the image of any power lies on that line, its place known. Measured there, a
grazing pane (cos θ = 0.1) whose neighbours' normals turn by a tenth of a degree read a power of −0.7,
−7 at its tangential end, past the last eye's plane: one image, its raw rays every image. +0 bytes at
rest, and the neighbours' eight loads spared there. The box a history is held in is the window's mean ± its extent
for a rough lobe, the least and most of the 3 × 3 resolved round a mirror (its own included: a still
highlight keeps its light, a ghost leaves the range), mixed by r / 0.05. A history read at rest is held
no nearer the window's mean than `reflectionNeighborhoodClampScale` deviations of its own noise — the
spread its second moment gives round its light — at the window's light (the history's own where the
light holds or grows, less as it falls, none on a light gone out): where the window's pixels share
their rays its mean swings by one pixel's noise image after image, past its extent, and a converged
still pixel was clamped, its count cut (7 of 12 for a swing of 0.8 deviation), at every image; a light
gone out, halved or raised past that noise is held, its count cut, at once. A history a restart wrote
(none kept there: its count none, the last filter's youngest) counts one image of the next, the image it
was written on: counted as none, the fresh light was taken whole and that image dropped — behind a fast
mover each block's jitter pixel showed one image's rays beside neighbours keeping four fifths of the last,
a grain. The second moment is carried
with the light the clamp left the history at, its spread round its own luminance kept: a light that
went down from 1 to 0.5 left a deviation of 0.72 where the noise was 0.1, which the last filter read as
a noisy pixel to blur for a dozen images. A history SETTLED — read at rest, its hit not followed moving,
its surface's stillness told (the front surface's where no see-through surface moves by itself), the clamp
leaving it where it was — gains an image up to the setting's for each turn of the view's noise, a
mirror's (`temporalRestImages`, `REFLECTION_NOISE_TURNS` = 8: 96 images of 12 for a true mirror, 54 for
a lobe of 0.025 — long-district's glass of 0.05 traced at the bias —, the setting's from 0.05 on, whose
rays the neighbours share and whose noise swings the box), and is never shortened while it stays so.
A still mirror's ray turns between answers image after image — a hit at the border taken by chance, the
depth it is held to, the march's step, the draw a still eye's jitter moves —, by cycles (8, and the
jitter's prime: 37 at half scale) that never repeat in step, so twelve images kept a third of a toggle's
swing, and the speckle of a grazing glass facade changed every image. Settled, its swing over twelve
images is under 12 / count of the two answers apart, its mean theirs (`temporalSettled.test.ts`). Any
clamp or motion cuts the count to the setting's before its trust, then to the law, as before: a light
halved under a settled mirror is held, its count back at the short law, at once; a hit whose motion is
not known (off the screen, behind something) settles at rest as a still one, the clamp alone holding a
reflection that moves there. The last filter reads a settled history's spread over √(images / setting)
less: its mean, not its samples, is shown, and a quiet settled pixel runs no filter whose taps turn
every image. +0 bytes, about 10 ALU a pixel. The blend runs in light
tonemapped by the denoiser's scale × r / 0.05 (`temporalBlend`): linear for a mirror — a highlight a
jittered pixel sees one image in two keeps its energy where the denoiser's space darkened it (40 and 0
held 6.7, not 20) —, the denoiser's space for r ≥ 0.05, bit for bit as before. Neither ever passes the
3 × 3's brightest ray. The decode turns a value back under the rays' ceiling (`reflectionLinearUnder`:
at or past the ceiling's place in the denoiser's space, the ceiling's luminance), never divided by the
space's pole.
Last filter (`bilateralTop`) runs on a noisy pixel or a young one on the engine's one law of a young
history (`youngHistory.ts`, `REFLECTION_YOUNG_FILTER_WGSL`, both surfaces and the traced translucency):
share young 1 − images / the images the accumulation's law holds (`reflectionHistoryLaw` of the traced
roughness, the setting's for a block of pixels but a pixel whose light is its own ray's, its resolved texel read only where the
setting's law finds the history young, `bilateralShare`; at least `reflectionBilateralDisocclusionFrames`) — the
lake's 0.02 traced 0.00208 at the bias 0.1, 2.42 images in motion, for both —; a quiet pixel only while
its neighbours outweigh its own mean's noise, taps · share² · √(images + 1) ≥ 1 (a history the clamp
shortened to 10.6 of 12 weighs 0.19: its own, no tap read); radius the lobe's footprint on screen (hit
distance × 3 r² over a pixel at depth plus hit distance) or, while young,
`reflectionBilateralRadius` / √(images + 1) where wider, held to `reflectionBilateralRadius`; none for a
true mirror whose hit's light carries no noise of the image — its one ray is its reflection —, the young
reach for one whose hit lighting draws soft shadows or paths past a bounce (`bilateralHitNoisy`: hit
lighting on, shadow mode soft or bounces past one); taps twice the setting's over images + 1 while
young, never fewer; a quiet pixel's neighbours weighed by the share's square (and by the share for
luminance), fading out as its history fills; edge weight and tonemap of the law. The composition is not the
screen probes': the pixel's own sample weighs one, the taps a
2 × 2-seeded disc. A settled pixel whose footprint is under a pixel keeps its own. The traced
translucency's filter takes the same law over its own lobe's term (the radius times saturate(8 r)), a
smooth front's path kept as it is. Rays, resolve, accumulation and filter read top-layer roughness pulled
toward a mirror under `reflectionSmoothBias` (0.1; 0 turns
it off) — the lobe the rays are drawn from (`reflectionCastRay`). A pixel whose lobe casts no ray
(rougher than `reflectionMaxRoughnessToTrace`) reflects surroundings through its lobe and, where
screen probes read it, their rough specular, which opaque resolve adds (`resolvedIndirect`), and
lobe share in the band where its ray gives way (`reflectionRoughnessFadeLength`), resolve reading
the share no ray answered from reflection target alpha (`reflectionLeftShare`). Environment alone
answers transparents and the part of a ray scene did not settle, sky light's where one shines.

A hit's history under jitter: a still hit is read in the last lit image at the pixel it was found
at, carried there by the camera's motion alone, the change of sub-pixel jitter between the two
images taken out (`stillPast`, `bounce/screen/vectorsWgsl.ts`); a hit on a
surface that moves by itself, at its own position (where it lies in its pixel, not the pixel's
centre) less its vector, drawn without jitter. The screen probes take that position back to the
world point it stood at with the last image's own jitter on, as the last view-projection drew it
(`spMotionOf`): a dynamic surface that stands reads no speed whatever the jitter of either image,
and a near probe never takes it for a moving light. The march puts a
hit on the edge of the pixel it enters, and the change of jitter would move it back, one image in
two, into the pixel the ray came from: a surface the depth test turns away or another light. The
trace's hits (`reflectionPast`), the lit image's check of a scene hit (`reflectionLitHolds`) and a
translucent surface's march (`translucentScreen`) read it, as the screen probes' hits
(`spHitHistory`) and their pixels' and probes' histories (`spReproject`, `spHistoryLighting`,
`spHistoryRadiance`: read where the last image's jitter put a still point, a history is resampled
each image, its grain smeared and crawling), the reflections' histories (`temporalHistory`,
`rttHistoryOf`) and the reservoirs' (`rsPast`) do. The trace's hits and the reservoirs find a
point's past by one function over the vectors each binds (`screenPast`).

Before it, a ray the screen left near a pixel within the meshes' reach is traced through the meshes' own fields its pixel's cell
lists (`trace/meshesWgsl.ts`, 1.8 m, the screen probes' trace distance; the cell of the pixel's depth along the view, its device depth
turned back by the grid's own terms as the grid's scatter turns the depth pyramid's, `viewDepthCmOfDevice`; a pixel past the end
distance, 40 m, casts none there), and on for a hit while it stands within four half voxels of
the global field over its surface's plane (`reflectionFieldBand`, at most twice that distance): there the field, its voxels (36 cm in
the finest clipmap) coarser than the gap under a car's floor, holds road and floor as one, and its march slid through the gap and left
the ray open — a mirror under a car showed the sky. A ray that meets nothing there is handed to the field at 1.8 m as before.
A mesh's march is clipped to its box and expands the surface by the largest distance it read (`rays/meshTrace/traceWgsl.ts`); that
distance starts at how far the ray stood from the box where its range begins, the least the field reads there. Counted from the
box's face alone, where a one-sided mesh's field reads about none (its byte's half step, an edge or a corner rounded inward by the
trilinear filter over voxels of 10 cm for a block of 50 cm), a ray that came from afar expanded nothing: one that crossed only
that rounding left the box unanswered, and a mirror under a floating block showed its far edge and corners cut by a few
centimetres, the scene stage filling the gap with the wall behind. Seeded, a box mesh is met on its own box (its faces lie on its
voxels' planes); a ray leaving a mesh's own surface begins within its box and starts at none. About ten operations a mesh a ray
crosses, no read. A ray the screen met a surface with (`reflectionScreenMet`) that the box of no listed mesh holds — a landscape, a stand-in, what the
meshes' fields do not hold — goes on as the screen told it, so the scene stage meets that surface or keeps the screen's light; one
whose met point a mesh's box holds skimmed past what that mesh's field holds, and the miss stands. A box test a listed mesh, for
the met rays the stage leaves unanswered.

Scene stage of a ray the screen left (`sceneTrace.ts`, `reflectionSceneTrace`) marches the global
distance field (`gdfTrace`, [Distance fields](distance-fields.md#distance-fields)) from where
screen stopped knowing the ray, less four half voxels of the clipmap holding that point, to longest
ray (`reflectionMaxTraceDistance`, 2 km), scene edge or surface screen met, nearest. Surface expanded by
largest distance read; step = distance × factor pixel noise draws between 0.95 and its reciprocal
near a mirror (whole from a π/256 cone).

- Surface hit read in [surface cache](surface-cache.md#surface-cache) final lighting (`scGlobalHit`,
  `surfaceCache/hitWgsl.ts`): as for probe rays, but cards read on finest page of a card in atlas
  (`reflectionHiResSurface`, on; off: coarsest), ray cone radius at hit (lobe's and pixel's). Grid
  object named by instance, which `hitInstances.ts` table turns into its cache placement.
- Where lit image agrees with depth at hit it is taken instead when asked (`reflectionSampleSceneColor`, off by default, a declared deviation), light
  fogged along ray. Hit no card gave weight to takes lit image where it holds the point, else the light every surface takes at its face — environment's irradiance over π (an ambient, a sky over a ground) and sky light's diffuse light — by the average albedo (`reflectionUncarded`), never black, in a room no sky lights too. Screen hit on what field may hold, within field's box, where field's voxel is no wider than ray's footprint there (a mirror's hit stays screen's), goes to scene stage first (`reflectionScreenFieldlessOnly`), told where: lit image answers where march did not vouch for it (`reflectionMetAnswers`).
- March meeting nothing leaves scene: screen looked at once more from where ray leaves field's
  outermost clipmap (`gdfClipRayOutside`), then environment answers.
- One switch, `screenProbeSceneTraces`, shared with screen probes. On and level traces: field takes
  sizes of rays marched through it (`sizeForTraces`), surface cache and field object grid asked for
  (`demandSurfaceCache`) and rays write cache feedback.
- Bindings: field's six resources (`REFLECTION_FIELD_WGSL`, bindings 39 to 44 of trace group 0), its
  object grid (54), cache tables, depth and final layers, feedback buffer (45 to 53), placements
  table (55): fourteen of sixteen guaranteed sampled textures. Scene with no distance field binds
  stand-in (`createNoFieldRead`), rays answer nothing; cache not made yet: `hitCards.ts` stand-ins.
- Stage returns (hit light, or sky a ray reaches) take, before fog and under ray ceiling, sky light
  diffuse at hit normal (zero normal for sky) × `reflectionSkylightLeaking` (0 default: none), tint
  (`reflectionSkylightLeakingTintRed`, `…Green`, `…Blue`, white default) and hit average albedo
  (`reflectionSkylightLeakingAverageAlbedo`, 0.25) (`reflectionSkylightLeak`, `rayLightWgsl.ts`).
- Census counts each ray once by how march ended and steps taken (`ReflectionFrameMetrics.sceneEnded`,
  `sceneWork`), only where `reflectionStatistics` on (false default, read at session open; a later
  write refused by name).
