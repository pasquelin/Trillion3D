# Surface atlas

The compiler gives each mesh a few **imprints** (`meshImprints.bin`, [FORMAT.md](../FORMAT.md)): flat boxes
along its faces, each looking at the mesh along one of the six axis directions. The cache keeps what
each imprint sees (albedo, normal, emission, depth) in one **atlas** of 4096 × 4096 texels
(`surfaceAtlasSize`), in pages of 128 × 128; a ray hitting a mesh reads the surface colour there.
An imprint's resolution follows its screen size (power of two, 8 to 512 texels on its longer side). A
wanted imprint's coarsest level is locked in the atlas; a finer page is captured when rays ask for it and
leaves when none read it for 256 images. Code: `packages/sdk-core/src/lighting/surfaceAtlas/`
(CPU), `packages/sdk-browser/src/lighting/surfaceAtlas/` (GPU).

The GPU side exists only while a diagnostic view or reading pass asks (`demandSurfaceAtlas`). Memory:

- 454 MiB at the default 4096 (seven 32-bit layers), 117 MiB at 2048, 33 MiB at 1024; each plus the
  capture atlas (5 MiB) and 9 MiB for the capture's surfaces.
- `surfaceAtlasCompress` 1 (default; compresses nothing on WebGPU) or 2 with `texture-compression-bc`
  keeps albedo, normal, emission in blocks (BC7, BC5, BC6H): 311 MiB at 4096, 82 at 2048, 25 at 1024.

Memory is one request to the device's budget (`ledgerAdmitted`); with no room the cache is off and
`metrics.surfaceAtlas.why` says so.

Each image of the main view, after the distance fields (`encodeSurfaceAtlas`):

1. placements follow the cut's roots (`placements.ts`: a root whose mesh keeps imprints, an HLOD cell's
   actors by their field's stand-ins), walked only when a root, a surface they wear, an object's
   light groups or how the rays are traced changed since the last walk (`rootsRevision`,
   `surfaceJournals`, `rootOffsets.channelsRevision`, `hardwareRayTracing`); where only roots were
   written, the placements of the ranks they name alone (`writtenRank`,
   `geometry/selection/writtenItems.ts`), up to half of them, in the order a walk of them all takes;
2. the atlases are made at the settings' size;
3. the cache updates for the camera (`updateSurfaceAtlas`: pages captured nearest first, at most
   `surfaceAtlasImprintCapturesPerFrame`); changes go to the **tables** (`tables.ts`), one storage buffer:
   header, mesh imprints, imprints, page table, page records, placement-to-mesh-imprints table;
4. captured pages are drawn, shaded, resolved, copied in one compute pass (`SURFACE_ATLAS_PASS`,
   `surfaceAtlas` stage of the profile).

- **What a frame walks** (`eyeTravel.ts`, `placementCull.ts`, `requests.ts`, `planMemo.ts`; the cull's memory is made by `createCulling` in `placementTable.ts`, the law's by `createLaw` in `planMemo.ts`). A distance to a box that holds still moves
  no more than the eyes, so an odometer adds, each image, how far the eye that moved most went. Two answers keep, by
  index, the reading they hold until, in the engine's monotone expiry queue (`math/src/sequence/expiryQueue.ts`), so
  that an image reads the answers it passes, not all it holds: a placement's verdict (mesh imprints or none,
  `cullPlacements`) and the law's answers about a mesh imprints (each imprint's level, and the request and distance bin of
  each imprint waiting for atlas room, `planRequests`); a placement whose axes stand a hair off a right angle holds them
  for the longest step its turn may make of the eyes' in the world. An image judges again only the placements whose verdict the eyes may have passed,
  those made, moved, given or robbed of mesh imprints, and those still waiting to be given or to lose them (their exact
  distance decides their turn); it asks the law only about the mesh imprints whose answers the eyes may have passed
  (first measured again in their own space), and those made, moved or one of whose imprints got its coarsest mip. The
  waiting requests are served again as they were, in the order of the mesh imprints. Other eyes (one more, one less, or
  one that is not a point), other limits of the law, translucent placements wanted, or a jump that passes most answers
  at once ask everything again, in one walk (`cacheWalkCost.test.ts` counts it: every placement judged and every imprint
  asked once, no answer read one by one; a walk a share of them, a still image nothing, and no list made, the
  feedback's finer pages included). Decisions, requests and their order are those of a walk of everything at every
  image (`cacheWalk.test.ts`, the proof of their order and identity); on the engine, every image decides as the full
  walk, the atlas is its to the pixel, and the image lies within the house's bounds where the eye stands still
  (`tests/gpu/lighting/cache-walk.gpu.ts`). A still view over a still world judges and asks nothing. `metrics.surfaceAtlas` counts what an image walked: `placementsPolled`,
  `placementsCulled`, `imprintsAsked`, and the `answersRead` to find them. The cull reads flat tables, not the placements'
  records (`placementTable.ts`): by id, each placement's box, greater half side, order, flags and last distance, typed
  arrays written when it is made, moved, given or robbed of mesh imprints, or removed; one that wants imprints at no
  distance is not measured. Its adds and removes, the law's hidden imprints and the feedback's finer pages and their
  requests are kept across images under a count; the one object the cull makes is the placements' iterator, at a walk
  of them all (`flatCull.test.ts`: the full walk's decisions, a verdict an ulp either side of its turn, refused imprints,
  no list nor request made).
- **What holds still costs nothing.** A page is captured again only when what the imprints draw changed: a material
  (`recapture`), or what landed, a tile or a page of geometry, once the stream of them stops and the view holds still (`landingFollow.ts`), when every page
  is drawn again within `surfaceAtlasImprintCaptureRefreshFraction` of the budget. A still view is not held before they are (`imprintsOwed`).
  A graph that runs on the time refreshes every page for as long as it is worn.
- **Raster seam** (`capture/raster.ts`, `setImprintRaster`). A page is an orthographic view along the
  imprint's depth axis (`imprintPageView`, `atlasViewProjection`); the raster draws into the capture atlas,
  returning the images drawn. With none plugged in no page is made.
- **Shading** (`capture/shade.ts`): only the raster's first image is shaded; the others' pages are
  asked again.
- **Resolve** encodes albedo as the square root of the diffuse colour (base colour less its metal,
  plus the rough GGX lobe's directional albedo, plus a thin double-sided sheet's transmitted colour);
  the normal's first two components in the imprint's frame; emission times the cached lighting
  pre-exposure. Before the tables go up (`tables.ts`), two kernels run:
  - **resample** fills a page from another imprint's texels (same mesh, materials, facing) or its own
    finer level;
  - **resample lighting** (`surfaceAtlasResampleLighting`) carries the imprint's light (direct, and with
    the radiosity indirect and accumulation) into the capture atlas.

  **Copy** writes the pages into the atlas (depth as `1 - z` in sixteen bits, 65535 for no surface);
  with `surfaceAtlasDilationMode` 2 a texel with no surface gets the mean of its neighbours.
  **Lights** writes the starting light: the carried light, and as final light the combine's law
  (`imprintLight`) over it, the captured albedo and emission and the environment's irradiance at the
  captured normal; none without `surfaceAtlasResampleLighting`.

