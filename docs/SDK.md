# Trillion3D SDK

The public guide: what a page and a Node host write against. Drawing: [ENGINE.md](ENGINE.md);
memory: [RESIDENCY.md](RESIDENCY.md); compiler: [COMPILER.md](COMPILER.md); cache:
[FORMAT.md](FORMAT.md); physics in a worker, every body an ordinary mesh with `physics` set:
[PHYSICS.md](PHYSICS.md); batch and unit maths for hosts: [MATHS.md](MATHS.md). Installation,
licence and limits: [README](../README.md#current-limits).

Every public import uses `trillion3d`; conditional exports select the common, browser or Node API
([Entry points](sdk/entry-points.md#entry-points)). `SDK_VERSION` and `FORMAT_VERSION` are
independent.

Each section lives in its own file under [`sdk/`](sdk); read only the one you need.

## Terms
[sdk/terms.md](sdk/terms.md)

## Principles
[sdk/principles.md](sdk/principles.md)

## Entry points
[sdk/entry-points.md](sdk/entry-points.md)

## Create a world
[sdk/create-a-world.md](sdk/create-a-world.md): Preparing the engine, What a person waits for, Files over HTTP

## API rule
[sdk/api-rule.md](sdk/api-rule.md)

## Naming rule
[sdk/naming-rule.md](sdk/naming-rule.md)

## Families
[sdk/families.md](sdk/families.md)

## Modules
[sdk/modules.md](sdk/modules.md): `world.modules` (`set`, `clear`, `state`, `list`) · the sky, stats and physics modules

## Loop
[sdk/loop.md](sdk/loop.md)

## What draws
[sdk/what-draws.md](sdk/what-draws.md)

## Canvas, camera and teardown
[sdk/canvas-camera-and-teardown.md](sdk/canvas-camera-and-teardown.md): Temporal anti-aliasing settings · Raster and cut settings · Depth pyramid and occlusion settings · Tessellation settings · Baked light volume setting · World field settings · Field sky occlusion settings · Surface atlas settings · Ambient occlusion · Ambient cubemap, cube captures and planar reflections · Material pass shading settings · Exposure settings · Render scale, dynamic resolution and frame rate · Effect chain, bloom and film effects · Colour grading · Extra views and disposal · Texture filtering settings · Camera controllers · Picking, moving and saving · Live material values · Geometry rewritten every frame · …

## Installation and environment API
[sdk/installation-and-environment-api.md](sdk/installation-and-environment-api.md)

## Compiling from Node
[sdk/compiling-from-node.md](sdk/compiling-from-node.md)

## Compiling in a browser
[sdk/compiling-in-a-browser.md](sdk/compiling-in-a-browser.md)

## Scene hierarchy foundation
[sdk/scene-hierarchy-foundation.md](sdk/scene-hierarchy-foundation.md)

## Page materials
[sdk/page-materials.md](sdk/page-materials.md)

## Material graph
[sdk/material-graph.md](sdk/material-graph.md): [making-a-graph](sdk/material-graph/making-a-graph.md) · [outputs-and-types](sdk/material-graph/outputs-and-types.md) · [nodes](sdk/material-graph/nodes.md) · [surface](sdk/material-graph/surface.md) · [opacity-mask](sdk/material-graph/opacity-mask.md) · [world-position-offset](sdk/material-graph/world-position-offset.md) · [shading-model](sdk/material-graph/shading-model.md) · [depth-and-displacement](sdk/material-graph/depth-and-displacement.md) · [thin-translucent](sdk/material-graph/thin-translucent.md) · [closures](sdk/material-graph/closures.md) (`surfaceLayersPerPixel`, `closureCountFromMaterial`, `stochasticClosureLighting`) · [volume-and-light-pattern](sdk/material-graph/volume-and-light-pattern.md) · [refusals](sdk/material-graph/refusals.md)

## Lights
[sdk/lights.md](sdk/lights.md): Sky module · Height fog part · Atmosphere part · Clouds part · Declared lights · Simple lights · Rectangle lights' pictures · Light patterns · …

## Ray-traced sky light
[sdk/ray-traced-sky-light.md](sdk/ray-traced-sky-light.md): the sky light's diffuse found by rays, its settings, its denoiser, its shading models and the strands' voxels

## Terrain
[sdk/terrain.md](sdk/terrain.md): Options · The terrain · Painted layers (mask layers) · Collision ·
Levels of detail · Builds over frames · Grass (blades changed live, published defaults) · Costs

## Wind
[sdk/wind.md](sdk/wind.md): Gusts · Swirls · Time · Costs

## Memory budgets
[sdk/memory-budgets.md](sdk/memory-budgets.md): Out of memory is absorbed

## Captures and image checks
[sdk/captures-and-image-checks.md](sdk/captures-and-image-checks.md)

## Migration from Three.js
[sdk/migration-from-threejs.md](sdk/migration-from-threejs.md)

## GPU deformation
[sdk/gpu-deformation.md](sdk/gpu-deformation.md)

## Sequence player and film camera
[sdk/sequence-player.md](sdk/sequence-player.md): curves with keyed tangents, property, step, event, audio, animation and camera cut tracks, the player, the film camera

## Animation graph, fades, montages and root motion
[sdk/animation-graph.md](sdk/animation-graph.md): The graph

## Sampled lighting: guide filter
[sdk/sampled-lighting-guide-filter.md](sdk/sampled-lighting-guide-filter.md)

## Hair strands: coverage mapping
[sdk/hair-strands-coverage-mapping.md](sdk/hair-strands-coverage-mapping.md)

## Path tracer and its denoiser
[sdk/path-tracer-and-its-denoiser.md](sdk/path-tracer-and-its-denoiser.md)

## Density volumes: preshading and level of detail
[sdk/density-volumes-preshading-and-level-of-detail.md](sdk/density-volumes-preshading-and-level-of-detail.md)

## Hair strands: compute raster
[sdk/hair-strands-compute-raster.md](sdk/hair-strands-compute-raster.md)

## Hair strands: velocity
[sdk/hair-strands-velocity.md](sdk/hair-strands-velocity.md)

## Marked depth and stencil
[sdk/marked-depth-and-stencil.md](sdk/marked-depth-and-stencil.md)

## Surfaces in one plane
[sdk/surfaces-in-one-plane.md](sdk/surfaces-in-one-plane.md): Who shows · When it is decided · What is not decided

## Post-process materials
[sdk/post-process-materials.md](sdk/post-process-materials.md)

## Hair strands: marked depth
[sdk/hair-strands-marked-depth.md](sdk/hair-strands-marked-depth.md)

## Hair strands: curve raster
[sdk/hair-strands-curve-raster.md](sdk/hair-strands-curve-raster.md)

## Hair strands: forward raster
[sdk/hair-strands-forward-raster.md](sdk/hair-strands-forward-raster.md)

## Hair strands: G-buffer write
[sdk/hair-strands-g-buffer-write.md](sdk/hair-strands-g-buffer-write.md)

## Surface atlas: debug views
[sdk/surface-atlas-debug-views.md](sdk/surface-atlas-debug-views.md): Reflections that read the probe cache · Translucent surfaces that reflect the scene · Near occlusion through the scene's triangles

## Resampled gather of the indirect light
[sdk/resampled-gather-of-the-indirect-light.md](sdk/resampled-gather-of-the-indirect-light.md)

## Light shapes
[sdk/light-shapes.md](sdk/light-shapes.md)

## Sorted translucency
[sdk/sorted-translucency.md](sdk/sorted-translucency.md)

## Resolution of the translucent layers
[sdk/resolution-of-the-translucent-layers.md](sdk/resolution-of-the-translucent-layers.md)

## Per-object translucent shadows
[sdk/translucent-object-shadows.md](sdk/translucent-object-shadows.md)

## Sampled lighting: debug views
[sdk/sampled-lighting-debug-views.md](sdk/sampled-lighting-debug-views.md)

## Hair strands: debug views
[sdk/hair-strands-debug-views.md](sdk/hair-strands-debug-views.md)

## Sound
[sdk/sound.md](sdk/sound.md): The listener · Sounds · Attenuation · The clock, the pause and a sequence · Occlusion · Concurrency and voices · Audio volumes · Vehicle sounds · Costs
