# Global distance field settings

`world.globalDistanceField`: global distance field settings, also a `createWorld` option: clipmaps
composited from meshes' distance fields around the camera (a mesh has one where its build sets
`distanceField`, [COMPILER.md](../../compiler/distance-fields.md#distance-fields)) and the brick
atlas they stream into ([ENGINE.md](../../engine/distance-fields.md#distance-fields)). Lengths in
centimetres. Each setting is the reference console variable of that name, with its default.

## Clipmaps and updates

- `globalDistanceField` (`true`), `globalDistanceFieldUpdate` (`true`).
- `globalDistanceFieldClipmaps` (`4`, at most 6), `globalDistanceFieldViewDistance` (`20000`),
  `globalDistanceFieldClipmapExponent` (`2`), `globalDistanceFieldResolution` (`128`),
  `globalDistanceFieldMipFactor` (`4`), `globalDistanceFieldOccupancyRatio` (`0.3`).
- `globalDistanceFieldCacheMostlyStaticSeparately` (`true`), `globalDistanceFieldPartialUpdates`
  (`true`), `globalDistanceFieldStaggeredUpdates` (`true`), `globalDistanceFieldUpdatesPerFrame`
  (`2`), `globalDistanceFieldForceFullUpdate` (`false`), `globalDistanceFieldForceUpdateOnce`
  (`false`). The stagger paces the clipmaps following the camera; what objects change (a car
  moving, an object shown or hidden) is composited at once in every clipmap, whatever its turn,
  unless the clipmap waits for its turn to be composited whole (partial updates off, 1024 regions).
- `globalDistanceFieldFastCameraMode` (`false`), `globalDistanceFieldCameraVelocityDecay` (`0.7`),
  `globalDistanceFieldAverageCulledObjectsPerCell` (`512`).
- `globalDistanceFieldRecacheOnStreaming` (`true`), `globalDistanceFieldForceRecacheOnStreaming`
  (`false`).
- `globalDistanceFieldDebugShowStats` (`false`): writes page stats over the image's upper right:
  atlas maximum, allocated, free; clipmap pages in use, those without surface, pages composited
  this image (`world.globalDistanceField = { globalDistanceFieldDebugShowStats: true }`, `null` back
  to off).
- `globalDistanceFieldStartDistance` (`100`), `globalDistanceFieldMinMeshRadius` (`20`),
  `globalDistanceFieldMinMeshRadiusInVoxels` (`0.5`).

## Rays the reflections march through the field

- `globalDistanceFieldTraceResolution` (`252`), `globalDistanceFieldTraceClipmapExtent` (`2500`):
  voxels along a clipmap and first clipmap's half-extent while rays are marched; each next clipmap
  twice the previous.
- `globalDistanceFieldTraceViewDistance` (`80000`): scene distance then. The field makes one clipmap
  beyond `globalDistanceFieldClipmaps` where the next's extent reaches it, two where the one after
  does (four clipmaps of 2500 become five at `40000`, six at `80000`, the default).
- While rays are marched (reflection default), `globalDistanceFieldViewDistance`,
  `globalDistanceFieldClipmapExponent` and `globalDistanceFieldResolution` do nothing.
- `globalDistanceFieldCoveredExpandSurfaceScale` (`1`),
  `globalDistanceFieldNotCoveredExpandSurfaceScale` (`0.6`): scale of the half voxel a ray expands
  the met surface by, in pages meshes cover and in those only two-sided meshes (foliage) reach.
- `globalDistanceFieldSimpleCoverageBasedExpand` (`false`): `true` counts the whole page not
  covered, coverage atlas unread.
- `globalDistanceFieldNotCoveredMinStepScale` (`4`): scale of its least step there.
- `globalDistanceFieldDitheredTransparencyStepThreshold` (`0.5`),
  `globalDistanceFieldDitheredTransparencyTraceThreshold` (`0.9`): noise under which a dithered ray
  stops there.

## The atlas and run-time fields

- `meshDistanceFieldMaxObjectRadius` (`100000`), `meshDistanceFieldSurfaceBiasExpand` (`0.25`),
  `meshDistanceFieldBrickAtlasSize` (`128`, power of two, read at atlas creation),
  `meshDistanceFieldBrickAtlasDepth` (`32`), `meshDistanceFieldUploadKiB` (`8192`),
  `meshDistanceFieldBlockBricks` (`16`, read at atlas creation), `meshDistanceFieldForceMips` (`0`:
  follow the view; 1 to 3 loads that many mips of every mesh), `meshDistanceFieldReverseAllocation`
  (`false`).
- `runtimeMeshDistanceFields` (`true`): a run-time mesh without compiler field gets one built on
  appearing, on the GPU, by the compiler's program (nearest triangle within the band, 98 rays for
  sign; doubtful voxels remeasured on the CPU), wherever a pass traces the scene
  (`screenProbeSceneTraces` on: the reflections' scene stage, the screen probes' scene traces). A
  world made by code is then reflected and lit by those traces as a compiled one is; `false` opts
  out.
  - Read when the scene's page records are made and each image after; set with the other options
    before the scene opens.
  - The meshes a world opens on have their fields asked as the engine's preparation starts, built
    beside it, and the first image waits for the fields its view's traces reach: those of the
    meshes, shown, within the outermost clipmap's box about the camera (with half a page for its
    snap and its influence range), the only fields that image's traces read. Before the first
    image no image is watched: the builds go as fast as the GPU lands their chunks, four in flight,
    each within a 60 Hz frame, the refresh measured or not, the meshes the first image waits for
    first and their plans side by side in the workers. A field past that reach, or of a hidden
    mesh, never holds the first image, which waits only for the work of the fields it shows; it
    builds on after it, at the images' pace.
  - Once the first image is shown, one build per distinct mesh, one chunk an image, each within the
    share of the frame the render scale leaves free (`dynamicResolutionHeadroomPercent` of the
    refresh, 1.7 ms at 60 Hz) of the GPU and of the page's thread, a chunk at most twice the last;
    none before the refresh is measured: a mesh added to a running world costs no frame a hitch.
    The GPU's part is what a chunk's voxels cost it past the part every chunk pays
    whatever its size (1.5 ms on a laptop GPU), read on its passes' own times (GPU timestamps):
    the slope from the smallest chunk up to each size read bounds the chunks up to it, and past
    the largest a voxel costs at most the least any chunk took, so a time rising faster past a
    knee never lets a chunk past its share. Without timestamps the GPU's part is not read and the
    thread's sizes the chunk alone, the time to the results holding the read-back's latency.
  - The GPU sends one mesh at a time, in the order the meshes appeared (before the first image,
    those it waits for first): the next mesh's first chunk goes the frame after the last one's
    last chunk was sent, while the last one's results come back, through the same GPU buffers
    where they are large enough (made larger only once no chunk is in flight, and freed once no
    mesh waits). The next mesh's plan (before the first image, as many as the workers have room
    for) and the last one's assembly run in the page's workers meanwhile, the plan making the
    voxels' points and the assembly reading the GPU's results, so the page's thread only copies
    them. Marched rays meet the mesh once its build ends, the screen answering for it until then.
  - The page's workers keep short tasks from waiting behind long ones. A mesh cut and a world's
    assembly are long work and hold at most as many workers as the pool has; a field's plan or
    assembly, a texture's blocks or a partition's cells are short and are taken first. A short
    task that finds every worker busy, one of them with long work, starts one worker more than the
    pool's size, so a field's plan never waits for the cuts a cold cut store makes again. A task
    can be withdrawn while it waits or runs; a withdrawn running task stops its worker, the pool
    living on.
  - While the GPU program that measures the voxels is still compiling (beside the preparation's
    own where the world opens on such meshes, else after the frame's programs), the GPU waits for
    nothing: the workers measure meshes whole on the CPU meanwhile, as long work, as many at once
    as they have workers to spare (all but one, one at least; none where no worker runs — never on
    the page's thread). Once the program is ready, the GPU also measures a mesh the workers are
    measuring: the first field to land is kept, and the workers' measure is withdrawn when the
    GPU's lands first. Both give the same field to the byte: the GPU keeps a voxel
    only where its single-precision steps are certain to give the CPU's byte, and the CPU measures
    every other voxel again in double precision. A session on the world's clock always measures on
    the GPU, so its fields land in the same frames run after run.
  - Each build tells where its time went, once it ends, as the engine diagnostic
    `runtime-distance-field-build`: when it was asked (page time), its triangles and voxels, the
    workers' queued tasks when its plan was asked, its plan's time and the worker's own share of
    it, the wait for the meshes ahead of it, the wait for the GPU program, the time to its first
    chunk and to its last (the chunk count, the smallest and largest chunk, and `loadChunks`, those
    landed before the first image, at the load's pace), its assembly's time and the worker's own
    share, whether the workers measured it whole, and its whole time. A mesh the world opens on is
    asked as the preparation starts; one that comes after, once the scene of fields first reads
    it.
  - Deforming meshes, meshes without ray-tracing tree, and meshes too deep for the program get none.
  - Reference builds fields at import only.

A write names changed settings, `null` restores a default; a value of another kind is refused by
name.

```js
const world = createWorld('viewer', { globalDistanceFieldClipmaps: 5 }) // one more clipmap
world.globalDistanceField = {
  globalDistanceFieldViewDistance: 40000,
  meshDistanceFieldUploadKiB: 16384,
}
world.globalDistanceField = { globalDistanceFieldFastCameraMode: true } // follow a fast camera, lower quality
world.globalDistanceField = { globalDistanceFieldFastCameraMode: null } // back to the default, off
// A cheaper march for the reflections: coarser clipmaps while rays are marched
world.globalDistanceField = { globalDistanceFieldTraceResolution: 140 }
// A small scene kept to 200 m while rays are marched: four clipmaps in place of six, and the translucency volume's end distance scales with it
world.globalDistanceField = { globalDistanceFieldTraceViewDistance: 20000 }
// Meshes made at run time (a generated terrain, a procedural prop) take part in the marched rays by
// default; a world that wants no build on the page's GPU turns it off
world.globalDistanceField = { runtimeMeshDistanceFields: false }
// Cheaper still, a page foliage reaches counted as not covered whole, the coverage atlas unread
world.globalDistanceField = { globalDistanceFieldSimpleCoverageBasedExpand: true }
```
