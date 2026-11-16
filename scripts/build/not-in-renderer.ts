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
    under: ['sdk-browser/src/modules/ambientOcclusion/', 'sdk-browser/src/hair/skyAoPass.js'],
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
    // The hair strands' passes, fetched with their family (`hair/hairCode.ts`) by the first image of
    // a session whose cache carries strands while they are on: their scene, views, visibility,
    // lighting, composition, shadow over the surfaces, debug views and their programs.
    name: 'the hair strands',
    under: ['sdk-browser/src/hair/'],
    // Their row of the pass slots and its rule (`engine.ts`, `wanted.ts`) and the call their code
    // lends the shadow maps' projection (`surfaceShadowLent.ts`); and the read side the renderer's
    // own passes bind over a drawn view of the strands: the words of their visibility, the tiles'
    // pixel, the image's block, the voxels' texts a trace marches them by and the limits those
    // texts are laid by, which the shadow maps' marking and projection, the light that bounces, the
    // sky light's trace and the temporal pass compile (`view/engine.ts`, `visibility/engine.ts`);
    // and the debug lines every instrument draws its text with (`debugLines/engine.ts`).
    held: [
      'sdk-browser/src/hair/engine.js',
      'sdk-browser/src/hair/wanted.js',
      'sdk-browser/src/hair/surfaceShadowLent.js',
      'sdk-browser/src/hair/visibilityMath.js',
      'sdk-browser/src/hair/tilesWgsl.js',
      'sdk-browser/src/hair/imageBlock.js',
      'sdk-browser/src/hair/voxelWgsl.js',
      'sdk-browser/src/hair/voxelTraversalWgsl.js',
      'sdk-browser/src/hair/voxelRasterWgsl.js',
      'sdk-browser/src/hair/voxelMipWgsl.js',
      'sdk-browser/src/hair/voxelMath.js',
      'sdk-browser/src/hair/boundsWgsl.js',
      'sdk-browser/src/hair/macroGroups.js',
      'sdk-browser/src/hair/ribbonWgsl.js',
      'sdk-browser/src/hair/ribbonCorners.js',
      'sdk-browser/src/hair/materialMath.js',
      'sdk-browser/src/hair/deepShadowMath.js',
      'sdk-browser/src/hair/debugLinesPass.js',
      'sdk-browser/src/hair/debugLinesWgsl.js',
    ],
  },
]
