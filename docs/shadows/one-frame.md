# One frame

Encoded in the direct-lighting step, after the visibility and material passes and before the
lighting pass (`modules/shadows/pagedShadow/frame/enginePagedShadow.ts`, `pagedShadowEncode.ts`), in this order:

1. Invalidation: one stale over the previous frame's maps, dispatch sized on the GPU. A moved,
   added or removed instance stales the pages of its previous and new bounds. A diff over the
   placements (`shadows/casters/castDiffWgsl.ts`, `castDiff.ts`; run when the scene's revision moved
   or a placement's word was written, a thread a placement listed: the roots whose boxes the roots
   pass derived, the words the upload wrote, the arrivals — every placement once a list cannot say,
   `castDiffList.ts`) compares each placement's world box and mobility word
   (`placement/roots/rootBoxes.ts`) with the last seen and appends boxes to the changes' list
   (`shadows/casters/castChanges.ts`).
   - Leaves or arrives: names its box. Static, first move: box left in the static layer, box
     entered in the dynamic.
   - Moving: both ends in the dynamic layer; a map using the receiver cover leaves them out.
   - Settled (`shadowCacheFramesStaticThreshold` frames unchanged): box once, static. A still view
     is drawn till its movers settled (`casterSettling`), those that cast into the maps alone: one
     that casts no shadow, or pins its shadows, changes no page by settling and keeps no image drawn
     (`casters/mobility.ts`, `settling`).
   - Deforming: cached as dynamic. Arrives often moving (`mobility` `movable`, skin, morph, or an
     offset that invalidates its shadows): starts moving, first box in the dynamic layer alone.
   - Boxes carry offset facts: dynamic layer of maps allowing the offset, static layer of others.
   - Pins its shadows (`shadowCacheInvalidation` `static`): names nothing for a move.

   CPU boxes of what no placement says (a cell's objects and HLOD actor, a surface whose alpha
   changed, a deforming geometry) are same-format records in their own buffer
   (`invalidation/castBoxes.ts`, `invalidation/castInvalidation.ts`, `invalidation/castStale.ts`).

