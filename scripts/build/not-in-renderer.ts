// The sources the renderer must never hold (`NOT_IN_RENDERER`): the code of a drawing module moved
// behind the renderer's pass slots (`packages/sdk-browser/src/frame/slots/`), fetched with its own
// family by the first image that wants it. `coreSources` checks the renderer's files — its family's
// chunk and every chunk it imports statically, what any page that draws downloads — against it as it
// checks the core's (`scripts/check/check-bundle-size.ts`).
import type { NotInCore } from './not-in-core.ts'

export const NOT_IN_RENDERER: readonly NotInCore[] = [
  {
    // The ambient occlusion, fetched with its family (`lighting/ao/aoCode.ts`); its sky occlusion of
    // the strands, which its passes alone draw, with it.
    name: 'the ambient occlusion',
    under: ['sdk-browser/src/lighting/ao/', 'sdk-browser/src/hair/skyAoPass.js'],
    // Its row of the pass slots and what decides it, which the renderer reads while the code is
    // absent (`lighting/ao/engine.ts`, `wanted.ts`), the format of the stand-in the lighting binds in
    // its place (`layout.ts`), and whether an image casts its ray-traced rays, for which the surface
    // cache's lighting keeps the scene trace (`rayTraced/rayTracedAoGate.ts`): settings read, no pass.
    held: [
      'sdk-browser/src/lighting/ao/engine.js',
      'sdk-browser/src/lighting/ao/wanted.js',
      'sdk-browser/src/lighting/ao/layout.js',
      'sdk-browser/src/lighting/ao/rayTraced/rayTracedAoGate.js',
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
]
