# GPU deformation

The page's side is [SDK.md](../sdk/gpu-deformation.md#gpu-deformation). One control record per deformed placement
(`deformation/session.ts`), and one per track of the animation banks, whose palettes the GPU poses
(`deformation/bankTracks.ts`); one compute pass before the cut writes deformed positions and
normals that every later pass reads (`deformation/compute.ts`). A skinned, morphed, wave-carried or
soft placement always deforms, whatever its size on screen; only an instanced skinned object rests
([Animation banks](animation-banks.md#animation-banks)).

The clusters a deformation moves are deformed after the decode that lists them, by one stage
(`deformation/computeWgsl.ts`, `deformListed`): the camera's, between its decode and its bins
(`encodeDeformedClusters`), and the shadow casters', right after their decode in the shadow
raster's pass (`encodeDeformedCasters`, `lighting/shadows/casters/casterFeed.ts`), main pass and
post pass alike. Each shadow view picks its own level of detail, coarser than the camera's where its
map is coarse around the model: a cluster only a shadow view keeps casts this image's pose, never
nothing nor the pose of the last image that drew it. A placement's cluster has one block of results
(`deformation/outputs.ts`), whichever decode names it; each vertex carries the image that wrote it,
and a row leaves a vertex this image already wrote (`deformedNow`), so a cluster the camera and a
shadow view both keep is deformed once an image, as a bank track's block is for every placement
playing it. The casters' dispatch is timed with the shadow pass that holds it, outside
`metrics.gpuDeformationMs`.

**A module.** The deformation is the module `deformation` (`sdk-core/modules/deformation/`), on by
default ([Modules](modules/lives-path-tracing-to-ambient-occlusion.md), "The deformation keeps it so"). Off, a session's deformation is made
at rest (`remakeDeformation`): every root joins it with no record, no track and no result, its pages
read as they lie — the rest pose —, and nothing of the stage is asked, fetched or encoded. A session
reads the module's word as it is prepared and as a source joins it, and follows a turn as the
world tells it (`followDeformationGate`): the stop gives back the compute, the transparent
clusters' rows and the float pool's records and blocks (`restDeformation`), the start makes the
deformation anew over every root once the code arrived (`restartDeformation`). A compiled model's
soft body, whose vertices the record alone carries (`soft/softSource.ts`), is drawn at rest while
it is off, its simulation unchanged. The animation's run-time settings (`animationMinScreenSize`,
`animationBankInterpolation`, `animationBankTimeScale`) are its settings family.

**Where it lives.** The deformation is one folder, `sdk-browser/src/modules/deformation/`, held to
its module's doors ([Modules](modules/doors-and-the-hair-border.md), `check:module-borders`). Its stage — the compute, the
bank pass, the per-image records and their encoding, and its stop under an open session
(`rest.ts`) — is the `deformation` family (`deformationCode.ts`), fetched by the first session that
deforms while the module runs. The renderer reads the rest through `engine.ts`: a session's
preparation (`deformationAhead`, `prepareDeformationCompute`, `prepareDeformationGeometry`), the
sources a session gains (`deformation/growth.ts`: `prepareDeformationGrowth`, `joinDeformation`,
`rebindDeformedWorlds`, `placeDeformation`), a turn of the module (`followDeformationGate`),
`deformsAny`, the words a row and a blended span name a placement's results by (`deformOutputWord`,
`deformCountWord`, `writeSpanDeformation`) and the types of what a session holds. The core holds
the pass labels (`labels/pass.ts`), read through `labels/engine.ts`, and the world's word on its
sessions with the life that turns it (`world/gate.ts`), read through `world/engine.ts`. The soft
source a simulation writes back (`soft/softSource.ts`) is the deformation's — the shape its record
copies — and the physics' soft bodies and the placed rows read it through `soft/engine.ts`. Tests
and GPU proofs read the rest through `kit.fixture.ts`. The waves a placement carries its vertices by
(`wavePages.ts`, `waveFrame.ts`) are the deformation's: the fluids' model
(`sdk-core/src/fluids/waves.ts`) is the data they read, and the one formula of a wave in WGSL, which
the stage and the scene trace both print (`geometry/cluster/waveTermsWgsl.ts`), lives beside the
palette's blend (`geometry/cluster/skinBlendWgsl.ts`).

What other features read of a deformed vertex lives with them: a root's reach — the mark word a
root sends the GPU cut and its one writer, `holdReach` and `holdOffsetReach` — in the placement
tree (`geometry/dag/placement/rootReach.ts`); the words a vertex's results are laid out by, which
every page program reads, beside the page geometry's shader
(`visibility/shader/deformedVertexWords.ts`); the temporal pass's motion of a deformed surface
(`post/taa/deformWgsl.ts`); the rays' index of the deformed pages
(`lighting/rays/deformIndexWgsl.ts`); the skin and morph streams a runtime cut packs
(`geometry/runtime/runtime{Cut,Pack,Primitive}.ts`); and the clocks of the animation banks, the
animation's (`sdk-core/src/world/animation/bankClock.ts`).

