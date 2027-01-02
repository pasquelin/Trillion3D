# Rasterizers and voxels

Two rasterizers write the visibility buffer, chosen per cluster (`visibility/raster/`) by the cluster
cull (`rasteredInHardware`, `geometry/dag/shader/visibleWgsl.ts`): a cluster whose box crosses the near
or far plane or reaches behind the view's clip plane, or whose longest edge projects at
`hardwareRasterEdgePixels` (32 default; above 64 it reads as 64, the box the software triangle setup
keeps, `softwareEdgePixels` in `visibility/raster/contract.ts`) or more at the nearest point of its LOD
sphere, goes to hardware; every other to the software raster. A cluster with moving vertices (dynamic geometry,
deformation, offset) is judged at the sphere around its box grown by its reach, with its rest edge. The
edge is measured once on the GPU (`geometry/dag/info/measure.ts`), one f32 a record, zero until then:
unmeasured edge or no box goes to hardware. Lines, sprites and voxels always go to hardware;
`softwareRaster: false` hands it every cluster. A displaced cluster where the frame tessellates goes
to neither: it is listed for the tessellation (`VIS_TAG_TESSELLATED`). The cull appends software
clusters from the bottom of the visible-cluster list, hardware ones from the top.

Between cull and rasters the visibility passes decode, order and list the clusters
(`visibility/passes/binning.ts`, one compute pass a cut pass, `RASTER_BINNING_PASS`):

- **Decode** (`visibility/decode/decodeWgsl.ts`) writes, per listed cluster, its record (`PageInfo`,
  160 bytes, `visibility/pageInfo.ts`) at its visible-cluster index, from the cluster's record, its
  placement's world (doubles on the GPU, taken in single precision) and its placement's record
  (`geometry/dag/info/placementInfoLayout.ts`: deformation, offset switches, coplanar layer, HLOD level
  drawn, deformed pages' results; host-written, `geometry/cluster/placementInfo.ts`). A blended cluster has no record.
  A plan kernel writes the pass's ranges and the decode's dispatch; clusters a deformation moves are
  listed for it, between decode and bins (`deformation/computeWgsl.ts`, `deformListed`), as the
  shadow casters' decode lists its own ([GPU deformation](../gpu-deformation.md#gpu-deformation)).
  A transparent cluster takes no row of the visible list: its results are deformed from rows of
  their own as its instances are made (`deformation/blendedRows.ts`).
- **Bins** (`visibility/bins/binsWgsl.ts`) place each cluster in a group (hardware slot, software
  opaque or cutout, or tessellation) in four kernels: count, reservation, scatter, lists' headers. A
  hardware slot is a kind (opaque, cutout, voxel, or the software clusters the x-ray view walks in
  hardware), a face mode (swapped by a mirrored world), a coplanar layer and a half (main, post); one
  indirect command whose instances are the clusters, each a batch of at most 96 corners. The software
  and tessellation lists are the raster's (`visibility/raster/contract.ts`), post pass's after main's;
  a cutout or voxel group is ordered by depth bucket.

The software raster (`visibility/raster/clusterWgsl.ts`): one group of 64 threads rasters one listed
cluster. The group transforms the vertices (at most 256) onto an 8-bit sub-pixel grid; each thread
takes a triangle at a time (128 at most), sets it up (`visibility/raster/triWgsl.ts`: top-left fill
rule, depth plane, box of at most 64 pixels a side) and rasters it by its box row by row or, when a
triangle of the lanes running together spans more than 4 pixels (subgroup vote, or each lane's own
triangle without subgroups) or the cluster is masked, by the span each row's edges cover. A cluster
that cannot be held there (an older cache's) transforms each triangle's corners as it sets it up. The
list holds each cluster once; the dispatch is read from its header.

Five raster settings are run-time ones (`packages/sdk-core/src/contracts/rasterOptions.ts`):
`softwareRaster`, `hardwareRasterEdgePixels`, `depthBinning`, `depthBinsMinZ`,
`depthBinsMaxZ`; world options and render settings (`session/world/settings.ts`; no preset level
writes them), session options. Depth bucketing (on by default): software cutout clusters are rastered
nearest first, each under the bucket of its box's view depth, 256 buckets spread by log depth between
`depthBinsMinZ` (10 m) and `depthBinsMaxZ` (1000 m), after the
clusters that read no texture, by a counting sort in the bins' reservation (`visPasses`, before
`maskKeep`). The cull writes the bucket into the record's tag, on every scene: the engine's tag always holds it. Hardware cutout and voxel
groups use the same buckets. The order changes no software pixel (both maxima are order-free); two
hardware fragments at exactly one depth in one slot go to the later draw, an order the bins' atomic
scatter already left unspecified within a bucket.

The visibility buffer's clear is
one native `clearBuffer`; lists are sized by the visible-cluster list (`cutMaxVisibleClusters` its
cap); hardware slots are walked opaque, cutout, voxel; node and cluster culling run one level per
indirect dispatch.

Both rasterizers write a pixel by one rule, `visWriteWgsl` (`visibility/raster/pixelWgsl.ts`): the
64-bit maximum of `(depth, identifier)` (depth key = reversed depth's bits raised by the cluster's
coplanar layer units plus its placement's, added at decode and capped at the deepest layer, each
layer also adding 1/128 of the plane's depth step over one pixel (`visLayerKey`, a depth bias's
slope term: two triangulations of one tilted plane part by up to a few 256ths of that step) — the
layer two placed objects in one plane are given, [surfaces in one plane](../../sdk/surfaces-in-one-plane.md); identifier `(index + 1) << 8 | triangle`, `index` the cluster's place in the
visible-cluster list): the nearest wins, a tie goes to the greater identifier.

