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
- Reference differences: with `'globalDistanceField'` found place is added to the offset the probe
  already had, and the sum is held within 1/4 cell of cell centre, as `'gbuffer'` votes are.

A probe ray leaving the scene reaches sky (`lighting/atmosphere/skyReadWgsl.ts`): share of ray scene
lets through × sky light cube radiance in its direction (sky above horizon, sky light ground colour
below, black default), only where a sky light gives it (sky module's `skyLight` part).

- Pixel screen probes read takes sky light diffuse from them; pixel they did not read takes sky
  light's own unoccluded irradiance (`bounce/applyWgsl.ts`).
- Scene with no sky light: environment (ambient, hemisphere) is the pixel's own term.
- Sky light capturing in real time: probes wait for its first capture.
- A lamp or a sky light that lights the world rigs the probes, as Lumen has no lamp term. Bounce off,
  or the sky's first capture not there yet: sky light lights with unoccluded irradiance everywhere.
- Last lamp gone: rigged probes keep working, on sky light and emissive surfaces, and lamp's light
  leaves. A world with neither lamp nor sky light rigs none, casts no screen probe, and its emissive
  surfaces bounce no light.
- A capture of the scene that lights it, no lamp in the world: no global illumination in its view,
  as Lumen allows none there. With a lamp it still reads the probes and its eye moves them.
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
  (`spHitHistory`, the reference's `GetHistoryScreenPosition`): a hit stands on the edge of the
  pixel its ray enters, and the change would move it back, one image in two, onto the surface the
  ray passed in front of. Frames drawn with the antialiasing's jitter or a reference sample's offset
  bounce the light of steady ones.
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
  the wall. Each read as standing in the surface's plane: parallax correction balances only between
  probes on both sides of a point, and one side alone would brighten or darken by up to half. A
  probe the cell does not hold is left out, the others' weights renormalised.
- The level a probe's rays trace to and read is drawn by the probe's number this image
  (`spCacheDither`: its tile's blue noise, under 0.99), one for the reach, the read, the lobes it
  leaves in the cache and its marks (made at nothing and at 0.99, so both levels are marked where a
  level's edge fades). Where two levels share the answer each image's probes take one or the other
  by its share and the pixels' history averages them. Drawn at nothing, a probe took the finer
  level to its very edge: there its rays traced twice as far and read cells twice as wide, a line of
  light round the eye at each level's edge that moved with it.
- `screenProbeSceneTraces` turns march off: screen, then radiance cache alone. Stage asks for surface
  cache (`demandSurfaceCache`) as reflections do.

Pixel keeps one `rgba32uint` texture of four words (`SCREEN_PROBE_FORMATS.history`), each
accumulated over frames by temporal pass (`temporalWgsl.ts`): diffuse light; rough specular
reflection light; light at back of a thin double-sided transmitting sheet; open-sky direction
short-range occlusion found, beside its amount. Lighting's one binding (`screenIndirect`) reads that
history, the young history's filter's words laid over it where the temporal pass set a pixel aside.

- Two counts a pixel, each up to `screenProbeMaxFramesAccumulated` images (10), new sample at the
  engine's accumulation share (`accumulationShare`): the light's, which the fast update cuts where
  the light a pixel reads moves (to one image near a moving car); the occlusion's own, which it
  leaves whole where the occlusion's 3 × 3 clamp holds its history (`screenProbeOcclusionClampScale`
  above zero: a moved occluder is followed by the clamp, not by a cut history). How far the clamp
  moved the history cuts the occlusion's count past a dead zone of the box's deviation and a step of
  the word, which a still view's noise stays under; where a mover stands over or beside the pixel
  (the fast update at its most: a tenth of its probes' rays on moving surfaces) past the step alone.
  With the whole zone the darkness a wheel left on the still road under a moving body, up to twice
  the deviation off, was held at the box's edge with all its images: a wheel-shaped patch behind
  each wheel until the car had passed. Taken to the box's mean instead and counted as its 4 images,
  it stayed a wedge where the 3 × 3 straddled the contact's edge. Taken wherever motion was seen (any fast update, or the 7
  images the light is held after it), the step alone cut a still view's micro-clamps wherever a far
  mover reached a few of the probes' rays: 0.513 % → 0.597 % flicker at the still view.
- Where the 3 × 3 clamp holds the occlusion, its fresh sample is that 3 × 3's mean (the box's
  centre), not the pixel's one texel; the pre-blur near what moves takes the mean as the pixel's own.
  A texel is one draw of two slices and three steps a side: under a van at `high` the texels of one
  3 × 3 spread over the whole range (0.41 ± 0.42), and a pixel whose count was cut showed its own
  draw (0.43 where its neighbourhood held 0.18 ± 0.12), a speckle its neighbours did not share; a
  settled history kept a fifth of one draw's deviation.
- The light held after what moved, no setting. For the 7 images after the fast update last ran
  (the images a history it cut to one image takes to settle, 8 less one; three bits of the frames
  word count them down whatever the hold does), the light's and rough specular's history is held to
  the 3 × 3 of the fresh integration taken a probe's spacing apart, over the texels that read a
  probe. The count is cut by how far that moved it: none within half the range's width, all from a
  whole width.
  - Taken over the next texels, which read the pixel's own probes with this image's noise over all
    their footprint, a settled history lay outside the range in probe-wide patches (about an image
    in eight: all four probes off the same way), was cut and restarted: clouds of the probes' noise
    on the road for the images after every car. A spacing apart the texels read other probes.
  - The reference's clamp is off by default and holds only the images the probes see the motion.
    The darkness a passing car left on the road stayed at a young history's share, 2 / (n + 1)
    after n images.
  - While the fast update runs, its own law holds the history. Held then, a pixel near the car took
    one image's noise.
  - Held until its count was whole, a pixel that a still view's noise kept cutting stayed held for
    good: 0.564 % → 0.649 % flicker at a still view, on the distant towers.
  - A pixel no moving light reached for 7 images is written bit for bit as before.
  - The integration clears the cells of a tile with no lit pixel at every image (16 bytes a cell,
    sky tiles only), since the hold may read them.
- Near what moves, no setting (`spPreBlur`): where the fast update runs, for the images the light is
  held after it, or where the short memory sees a change, the fresh light (with its rough specular
  and back) and occlusion are pre-blurred: the pixel and eight neighbours on a spiral over a quarter
  of a probe tile (8 pixels at `high`), turned by the pixel's noise, each weighed by the occlusion's
  edge weight (distance to the pixel's plane over the depth, normal angle; same kind, lit, read) and
  by a bell of its occlusion's amount around the pixel's 3 × 3 mean, in the 3 × 3 deviation (a
  thirty-second at least): its own side of an occluder's edge, either way. The history accumulates
  the pre-blurred light and is held to its box: its mean ± 2 deviations of the mean (the channel's
  deviation over the root of the effective count; a sixteenth of the light at least), its images cut
  by how far it lay outside (none within half a half-width past the edge, all from a whole one).
  This replaces the fast update's cut to one image and the hold there; they remain the floor where
  the pre-blur holds less than the weight of the pixel and one neighbour.
  - Kept at a half (the fast update at its most), the history showed the wheels' earlier places
    under a moving body: three wheels. Given way wholly (`screenProbeMaxFastUpdate` 1), the raw short
    history showed blotches a probe tile wide behind the car.
  - Over half a tile the disc reached the live wheel's darkness from its earlier place, widened the
    box and kept a soft lobe of it. Without the stop, a road pixel the darkness just left took the
    live darkness a few pixels away into its box's centre and kept a short dark smear behind the
    trailing wheel.
  - Two footprints: the box stays this narrow one; where the history is left under two images (its
    light's or its occlusion's), the value shown is a second, wide pre-blur — sixteen neighbours over
    a probe tile over the root of the images it keeps plus one, the same weights and stop. Over the
    quarter tile alone one image's few rays showed as grain at the edges of the dark band under a
    moving body.
  - The occlusion there takes its pre-blur as its fresh sample and is held to its box the same way
    (a thirty-second at least, each of its four numbers), its count cut by how far its amount lay
    outside, in place of the 3 × 3 clamp: round a wheel's contact that box's mean, or this image's
    few rays where it cut the history whole, showed as a dark speckle.
  - Cost: per pixel near a mover, eight neighbours' surface (normals, flags, depth), integrated
    texel and occlusion texel, about 60 operations each; sixteen more where its history is cut under
    two images. Nothing else reads them.
- The light's short memory, no setting, a cut beside the fast update's for a change no mover
  explains (`spLightChanged`; one `r32uint` a pixel and a turn, `SCREEN_PROBE_FORMATS.short`): the
  luminance the integration left the pixel the image before and the noise it read with, two half
  floats. The noise is the relative deviation of the four probes the pixel reads (by their weights:
  what one probe drawn of them, or their weights moved by the jitter, makes of an image), the last
  image's and this one's, an eighth at least for the probes' own noise. Each change is taken over
  the brighter of the two lights it joins.
  - Two images (the last and this one) the same side past 3 noises: the history is taken to this
    image's light at the last image's luminance, all of it at 4.5, so the blend shows the two
    images' mean in the colour of the light now. This image alone past 6 noises: it takes this
    image's light, all of it at 8. The count is cut as far where that cuts more than the fast update.
  - A projector's rosace leaving a wall (no ray meets a moving surface) is followed in two images.
  - The noise is measured each image. A running mean of each image's residual (round 16) was raised
    by a change and lowered by a lucky draw: at the `high` level, where one probe is drawn, the
    darkness of a wheel's contact lay within it, and without the fast update's cut the wedges of the
    contacts stayed behind the car for 6 to 10 images; a still view's flicker rose. With the fast
    update the floor and the noise measured, a still pixel is written bit for bit as before.
  - The integration leaves its light (its 11-11-10 word), the moving share with the noise (half
    floats), rough specular and back in one `rgba32uint` texel (`SCREEN_PROBE_FORMATS.integrated`,
    three textures before, the same bytes), and a downsampled integration's offsets are read as a
    sampled texture: the temporal pass binds 10 sampled textures (11 with the offsets; 16 with the
    reflection group's) and 4 storage ones, WebGPU's defaults, at every level; 7 storage with the
    short-range illumination (opt-in), which only a device granting them runs. The four probes'
    luminance is read at every pixel for the noise.
- The stochastic interpolation (the `high` level) draws one probe of the four by the pixel's blue
  noise, which the history averages over its images. Where the fast update cuts that history (the
  four's moving share past the fifth it takes for nothing, `spFastAmount`), the four are read,
  whatever they give (`spReadsFour`). Drawn there, a pixel between the dark probes under a moving car
  and the lit ones round it showed either at a half, a speckle along every border. Four that agreed
  within an eighth drew a grain of that eighth over the road round a moving car. Elsewhere one is
  drawn.
- Interpolation jitter near what moves, no setting (`spJitterOffset`, #1598). The jitter of the
  point a pixel reads its probes from (a tile at 5 units of depth, half from 10) blurs the probes'
  footprints over the images a history averages. Where the fast update may cut that history it is
  noise, and it gives way as far as the fast update may run there: the fast update's amount for the
  most share of moving rays the four uniform probes round the pixel hold (`spNearMoving`), over its
  most. At its most there is no jitter. A pixel no moving probe stands round is jittered as before,
  bit for bit. Cost: four reads of the probes' moving share a pixel.
- Young history's filter (`youngWgsl.ts`), after the temporal pass: a pixel whose light and
  occlusion both hold 8 images or more (the longest history where shorter) is read as written, bit
  for bit. Else each young term is the mean of the pixel's history and its neighbours' over a disc of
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
  tonemapped. The rough specular, whose history is blended at the light's share, is filtered with
  the light: past the roughness the probes sample (a dark rough road's) it is the diffuse light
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
- `screenProbeTemporalFilterProbes` (off by default): the probes' radiance history counts its
  images in each texel's alpha; a texel takes the new radiance at 1 / min(n + 1, 1 / (1 − weight))
  (`screenProbeTemporalFilterProbesHistoryWeight`, 0.5: two images), n the fewest images of the last
  image's probes it reads.
- The moving probes' history, without that setting, no setting of its own (`spMovingHistory` in
  `probeFilterWgsl.ts`, #1598). A probe some of whose rays meet what moves against it (`probeMoving`
  above none: on the road beside a car, or on the car) keeps a history of its texels. Round a moving
  car the fast update cut the history of every pixel such a probe stands for to a few images,
  because some of its rays met the car: the probe's few rays of each image showed as a grain over
  the road that followed the car. A texel blends the history of the last image's probes round where
  it stood, on its plane as the setting's. Each is read only where its texel's nearest hit lay as
  far as this image's (`spHitsAgree`: a step of the code apart, or a quarter of the farther's
  distance). A direction where the car came or went takes this image's rays whole, and the others
  keep theirs: the rejection is by direction, not by probe. Up to 7 images, each weighing as much:
  the light of what moves is 7 images old at most, and gone at once from a direction it leaves. The
  history's alpha holds the code of the nearest hit beside the images (`code · 8 + images`, exact in
  a half float). These are written as the composite left them, bit for bit: a still probe, a texel
  no ray fell in, a texel with no history, an image with none. The temporal filter of the probes
  therefore runs at every level that casts, with its two history textures. Cost: one pass over the
  probes' texels, four history reads per moving probe's texel.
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

- Rough specular: four samples of pixel's GGX lobe (visible normals, Hammersley points turned by
  pixel noise) of radiance of probes pixel reads, each weighed by share of its direction pixel's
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
  place alone. The integration writes it with a noise of -1. The temporal pass takes it whole where
  the pixel holds no history and leans on it as on no reading where it holds one (four times the
  count; no change cut, no box, no hold). Before, it read nothing: with no history it was written
  black, and a car's rear face a few dozen pixels wide went black and speckled on the images its
  probe was missed, grey on the others. Cost: none where a probe stands for the pixel (a select per
  pixel for the place weights).
- Probe behind a step of the pixel's surface, no setting (`spWay` in `probesWgsl.ts`). The plane
  test weighs a probe's distance to the pixel's plane over the depth, never the way to it. A van's
  rear face at 47 m therefore read the probe of its wheel, 47 cm behind it under the bumper, at half
  weight. Its other corners stood on the road and weighed nothing, so normalisation made that probe
  the face's whole light: the black of the wheel's nook on the images where the tiles' jitter put a
  probe there. The way test reads the depth at 16 points from the pixel to the probe's pixel, the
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
  of the van's rear face, its wheel's probe darkened the face by its share and speckled it where one
  probe is drawn. The plane weight of a probe now takes a term more where the probe lies on the far
  side of the image's own plane by more than half a hundredth of the depth (`SP_BEHIND_TOLERANCE`).
  The plane is the depth's (`spEyeNormal`: `spDepthNormal` turned to the eye), not the shading
  normal's, which a relief map turns. The term is 32 times the square of what the probe lies past the
  tolerance, over the depth, added to the plane's own (`SP_BEHIND_SCALE`). The wheel's probe, a
  hundredth of the depth behind, weighed half of the face's own; it now weighs 2^-9 of it, so its
  corner falls under the minimum and its tile's adaptive probes are searched. Both the uniform
  corners (`spInterpolation`) and the adaptive probes (`spAdaptiveWeight`) take it, in the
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
- A ray the screen missed marches the global distance field, which melts what is thin. One of the
  opaque layer whose pixel roughness is at most 0.1 (none past 0.15, drawn by the noise between), and whose march came within a voxel of a
  surface after leaving its own, or met one, is then traced through the scene's triangles from
  there, its answer over the field's: a mirror shows shapes, and a ray that meets nothing, a lake's
  toward the sky, spares the walk of the scene. The share of such rays falls with the noise from 50 m to 150 m from the eye,
  where a mirror is a few pixels. Every other ray stays the field's: on WebGPU a ray through the
  triangles is a tree walked by a compute program. A pass lasts as long as its slowest ray, and a
  ray grazing a street would walk the trees of every block along it: one that has tested 512 boxes
  of them stops (`ST_SHORT_WALK`) and leaves the field's answer.
- Transparents' front layer traced like an opaque surface only where level allows and level or
  project asks (`reflectionFrontLayer`, true default: on from `high`, always at `cinematic`), a ray
  for `reflectionFrontLayerDownsample` pixels a side over opaque block (1, as reference).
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
History holds `reflectionMaxFramesAccumulated` images; at full resolution the short law, two widening
to it with the traced top-layer roughness over 0.05 (`reflectionHistoryLaw`). A near mirror's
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
neither is kept, and no dark smear trails each wheel's reflection on the road. In motion every history is resampled and keeps the short law:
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
gone out, halved or raised past that noise is held, its count cut, at once. The second moment is carried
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
roughness, the setting's for a block of pixels; at least `reflectionBilateralDisocclusionFrames`) — the
lake's 0.02 traced 0.00208 at the bias 0.1, 2.42 images in motion, for both —; a quiet pixel only while
its neighbours outweigh its own mean's noise, taps · share² · √(images + 1) ≥ 1 (a history the clamp
shortened to 10.6 of 12 weighs 0.19: its own, no tap read); radius the lobe's footprint on screen (hit
distance × 3 r² over a pixel at depth plus hit distance) or, while young,
`reflectionBilateralRadius` / √(images + 1) where wider, held to `reflectionBilateralRadius`; none for a
true mirror whose hit's light carries no noise of the image — its one ray is its reflection —, the young
reach for one whose hit lighting draws soft shadows or paths past a bounce (`bilateralHitNoisy`: hit
lighting on, shadow mode soft or bounces past one); taps twice the setting's over images + 1 while
young, never fewer; a quiet pixel's neighbours weighed by the share's square (and by the share for
luminance), fading out as its history fills; edge weight and tonemap of the law. The composition is the
reference's spatial filter's, not the screen probes': the pixel's own sample weighs one, the taps a
2 × 2-seeded disc. A settled pixel whose footprint is under a pixel keeps its own. The traced
translucency's filter takes the same law over its own lobe's term (the radius times saturate(8 r)), a
smooth front's path kept as it is. Rays, resolve, accumulation and filter read top-layer roughness pulled
toward a mirror under `reflectionSmoothBias` (0.1, a declared deviation: the reference has none; 0 turns
it off) — the lobe the rays are drawn from (`reflectionCastRay`). A pixel whose lobe casts no ray
(rougher than `reflectionMaxRoughnessToTrace`) reflects surroundings through its lobe and, where
screen probes read it, their rough specular, which opaque resolve adds (`resolvedIndirect`), and
lobe share in the band where its ray gives way (`reflectionRoughnessFadeLength`), resolve reading
the share no ray answered from reflection target alpha (`reflectionLeftShare`). Environment alone
answers transparents and the part of a ray scene did not settle, sky light's where one shines.

A hit's history under jitter: a still hit is read in the last lit image at the pixel it was found
at, carried there by the camera's motion alone, the change of sub-pixel jitter between the two
images taken out (`stillPast`, `bounce/screen/vectorsWgsl.ts`; the reference's
`GetHistoryScreenPosition` and `ReprojectHit`, whose `ClipToPrevClip` holds no jitter); a hit on a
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
lists (`trace/meshesWgsl.ts`, 1.8 m, the screen probes' trace distance), and on for a hit while it stands within four half voxels of
the global field over its surface's plane (`reflectionFieldBand`, at most twice that distance): there the field, its voxels (36 cm in
the finest clipmap) coarser than the gap under a car's floor, holds road and floor as one, and its march slid through the gap and left
the ray open — a mirror under a car showed the sky. A ray that meets nothing there is handed to the field at 1.8 m as before.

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
  fogged along ray. Hit no card gave weight to takes lit image where it holds the point, else sky light's diffuse light at its face by the average albedo (`reflectionUncarded`), never black. Screen hit on what field may hold, within field's box, where field's voxel is no wider than ray's footprint there (a mirror's hit stays screen's), goes to scene stage first (`reflectionScreenFieldlessOnly`), told where: lit image answers where march did not vouch for it (`reflectionMetAnswers`).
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
