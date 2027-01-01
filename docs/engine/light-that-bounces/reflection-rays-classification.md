# Reflection rays

Part of [Light that bounces](../light-that-bounces.md).

Code `lighting/reflections/` (the view, what the lighting, the probes and the forward programs
read whatever the trace does) and `modules/reflections/` (the trace, its kernels and its
accumulation), settings `contracts/reflectionOptions.ts`, resolved in `contracts/reflectionResolve.ts`, levels
`contracts/reflectionLevels.ts`. Level (`reflectionQuality`) sets the pixel-block side one grid
texel traces one ray for: one pixel at default and cinematic, 2 × 2 at `medium` and `high`; `medium` marches the screen alone (no scene march, far trace or probe cache).
The trace is the `reflections` module, on by default, a switch over `reflectionQuality`: off, the
settings resolve as `'off'` whatever the level says, the see-through surfaces are drawn by the
raster, and the trace's code is never fetched ([Modules](../modules.md)).

- Classification pass lists each image: 8 × 8-texel tracing tiles where a pixel lobe is under the
  roughness a ray is cast for (`reflectionMaxRoughnessToTrace`) and 8 × 8-pixel resolve tiles where
  one traces (`block` of them a side in a tracing tile); field alone answers others.
- Ray generation pass over tracing tiles: each texel picks the block pixel casting this image and,
  where its lobe traces, draws its ray (direction, cone angle, inverse ray pdf at least 10⁻⁵,
  negative for first-person object pixel) into the ray texture beside pixel depth (negated where it
  casts none). Ray goes as far as longest ray whatever pixel roughness.
- A ray the screen missed marches the world field, which melts what is thin.
- A sharp ray goes whole to the scene's triangles where this image traces them (`REFLECTION_SCENE_TRIANGLES`: the scene holds its
  acceleration structures without a read — `rayTracingHeld`, the meshes cut at run time always, a compiled scene's file only once
  the page or the level read it, nothing fetched — and the meshes' fields are traced, or the project asks, `reflectionHardwareRayTracing`;
  and their program is compiled): a ray of the opaque layer whose pixel roughness is at most 0.1 (none past 0.15), its pixel within
  50 m of the eye (none past 150 m), drawn by the noise between (`reflectionShownSharp`, `reflectionTrianglesWhole`). The ray
  generation marks it (its depth's lowest bit, `REFLECTION_RAY_WHOLE`) and lists it for them, one append a tracing tile: the screen,
  the meshes' fields stage and the field's scene stage never see it, the triangles answer it from its start, their walk whole; its light is
  the lit image's where the image shows the point they met (on the screen, its depth there within the threshold, facing the eye,
  shown by the last image), else the imprints' (`reflectionLitHolds`, `reflectionHardwareHit`). A hit no imprint lights takes the
  sky's light on a mean grey (`reflectionUncardedLight`), and the forward sun's beside it where the object is too small on the
  screen to hold an imprint — a pebble, a blade of grass far from the eye, which would else show a sunlit ground almost black — and
  a shadow ray from the hit reaches the sun (`hitSunWgsl.ts`; one grid texel in sixteen casts it, one in four on a small thing alone, in a pass between the trace and the answer, an answer serving three images on the same thing while the sun stands and nothing moves between them, the others take the answers around them, nearest hits first); such an object keeps its own base colour where one constant makes
  it. No sun is sought where the lit image shows the hit, on an unlit material, nor where clouds or a light pattern shade the sun.
  The outline of what a mirror
  shows is thus one stage's at every pixel and every image: the screen's raster — a pixel off the shape as the jitter moves its
  samples, a ray passing behind an edge within the thickness taken for a hit, one clipping it between two samples sent past it —
  no longer takes turns with the triangles along an edge, which toothed a moving block's reflection where the block seen
  directly had none. Every other ray — a rough lobe, a far mirror, an image without the triangles — goes through the screen,
  the meshes' fields and the field. Cost: a sharp ray spends a tree walk of the scene (a compute program on WebGPU), a second one to the sun from such a small object at one texel in sixteen (one in four on a small thing alone), one image in three, and one
  projection, one depth read and the last image's test for its light, in place of the screen's march, the probe cache shortening
  none of it, whatever the roughness a project starts the cache at (`cacheLimits`); the imprints are read only
  where the lit image does not show the point whole. Listed by the ray generation, it holds no entry of the rays the screen missed,
  no thread of the meshes' fields stage's compaction nor of the field's scene stage, and no append of its own (the field's scene
  stage appended each with an atomic of its own): the field's scene stage holds seven storage buffers, eight where it counts.