2. The plan: clipmaps, local lights, map ids, projection data (`modules/shadows/pagedShadow/frameSetup.ts`,
   `modules/shadows/pagedShadow/clipmap.ts`, `modules/shadows/pagedShadow/localLight.ts`, `modules/shadows/pagedShadow/cacheManager.ts`). A local light takes maps only
   if it passes the gates of [Local lights' shadow gates](local-lights-shadow-gates-and-distant-lights.md#local-lights-shadow-gates-and-distant-lights).
   Map ids: one-page maps (a distant light's) from id 0, range of 8192; full maps from id 8192,
   suns' clipmaps first; ids between hold no map (`modules/shadows/pagedShadow/mapIds.ts`).

   `shadowQuality` 0 stops at the plan: no map; the held set keeps with its cache dropped, or is
   freed with `shadowDynamicDeallocationMode` 1; change boxes dropped; every light gets "no
   shadow"; lit programs lose their shadow code.

3. Page address update, carrying last frame's pages to this frame's ids
   (`modules/shadows/pagedShadow/pageManagementPass.ts:encodePagedShadowPageCarry`).
4. Page marking (`modules/shadows/pagedShadow/markingPass.ts`, `pagedShadow/markingWgsl.ts`): the coarse
   pages, then those of the opaque pixels or froxels. Then one more pass draws the blended surfaces and
   the water, into no colour and no depth (`modules/shadows/pagedShadow/layerMarks/layerMarksPass.ts`),
   at either quality of `shadowTranslucentQuality`. Rules:
   - Every layer marks, not the nearest alone, at one pixel of each marking stride. The pass is drawn
     over one cell a stride, its centre on that pixel's: the other pixels run nothing. A fragment the
     opaque surfaces hide, one a cutout drops and one no light lights mark nothing.
   - Every sun's clipmap, and the local lights' maps for a surface that reads them
     (`translucentReadsOf`, the read's own rule).
   - At the point the read uses: a traced surface is pushed along its shading normal, after its normal
     map (`pagedShadowReceiverPoint`, the read's own); a sampled or thin surface is not pushed.
   - At the level the read starts at (`pagedShadowStartLevel`, the read's own), the depth of field's
     bias added for a traced read. So a read starts no coarser than the page marked at its pixel.
   - The pass's program is compiled before the blend programs it goes with are put in place
     (`layerMarksReady`): a layer on screen keeps its pages while they are built again, and no image waits.
   - The pass is drawn one image in `LAYER_MARKS_IMAGES`. In the others, one dispatch over the pool asks again the
     pages the layers asked (`layerMarks/heldPagesWgsl.ts`, the bit `PAGED_SHADOW_PAGE_LAYER`), so none is
     freed in between. It is drawn at once at the first image, once the camera has gone 0.25 m or turned 2 degrees from
     where it was drawn, for another lens, size or view or a cut, a layer more, less or moved, a light new, moved or back, another
     resolution bias, the depth of field's included, and always for throttled maps (`holdsLayerPages`).
   - A view something moved in goes on being drawn until the next image that draws the marks (`layerMarksOwed`): at rest it shows
     no late page.
   - Limit: under a camera that goes on moving below those bounds, of an opaque object that goes on moving off a layer, or of a layer its graph's offset moves, a page
     not asked yet is read coarser until the next image that draws the marks, seven images at most.
   - Limits: a page that only pixels between two strides see is not asked; a page the pool cannot hold
     is read coarser.
   - Asked in excess: pages of a fully clear texel, of a back face the blend then drops, of the water inside an exclusion
     volume, and of a layer the sampled lighting lights.
5. Page allocation (`modules/shadows/pagedShadow/pageManagementPass.ts:encodePagedShadowPageMapping`, `modules/shadows/pagedShadow/poolPagesWgsl.ts`).
6. The shadow raster: one cull over every caster and map view, each view selecting its own level
   of detail, then one raster (`render/renderPass.ts`).
   - Descent (`traversal/`, `geometry/dag/shader/descentShape.ts`, the camera's kernels): nodes
     carry their view (a map and a mip with a page to draw). Queue 0 holds every view's roots (or
     the placement tree's top nodes); each level tests children against the view: map frustum
     (node's oriented box; dynamic depth range in the dynamic layer; a local light's range on its
     sphere doubled; pages to draw under the cube about it, over a receiver of the map's cover
     where kept and the layer is not static), the subtree's error at the view's mip, and the
     map's pyramid (below) while kept. A cell of the placement tree asks the pages to draw of
     each layer one of its members may draw into, over any receiver, by its class (static,
     turned this frame, dynamic, its casters' light groups), made each frame before the
     levels (`pagedShadowDescentGroupClasses`): a cell of still members over cached static pages is
     not opened. A kept group hands its members the
     layers that draw under its box (`pagedShadowDescentGroupDraws`); a member whose own class draws in
     none of them is left untested (`pagedShadowDescentMemberTested`), so a group kept for one car does
     not test its still members in every view.
   - A kept leaf requests its pages per view (`requestPage`, `traversal/requests.ts`, below the
     camera's category) and lists resident ones. Node room: a view's for each view within a
     fixed room, a light's at least, then twice the peak it reads back, its pages drawn again;
     past `cutMaxNodes` it says so.
   - Candidates (`render/renderCandidatesWgsl.ts`) keep what may cast: cut tables, the HLOD
     switch (`geometry/dag/shader/worldGateWgsl.ts`, `worldCovers`: an HLOD actor or cell objects
     the view does not draw cast nothing), the main view's filter, draw distances. The decode
     makes their pages (`casters/casterFeed.ts`, `visibility/decode/`), and the casters a
     deformation moves are deformed right after it, in the same pass, to this image's pose
     (`deformation/encode.ts`, `encodeDeformedCasters`): each view picks its own level of detail,
     which the camera's passes, deforming only the clusters they draw, may never have deformed;
     a cluster they deformed this image is not deformed again
     ([GPU deformation](../engine/gpu-deformation.md#gpu-deformation)).
   - Cull (`render/renderCullWgsl.ts`, a thread a caster and a light), per map and mip view: cut
     rule on the cluster's errors projected by that view (`pagedShadowRenderLodAt`, threshold times two to
     `shadowGeometryLodBias`, 0.5 by default, over the streaming quality scale taken by steps of half
     an octave, `frame/shadowLodScale.ts`: a coarser step only once the scale's inverse has passed its
     edge by a tenth more, a finer one at once, so a scale hovering at an edge keeps its step and the
     cache its pages; a step changed empties the cache); frustum (cluster's oriented box in the
     map's shifted space); page rect clipped to the stale rect; windows of four pages a side (eight for
     software), a record a window holding a page of the caster's stale layer. Pages joining a
     window are marked drawn; the rect is clipped to pages to draw (`pagedShadowCullMarks`: a device
     granting ten storage buffers a stage binds page table and raster marks in the cull; with
     fewer, the bin marks them and the raster leaves out pages not to draw).
   - Bin (`render/renderBinWgsl.ts`) sorts records by raster pipeline; raster
     (`render/renderRasterWgsl.ts`) draws each window over four pages. A sun's far casters are left out
     ([Far casters](far-casters.md#far-casters)).
   - Limits: records `cutMaxVisibleClusters`; candidates `cutMaxCandidateClusters` (within the
     device's binding and memory budget); past a room the frame draws what fits.

   **Software raster of the small clusters** (`softwareRaster`, `hardwareRasterEdgePixels`;
   `render/renderSoftwareWgsl.ts`). A cluster whose longest edge (`GpuSelection.edges` times its
   placement's greatest scale) spans at most `hardwareRasterEdgePixels` pixels (held to 64, the
   camera's rule: `softwareEdgePixels`) at the nearest point of its level of detail's sphere
   (whole sphere where vertices move) is software, unless its box crosses the map's near or far
   plane, it is tessellated, or it is a voxel row or a line
   (`pagedShadowRenderSoftware`). Its records hold a window of up to eight pages a side, page table words
   laid by the bin in the sorted list's end (four to a line; short of room the window is lost and
   the overflow flag is raised), and come first. After the bin, in the same compute pass, the
   camera's cluster raster (`visibility/raster/clusterWgsl.ts`, `clusterRasterKernels`)
   draws them: 64 threads a record, a thread a triangle, 8×8 page cache, atomic max into the
   pool where a masked row's cutout keeps it. Two entry points bind one pool slice each: every
   record into slice 0, then the static layer's into the static slice. Without the page rows'
   compute group every cluster is hardware.

   **Occlusion culling** (`shadowOcclusionCulling`, on by default; `pagedShadow/occlusion/`). The set
   holds a depth pyramid of the page pool (r32float, one layer, half the pool's power-of-two
   extent at level 0, seven levels: 64 to 1 texels a page, farthest depth) and the frame's page
   table, pages' marks and stale rects, copied once pages are granted and read by the next frame
   (`occlusionResources.ts`). With a previous frame kept, nodes and clusters are judged twice.
   - Descent (`traversal/traversalWgsl.ts`, `boxSight`): a node's box (a cell's, a group's, a
     root's) is tested in its view as the previous image drew it (`pagedShadowRenderPrevShift`) against the
     previous pyramid, in both layers. Hidden in both: not walked; it waits for the post pass
     (`postNode`). A box whose rect lies past the pyramid level where a page is 4×4 texels — wider
     than a page, so more than 2×2 pages — is seen untested in either pass
     (`pagedShadowBoxPastPageLevel`):
     its test reads its pages one by one in one thread, eighteen texture reads a page, and stops
     only at one that shows it, so a box hidden on every page reads them all. Under the receiver
     cover every wanted page's dynamic layer is stale: a moving caster in a building's shade at the
     finest levels (a car spans hundreds of pages there, a tram thousands), or a group of the tree
     holding one — its box stretched from its still members to where the caster went, its test one
     of a cell's children opened one after another in one thread —, would read them every image.
     Its children, narrower, are tested in turn, and the cull tests every cluster page by page: the
     pages hold the same depths.
   - First cull (`pagedShadowRenderCullFirst`): tests each mip view of a caster against the previous
     pyramid (previous id, table and clip matrix in the map's record, `occlusionView.ts`); a
     hidden caster draws and marks nothing and is held back from the records' list end.
   - Pyramid build (`occlusionWgsl.ts`): over pages whose static layer was drawn, or dynamic layer
     where the map is redrawn whole; every held page with `shadowOcclusionFullUpdate`; between a
     view pass's halves and after the last pass. A page an earlier build of the frame listed
     (`PAGED_SHADOW_META_PYRAMID_BUILT`) is built again only where the raster drew it since: the last build
     covers what the second rasters drew, not every page the first build did.
   - Post pass: `dagPostNodes` (view-pass views only) tests held nodes against this frame's
     pyramid; a node seen enters queue 0 and every level reruns. Their casters are made,
     decoded and deformed (`pagedShadowRenderCandidatesPostDone`); `pagedShadowRenderCullPost` takes them
     through the level of detail and this frame's pyramid; the second cull tests what the first
     held back and draws what is visible.
   - Tests (`occlusionTestWgsl.ts`): pyramid level where the rect spans four texels, held at the
     page's level (`pagedShadowPastPageLevel`), per page; a page unmapped at that mip hides it.
   - Without a previous frame each view pass culls once, no test. Toggling the setting redraws.
   - Memory (`occlusionPyramidBytes`, `pagedShadowTableBytes`): pyramid a third of a pool slice; kept
     tables two copies of page table, marks, stale rects.

7. Post render (`modules/shadows/pagedShadow/pageManagementEncode.ts:encodePagedShadowAfterRaster`): the raster's marks folded into
   the pages' words, the static layer of the pages that drew it merged into slice 0, then the edge
   bounds of every page of a sun's map the frame cleared, drew or merged built from slice 0 — its nearest and its
   farthest depth every 4×4 texels, two words a tile, an eighth of a slice (`pagedShadow/edgeBoundsWgsl.ts`,
   `poolPagesWgsl.ts:edgeBuild`, listed by `selectMerges` from the pages' drawn bits and their map's kind); a frame
   that wrote no sun's page lists none and builds nothing, and a word never built reads as no bound. Then
   projection into the suns' and local lights' masks (`projection/projectionPass.ts`,
   `projection/projectionWgsl.ts`, `trace/traceWgsl.ts`): a sun of no ray answers each pixel's
   filtered window from those bounds where they decide it, and reads its sixteen taps elsewhere; a
   local light of no ray reads its taps at every pixel
   ([Reading the shadow](reading-the-shadow.md#reading-the-shadow)).
8. The lighting pass reads the masks; the frame end copies counters back a few frames late
   (`modules/shadows/pagedShadow/frame/pagedShadowFrameEnd.ts`). The frame it keeps for the next stands once the
   queue takes the part of the image that carries it (`EnginePagedShadow.frameEnd`, `commitOnSubmit`): an
   image dropped after its plan (the object shadows' table awaited, an encode thrown, a submit
   refused) ran none of it, so its pages are forgotten as a dropped cache's are (`forgetPagedShadowPages`) and
   the next frame that shadows draws every light uncached, in every view, never pages that hold
   nothing. An image dropped before its frame end — its encode thrown, a mirrored view's caught and
   the page going on — forgets them as it is dropped, its plan with them (`pagedShadowImageDropped`, called by
   `abandonFrameEncoder`): no later frame end keeps a plan its image never ran.

Across passes: every allocated valid page is drawn this frame (or next after a short list); a still scene draws nothing after its first frames; a static caster that moves redraws
only the pages its previous and new box cover, into the dynamic slice
(`shadowCacheFramesStaticThreshold`); a cell switching between its objects and its HLOD actor
redraws the pages both cover in the same image
(`frame/prepare/lightResources.ts:shadowsFollowCells`); a page drawn from a cluster whose finer group
was missing is drawn again when that group comes in (`shadowsFollowFiner`).
