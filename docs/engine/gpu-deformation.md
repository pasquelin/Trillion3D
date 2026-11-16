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

**Where it lives.** The deformation is one folder, `sdk-browser/src/modules/deformation/`, held to a
module's doors ([Modules](modules.md), `check:module-borders`) ahead of its descriptor. Its stage —
the compute, the bank pass, the per-image records and their encoding — is the `deformation` family
(`deformationCode.ts`), fetched by the first session that deforms. The renderer reads the rest
through `engine.ts`: a session's preparation (`deformationAhead`, `prepareDeformationCompute`,
`prepareDeformationGeometry`), the sources a session gains (`deformation/growth.ts`:
`prepareDeformationGrowth`, `joinDeformation`, `rebindDeformedWorlds`, `placeDeformation`),
`deformsAny`, the words a row and a blended span name a placement's results by (`deformOutputWord`,
`deformCountWord`, `writeSpanDeformation`) and the types of what a session holds. The core holds
the pass labels alone (`labels/pass.ts`), read through `labels/engine.ts`. The soft source a
simulation writes back (`soft/softSource.ts`) is the deformation's — the shape its record copies —
and the physics' soft bodies and the placed rows read it through `soft/engine.ts`. Tests and GPU
proofs read the rest through `kit.fixture.ts`. The waves a placement carries its vertices by
(`wavePages.ts`, `waveFrame.ts`, `waveTermsWgsl.ts`) are the deformation's: the fluids' model
(`sdk-core/src/fluids/waves.ts`) is the data they read.

What other features read of a deformed vertex lives with them: a root's reach — the mark word a
root sends the GPU cut and its one writer, `holdReach` and `holdOffsetReach` — in the placement
tree (`geometry/dag/placement/rootReach.ts`); the words a vertex's results are laid out by, which
every page program reads, beside the page geometry's shader
(`visibility/shader/deformedVertexWords.ts`); the temporal pass's motion of a deformed surface
(`post/taa/deformWgsl.ts`); the rays' index of the deformed pages
(`lighting/rays/deformIndexWgsl.ts`); the skin and morph streams a runtime cut packs
(`geometry/runtime/runtime{Cut,Pack,Primitive}.ts`); and the clocks of the animation banks, the
animation's (`sdk-core/src/world/animation/bankClock.ts`).