- Own rays of the outlines (`modules/reflections/trace/ownRaysWgsl.ts`), where a grid texel stands for a block of pixels (2 × 2 at
  `high`, or the 2 × 1 checkerboard) and the triangles answer the image's sharp rays (`ownRaysRun`: the front layer's blocks no finer
  than the opaque one's), under the hit shading as without it, once their kernels are compiled (asked apart from the triangles' stage,
  only where a block is larger than a pixel, on its program and with its key — with the hit shading of a round where it marks the hits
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
  lights hits again (`hardwareTraceShadingMode: 'hitShading'`), the round then lights its hits as the block's ray's were, by the
  hit shading's own passes over the round's list (its head emptied by `litReset`, the marked records collected by `litCompact`, sorted
  or handed on, `litDirectOwn` and `litFinishOwn`: the same path, light, translucent rule and masks, the round's pixel and its own texel
  in place of the block's picked pixel and texel, a pixel that cast no ray this round lit not at all) — all before the next round's
  trace writes the record again, so the four pixels of a block show one light law; while the hit shading's kernels compile nothing is
  lit, the own rays' hits no more than the grid's. Every marked block is served, the same way every image, whatever their count. The resolve
  gives it that ray alone (`resolveOwnRay`: no texel of the grid, no neighbour's ray), the block's picked pixel the block's ray alone
  as well (blended, a neighbour's ray that met a mover made its light a mover's in part, and the accumulation kept what the mover left
  at one pixel of an outline in four), told so (`resolvedOwn`, the green half's sign of the resolved texel), and the accumulation and the last filter treat it as a pixel of a block of one (no reconstructed sample's wide
  window nor slow blend, the short law). All in the image the blocks were answered in: a mesh that jumps or appears is outlined on its
  first image. Storage: none of its own but a 16-byte uniform a round. The grid's textures hold a texel a pixel whatever the block; an
  own ray and its answer take the texel its pixel owns past the grid (`reflectionOwnSlot`: along each axis the pixels of the places in
  their blocks before its own, then its block's rank, a block's first pixel in the place of its picked pixel); the marked blocks are
  listed in the list of the rays the screen missed, emptied again; an own ray's triangle is kept in its block's record of the hits'
  buffer; under the hit shading a round's lit hits take their block's entry of its list, sorted copy, radiance and materials' texel,
  which the grid's rays' hit shading has done with. Cost: a thread a sharp ray, its record and ray and those of the 8 round it read
  (57 loads at most); a tree walk and an answer a pixel of a marked block but one; one indirect dispatch, and two a round, of no
  workgroup where no block is marked; under the hit shading six dispatches a round more (seven where the materials are sorted: the
  emptying and the list's arguments a workgroup each, the rest indirect, of no workgroup where no hit of the round is lit) and the
  paths of the round's lit hits alone; no pass where the image traces a ray a pixel or the triangles do not run. The resolve reads a pixel's block texel's mark
  (its depth, which its blend reads too, and its distance where its ray went whole) only on an image that casts own rays (the view's
  `REFLECTION_OWN_RAYS`), and a pixel with its own ray reads one texel in place of four.
- Transparents' front layer traced like an opaque surface only where level allows and level or
  project asks (`reflectionFrontLayer`, true default: on from `high`, always at `cinematic`), a ray
  for `reflectionFrontLayerDownsample` pixels a side over opaque block (1).
  A pane's ray the screen missed meets the meshes' own fields first (`reflectionMeshFieldTrace`,
  `reflectionFrontMeshesOf`), through the grid cell the pane itself stands in, over
  `meshFieldTraceDistance`. The view's one grid lists the meshes about its panes too, whatever stands
  behind them: a pass over the front layer's flags and depth (`MESH_GRID_PANE_DEPTHS_WGSL`) tells each
  column of the grid its nearest and its farthest pane, and the scatter fills the slices between the two
  beside those of the opaque surface. An image that traces no pane runs no such pass
  and pays nothing. A shop window before which thin bars stand costs about 0.8 ms more than panes that
  skip those meshes, on an Apple GPU, for a display of 4112 x 2294. A
  hit answers the ray. One that came near a mesh and missed it is marched through the global field
  from a voxel past where it leaves the mesh's box, itself grown by a voxel: that field holds the mesh
  a voxel thicker, and its march widens it. A mesh the global field tells as finely
  (`reflectionPaneFiner`) is left to it, but for a ray that neared another mesh: the field takes that
  ray up past the mesh it neared, so what stands before is marched too, by its own field, where the ray crosses its box. A ray is near a mesh, by the
  mesh's own field, where it stands within a voxel of it, and no farther from it than the way it went,
  while it does not go away from it (`reflectionPaneTrace`): a floor the ray runs along is near, the
  wall the pane stands on is not, at any angle, nor is an arch the ray goes under. A mesh whose grown
  box the ray starts out of is marched first, and its field read only where that march missed; a bar
  thinner than a voxel is near by its box alone.
  A coarser mesh marched so is told at its whole width from its box on, where the ray starts out of
  that box. Where it starts in it, a wall thinner than the mesh's voxel may be passed through: the
  field, read half a voxel off, shows no surface there.
  Where the mesh's field cannot tell (a brush shorter than a voxel, a surface
  half a voxel to a voxel off, a byte of the field), the ray may be left to the field. A ray whose
  stretch misses the box of every listed mesh, or leaves it, is told so by the boxes alone
  (`reflectionPaneMayNear`): the compaction does not list it, and no field is read for it. A
  ray that neared no mesh, or one of a pane past `meshFieldTraceEndDistance`, is the field's from
  where the screen left it.
  Without it a transparent surface reflects, along mirror direction, view probes' probe cache
  where it covers its point (`reflectionTranslucencyProbeCache`, true), else environment, and,
  asked, last lit image via 12-step depth-pyramid march (`reflectionTranslucencyScreenQuality`, 0) on a
  device granting 23 sampled textures per stage (`grantsTranslucentReflection`), environment alone
  otherwise. Its front pass writes covering depth alone.
- Front pass draws only where a feature reads what it writes: `reflectionFrontLayer`, depth
  pyramid's transparents fold (`hizFoldTransparents`) or the suns' shadow projected on the
  layer (`shadowTranslucentQuality` 1, `projectsFrontSuns`).
- Front layer lit by the sampled lighting (`sampledLightsFrontLayer`) writes five targets, 40 colour
  bytes a sample. A device holding fewer (WebGPU's default 32) draws it in two passes over the same
  runs: covering depth, flags, normal and lobes first, depth written; then base colour alone, depth
  tested equal, one module, clip position `@invariant`. Same image, one more pass over the
  transparents; said once a session on the diagnostic channel (`front-layer-split`, a warning with
  `bytes` and `limit`). Chosen once when the device's programs are made; a device holding 40 keeps
  one pass.
