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