A mesh cut at run time that deforms (a skin, morph targets) is met by the rays where its pose
puts it, as the rasters draw it. Its ray tree is built over its rest pose, each corner naming its
vertex, each vertex its joints, weights and morph displacements (`sdk-core/src/lighting/rayTracingDeformation.ts`);
the scene trace's table holds that deformation, a word per record locating its part, and each
image the pose of every deformed placement: this frame's palette and morph weights of the record
its rows read (`modules/deformation/tracedPoses.ts`,
`lighting/rays/sceneTrace/sceneTracePoses.ts`). A placement that plays a track of an animation
bank has its palette copied on the GPU from the float pool, where the bank pass posed it, before
any ray is cast. A compute pass then poses the meshes, in the same image and before any ray is cast
(`modules/deformation/tracedMeshes.ts`): each vertex once — the targets first, then the joints, then
the waves, the blend shared with the stage (`geometry/cluster/skinBlendWgsl.ts`) —, then each node, a
depth at a time from the deepest to the root: the boxes of its children, quantised as the file's
nodes hold them. The tree keeps the order it has at rest.
The rays test those boxes and those triangles (`lighting/rays/sceneTrace/sceneTraceDeformWgsl.ts`); a
hit's normal is the deformed triangle's. The pass's kernels compile when the first deformed placement
enters the scene the rays walk: until they land, it is met at rest. A program that casts rays has two
texts (`SceneMaskPrograms.posed`): a scene that places no deformed mesh runs the one that names no
pose and never compiles the other. The first such mesh has the posed programs compiled off the frame,
and every pass swaps to them in one image (`lighting/rays/sceneTrace/sceneMaskHold.ts`); the last one
gone, the rays go back to the others, both kept so that no return compiles. Such a mesh has no distance field
(`fieldTreeOf`): a field built over its rest pose would stand where it no longer is.

What an image pays follows what moved, not the crowd:

- a mesh is posed again only where its pose is another, or its place in the table: nineteen words a node
  (`POSED_NODE_WORDS`) and three a vertex, within the memory the poses have;
- a ray opens a posed placement by the box of its posed mesh, not by its rest grown by its reach
  (`scPosedBox`, `lighting/rays/sceneTrace/sceneCullWgsl.ts`);
- the culling of the rays bounds the crowd they meet, as it does every object: `atlasTraceCulling`,
  with the distance `atlasTraceCullingRadius` and the angle `atlasTraceCullingAngle` under which an
  object is left out. A lower radius or a larger angle takes the far characters out of the reflections;
- a ray visits at most 8192 nodes and triangles of posed meshes, or `surfaceAtlasHardwareRayTracingMaxIterations`
  where it is higher, whatever a pose does to a tree; a mesh that does not deform counts none: past
  it, it answers as a ray that cannot conclude does (`stComplete`);
- a placement whose record no frame wrote since the last image is not read, and only the blocks of 64
  words that changed are uploaded (`lighting/rays/sceneTrace/keptPoses.ts`).

A pose that moved marks its placement moved for the culling, even where its world stands, so the
surface atlas's probes leave a mesh animated in place out as they do one that travels. The movers' list
(`lighting/movers/`) holds it too where the rays are cast through the triangles, its box before grown
by the reach the placement's mark held at the last image, or holds now where that is more, so that
the reflections start their history over near it. A placement that loses its pose is marked for one image. Each
view is told what moved since its own last image, whichever view drew the pose first. Waves alone mark nothing. The listing reads the
scene trace's table for it, one more buffer it binds; where no pose moved, its own parameters stand in,
and no word of them is read as a pose.

Its limits, each said by a diagnostic where it leaves something out:

- the poses take what the binding and the memory budget leave, 64 MiB at most
  (`lighting/rays/sceneTrace/imagePoses.ts`). Past it the placements farthest from the eye are met at
  rest (`traced-poses-room`);
- the deformations of all the meshes share the table of the rays: those past seven eighths of
  what the rest of the table leaves of a binding, or whose nodes and triangles pass what
  the scene's geometry leaves of its own, are left out of the rays whole (`traced-deformations-room`),
  as a mesh past its own budget is, until there is more room. Where the memory budget refuses the trace
  of the rays, every deformed mesh is left out together (`lighting/rays/sceneTrace/refusedTrees.ts`), until it has room for them all:
  the scene keeps its rays;
- the path tracer holds the waves' phase while the view stands still, so that its samples converge: the
  water it shows does not move until the view does. Any other setting of the water is taken at once.
