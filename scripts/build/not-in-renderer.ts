// The sources the renderer must never hold (`NOT_IN_RENDERER`): the code of a drawing module moved
// behind the renderer's pass slots (`packages/sdk-browser/src/frame/slots/`), fetched with its own
// family by the first image that wants it. `coreSources` checks the renderer's files — its family's
// chunk and every chunk it imports statically, what any page that draws downloads — against it as it
// checks the core's (`scripts/check/check-bundle-size.ts`). The groups of the modules that light
// the image stand in a table of their own (`not-in-renderer-lighting.ts`), taken in here.
import type { NotInCore } from './not-in-core.ts'
import { NOT_IN_RENDERER_LIGHTING } from './not-in-renderer-lighting.ts'

export const NOT_IN_RENDERER: readonly NotInCore[] = [
  {
    // The path tracer, fetched with its family (`modules/pathTracing/pathTracingCode.ts`): its traced
    // image, its denoiser, its tables, clouds and air, and their programs.
    name: 'the path tracer',
    under: ['sdk-browser/src/modules/pathTracing/'],
    // Its row of the pass slots and the word that decides it, which the renderer reads while the
    // code is absent (`engine.ts`, `enabled.ts`): a word read, no pass; and the world's gate on its
    // views, which the core holds and the word reads (`world/worldPathTracing.ts`).
    held: [
      'sdk-browser/src/modules/pathTracing/world/worldPathTracing.js',
      'sdk-browser/src/modules/pathTracing/engine.js',
      'sdk-browser/src/modules/pathTracing/enabled.js',
    ],
  },
  {
    // The density volumes, fetched with their family (`modules/volumes/volumesCode.ts`) by the
    // first image whose session holds a volume its module draws.
    name: 'the density volumes',
    under: ['sdk-browser/src/modules/volumes/'],
    // Their row of the pass slots and what decides it (`engine.ts`, `wanted.ts`), and the read side
    // the renderer's own programs bind: the camera's beer map and its stand-in, the lit passes' read
    // of their shadows, and the shader text both read; and the world's gate on them, which the core
    // holds and the row reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/volumes/world/gate.js',
      'sdk-browser/src/modules/volumes/engine.js',
      'sdk-browser/src/modules/volumes/wanted.js',
      'sdk-browser/src/modules/volumes/cameraMap.js',
      'sdk-browser/src/modules/volumes/cameraReadWgsl.js',
      'sdk-browser/src/modules/volumes/beerShadowReadWgsl.js',
      'sdk-browser/src/modules/volumes/beerShadowMapWgsl.js',
      'sdk-browser/src/modules/volumes/liveShadingWgsl.js',
      'sdk-browser/src/modules/volumes/intersectAabbWgsl.js',
      'sdk-browser/src/modules/volumes/volumeShadowRead.js',
      'sdk-browser/src/modules/volumes/volumetricShadow/adaptiveVolumeShadowReadWgsl.js',
      'sdk-browser/src/modules/volumes/volumetricShadow/adaptiveVolumeShadowWgsl.js',
    ],
  },
  {
    // The decals, fetched with their family (`modules/decals/decalCode.ts`) by the first image of a
    // session whose scene holds one while their module runs: their passes, programs and uniforms.
    name: 'the decals',
    under: ['sdk-browser/src/modules/decals/'],
    // Their row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`, `wanted.ts`): the scene's store and the module's word read, no pass; and
    // the world's gate that word is, which the core holds (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/decals/world/gate.js',
      'sdk-browser/src/modules/decals/engine.js',
      'sdk-browser/src/modules/decals/wanted.js',
    ],
  },
  {
    // The subsurface scattering, fetched with its family (`modules/subsurface/subsurfaceCode.ts`) by
    // the first image whose surfaces may carry the model while its module runs: its passes, their
    // programs, the view's state and the debug views. What the lighting reads of it whatever the
    // module says is no part of it (`lighting/subsurfaceProfile/`).
    name: 'the subsurface scattering',
    under: ['sdk-browser/src/modules/subsurface/'],
    // Its row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`, `wanted.ts`): the module's word, the settings and the surfaces read, no
    // pass; and the world's gate that word is, which the core holds (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/subsurface/world/gate.js',
      'sdk-browser/src/modules/subsurface/engine.js',
      'sdk-browser/src/modules/subsurface/wanted.js',
    ],
  },
  {
    // The sorted translucency's own passes, fetched with their family
    // (`modules/sortedTranslucency/sortedTranslucencyCode.ts`) by the first image of a session whose
    // blend programs collect the layers a pixel sorts: the buffers, their grants, the combination,
    // its text and programs, the frame's asks. What the blend programs, their layouts and the debug
    // views bind whatever the sorting does is no part of it (`blend/oit/`: the stage that collects,
    // the buffer's layout, the device's verdicts and the groups' layouts, the debug figures).
    name: 'the sorted translucency',
    under: ['sdk-browser/src/modules/sortedTranslucency/'],
    // Their row of the pass slots and what decides it, and the reading of their code once its
    // family arrived, which the renderer calls where it called it before (`engine.js`): the scene's
    // blend programs read, no pass; and the world's gate on their images, which the core holds and
    // the row and the blend programs read (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/sortedTranslucency/world/gate.js',
      'sdk-browser/src/modules/sortedTranslucency/engine.js',
    ],
  },
  {
    // The planar reflections' passes, fetched with their family
    // (`modules/planarReflections/planarReflectionsCode.ts`) by the first image of a session whose
    // scene holds a planar reflection: the mirrored views drawn before the main view, their
    // geometry, blocks and held images, the prefilter and the composite, their programs and their
    // text. No pass reads them whatever they do; the scene's store of them is the core's
    // (`sdk-core/src/scene/planarReflection/`).
    name: 'the planar reflections',
    under: ['sdk-browser/src/modules/planarReflections/'],
    // Their row of the pass slots and what decides it, and the four calls the renderer makes where
    // it made them before they moved, each the code's once its family arrived (`engine.ts`: the
    // module's word and the scene's store read, no pass), with the one reading of that word
    // (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/planarReflections/engine.js',
      'sdk-browser/src/modules/planarReflections/world/gate.js',
    ],
  },
  {
    // The thin water's passes and their own programs, fetched with its family
    // (`modules/water/passes/waterCode.ts`) by the first image that may draw water, and the shadows'
    // runs over the water's tiles, which its passes alone call: the sun projected onto the water and
    // the classic distance-field cascade traced on its depth.
    name: 'the thin water',
    under: [
      'sdk-browser/src/modules/water/passes/',
      'sdk-browser/src/modules/shadows/pagedShadow/frame/pagedShadowWaterSun.js',
      'sdk-browser/src/modules/shadows/pagedShadow/projection/waterSunProjection.js',
      'sdk-browser/src/modules/shadows/classic/fieldShadow/fieldShadowWater.js',
    ],
    // Its read side stands at the folder's root, outside `passes/` — its row and predicates, the
    // camera's place against it, the blend program's water stage and pipelines, its exclusion table,
    // its targets' bytes and close —: nothing of the group is held.
    held: [],
  },
  {
    // The hair strands' passes, fetched with their family (`modules/hair/hairCode.ts`) by the first
    // image of a session whose cache carries strands while they are on: their scene, views,
    // visibility, lighting, composition, shadow over the surfaces, debug views and their programs.
    name: 'the hair strands',
    under: ['sdk-browser/src/modules/hair/'],
    // Their row of the pass slots and its rule (`engine.ts`, `wanted.ts`) and the call their code
    // lends the shadow maps' projection (`surfaceShadowLent.ts`); and the read side the renderer's
    // own passes bind over a drawn view of the strands: the words of their visibility, the tiles'
    // pixel, the image's block, the voxels' texts a trace marches them by and the limits those
    // texts are laid by, which the shadow maps' marking and projection, the light that bounces, the
    // sky light's trace and the temporal pass compile, the samples' text, the boxes the macro
    // groups are bounded by and how a kernel binds the strands' samples and voxels
    // (`view/engine.ts`, `visibility/engine.ts`, `strandBindings.ts`); the debug lines every
    // instrument draws its text with (`debugLines/engine.ts`); and the world's gate on their
    // images, which the core holds and the row reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/hair/world/gate.js',
      'sdk-browser/src/modules/hair/engine.js',
      'sdk-browser/src/modules/hair/wanted.js',
      'sdk-browser/src/modules/hair/surfaceShadowLent.js',
      'sdk-browser/src/modules/hair/visibilityMath.js',
      'sdk-browser/src/modules/hair/tilesWgsl.js',
      'sdk-browser/src/modules/hair/imageBlock.js',
      'sdk-browser/src/modules/hair/voxelWgsl.js',
      'sdk-browser/src/modules/hair/voxelTraversalWgsl.js',
      'sdk-browser/src/modules/hair/voxelRasterWgsl.js',
      'sdk-browser/src/modules/hair/voxelMipWgsl.js',
      'sdk-browser/src/modules/hair/voxelMath.js',
      'sdk-browser/src/modules/hair/boundsWgsl.js',
      'sdk-browser/src/modules/hair/macroGroups.js',
      'sdk-browser/src/modules/hair/boxSphere.js',
      'sdk-browser/src/modules/hair/sampleWgsl.js',
      'sdk-browser/src/modules/hair/strandBindings.js',
      'sdk-browser/src/modules/hair/ribbonWgsl.js',
      'sdk-browser/src/modules/hair/ribbonCorners.js',
      'sdk-browser/src/modules/hair/materialMath.js',
      'sdk-browser/src/modules/hair/deepShadowMath.js',
      'sdk-browser/src/modules/hair/debugLinesPass.js',
      'sdk-browser/src/modules/hair/debugLinesWgsl.js',
    ],
  },
  {
    // The tessellation of the displaced surfaces, fetched with its family
    // (`modules/displacement/displacementCode.ts`) by the first image of a session that may
    // tessellate: the instance a raster holds, its programs, resources, losses and kernels' texts,
    // the patterns' table, and the shadow maps' chain over it, its programs and texts. What every
    // image binds or reads of it whatever the tessellation does is no part of it
    // (`visibility/tessellation/`: whether an image tessellates and its input, the uniform's
    // layout, the bindings, the displaced shading variants and their texts).
    name: 'the displacement',
    under: ['sdk-browser/src/modules/displacement/'],
    // Its row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`, `wanted.ts`: the setting and the material table read, no pass), and the
    // follow of a raster's instance and the shadow maps' chain the code lends as it loads
    // (`lent.ts`, read through the shadow maps' door `shadows/engine.ts`, which only re-exports it),
    // and the world's gate on its images, which the core holds and the row reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/displacement/world/gate.js',
      'sdk-browser/src/modules/displacement/engine.js',
      'sdk-browser/src/modules/displacement/wanted.js',
      'sdk-browser/src/modules/displacement/lent.js',
    ],
  },
  {
    // The debug views drawn over the composed image that belong to no module behind a row of its
    // own, fetched with their family (`modules/instruments/debugViewsCode.ts`) by the first image that
    // asks one: the shadow casters' boxes and colours, the clipmap in virtual space and its
    // statistics, the clusters' table, the sorted translucency's figures, the clouds' maps, the
    // light grid, the translucent light volume's table, the global field's page statistics, the two
    // atlases and the overlay they share, the surface atlas's and the probes' views.
    name: 'the debug views over the image',
    under: [
      'sdk-browser/src/modules/instruments/',
      'sdk-browser/src/lighting/shadows/pagedShadow/debug/casterBounds.js',
      'sdk-browser/src/lighting/shadows/pagedShadow/debug/casterColor.js',
      'sdk-browser/src/lighting/shadows/pagedShadow/debug/clipmapStats.js',
      'sdk-browser/src/lighting/shadows/pagedShadow/debug/clipmapVirtual.js',
      'sdk-browser/src/lighting/shadows/pagedShadow/debug/clusterStats.js',
      'sdk-browser/src/blend/oit/oitDebugView.js',
      'sdk-browser/src/frame/render/encodeCloudShadowDebug.js',
      'sdk-browser/src/modules/sky/clouds/shadowDebugWgsl.js',
      'sdk-browser/src/lighting/tiles/debug/',
      'sdk-browser/src/lighting/translucency/debug.js',
      'sdk-browser/src/lighting/distanceField/debug/',
      'sdk-browser/src/lighting/rectLightAtlas/debug.js',
      'sdk-browser/src/lighting/rectLightAtlas/debugWgsl.js',
      'sdk-browser/src/lighting/lightProfile/debug.js',
      'sdk-browser/src/lighting/lightProfile/debugWgsl.js',
      'sdk-browser/src/lighting/debugOverlay.js',
      'sdk-browser/src/lighting/surfaceAtlas/sceneDebug/',
    ],
    // Their row and what decides it, which the renderer reads while the code is absent
    // (`modules/instruments/engine.ts`, `wanted.ts`), with the surface atlas's and the probes'
    // choices of a view it reads (`views.ts`, `probeTables.ts`), which the cache's own upkeep and
    // its scene trace read too, through the row's door (`wanted.ts`); the eye's mark the lights draw
    // (`eyeMarker.ts`); and the lines' sink the translucent light volume's spheres, drawn into the lit
    // image, write through (`gpuLines.ts`). The shadow maps' views of what the projection drew
    // (`modules/shadows/pagedShadow/debug/visualizeView.ts`) are no part of the group: a census shape
    // draws one. And the world's gate on their images, which the core holds and the row and the
    // read sides that work for the views read (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/instruments/world/gate.js',
      'sdk-browser/src/modules/instruments/engine.js',
      'sdk-browser/src/modules/instruments/wanted.js',
      'sdk-browser/src/lighting/surfaceAtlas/sceneDebug/views.js',
      'sdk-browser/src/lighting/surfaceAtlas/sceneDebug/probeTables.js',
      'sdk-browser/src/lighting/surfaceAtlas/sceneDebug/eyeMarker.js',
      'sdk-browser/src/lighting/surfaceAtlas/sceneDebug/gpuLines.js',
    ],
  },
  {
    // The material graph's compiler, fetched with its family (`materials/graph/graphCode.ts`) by the
    // first session whose scene holds a graph, and by the first graph that joins one later: the
    // compile, its nodes and its checks, and the core's checks and flattening of a graph, which no
    // other part of the renderer runs. What the passes read of a compiled graph is no part of it
    // (`uses.ts`, `programText.ts`, `blendFields.ts`, `sceneTextures.ts`, `kept.ts`), nor the one
    // door the passes compile through (`graphCompiler.ts`).
    name: 'the material graph compiler',
    under: [
      'sdk-browser/src/materials/graph/arith.js',
      'sdk-browser/src/materials/graph/choose.js',
      'sdk-browser/src/materials/graph/closureBlend.js',
      'sdk-browser/src/materials/graph/compile.js',
      'sdk-browser/src/materials/graph/compileOnce.js',
      'sdk-browser/src/materials/graph/emitter.js',
      'sdk-browser/src/materials/graph/fold.js',
      'sdk-browser/src/materials/graph/graphCheck.js',
      'sdk-browser/src/materials/graph/graphCode.js',
      'sdk-browser/src/materials/graph/graphCost.js',
      'sdk-browser/src/materials/graph/layout.js',
      'sdk-browser/src/materials/graph/nodes',
      'sdk-browser/src/materials/graph/program.js',
      'sdk-browser/src/materials/graph/state.js',
      'sdk-browser/src/materials/graph/translate.js',
      'sdk-browser/src/materials/graph/vector.js',
      'sdk-browser/src/materials/graph/wgslCount.js',
      'sdk-core/src/world/material/graph/flatten.js',
      'sdk-core/src/world/material/graph/validate.js',
    ],
    held: [],
  },
  // The groups of the modules that light the image (`./not-in-renderer-lighting.ts`).
  ...NOT_IN_RENDERER_LIGHTING,
]
