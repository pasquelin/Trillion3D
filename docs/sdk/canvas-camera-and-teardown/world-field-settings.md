# World field settings

`world.worldField`: world field settings, also a `createWorld` option: clipmaps
composited from meshes' distance fields around the camera (a mesh has one where its build sets
`distanceField`, [COMPILER.md](../../compiler/distance-fields.md#distance-fields)) and the brick
atlas they stream into ([ENGINE.md](../../engine/distance-fields.md#distance-fields)). Lengths in
centimetres.

## Clipmaps and updates

- `worldField` (`true`), `worldFieldUpdate` (`true`).
- `worldFieldClipmaps` (`4`, at most 6), `worldFieldViewDistance` (`20000`),
  `worldFieldClipmapExponent` (`2`), `worldFieldResolution` (`128`),
  `worldFieldMipFactor` (`4`), `worldFieldOccupancyRatio` (`0.3`).
- `worldFieldCacheMostlyStaticSeparately` (`true`), `worldFieldPartialUpdates`
  (`true`), `worldFieldStaggeredUpdates` (`true`), `worldFieldUpdatesPerFrame`
  (`2`), `worldFieldForceFullUpdate` (`false`), `worldFieldForceUpdateOnce`
  (`false`). The stagger paces the clipmaps following the camera; what objects change (a car
  moving, an object shown or hidden) is composited at once in every clipmap, whatever its turn,
  unless the clipmap waits for its turn to be composited whole (partial updates off, 1024 regions).
- `worldFieldFastCameraMode` (`false`), `worldFieldCameraVelocityDecay` (`0.7`),
  `worldFieldAverageCulledObjectsPerCell` (`512`).
- `worldFieldRecacheOnStreaming` (`true`), `worldFieldForceRecacheOnStreaming`
  (`false`).
- `worldFieldDebugShowStats` (`false`): writes page stats over the image's upper right:
  atlas maximum, allocated, free; clipmap pages in use, those without surface, pages composited
  this image (`world.worldField = { worldFieldDebugShowStats: true }`, `null` back
  to off).
- `worldFieldStartDistance` (`100`), `worldFieldMinMeshRadius` (`20`),
  `worldFieldMinMeshRadiusInVoxels` (`0.5`).

## Rays the reflections march through the field

- `worldFieldTraceResolution` (`252`), `worldFieldTraceClipmapExtent` (`2500`):
  voxels along a clipmap and first clipmap's half-extent while rays are marched; each next clipmap
  twice the previous.
- `worldFieldTraceViewDistance` (`80000`): scene distance then. The field makes one clipmap
  beyond `worldFieldClipmaps` where the next's extent reaches it, two where the one after
  does (four clipmaps of 2500 become five at `40000`, six at `80000`, the default).
- While rays are marched (reflection default), `worldFieldViewDistance`,
  `worldFieldClipmapExponent` and `worldFieldResolution` do nothing.
- `worldFieldCoveredExpandSurfaceScale` (`1`),
  `worldFieldNotCoveredExpandSurfaceScale` (`0.6`): scale of the half voxel a ray expands
  the met surface by, in pages meshes cover and in those only two-sided meshes (foliage) reach.
- `worldFieldSimpleCoverageBasedExpand` (`false`): `true` counts the whole page not
  covered, coverage atlas unread.
- `worldFieldNotCoveredMinStepScale` (`4`): scale of its least step there.
- `worldFieldDitheredTransparencyStepThreshold` (`0.5`),
  `worldFieldDitheredTransparencyTraceThreshold` (`0.9`): noise under which a dithered ray
  stops there.

## The atlas and run-time fields

- `meshFieldMaxObjectRadius` (`100000`), `meshFieldSurfaceBiasExpand` (`0.25`),
  `meshFieldBrickAtlasSize` (`128`, power of two, read at atlas creation),
  `meshFieldBrickAtlasDepth` (`32`), `meshFieldUploadKiB` (`8192`),
  `meshFieldBlockBricks` (`16`, read at atlas creation), `meshFieldForceMips` (`0`:
  follow the view; 1 to 3 loads that many mips of every mesh), `meshFieldReverseAllocation`
  (`false`).
- `runtimeMeshFields` (`true`): a run-time mesh without compiler field gets one built on
  appearing, on the GPU, by the compiler's program (nearest triangle within the band, 98 rays for
  sign; doubtful voxels remeasured on the CPU), wherever a pass traces the scene
  (`viewProbeSceneTraces` on: the reflections' scene stage, the view probes' scene traces). A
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
    the GPU and takes no field the page kept or another world is building, so its fields land in the
    same frames run after run.
  - A field built stays the page's, kept by its mesh's triangles and its material's two-sidedness,
    up to 64 MiB ([memory budgets](../memory-budgets.md)), the least recently used leaving first: a
    world opened after it on the same page — a game started from its editor, a scene opened again, a
    session made again after its device was lost — gets the field of the same triangles a moment
    after it asks, with no build, and its first image waits for none of them. Meshes of one world
    made of the same triangles are built once, the others waiting for that build. A mesh asked while
    another world builds the same triangles builds on in its own world, after its other meshes, and
    whichever ends first gives the field to both — the other's GPU measure stopped —, so neither
    waits for a world that is no longer drawn. The fields kept are CPU data: no device holds them.
  - Each build tells where its time went, once it ends, as the engine diagnostic
    `runtime-distance-field-build`: when it was asked (page time), its triangles and voxels, the
    workers' queued tasks when its plan was asked, its plan's time and the worker's own share of
    it, the wait for the meshes ahead of it, the wait for the GPU program, the time to its first
    chunk and to its last (the chunk count, the smallest and largest chunk, and `loadChunks`, those
    landed before the first image, at the load's pace), its assembly's time and the worker's own
    share, whether the workers measured it whole, whether its field was one the page kept
    (`cached`: none of it ran), and its whole time. A mesh the world opens on is
    asked as the preparation starts; one that comes after, once the scene of fields first reads
    it.
  - Deforming meshes, meshes without ray-tracing tree, and meshes too deep for the program get none.
  - Reference builds fields at import only.

A write names changed settings, `null` restores a default; a value of another kind is refused by
name.

```js
const world = createWorld('viewer', { worldFieldClipmaps: 5 }) // one more clipmap
world.worldField = {
  worldFieldViewDistance: 40000,
  meshFieldUploadKiB: 16384,
}
world.worldField = { worldFieldFastCameraMode: true } // follow a fast camera, lower quality
world.worldField = { worldFieldFastCameraMode: null } // back to the default, off
// A cheaper march for the reflections: coarser clipmaps while rays are marched
world.worldField = { worldFieldTraceResolution: 140 }
// A small scene kept to 200 m while rays are marched: four clipmaps in place of six, and the translucent light volume's end distance scales with it
world.worldField = { worldFieldTraceViewDistance: 20000 }
// Meshes made at run time (a generated terrain, a procedural prop) take part in the marched rays by
// default; a world that wants no build on the page's GPU turns it off
world.worldField = { runtimeMeshFields: false }
// Cheaper still, a page foliage reaches counted as not covered whole, the coverage atlas unread
world.worldField = { worldFieldSimpleCoverageBasedExpand: true }
```
