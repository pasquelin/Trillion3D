# The frame, in order

One WebGPU image is one command buffer, encoded in this order — but for a cold image (below):

| Stage | Code |
| - | - |
| Frame gate: camera copy, held-frame test, pipelines asked | `gate/gateCore.ts`, `frame/loop/hold.ts`, `src/frame/render/render.ts` |
| World poses uploaded | `src/frame/render/worldUpload.ts` |
| GPU deformation | `deformation/compute.ts` |
| Composed placements | `compose/gpuCompose.ts` |
| Cut: GPU selection, the engine's one cut | `src/frame/render/gpuCut.ts` |
| Decode and bins of the cut's main pass's visible clusters | `visibility/decode/decode.ts`, `visibility/bins/bins.ts` |
| Visibility raster, the cut's post pass between its halves | `visibility/passes/passes.ts` |
| Material surfaces, one dispatch per class | `materials/classes/materialPasses.ts` |
| Surface cache: card pages captured, once a raster is plugged | `lighting/surfaceCache/frame.ts` |
| Surface cache: the cards' texels lit, after the lights go up | `lighting/surfaceCache/lighting/frame.ts` |
| Light buffer, bounce, light grid, virtual shadow maps | `src/frame/render/encodeLights.ts` |
| Lit image: tile classes, colour, sun, local lights, indirect | `lighting/deferred/deferred.ts` |
| Sky, height fog, haze on the surfaces, clouds | `src/frame/render/encodeClouds.ts` |
| Transparents, distortion, particles | `src/frame/render/encodeBlend.ts` |
| Temporal resolve | `taa/frame.ts` |
| Exposure: histogram and update of the image composed | `post/exposure/meter.ts` |
| Finishing: scene chain, local exposure's grid and blur | `post/finish/frame.ts` |
| Effect chain (bloom) | `src/frame/render/encodeEffects.ts` |
| Composition, presentation, submission | `lighting/deferred/deferred.ts`, `src/frame/render/encoder.ts` |

`src/frame/render/surfaceLighting.ts` encodes the stages from the light buffer on.

## A cold image, cut at its heavy stages

A world's first images do at once what its later ones spread or never do again: the global distance
field composited whole, the cards asked, every shadow page drawn from nothing. In one command buffer
that work can run past what the system lets a command buffer hold the GPU — macOS ends it
(`kIOGPUCommandBufferCallbackErrorImpactingInteractivity`) and the device is lost. An image is cold
while it is withheld (the view still loading, nothing shown), and from its shadow plan on while that
plan draws the virtual shadow maps into a cache that holds no frame yet (`src/frame/render/imageCut.ts`).
A cold image is cut before the distance fields and after them, after the cards' capture and after the
shadow maps (`encodeDirectLights`) — up to five command buffers, the shadow maps' first fill alone in
one —, all encoded first, then submitted one by one in order with its last part (`cutImage`,
`takeImage` in `src/frame/render/encoder.ts`). Every write the encode asked of the queue
lands ahead of the first part, as ahead of the one buffer, and the commands run in the order they were
encoded: the image is the same. A part the queue does not take stops the image there; an image
abandoned drops all its parts. A settled world submits one command buffer an image, as before. The
reference splits a command list past a count of commands for the same reason
(`D3D12.MaxCommandsPerCommandList`, "too many commands in a single command list can cause TDRs").
