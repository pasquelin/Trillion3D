# What pixels read of view probes

Part of [Light that bounces](../light-that-bounces.md).

Code `bounce/viewProbes/`, settings `viewProbe…` in
`bounce/viewProbeOptions.ts`, resolved in `bounce/viewProbeResolve.ts`. A view probe ray the screen did not answer is answered by one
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
- Ray marched through world field from where screen lost it (two biases back) to range
  probe cache is trusted (`spLocalReachBiased`); hit gives surface atlas final light at point
  (`scGlobalHit`; hit light fades in over first 1.5 voxels).
- Ray leaving probe's surface that the field says meets that same surface again in the fade
  (`spMetOwnSurface` in `spMarch`, #1598): a hit within two of the field's texels of the probe's
  plane, the field's face there within 60° of the probe's normal. A level's field is as thick as
  its texel, so a ray leaving a flat face at a low slant stays within it. On a van's rear face at
  67 m, the 60° and 85° rays met the face again 29–38 cm on, faded to nothing: more than half the
  rays black, the face blotchy. Such a ray is answered as one that met nothing (probe cache or
  sky). A ray into the surface, a hit past the fade, and a hit on another surface (a wall across a
  corner, its face turned from the probe's) are answered as before. Cost: a few operations per hit
  in the fade, and the probe cache's read for the rays it frees.
- Probe cache read (`cacheReadWgsl.ts`), environment where it covers none, for the ray march left,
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
- `viewProbeSceneTraces` turns march off: screen, then probe cache alone. Stage asks for surface
  atlas (`demandSurfaceAtlas`) as reflections do.

Every light of the chain, from a ray's to the pixel's words, is kept under the image's pre-exposure
(`preExposed`; what the last image kept brought to this one's by `spHistoryExposure`; the lighting
takes it out, `unPreExposed`): see "Pre-exposure" in
[Exposure and the display curve](../exposure-and-the-display-curve.md).

Pixel keeps one `rgba32uint` texture of four words (`VIEW_PROBE_FORMATS.history`), written by the
temporal pass (`temporalWgsl.ts`): diffuse light; rough specular reflection light; light at back of
a thin double-sided transmitting sheet; open-sky direction near occlusion found, beside its
amount. Lighting's one binding (`screenIndirect`) reads it, the young history's filter's words laid
over it where the temporal pass set a pixel aside.

The memory of the light:

1. The light keeps its memory in one place, each pixel's history (`temporalWgsl.ts`); the probes
   keep none of theirs.
2. A pixel blends this image's read of the probes with its history at `1 / (1 + N)`, `N` the images
   its history holds and this one, `viewProbeMaxFramesAccumulated` at most (10); at `1 / (1 + 4N)`
   where it read no probe. The light, the rough specular and the back alike.
3. The share of its light that moves — its probes' rays that met what moves against them, the mean
   over a probe's texels, the pixel's probes by their weights — cuts `N` to `(1 − fast) · longest`
   (`spFastAmount`: past a fifth over `viewProbeFastUpdateFraction`, `viewProbeMaxFastUpdate` at
   most; the history's own share where it is more). The cut count is the one kept.
4. A ray moves by one test (`spHitMoving`): what it met and its probe differ in speed by more than
   `viewProbeRelativeSpeedThreshold` of the probe's depth, a metre at least.
5. A pixel keeps a history of its near occlusion beside its light, with a count of its own.
6. A pixel that read no probe and holds no history keeps nothing; its neighbours' read fills it.

- The moving bit (`spHitWord`, the distance in every bit but the lowest): the screen's hit by the
  vectors' speed, a marched hit and a hit of the meshes' fields by their placement's speed
  (`spHitPlacementMoving`), a traced one by its velocity, the probe cache's answer never. The
  composite keeps a texel's moving weight as a byte and a probe the mean of its texels' bytes
  (`probeMoving`), which the spatial filter reads (a probe over a hundredth: eight neighbours more,
  no angle test) and the integration hands each pixel by its probes' weights, a four-thousandth at
  least where it read the probes. The meshes' fields answer what the screen cannot see of a mover
  within 1.8 m (its back, its far side), so the rays of the wall and the floor near a moving block
  are told moving too.
- The importance sampling reads the last image's light where `viewProbeRadianceHistory` asks
  it (`spHistoryLighting`): the final filtered radiance of that image (the spatial filter's last
  pass) of the four uniform probes round where the probe stood, in that image's jitter, each on its
  plane, at the same direction; the share they do not give from the probe cache.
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
- Two counts a pixel, each up to `viewProbeMaxFramesAccumulated` images (10). The light's is the
  one its light, rough specular and back blend by, cut where the light moves; a young count tells
  the young history's filter a surface newly seen or a light that moves. The occlusion's own takes a
  new sample at the engine's accumulation share (`accumulationShare`). Where the occlusion's 3 × 3 clamp holds its
  history (`viewProbeOcclusionClampScale` above zero: a moved occluder is followed by the clamp,
  not by a cut history) its count is its own, cut by how far the clamp moved the history past a dead
  zone of the box's deviation and a step of the word, which a still view's noise stays under; where
  a mover stands over or beside the pixel (the share of the light that moves at its most, a tenth of
  its probes' rays on moving surfaces, `spFastAmount`) past the step alone. Where no clamp holds
  it, that share cuts its count (`viewProbeMaxFastUpdate`, `viewProbeFastUpdateFraction`), as it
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
  (`VIEW_PROBE_FORMATS.integrated`), and a downsampled integration's offsets are read as a sampled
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
  - Holds still: the pixel's own occlusion history where it holds an image of its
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
- View `view-probe-history-frames` rides the same path: every lit pixel is set aside, and the
  filter gives the lighting its counts in place of its words (light's frames red, occlusion's green,
  over the longest; blue where the filter stands in), under the exposure the bounced light's view
  (`BOUNCE_LIGHT_VIEW`) multiplies back; the history is left as it is. No pass, binding or program
  more.
- Spatial filter (`spatialWgsl.ts`, `viewProbeSpatialFilterPasses` passes): a probe's texel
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

## Fewer rays an image

A setting of `world.bounce` spares rays, off by default. Off, no kernel holds a line of it: the kernels
are other programs where it is on (`KernelShape.amortized`).

- `viewProbeAmortizedTracing` (`false`): each image traces the probes of one tile in
  `viewProbeAmortizedTracingPeriod` (4), in an ordered dither. The others read the light the last
  image's probes hold where their surface stood (`reuseWgsl.ts`). A probe is traced out of its turn
  where one of its pixels holds a history younger than the period: it was uncovered, or its light
  changed. A probe is also traced where the last image's probes stand on another plane. The period is
  held to the images a pixel's light is held over. A reused light is copied texel for texel, with its
  hit's code, its extra occlusion and its probe's share of moving light, as the composite wrote it
  before the filter (`gatheredFirst`): it never lands again by the noise, and is filtered once an
  image. The tiles take their turns by the view's own count of images (`ViewProbeImage.cast`), which
  neither stops nor begins again with the noise's clock. The ray directions and the marches' noise
  advance so that a probe meets each of them once in as many periods (`turnOf`): by the image's index
  alone, a period of four gave a probe two directions of eight for ever. A view at rest is drawn for
  one period more, so that its last probes take a change in (`viewProbesSettling`). Probes that gather
  more texels than they trace rays are all traced at every image: a reused ray copies one texel, and
  would leave the others out. That is `viewProbeGatherScale` from 1.5, unless the tracing already takes
  the sixteen rays a side the gather is held to (`viewProbeQuality: 4`).
