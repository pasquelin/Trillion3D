# Reflection rays: the screen's answer, the history of a hit and the scene trace

Part of [Light that bounces](../light-that-bounces.md).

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
reach for one whose hit shading draws soft shadows or paths past a bounce (`bilateralHitNoisy`: hit
shading on, shadow mode soft or bounces past one); taps twice the setting's over images + 1 while
young, never fewer; a quiet pixel's neighbours weighed by the share's square (and by the share for
luminance), fading out as its history fills; edge weight and tonemap of the law. The composition is not the view probes': the pixel's own sample weighs one, the taps a
2 × 2-seeded disc. A settled pixel whose footprint is under a pixel keeps its own. The traced
translucency's filter takes the same law over its own lobe's term (the radius times saturate(8 r)), a
smooth front's path kept as it is. Rays, resolve, accumulation and filter read top-layer roughness pulled
toward a mirror under `reflectionSmoothBias` (0.1; 0 turns it off) — the lobe the rays are drawn from (`reflectionCastRay`). A pixel whose lobe casts no ray
(rougher than `reflectionMaxRoughnessToTrace`) reflects surroundings through its lobe and, where
view probes read it, their rough specular, which opaque resolve adds (`resolvedIndirect`), and
lobe share in the band where its ray gives way (`reflectionRoughnessFadeLength`), resolve reading
the share no ray answered from reflection target alpha (`reflectionLeftShare`). Environment alone
answers transparents and the part of a ray scene did not settle, sky light's where one shines.

A hit's history under jitter: a still hit is read in the last lit image at the pixel it was found
at, carried there by the camera's motion alone, the change of sub-pixel jitter between the two
images taken out (`stillPast`, `bounce/viewProbes/vectorsWgsl.ts`); a hit on a
surface that moves by itself, at its own position (where it lies in its pixel, not the pixel's
centre) less its vector, drawn without jitter. The view probes take that position back to the
world point it stood at with the last image's own jitter on, as the last view-projection drew it
(`spMotionOf`): a dynamic surface that stands reads no speed whatever the jitter of either image,
and a near probe never takes it for a moving light. The march puts a
hit on the edge of the pixel it enters, and the change of jitter would move it back, one image in
two, into the pixel the ray came from: a surface the depth test turns away or another light. The
trace's hits (`reflectionPast`), the lit image's check of a scene hit (`reflectionLitHolds`) and a
translucent surface's march (`translucentScreen`) read it, as the view probes' hits
(`spHitHistory`) and their pixels' and probes' histories (`spReproject`, `spHistoryLighting`,
`spHistoryRadiance`: read where the last image's jitter put a still point, a history is resampled
each image, its grain smeared and crawling), the reflections' histories (`temporalHistory`,
`rttHistoryOf`) and the reservoirs' (`rsPast`) do. The trace's hits and the reservoirs find a
point's past by one function over the vectors each binds (`screenPast`).

Before it, a ray the screen left near a pixel within the meshes' reach is traced through the meshes' own fields its pixel's cell
lists (`trace/meshesWgsl.ts`, 1.8 m, the view probes' trace distance; the cell of the pixel's depth along the view, its device depth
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

Scene stage of a ray the screen left (`sceneTrace.ts`, `reflectionSceneTrace`) marches the world field (`gdfTrace`, [Distance fields](../distance-fields.md#distance-fields)) from where
screen stopped knowing the ray, less four half voxels of the clipmap holding that point, to longest
ray (`reflectionMaxTraceDistance`, 2 km), scene edge or surface screen met, nearest. Surface expanded by
largest distance read; step = distance × factor pixel noise draws between 0.95 and its reciprocal
near a mirror (whole from a π/256 cone).

- Surface hit read in [surface atlas](../surface-atlas.md#surface-atlas) final lighting (`scGlobalHit`,
  `surfaceAtlas/hitWgsl.ts`): as for probe rays, but imprints read on finest page of an imprint in atlas
  (`reflectionHiResSurface`, on; off: coarsest), ray cone radius at hit (lobe's and pixel's). Grid
  object named by instance, which `hitInstances.ts` table turns into its cache placement.
- Where lit image agrees with depth at hit it is taken instead when asked (`reflectionSampleSceneColor`, off by default, a declared deviation), light
  fogged along ray. Hit no imprint gave weight to takes lit image where it holds the point, else the light every surface takes at its face — environment's irradiance over π (an ambient, a sky over a ground) and sky light's diffuse light — by the average albedo (`reflectionUncarded`), never black, in a room no sky lights too. Screen hit on what field may hold, within field's box, where field's voxel is no wider than ray's footprint there (a mirror's hit stays screen's), goes to scene stage first (`reflectionScreenFieldlessOnly`), told where: lit image answers where march did not vouch for it (`reflectionMetAnswers`).
- March meeting nothing leaves scene: screen looked at once more from where ray leaves field's
  outermost clipmap (`gdfClipRayOutside`), then environment answers.
- One switch, `viewProbeSceneTraces`, shared with view probes. On and level traces: field takes
  sizes of rays marched through it (`sizeForTraces`), surface atlas and field object grid asked for
  (`demandSurfaceAtlas`) and rays write cache feedback.
- Bindings: field's six resources (`REFLECTION_FIELD_WGSL`, bindings 39 to 44 of trace group 0), its
  object grid (54), cache tables, depth and final layers, feedback buffer (45 to 53), placements
  table (55): fourteen of sixteen guaranteed sampled textures. Scene with no distance field binds
  stand-in (`createNoFieldRead`), rays answer nothing; cache not made yet: `hitImprints.ts` stand-ins.
- Stage returns (hit light, or sky a ray reaches) take, before fog and under ray ceiling, sky light
  diffuse at hit normal (zero normal for sky) × `reflectionSkylightLeaking` (0 default: none), tint
  (`reflectionSkylightLeakingTintRed`, `…Green`, `…Blue`, white default) and hit average albedo
  (`reflectionSkylightLeakingAverageAlbedo`, 0.25) (`reflectionSkylightLeak`, `rayLightWgsl.ts`).
- Census counts each ray once by how march ended and steps taken (`ReflectionFrameMetrics.sceneEnded`,
  `sceneWork`), only where `reflectionStatistics` on (false default, read at session open; a later
  write refused by name).
