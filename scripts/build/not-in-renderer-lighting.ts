// The sources the renderer must never hold that are one lighting module's code
// (`NOT_IN_RENDERER_LIGHTING`), group by group: `NOT_IN_RENDERER` (`not-in-renderer.ts`) takes them
// in among its own groups, which `coreSources` checks the renderer's files against.
import type { NotInCore } from './not-in-core.ts'

/** The groups of the modules that light the image behind the renderer's pass slots — the ambient
 *  occlusion, the sampled lighting, the fog, the translucent light volume, the cube
 *  captures, the traced reflections, the automatic exposure, the light that bounces, the shadows, the sky —, each with its folders and the files of it the renderer holds
 *  all the same (`NotInCore`). */
export const NOT_IN_RENDERER_LIGHTING: readonly NotInCore[] = [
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
    // ray-traced rays, for which the surface atlas's lighting keeps the scene trace
    // (`rayTraced/rayTracedAoGate.ts`): settings read, no pass; and the world's gate on its images,
    // which the core holds and the row reads (`world/gate.ts`). The format of the stand-in the
    // lighting binds in its place is the lighting's (`lighting/deferred/ambientOcclusionWgsl.ts`).
    held: [
      'sdk-browser/src/modules/ambientOcclusion/world/gate.js',
      'sdk-browser/src/modules/ambientOcclusion/engine.js',
      'sdk-browser/src/modules/ambientOcclusion/wanted.js',
      'sdk-browser/src/modules/ambientOcclusion/rayTraced/rayTracedAoGate.js',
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
    // (`sampledOutputs.ts`), none while it is absent: settings read and records kept, no pass; and
    // the world's gate on its images, which the core holds and the row reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/sampledLights/world/gate.js',
      'sdk-browser/src/modules/sampledLights/engine.js',
      'sdk-browser/src/modules/sampledLights/wanted.js',
      'sdk-browser/src/modules/sampledLights/sampledRead.js',
      'sdk-browser/src/modules/sampledLights/sampledOutputs.js',
      'sdk-browser/src/modules/sampledLights/debug/modes.js',
      'sdk-browser/src/modules/sampledLights/debug/casters/castersGate.js',
    ],
  },
  {
    // The volumetric fog's and the fog spheres' own passes, fetched with their family
    // (`modules/fog/fogCode.ts`) by the first image of a session whose scene's fog builds a volume or
    // that holds a fog sphere: the volume, its lights, static and traced terms, voxelisation
    // and sun light pattern, the local volumes' plan, lists and sky term, and their programs. What
    // the lighting, the transparents, the sky, the water and the other modules bind whatever the fog
    // does is no part of it (`lighting/fog/`, `frame/render/encodeFogVolume.ts`, `fogSphereGpu.ts`).
    name: 'the fog',
    under: ['sdk-browser/src/modules/fog/'],
    // Their row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`: the scene's fog, the settings and the scene's local volumes read, no
    // pass), the call their code lends the renderer's encode of the fog as it loads
    // (`volumeLent.ts`), and the world's gate on their images, which the core holds and the row and
    // the renderer's fog settings read (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/fog/world/gate.js',
      'sdk-browser/src/modules/fog/engine.js',
      'sdk-browser/src/modules/fog/volumeLent.js',
    ],
  },
  {
    // The translucent light volume's own passes, fetched with their family
    // (`modules/translucentLightVolume/translucentLightVolumeCode.ts`) by the first image of a session whose
    // blended surfaces are lit from it, or by such layers as they join: the volume's GPU work, its
    // injection, filters and marks' passes, the cascades' placement, the spheres of its debug view,
    // and their programs. What the blends, the debug views and the other passes bind whatever the
    // volume does is no part of it (`lighting/translucency/`: the read side, the read, mode and mark
    // programs' text, the layout, the frame's harmonics, the debug table).
    name: 'the translucent light volume',
    under: ['sdk-browser/src/modules/translucentLightVolume/'],
    // Their row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`engine.ts`: the scene's blend programs and the settings read, no pass), the call
    // their code lends the renderer's light step as it loads (`marksLent.ts`), and the fetch of
    // their code for the blended layers about to join (`ahead.ts`), and the world's gate on their
    // images, which the core holds and the row reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/translucentLightVolume/world/gate.js',
      'sdk-browser/src/modules/translucentLightVolume/engine.js',
      'sdk-browser/src/modules/translucentLightVolume/marksLent.js',
      'sdk-browser/src/modules/translucentLightVolume/ahead.js',
    ],
  },
  {
    // The cube captures' passes, fetched with their family
    // (`modules/cubeCaptures/cubeCapturesCode.ts`) by the first image of a session whose
    // scene holds a capture while the settings make them: the captures made and kept, their
    // schedule, records, targets and programs, the diffuse light of a cube, how a run ends, the look
    // at an image submitted and the start of the one due. What the lighting binds whatever the
    // captures do is no part of it (`lighting/cubeCapture/`: the read set and its stand-in, the
    // composite's and the local light's program text, the layout), nor the runtime's held captures
    // (`frame/render/cubeCaptureState.ts`).
    name: 'the cube captures',
    under: ['sdk-browser/src/modules/cubeCaptures/'],
    // Their row of the pass slots and what decides it, with the page's ask to capture again, which
    // the renderer reads while the code is absent (`engine.ts`: the scene's store and the settings
    // read, no pass), the calls their code lends the sky light step as it loads
    // (`capturesLent.ts`), and the world's gate on their images, which the core holds and the row
    // reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/cubeCaptures/world/gate.js',
      'sdk-browser/src/modules/cubeCaptures/engine.js',
      'sdk-browser/src/modules/cubeCaptures/capturesLent.js',
    ],
  },
  {
    // The traced reflections' trace, fetched with its family (`modules/reflections/reflectionsCode.ts`)
    // as a session's preparation starts: the trace's kernels and their following of the surface
    // atlas's light format, its encode, groups and stages, the scene stage's hardware twin, the
    // meshes' fields stage, the hit shading's own passes, the probe cache's stage, the
    // accumulation and the last filter, and the see-through surfaces drawn by rays. What the
    // lighting, the view probes, the forward programs and the debug views read of a view's
    // reflection whatever the trace does is no part of it (`lighting/reflections/`: the view, its
    // target, lit image, front layer, grids and the trace's state, the march's, sample's, reach's
    // and resolve's texts).
    name: 'the traced reflections',
    under: ['sdk-browser/src/modules/reflections/'],
    // Their row of the pass slots, what decides it (`wanted.js`: the view and the settings read) and
    // the reading of their code once its family arrived, which the renderer calls where it called it
    // before (`engine.js`): no pass; and the world's gate on their
    // images, which the core holds and the row, the reading of the code and the reflections'
    // settings reader read (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/reflections/world/gate.js',
      'sdk-browser/src/modules/reflections/engine.js',
      'sdk-browser/src/modules/reflections/wanted.js',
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
    // (`post/exposure/frame.ts`, `exposureMeasured`), the measure its code lends the view's meter as
    // it loads (`meter/lent.ts`, read through `meter/engine.ts`, which only re-exports it), and the
    // world's gate on its images, which the core holds and the row reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/autoExposure/world/gate.js',
      'sdk-browser/src/modules/autoExposure/engine.js',
      'sdk-browser/src/modules/autoExposure/meter/lent.js',
    ],
  },
  {
    // The light that bounces, fetched with its family (`modules/bounce/bounceCode.ts`) as a
    // session's preparation starts where an image would run it: the probes and their pool, the
    // probe cache and its hit shading, the view probes' kernels, passes and views, the
    // diffuse grid, the resampled gather, the translucent light volume's making and its own cache,
    // and their programs. What the lighting, the blends, the fog, the reflections and the debug views
    // read of it whatever it does is no part of it (`lighting/bounce/`: the settings, the rules of
    // what casts, the marks' shapes, the words the lighting reads and the sky light's stand-in, the
    // view probes' store and stand-ins, the holds' releases; `lighting/translucentBounce/`: the
    // volume's texture or its stand-in, its layout, settings and read texts).
    name: 'the light that bounces',
    under: ['sdk-browser/src/modules/bounce/'],
    // Its row of the pass slots, what decides it and the reading of its code once its family
    // arrived, which the renderer calls where it called it before (`engine.js`): the settings read,
    // no pass; and the world's gate on its images, which the core holds and the session's word on
    // the bounce, the row and the reading of the code read (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/bounce/world/gate.js',
      'sdk-browser/src/modules/bounce/engine.js',
    ],
  },
  {
    // The shadows, fetched with their family (`modules/shadows/shadowsCode.ts`) as a session's
    // preparation starts where a light takes a shadow: the shadow maps — their plan, pool, marking,
    // raster, projection, denoise, views and frame end —, the classic atlas and the field shadows,
    // the capsule, contact, first-person, per-object and ray-traced shadows, and their programs.
    // What the lighting, the blends, the water, the strands and the debug views read of them
    // whatever they draw is no part of them (`lighting/shadows/`: the gates, the maps' settings,
    // layouts, bytes and texts, the masks' formats, the casters of the per-object shadows, the held
    // states' releases; `lighting/bodyShadows/`, `lighting/contactShadow/`).
    name: 'the shadows',
    under: ['sdk-browser/src/modules/shadows/'],
    // Their row of the pass slots, the fetch of their code and the reading of it once its family
    // arrived, which the renderer calls where it called it before (`engine.js`): the settings read,
    // no pass; and the world's gate on their images, which the core holds and the frame's one gate
    // on the shadows reads (`world/gate.ts`).
    held: [
      'sdk-browser/src/modules/shadows/world/gate.js',
      'sdk-browser/src/modules/shadows/engine.js',
    ],
  },
  {
    // The sky, fetched with its family (`modules/sky/skyCode.ts`) as a session's preparation starts
    // where its module runs, or by the first image after it is turned on: the sky light's capture,
    // the clouds and their shadow maps, the backdrop and the sky meshes' capture, and their
    // programs. The atmosphere, the light shafts and the sky pass's surfaces, which a world whose
    // sky is off draws all the same, are no part of it (`lighting/atmosphere/`,
    // `lighting/lightShafts/`, `frame/render/encodeSkyPass.ts`).
    name: 'the sky',
    under: ['sdk-browser/src/modules/sky/'],
    // Its row of the pass slots, the fetch of its code, the word kept for it and the reading of it
    // once its family arrived, which the renderer calls where it called it before (`engine.js`,
    // the word and the reading kept in `given.js`); the world's gate on its images, which the core holds and the row reads (`world/gate.js`);
    // the sun its start makes among the world's lights, which the core holds too
    // (`world/skyLights.js`); whether its parts are shown, which every reader of them consults
    // (`shown.js`); and the read side every lit pass, ray, cache and blend binds whatever the
    // module says — the sky light's read, layout, cube texts and stand-in, the `ambientCubemap`
    // setting's cube and its half-float, turn and peak and the steps of that cube work a barrier
    // waits on (`skyLight/`), the blends' read of the clouds and the fog's stand-in for them, with
    // the layouts and modes they name (`clouds/`).
    held: [
      'sdk-browser/src/modules/sky/world/gate.js',
      'sdk-browser/src/modules/sky/world/skyLights.js',
      'sdk-browser/src/modules/sky/engine.js',
      'sdk-browser/src/modules/sky/given.js',
      'sdk-browser/src/modules/sky/shown.js',
      'sdk-browser/src/modules/sky/skyLight/read.js',
      'sdk-browser/src/modules/sky/skyLight/layout.js',
      'sdk-browser/src/modules/sky/skyLight/cubeWgsl.js',
      'sdk-browser/src/modules/sky/skyLight/occlusionWgsl.js',
      'sdk-browser/src/modules/sky/skyLight/standIn.js',
      'sdk-browser/src/modules/sky/skyLight/cubemap.js',
      'sdk-browser/src/modules/sky/skyLight/cubeHalf.js',
      'sdk-browser/src/modules/sky/skyLight/cubeHalfWgsl.js',
      'sdk-browser/src/modules/sky/skyLight/cubeTurn.js',
      'sdk-browser/src/modules/sky/skyLight/cubePeak.js',
      'sdk-browser/src/modules/sky/skyLight/cubePeakOwners.js',
      'sdk-browser/src/modules/sky/skyLight/cubePeakWgsl.js',
      'sdk-browser/src/modules/sky/skyLight/cubeFloatUpload.js',
      'sdk-browser/src/modules/sky/skyLight/cubeSteps.js',
      'sdk-browser/src/modules/sky/clouds/translucentRead.js',
      'sdk-browser/src/modules/sky/clouds/cloudFogStandIn.js',
      'sdk-browser/src/modules/sky/clouds/reconstructLayout.js',
      'sdk-browser/src/modules/sky/clouds/cloudModes.js',
      'sdk-browser/src/modules/sky/clouds/traceLayout.js',
      'sdk-browser/src/modules/sky/clouds/traceOptions.js',
    ],
  },
]
