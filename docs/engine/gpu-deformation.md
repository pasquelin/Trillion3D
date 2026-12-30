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
puts it, as the rasters draw it. Its ray tree is built over its rest pose, each corner carrying
its joints, weights and morph displacements (`sdk-core/src/lighting/rayTracingDeformation.ts`);
the scene trace's table holds that deformation, a word per record locating its part, and each
image the pose of every deformed placement: this frame's palette and morph weights of the record
its rows read and how far it moves a vertex (`modules/deformation/tracedPoses.ts`,
`lighting/rays/sceneTrace/sceneTracePoses.ts`). A placement that plays a track of an animation
bank has its palette copied on the GPU from the float pool, where the bank pass posed it, before
any ray is cast. The trace moves each triangle it tests — the targets first, then the joints,
the palette's blend shared with the stage (`geometry/cluster/skinBlendWgsl.ts`) — and grows the tree's
boxes by the pose's reach (`lighting/rays/sceneTrace/sceneTraceDeformWgsl.ts`); its hit's normal is
the deformed triangle's. Such a mesh has no distance field (`fieldTreeOf`): a field built over
its rest pose would stand where it no longer is.

What an image pays follows what moved, not the crowd:

- the nodes of a tree share sets of what moves them, 256 at most whatever its triangles
  (`sdk-core/src/lighting/rayTracingDeformationNodes.ts`): a pose measures its reach once a set. Near
  displacements share a set, rounded up to a power of two, so a box may be larger than its own
  vertices ask, never smaller;
- a placement whose record no frame wrote since the last image is not read, and only the blocks of 64
  words that changed are uploaded (`lighting/rays/sceneTrace/keptPoses.ts`);
- how far a track moves each joint is measured once, over several images for a long clip. A bound made
  of the clip's bounds and of how far each joint's vertices lie from it stands for it meanwhile
  (`lighting/rays/sceneTrace/trackReaches.ts`); a clip whose `boundsScale` is under one may pass it
  until its measure is whole, when the path tracer starts its samples over.

A pose that moved marks its placement moved for the culling, even where its world stands, so the
surface atlas's probes leave a mesh animated in place out as they do one that travels. The movers' list
(`lighting/movers/`) holds it too where the rays are cast through the triangles, its box before grown
by the reach the placement's mark held at the last image, or holds now where that is more, so that the reflections start their history over near it. A
placement that loses its pose is marked for one image. Waves alone mark nothing. The listing reads the
scene trace's table for it, one more buffer it binds; where no pose moved, its own parameters stand in,
and no word of them is read as a pose.

Its limits, each said once by a diagnostic where it leaves something out:

- the poses take what the binding and the memory budget leave, 64 MiB at most
  (`lighting/rays/sceneTrace/imagePoses.ts`). Past it the placements farthest from the eye are met at
  rest (`traced-poses-room`);
- the deformations of all the meshes share the table of the rays: those past seven eighths of
  what the rest of the table leaves of a binding are left out of the rays whole
  (`traced-deformations-room`), as a mesh past its own budget is, until the table has more room;
- the path tracer holds the waves' phase while the view stands still, so that its samples converge: the
  water it shows does not move until the view does. Any other setting of the water is taken at once.