- **Compressed atlas** (`compress.ts`, `compressWgsl.ts`; `surfaceAtlasCompress` 1 and 2). After the
  copy, a kernel per layer (BC7 albedo, BC5 normal, BC6H emission) encodes the pages' 4 × 4 blocks into
  a staging buffer; `copyBufferToTexture` per page rectangle and layer fills the atlas
  ([texel copies](https://www.w3.org/TR/webgpu/#texel-copies): whole blocks, rows of 256 bytes).
  `metrics.surfaceAtlas.compressed` says whether it is compressed, `compressionWhy` why not.
- **Read library** (`sampleWgsl.ts`, `surfaceAtlasSampleWgsl(group, first, { feedback, compressed })`;
  `compressed`: the atlases' flag): `scSampleMeshImprints` (a hit's position, normal and mesh imprints),
  `scEvaluate` (the light there), with `feedback` the finer page the cone would read; `scGlobalHit`
  is in `hitWgsl.ts`.
- **Feedback** (`feedbackBuffer.ts`, `feedbackWgsl.ts`; `surfaceAtlasFeedback`, `…FeedbackTileSize`
  16, `…FeedbackMinPageHits` 1, `…FeedbackUniqueElements` 1024, `…FeedbackHiResLevelBias` 1). An image's
  rays that read the finest pages (a reflected ray, `reflectionHiResSurface`) write, in one pixel per tile
  (moving each image, `feedbackTileJitter`), the imprint, the level the cone calls for (a level finer
  than its footprint, `…FeedbackHiResLevelBias`) and the page they would have read; a ray that reads the
  coarse pages writes only its page's last read. Distinct elements are listed
  with their counts (at most `…FeedbackUniqueElements`). The update takes the
  newest list (`UpdateView.feedback`): a page in the atlas that was read is kept; one hit more than
  `…MinPageHits` times and not in the atlas is requested, behind the coarse mips; a single report keeps a page in the atlas.
- **Lighting** (`lighting/surfaceAtlas/lighting/`; `lightSurfaceAtlas`, called from
  `encodeDirectLights`, before the bounce) updates the light of a share of the atlas's texels an
  image, in one compute pass (`SURFACE_ATLAS_LIGHTING_PASS`, in the `surfaceAtlas` stage), in order:
  - _Update context_ (`contextWgsl.ts`). Each page puts its 8 × 8 texel tiles in 16 priority buckets:
    15 less the log2 of four times the images since the page was lit times its speed, one over one plus
    its eye distance over the first clipmap's half side, doubled within
    `…MaxDistanceFromFrustumToPrioritize` (500 cm) of the frustum; never lit counts as 2048 images.
    Buckets fill the budget (`surfaceAtlasDirectLightingUpdateFactor` 32 and
    `…RadiosityUpdateFactor` 64: atlas texels over the factor, 530 000 texels of direct light an image
    at 4096). Page state is in the records (`pageRecords.ts`, words 16 to 19). A page whose imprint moved
    since its last update (the clock of the move in the imprint's record, word 28) is in a queue of its
    own, chosen first within half the budget, or what the still pages leave where that is more; the
    still pages take the rest, so a mover is relit the image it moves and still pages cycle at most
    twice as slowly however many move.
  - _Direct light_. Each tile keeps the `…MaxLightsPerTile` (8) lights of most luminance times what
    reaches its centre (`cullWgsl.ts`, `lightTilesWgsl.ts`; a sun and a light apart from the atlas by
    rank: `…DirectLightingBatchShadows` 2). Each texel adds its tile's lights' irradiance
    (`directWgsl.ts`; falloff, range, spot fade, rectangle form factor, cosine, light pattern,
    clouds' shade, air tint) and, for a shadow-casting light, one ray
    through the world field (`gdfTrace`) to the light, started `…GlobalSdfShadowRayBias` (1)
    voxels off the surface and three where it grazes the light, a lamp's ray ending a voxel short.
  - _Radiosity_. A probe every `…RadiosityProbeSpacing` (4) texels of an imprint, jittered, traces `…HemisphereProbeResolution`² (16) rays from `…DistanceFieldSurfaceBias` (10) cm through
    the global field. A hit gets the final light of the imprints there (`scGlobalHit`); a miss gets the
    sky light; no ray exceeds `…MaxRayIntensity` (40) times the exposure. Rays are averaged with their
    four neighbours' (off-plane probes left out) and projected on two spherical-harmonic bands; a texel
    integrates the four nearest probes against the cosine lobe, blended over the last four images.
  - _Final light_ (`imprintLight`, `combineWgsl.ts`): albedo (decoded, `surfaceAtlasDiffuseColorBoost`)
    over π times direct plus indirect light plus the environment's irradiance at the texel's normal
    (an ambient, a sky over a ground, a probe: `environmentIrradiance`, the deferred lighting's own
    law, `direct/environmentIrradianceWgsl.ts`), plus emission, times the cached lighting
    pre-exposure; written after the direct light and again after the radiosity. The environment's
    term is the diffuse light the deferred lighting gives the surface from it, under no occlusion as
    the imprints' other terms; it is not in the direct layer, so the direct-light view shows the lights
    alone. It adds zero where the world declares no environment. A ray that misses reads the sky light
    alone (`skyProbeRadiance`), never the environment, so the radiosity counts it once a bounce.

  Probe atlases: 64 + 24 MiB at 4096. Lighting settles in 256 images, again from an image whose
  pages were captured or copied, whose lights' transport moved, where a lamp whose function the
  cache evaluates apart from the atlas joins or leaves those it marks — its material ready at last,
  its graph's compiler arrived —, or where a slot of the light patterns' atlas it reads is drawn
  with new content (`lightPatternContent`; never a clock's nor a detail's redraw, so an animated
  function costs no update) (`lightPatternsUploaded`): a still view is drawn until it settled.

- **Who reads the cache.** The reflections' and view probes' scene stages, the probe cache's
  trace, the world probes' update and the radiosity read the final light at a global-field hit with
  `scGlobalHit` (`surfaceHitReads`; only the reflections ask for the finest page and feedback). The global illumination level (`viewProbes`) sets the defaults of atlas side, imprints' density and
  resolutions, lights a tile, update factors and radiosity probes (`SURFACE_ATLAS_LEVEL_ROWS`); a
  setting named over a row keeps its value:
  - `high`: 3584-texel atlas, imprints of at least 4 texels, 4 lights a tile, update factors 64 and 128,
    probes every 8 texels, 9 rays;
  - `balanced`: 2048-texel atlas, half the imprints' density, at most 256 texels, update factors 128 and
    128, 9 rays;
  - `ultra`, `cinematic`: the settings' defaults.
- Imprints' lights wear the light patterns of `lightPatternBounce`. Not supported: far field,
  heightfields, merged instance imprints, adaptive shadow tracing, probe occlusion, light groups.

Diagnostic modes `surface-atlas-albedo`, `-normal`, `-depth`, `-imprints`, `-fill` and `-age` draw the
atlas (`debug.ts`): a layer, or each tile's imprint, coarsest-level flag or capture age.
`metrics.surfaceAtlas`: fill, placements, imprints, pages, captured, copied, waiting, why off.

```ts
world.surfaceAtlas = { surfaceAtlasSize: 2048 } // a smaller atlas, in less memory
world.diagnostic.mode = 'surface-atlas-fill' // the atlas: coarsest levels in green, finer pages in blue
world.onFrame(({ metrics }) => {
  console.log(metrics.surfaceAtlas) // { pagesUsed, pagesTotal, captured, copied, waiting, why, ... }
})
// a raster of the imprints' views (capture/raster.ts), when one exists:
setImprintRaster(rt, {
  ready: (placement) => true,
  draw: (rt, encoder, targets, pages, views) => images,
})
```
