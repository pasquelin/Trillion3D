# Engine internals

Paths are under `packages/sdk-browser/src/`; `sdk-core/` is `packages/sdk-core/src/`; `packages/`
and `tests/` start at the repo root. See [SDK.md](SDK.md), [RESIDENCY.md](RESIDENCY.md),
[SHADOWS.md](SHADOWS.md), [FORMAT.md](FORMAT.md), [PHYSICS.md](PHYSICS.md), [MATHS.md](MATHS.md).
Public: `createGpuPageCache` (`pages/pool/pages.ts`), `createDiagnosticChannel`
(`diagnostic/events/channel.ts`); others via `measurement/measurement.ts`
([SDK.md](sdk/entry-points.md#entry-points)). Files: [`engine/`](engine).

## The internal session

[engine/the-internal-session.md](engine/the-internal-session.md)

## The engine

[engine/the-engine.md](engine/the-engine.md)

## The frame, in order

[engine/the-frame-in-order.md](engine/the-frame-in-order.md)

## Loading a model, to its first image

[engine/loading-a-model.md](engine/loading-a-model.md)

## Views

[engine/views.md](engine/views.md)

## Scene and camera

[engine/scene-and-camera.md](engine/scene-and-camera.md)

## glTF export

[engine/gltf-export.md](engine/gltf-export.md)

## A partitioned scene

[engine/a-partitioned-scene.md](engine/a-partitioned-scene.md)

## WebGPU page raster

[engine/webgpu-page-raster.md](engine/webgpu-page-raster.md): [cut](engine/webgpu-page-raster/the-cut.md) · [settings](engine/webgpu-page-raster/cut-settings-and-draw-distances.md) · [pyramid](engine/webgpu-page-raster/depth-pyramid-and-light-grid.md) · [voxels](engine/webgpu-page-raster/rasterizers-and-voxels.md)

## Tessellation of displaced rows

[engine/tessellation-of-displaced-rows.md](engine/tessellation-of-displaced-rows.md): Motion of a displaced pixel · The clip switch · Masked casters in the shadow maps

## Material surfaces

[engine/material-surfaces.md](engine/material-surfaces.md)

## Material graph

[engine/material-graph.md](engine/material-graph.md): [outputs](engine/material-graph/outputs-and-compile.md) [surface](engine/material-graph/surface-and-rasters.md) [transparent](engine/material-graph/transparent-volume-and-mask.md) [models](engine/material-graph/shading-models.md) [toon](engine/material-graph/toon-shading.md) [water](engine/material-graph/thin-water.md) [WPO](engine/material-graph/world-position-offset.md)

## Temporal antialiasing

[engine/temporal-antialiasing.md](engine/temporal-antialiasing.md): Dynamic resolution

## Effect chain

[engine/effect-chain.md](engine/effect-chain.md)

## Exposure and the display curve

[engine/exposure-and-the-display-curve.md](engine/exposure-and-the-display-curve.md)

## The display finishing

[engine/the-display-finishing.md](engine/the-display-finishing.md)

## Direct lighting

[engine/direct-lighting.md](engine/direct-lighting.md)

## Light patterns

[engine/light-patterns.md](engine/light-patterns.md)

## Light that bounces

[engine/light-that-bounces.md](engine/light-that-bounces.md)

## Subsurface scattering

[engine/subsurface-scattering.md](engine/subsurface-scattering.md)

## Ambient occlusion

[engine/ambient-occlusion.md](engine/ambient-occlusion.md)

## Distance fields

[engine/distance-fields.md](engine/distance-fields.md)

## Surface atlas

[engine/surface-atlas.md](engine/surface-atlas.md)

## Modules

[engine/modules.md](engine/modules.md): the descriptor, the table, the hooks, the layered sources, one switch per feature

## Sky module

[engine/sky-module.md](engine/sky-module.md)

## Fog

[engine/fog.md](engine/fog.md)

## Baked light volume

[engine/baked-light-volume.md](engine/baked-light-volume.md)

## Atmosphere and sky light

[engine/atmosphere-and-sky-light.md](engine/atmosphere-and-sky-light.md): [air](engine/atmosphere-and-sky-light/air-lights-and-tables.md), [clouds](engine/atmosphere-and-sky-light/clouds-and-the-air.md), [drawing](engine/atmosphere-and-sky-light/clouds-drawing-and-orthographic.md), [sky light](engine/atmosphere-and-sky-light/sky-light.md), [captured](engine/atmosphere-and-sky-light/sky-light-captured-scene.md)

## The marked depth and stencil

[engine/the-marked-depth-and-stencil.md](engine/the-marked-depth-and-stencil.md)

## Transparent surfaces

[engine/transparent-surfaces.md](engine/transparent-surfaces.md)

## Presentation

[engine/presentation.md](engine/presentation.md)

## Dynamic geometry

[engine/dynamic-geometry.md](engine/dynamic-geometry.md)

## Spline meshes

[engine/spline-meshes.md](engine/spline-meshes.md)

## Terrain

[engine/terrain.md](engine/terrain.md)

## Physics

[engine/physics.md](engine/physics.md)

## Tyre marks

[engine/tyre-marks.md](engine/tyre-marks.md): From a step to the ring · The pass · Settings and API

## Vehicle sounds

[engine/vehicle-sounds.md](engine/vehicle-sounds.md): From a tick to the sounds · The loops · Cost · Settings and API

## Particles

[engine/particles.md](engine/particles.md)

## GPU deformation

[engine/gpu-deformation.md](engine/gpu-deformation.md)

## Animation banks

[engine/animation-banks.md](engine/animation-banks.md)

## Diagnostics and timing

[engine/diagnostics-and-timing.md](engine/diagnostics-and-timing.md)

## Proofs

[engine/proofs.md](engine/proofs.md)

## Lighting: the target and the stages

[engine/lighting-the-target-and-the-stages.md](engine/lighting-the-target-and-the-stages.md)

## Rules across files

[engine/rules-across-files.md](engine/rules-across-files.md)