- With the optional feature `atomic-vec2u-min-max` (`gpu/core/wideAtomics.ts`, requested at device
  creation; WGSL `atomic<vec2<u32>>` and `atomicStoreMax`) a pixel is one 64-bit word, identifier low,
  depth high, written once per fragment by that maximum (software threads, tessellation
  micro-triangles, hardware slot fragments). No fragment leaves early.
- Without it: hardware draws with the depth test into the scene's depth attachment (fragment depth is
  the key) and its own identifiers target. On coplanar layer 0, in a module where no surface wires a
  `pixelDepthOffset`, the slots draw with a stage that writes no depth (`VIS_OWN_DEPTH_FRAGMENT`,
  `visibility/passes/pipelines.ts`), the rasterizer's own depth standing for the key, and the GPU
  rejects a hidden fragment before it runs: the identifiers are the same, the depth within one unit
  in the last place (on Apple's GPU the rasterizer's depth and the fragment's `position.z` differ by
  that unit on about 2 % of the pixels). Two different surfaces laid exactly in one plane with no
  layer between them fight, as they did before the stage, their winner per pixel unspecified; a
  coplanar layer or a line's layer keeps the winner. Software writes two 32-bit planes, a depth key by `atomicMax`
  (an opaque row's without reading the pixel first; a cutout row's
  after a read that lets a hidden fragment leave before its mask),
  then, once both passes' depths are down, the identifier of each fragment whose key is the pixel's, by
  `atomicMax`; the export merges the rasters, nearer winning, a tie to the greater identifier. The
  identifier phase tests a key against the image's final depth, the pyramid's level 0 the last build
  wrote (`rasterPasses`): the nearer of both rasters' depths, read through the cache where the plane
  of keys, bound writable beside the identifiers, would take an atomic load; a fragment behind a
  hardware surface leaves there before its mask, its identifier one the export would drop. Where a
  resident class may cut (a cutout's or a graph's: `cutoutsPresent`, `visibility/passes/slotWalk.ts`),
  before the main pass's software depth, one dispatch stores the main hardware half's depth into the cleared
  plane of keys (`visibility/raster/depthSeed.ts`, the bits of the depth, a negative zero the far
  plane's), so a cutout fragment behind a hardware surface also leaves at the depth phase's read; the
  seed never exceeds the final hardware depth and the export compares a software key with that same
  stored depth, so no winner moves, the layer-0 unit included. The post pass's half is not seeded. Its
  pipeline compiles off the frame; until it lands the plane is not seeded.

Difference: fragments of different identifiers at the same depth from the hardware raster alone go to
the later draw (depth test greater or equal). The host switch
`trillion3dGpuFeaturesOff=atomic-vec2u-min-max` turns the feature off.

The cut draws in two passes (`visibility/passes/passes.ts`, `frame/render/encodeVisSetup.ts`): each
has its own decode, bins, cluster list in the lists buffer, half of the hardware slots and uniform
entry; main takes the clusters the cut listed before its post pass opened, post those after. One
compute pass exports the buffer (`visibility/raster/export.ts`) into the depth level the Hi-Z is built
from after each pass; the last, once both depths are down, into the identifiers the material passes
read; a full-screen draw writes the scene's depth attachment from that level (a compute pass cannot).

A still view that a measurement forces to draw again cuts once, in one pass, then encodes no cut
(`frame/render/cutRest.ts`, `geometry/dag/cutStands.ts`), where its last cut tested the
occlusion and it hid nothing, or where the host asks for no occlusion. That cut widens its planes past the jitter
and keeps every box in the frustum, so its list serves every image of the view. The next images
draw the list it left. The cut runs again when the view, a pose, a page, a table, a cluster's
measured edge or the raster's choices change, or when the image that carried it is dropped.

A voxel page ([FORMAT.md](../../format/pages.md#voxels)) (a voxelized mesh's far levels, a `voxel` HLOD
cell) is catalogued, streamed and chosen by the cut at its voxels' error like any page. Each brick draws
its box (the cells its mask holds) by back faces alone; each box pixel casts the eye's ray through the
brick's cells (`visibility/shader/voxelWgsl.ts`, `voxelCellTrace`): enters at the box (or the eye
inside it), steps by a 3D DDA, reads each cell's bit of the brick's 64-bit mask, stops at the first
solid cell, at most 10 steps (4³ brick). Ray and clip depth are interpolated from the box corners
(`visibility/shader/voxelHitWgsl.ts`). Voxel rows have own slots and shader module
(`visibility/shader/visVoxelWgsl.ts`), drawn after the opaque and cutout ones, on layer 0, only on a
frame whose table holds a voxel row. Shadow pages draw voxel rows in their own tiers, module
`render/renderVoxelWgsl.ts`; the resolve of a voxel class (own module) traces the pixel again to read
colour, roughness, occlusion and normal (rank one read of its brick and a popcount), the normal carried
by the brick's joint. A skinned mesh's bricks follow their joint rigidly and are traced at rest. Ray
queries take the finer clusters a voxel page stands for. The `voxels` view paints each voxel in its
level's colour; the metrics `voxelStepsMean` and `voxelStepsMax` sample the DDA steps a pixel took.
