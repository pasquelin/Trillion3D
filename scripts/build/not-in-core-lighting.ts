// The sources the core must never hold that are one lighting module's (`NOT_IN_CORE_LIGHTING`),
// group by group: `NOT_IN_CORE_MODULES` (`not-in-core-modules.ts`) takes them in among the
// modules' groups, which `coreSources` (`core-sources.ts`) checks the core against.
import type { NotInCore } from './not-in-core.ts'

/** The groups of the modules that light the image — the sampled lighting, the ambient occlusion,
 *  the fog, the translucency lighting volume, the reflection captures, the planar reflections, the
 *  traced reflections, the light that bounces, the light profiles, the
 *  light functions, the automatic exposure, the rect light pictures, the baked light —, each with
 *  its folders and the files of it the core holds all the same (`NotInCore`). */
export const NOT_IN_CORE_LIGHTING: readonly NotInCore[] = [
  {
    // The sampled lighting: its row, its read side, its passes, their programs, the views'
    // histories and the debug views, fetched with the renderer and its family by the first image
    // its module lights.
    name: 'the sampled lighting',
    under: ['sdk-browser/src/modules/sampledLights/', 'sdk-core/src/modules/sampledLights/'],
    // The module's price, which the core reads through its light doors
    // (`modules/sampledLights/world/engine.ts`, `sdk-core/src/modules/sampledLights/engine.ts`):
    // the world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/sampledLights/world/gate.js',
      'sdk-core/src/modules/sampledLights/descriptor.js',
    ],
  },
  {
    // The ambient occlusion: its row, its passes, their programs and the views' state, fetched
    // with the renderer and its family by the first image that may draw it while its module runs.
    name: 'the ambient occlusion',
    under: ['sdk-browser/src/modules/ambientOcclusion/', 'sdk-core/src/modules/ambientOcclusion/'],
    // The module's price, which the core reads through its light doors
    // (`modules/ambientOcclusion/world/engine.ts`,
    // `sdk-core/src/modules/ambientOcclusion/engine.ts`): the world's gate on its images, which its
    // life (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/ambientOcclusion/world/gate.js',
      'sdk-core/src/modules/ambientOcclusion/descriptor.js',
    ],
  },
  {
    // The volumetric fog and the local fog volumes: their row, their passes, their programs and the
    // views' volumes, fetched with the renderer and their family by the first image of a session
    // whose fog builds a volume or that holds a local fog volume while their module runs.
    name: 'the fog',
    under: ['sdk-browser/src/modules/fog/', 'sdk-core/src/modules/fog/'],
    // The module's price, which the core reads through its light doors
    // (`modules/fog/world/engine.ts`, `sdk-core/src/modules/fog/engine.ts`): the world's gate on
    // its images and its one reading, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: ['sdk-browser/src/modules/fog/world/gate.js', 'sdk-core/src/modules/fog/descriptor.js'],
  },
  {
    // The translucency lighting volume: its row, its passes, its programs and the views' volumes,
    // fetched with the renderer and their family by the first image of a session whose blended
    // surfaces are lit from it, or by such layers as they join, while their module runs.
    name: 'the translucency lighting volume',
    under: [
      'sdk-browser/src/modules/translucencyVolume/',
      'sdk-core/src/modules/translucencyVolume/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/translucencyVolume/world/engine.ts`, `sdk-core/src/modules/translucencyVolume/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/translucencyVolume/world/gate.js',
      'sdk-core/src/modules/translucencyVolume/descriptor.js',
    ],
  },
  {
    // The reflection captures: their row, their passes, their programs and the captures a runtime
    // holds, fetched with the renderer and their family by the first image of a session whose scene
    // holds a capture, while their module runs.
    name: 'the reflection captures',
    under: [
      'sdk-browser/src/modules/reflectionCaptures/',
      'sdk-core/src/modules/reflectionCaptures/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/reflectionCaptures/world/engine.ts`, `sdk-core/src/modules/reflectionCaptures/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/reflectionCaptures/world/gate.js',
      'sdk-core/src/modules/reflectionCaptures/descriptor.js',
    ],
  },
  {
    // The planar reflections: their row, their mirrored views, their programs and the images a
    // runtime holds, fetched with the renderer and their family by the first image of a session
    // whose scene holds one, while their module runs.
    name: 'the planar reflections',
    under: [
      'sdk-browser/src/modules/planarReflections/',
      'sdk-core/src/modules/planarReflections/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/planarReflections/world/engine.ts`, `sdk-core/src/modules/planarReflections/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/planarReflections/world/gate.js',
      'sdk-core/src/modules/planarReflections/descriptor.js',
    ],
  },
  {
    // The traced reflections: their row, their trace's kernels, encode, groups and stages, the
    // see-through surfaces drawn by rays, fetched with the renderer and their family by the first
    // image of a session, while their module runs.
    name: 'the traced reflections',
    under: ['sdk-browser/src/modules/reflections/', 'sdk-core/src/modules/reflections/'],
    // The module's price, which the core reads through its light doors
    // (`modules/reflections/world/engine.ts`, `sdk-core/src/modules/reflections/engine.ts`): the
    // world's gate on its images and its one reading, which its life (`session/world/slotLife.ts`)
    // turns and the reflections' settings reader folds in, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/reflections/world/gate.js',
      'sdk-core/src/modules/reflections/descriptor.js',
    ],
  },
  {
    // The light that bounces: its row, the probes and their pool, the radiance cache, the screen
    // probes' kernels and passes, the irradiance field, the reservoir gather and the translucency
    // volume's making, fetched with the renderer and their family as a session that bounces is
    // prepared, while their module runs.
    name: 'the light that bounces',
    under: ['sdk-browser/src/modules/bounce/', 'sdk-core/src/modules/bounce/'],
    // The module's price, which the core reads through its light doors
    // (`modules/bounce/world/engine.ts`, `sdk-core/src/modules/bounce/engine.ts`): the world's gate
    // on its images and its one reading, which its life (`session/world/slotLife.ts`) turns and the
    // session's word on the bounce folds in, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/bounce/world/gate.js',
      'sdk-core/src/modules/bounce/descriptor.js',
    ],
  },
  {
    // The light profiles: their atlas, its slots, resampling and sync and the frame's step over it,
    // fetched with the renderer, whose frame fills the atlas; the reader of the cache's profile files,
    // the session's; the IES reader, the `lightProfile` family a page's `loader.lightProfile` fetches.
    name: 'the light profiles',
    under: ['sdk-browser/src/modules/lightProfiles/', 'sdk-core/src/modules/lightProfiles/'],
    // The module's price, which the core reads through its light doors
    // (`modules/lightProfiles/world/engine.ts`, `sdk-core/src/modules/lightProfiles/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/lightProfiles/world/gate.js',
      'sdk-core/src/modules/lightProfiles/descriptor.js',
    ],
  },
  {
    // The light functions: their atlas, its texture, its slot programs, the plan and the frame's
    // step over them, fetched with the renderer, whose frame draws the atlas.
    name: 'the light functions',
    under: ['sdk-browser/src/modules/lightFunctions/', 'sdk-core/src/modules/lightFunctions/'],
    // The module's price, which the core reads through its light doors
    // (`modules/lightFunctions/world/engine.ts`, `sdk-core/src/modules/lightFunctions/engine.ts`):
    // the world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/lightFunctions/world/gate.js',
      'sdk-core/src/modules/lightFunctions/descriptor.js',
    ],
  },
  {
    // The automatic exposure: its measure, its programs and the views' measures, fetched with the
    // renderer and its family by the first image whose exposure is measured while its module runs.
    name: 'the automatic exposure',
    under: ['sdk-browser/src/modules/autoExposure/', 'sdk-core/src/modules/autoExposure/'],
    // The module's price, which the core reads through its light doors
    // (`modules/autoExposure/world/engine.ts`, `sdk-core/src/modules/autoExposure/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/autoExposure/world/gate.js',
      'sdk-core/src/modules/autoExposure/descriptor.js',
    ],
  },
  {
    // The rect light pictures: their atlas, its slots' manager, packing and layout, the passes that
    // draw, copy, filter and clear it and the frame's step over it, fetched with the renderer, whose
    // lights' step draws the atlas.
    name: 'the rect light pictures',
    under: [
      'sdk-browser/src/modules/rectLightPictures/',
      'sdk-core/src/modules/rectLightPictures/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/rectLightPictures/world/engine.ts`,
    // `sdk-core/src/modules/rectLightPictures/engine.ts`): the world's gate on its images, which its
    // life (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/rectLightPictures/world/gate.js',
      'sdk-core/src/modules/rectLightPictures/descriptor.js',
    ],
  },
  {
    // The baked light: the lightmap's frame step, its resources on the GPU, the cells' streamer and
    // the debug view of its samples, fetched with the renderer, whose lit image reads it; the
    // reader of the cache's file, the session's.
    name: 'the baked light',
    under: ['sdk-browser/src/modules/bakedLight/', 'sdk-core/src/modules/bakedLight/'],
    // The module's price, which the core reads through its light doors
    // (`modules/bakedLight/world/engine.ts`, `sdk-core/src/modules/bakedLight/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/bakedLight/world/gate.js',
      'sdk-core/src/modules/bakedLight/descriptor.js',
    ],
  },
]
