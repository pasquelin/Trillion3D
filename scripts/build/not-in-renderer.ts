// The sources the renderer must never hold (`NOT_IN_RENDERER`): the code of a drawing module moved
// behind the renderer's pass slots (`packages/sdk-browser/src/frame/slots/`), fetched with its own
// family by the first image that wants it. `coreSources` checks the renderer's files — its family's
// chunk and every chunk it imports statically, what any page that draws downloads — against it as it
// checks the core's (`scripts/check/check-bundle-size.ts`).
import type { NotInCore } from './not-in-core.ts'

export const NOT_IN_RENDERER: readonly NotInCore[] = [
  {
    // The ambient occlusion, fetched with its family (`modules/ambientOcclusion/aoCode.ts`); its sky
    // occlusion of the strands, which its passes alone draw, with it.
    name: 'the ambient occlusion',
    under: [
      'sdk-browser/src/modules/ambientOcclusion/',
      'sdk-browser/src/modules/hair/skyAoPass.js',
    ],
    // Its row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`modules/ambientOcclusion/engine.ts`, `wanted.ts`), and whether an image casts its
    // ray-traced rays, for which the surface cache's lighting keeps the scene trace
    // (`rayTraced/rayTracedAoGate.ts`): settings read, no pass. The format of the stand-in the
    // lighting binds in its place is the lighting's (`lighting/deferred/ambientOcclusionWgsl.ts`).
    held: [
      'sdk-browser/src/modules/ambientOcclusion/engine.js',
      'sdk-browser/src/modules/ambientOcclusion/wanted.js',
      'sdk-browser/src/modules/ambientOcclusion/rayTraced/rayTracedAoGate.js',
    ],
  },
  {
    // The path tracer, fetched with its family (`modules/pathTracing/pathTracingCode.ts`): its traced
    // image, its denoiser, its tables, clouds and air, and their programs.
    name: 'the path tracer',
    under: ['sdk-browser/src/modules/pathTracing/'],
    // Its row of the pass slots and the word that decides it, which the renderer reads while the
    // code is absent (`engine.ts`, `enabled.ts`): a word read, no pass.
    held: [
      'sdk-browser/src/modules/pathTracing/engine.js',
      'sdk-browser/src/modules/pathTracing/enabled.js',
    ],
  },
  {
    // The heterogeneous volumes, fetched with their family (`modules/volumes/volumesCode.ts`) by the
    // first image whose session holds a volume its module draws.
    name: 'the heterogeneous volumes',
    under: ['sdk-browser/src/modules/volumes/'],
    // Their row of the pass slots and what decides it (`engine.ts`, `wanted.ts`), and the read side
    // the renderer's own programs bind: the camera's beer map and its stand-in, the lit passes' read
    // of their shadows, and the shader text both read.
    held: [
      'sdk-browser/src/modules/volumes/engine.js',
      'sdk-browser/src/modules/volumes/wanted.js',
      'sdk-browser/src/modules/volumes/cameraMap.js',
      'sdk-browser/src/modules/volumes/cameraReadWgsl.js',
      'sdk-browser/src/modules/volumes/beerShadowReadWgsl.js',
      'sdk-browser/src/modules/volumes/beerShadowMapWgsl.js',
      'sdk-browser/src/modules/volumes/liveShadingWgsl.js',
      'sdk-browser/src/modules/volumes/intersectAabbWgsl.js',
      'sdk-browser/src/modules/volumes/volumeShadowRead.js',
      'sdk-browser/src/modules/volumes/volumetricShadow/avsmReadWgsl.js',
      'sdk-browser/src/modules/volumes/volumetricShadow/avsmWgsl.js',
    ],
  },
  {
    // The decals, fetched with their family (`modules/decals/decalCode.ts`) by the first image of a
    // session whose scene holds one while their module runs: their passes, programs and uniforms.
    name: 'the decals',
    under: ['sdk-browser/src/modules/decals/'],
    // Their row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`, `wanted.ts`): the scene's store and the module's word read, no pass.
    held: ['sdk-browser/src/modules/decals/engine.js', 'sdk-browser/src/modules/decals/wanted.js'],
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
    // pass.
    held: [
      'sdk-browser/src/modules/subsurface/engine.js',
      'sdk-browser/src/modules/subsurface/wanted.js',
    ],
  },
  {
    // The sampled lighting, fetched with its family (`modules/sampledLights/sampledLightsCode.ts`)
    // by the first image its module lights: its passes, their programs, the views' histories and
    // the debug views. What the lighting compiles of it whatever the module says is no part of it
    // (`lighting/lightSampling/`).
    name: 'the sampled lighting',
    under: ['sdk-browser/src/modules/sampledLights/'],
    // Its row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`, `wanted.ts`): its settings read through the module's word and what the
    // frame decides from them (`sampledRead.ts`, the debug views' modes and the shadow caster views'
    // rays), and what its code leaves the other owners and lends them as it loads
    // (`sampledOutputs.ts`), none while it is absent: settings read and records kept, no pass.
    held: [
      'sdk-browser/src/modules/sampledLights/engine.js',
      'sdk-browser/src/modules/sampledLights/wanted.js',
      'sdk-browser/src/modules/sampledLights/sampledRead.js',
      'sdk-browser/src/modules/sampledLights/sampledOutputs.js',
      'sdk-browser/src/modules/sampledLights/debug/modes.js',
      'sdk-browser/src/modules/sampledLights/debug/casters/castersGate.js',
    ],
  },
  {
    // The volumetric fog's and the local fog volumes' own passes, fetched with their family
    // (`modules/fog/fogCode.ts`) by the first image of a session whose scene's fog builds a volume or
    // that holds a local fog volume: the volume, its lights, static and traced terms, voxelisation
    // and sun light function, the local volumes' plan, lists and sky term, and their programs. What
    // the lighting, the transparents, the sky, the water and the other modules bind whatever the fog
    // does is no part of it (`lighting/fog/`, `frame/render/encodeFogVolume.ts`, `localFogGpu.ts`).
    name: 'the fog',
    under: ['sdk-browser/src/modules/fog/'],
    // Their row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`: the scene's fog, the settings and the scene's local volumes read, no
    // pass), and the call their code lends the renderer's encode of the fog as it loads
    // (`volumeLent.ts`).
    held: ['sdk-browser/src/modules/fog/engine.js', 'sdk-browser/src/modules/fog/volumeLent.js'],
  },
  {
    // The translucency lighting volume's own passes, fetched with their family
    // (`modules/translucencyVolume/translucencyVolumeCode.ts`) by the first image of a session whose
    // blended surfaces are lit from it, or by such layers as they join: the volume's GPU work, its
    // injection, filters and marks' passes, the cascades' placement, the spheres of its debug view,
    // and their programs. What the blends, the debug views and the other passes bind whatever the
    // volume does is no part of it (`lighting/translucency/`: the read side, the read, mode and mark
    // programs' text, the layout, the frame's harmonics, the debug table).
    name: 'the translucency lighting volume',
    under: ['sdk-browser/src/modules/translucencyVolume/'],
    // Their row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`: the scene's blend programs and the settings read, no pass), the call
    // their code lends the renderer's light step as it loads (`marksLent.ts`), and the fetch of
    // their code for the blended layers about to join (`ahead.ts`).
    held: [
      'sdk-browser/src/modules/translucencyVolume/engine.js',
      'sdk-browser/src/modules/translucencyVolume/marksLent.js',
      'sdk-browser/src/modules/translucencyVolume/ahead.js',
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
    // blend programs read, no pass.
    held: ['sdk-browser/src/modules/sortedTranslucency/engine.js'],
  },
  {
    // The reflection captures' passes, fetched with their family
    // (`modules/reflectionCaptures/reflectionCapturesCode.ts`) by the first image of a session whose
    // scene holds a capture while the settings make them: the captures made and kept, their
    // schedule, records, targets and programs, the diffuse light of a cube, how a run ends, the look
    // at an image submitted and the start of the one due. What the lighting binds whatever the
    // captures do is no part of it (`lighting/reflectionCapture/`: the read set and its stand-in, the
    // composite's and the local light's program text, the layout), nor the runtime's held captures
    // (`frame/render/reflectionCaptureState.ts`).
    name: 'the reflection captures',
    under: ['sdk-browser/src/modules/reflectionCaptures/'],
    // Their row of the pass slots and what decides it, with the page's ask to capture again, which
    // the renderer reads while the code is absent (`engine.ts`: the scene's store and the settings
    // read, no pass), and the calls their code lends the sky light step as it loads
    // (`capturesLent.ts`).
    held: [
      'sdk-browser/src/modules/reflectionCaptures/engine.js',
      'sdk-browser/src/modules/reflectionCaptures/capturesLent.js',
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
    // scene's store read, no pass).
    held: ['sdk-browser/src/modules/planarReflections/engine.js'],
  },
  {
    // The single-layer water's passes and their own programs, fetched with its family
    // (`modules/water/passes/waterCode.ts`) by the first image that may draw water, and the shadows'
    // runs over the water's tiles, which its passes alone call: the sun projected onto the water and
    // the classic distance-field cascade traced on its depth.
    name: 'the single-layer water',
    under: [
      'sdk-browser/src/modules/water/passes/',
      'sdk-browser/src/lighting/shadows/vsm/frame/vsmWaterSun.js',
      'sdk-browser/src/lighting/shadows/vsm/projection/waterSunProjection.js',
      'sdk-browser/src/lighting/shadows/classic/fieldShadow/fieldShadowWater.js',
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
    // sky light's trace and the temporal pass compile (`view/engine.ts`, `visibility/engine.ts`);
    // and the debug lines every instrument draws its text with (`debugLines/engine.ts`).
    held: [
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
      'sdk-browser/src/modules/hair/ribbonWgsl.js',
      'sdk-browser/src/modules/hair/ribbonCorners.js',
      'sdk-browser/src/modules/hair/materialMath.js',
      'sdk-browser/src/modules/hair/deepShadowMath.js',
      'sdk-browser/src/modules/hair/debugLinesPass.js',
      'sdk-browser/src/modules/hair/debugLinesWgsl.js',
    ],
  },
  {
    // The automatic exposure's measure, fetched with its family
    // (`modules/autoExposure/autoExposureCode.ts`) by the first image whose exposure is measured:
    // the histogram's and the basic method's programs, setup, texts and pass, the measure's buffers,
    // its uniform's writer, its readback and the metering mask's texture. What the composition, the
    // finishing and the lit passes read of the exposure whatever the measure does is no part of it
    // (`post/exposure/`: the meter's exposure buffer, the held exposure, the pre-exposure).
    name: 'the automatic exposure',
    under: ['sdk-browser/src/modules/autoExposure/'],
    // Its row of the pass slots (`engine.ts`), whose rule is the renderer's exposure's
    // (`post/exposure/frame.ts`, `exposureMeasured`), and the measure its code lends the view's
    // meter as it loads (`meter/engine.ts`, `meter/lent.ts`).
    held: [
      'sdk-browser/src/modules/autoExposure/engine.js',
      'sdk-browser/src/modules/autoExposure/meter/engine.js',
      'sdk-browser/src/modules/autoExposure/meter/lent.js',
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
    // (`lent.ts`, the shadow maps' door `shadows/engine.ts`).
    held: [
      'sdk-browser/src/modules/displacement/engine.js',
      'sdk-browser/src/modules/displacement/wanted.js',
      'sdk-browser/src/modules/displacement/lent.js',
      'sdk-browser/src/modules/displacement/shadows/engine.js',
    ],
  },
  {
    // The debug views drawn over the composed image that belong to no module behind a row of its
    // own, fetched with their family (`modules/instruments/debugViewsCode.ts`) by the first image that
    // asks one: the shadow casters' boxes and colours, the clipmap in virtual space and its
    // statistics, the clusters' table, the sorted translucency's figures, the clouds' maps, the
    // light grid, the translucency volume's table, the global field's page statistics, the two
    // atlases and the overlay they share, the surface cache's and the probes' views.
    name: 'the debug views over the image',
    under: [
      'sdk-browser/src/modules/instruments/',
      'sdk-browser/src/lighting/shadows/vsm/debug/casterBounds.js',
      'sdk-browser/src/lighting/shadows/vsm/debug/casterColor.js',
      'sdk-browser/src/lighting/shadows/vsm/debug/clipmapStats.js',
      'sdk-browser/src/lighting/shadows/vsm/debug/clipmapVirtual.js',
      'sdk-browser/src/lighting/shadows/vsm/debug/clusterStats.js',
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
      'sdk-browser/src/lighting/surfaceCache/sceneDebug/',
    ],
    // Their row and what decides it, which the renderer reads while the code is absent
    // (`modules/instruments/engine.ts`, `wanted.ts`), with the surface cache's and the probes'
    // choices of a view it reads (`views.ts`, `probeTables.ts`), which the cache's own upkeep and
    // its scene trace read too (`hardware/wants.ts`); the eye's mark the lights draw
    // (`eyeMarker.ts`); and the lines' sink the translucency volume's spheres, drawn into the lit
    // image, write through (`gpuLines.ts`). The shadow maps' views of what the projection drew
    // (`lighting/shadows/vsm/debug/visualizeView.ts`) are no part of the group: a census shape
    // draws one.
    held: [
      'sdk-browser/src/modules/instruments/engine.js',
      'sdk-browser/src/modules/instruments/wanted.js',
      'sdk-browser/src/lighting/surfaceCache/sceneDebug/views.js',
      'sdk-browser/src/lighting/surfaceCache/sceneDebug/probeTables.js',
      'sdk-browser/src/lighting/surfaceCache/sceneDebug/hardware/wants.js',
      'sdk-browser/src/lighting/surfaceCache/sceneDebug/eyeMarker.js',
      'sdk-browser/src/lighting/surfaceCache/sceneDebug/gpuLines.js',
    ],
  },
]
