// The rows of the engine modules that draw in the renderer's image with no pass of the renderer's
// pass slots (`RIDING_MODULES`): their code rides with the renderer, their doors the renderer's and
// the world's word on their images. `MODULES` (`module-rows.ts`) takes them in among its own rows,
// beside the modules behind the slots (`module-rows-renderer.ts`), which `check-module-borders.ts`
// reads.
import type { BorderedModule } from './module-rows.ts'

/** The modules whose code rides with the renderer, each held to its border as every module is
 *  (`BorderedModule`). */
export const RIDING_MODULES = [
  // The light profiles, the atlas the lit programs read the lamps' IES shapes from: no pass of
  // their own, their code riding with the renderer. Their doors the renderer's (`engine.ts`), a
  // session's reader of the cache's profile files (`file/`) and the atlas's format and figures the
  // lighting's stand-in and the debug views read (`atlas/`) and the world's word on their images
  // (`world/`); the IES reader is the `lightProfile` family (`ies/iesCode.ts`).
  {
    name: 'lightProfiles',
    folders: [
      'packages/sdk-browser/src/modules/lightProfiles/',
      'packages/sdk-core/src/modules/lightProfiles/',
    ],
    held: true,
  },
  // The light functions, the atlas the lamps' function materials are drawn into: their pass drawn
  // inside the lights' step, their code riding with the renderer. Their doors the renderer's
  // (`engine.ts`), which the fog's sun function and the surface cache read too, and the world's
  // word on their images (`world/`).
  {
    name: 'lightFunctions',
    folders: [
      'packages/sdk-browser/src/modules/lightFunctions/',
      'packages/sdk-core/src/modules/lightFunctions/',
    ],
    held: true,
  },
  // The rect light pictures, the atlas the rectangle lights' pictures are drawn into: their passes
  // drawn inside the lights' step, their code riding with the renderer. Their doors the renderer's
  // (`engine.ts`), which the light profiles' resources, the fog's inputs and the atlas's debug view
  // read too, and the world's word on their images (`world/`); tests read the passes' texts through
  // the kit.
  {
    name: 'rectLightPictures',
    folders: [
      'packages/sdk-browser/src/modules/rectLightPictures/',
      'packages/sdk-core/src/modules/rectLightPictures/',
    ],
    held: true,
  },
  // The virtual textures' streaming — the feedback an image leaves with, the requests read from it,
  // the pump that serves them and the barrier's convergence —: no pass of the slots, its code riding
  // with the renderer, which every textured scene's first image streams through. Its doors the
  // renderer's (`engine.ts`: the seat's parts), the flush's (`barrier/`), the image's hearing
  // (`hearing/`), the readers of its word (`session/`), the session's follow of a turn (`follow/`)
  // and the world's word on its images (`world/`); tests and GPU proofs read the reduction's texts
  // and stage and the barrier's rule through the kit. The read side stays in `materials/virtual/`.
  {
    name: 'virtualTextures',
    folders: [
      'packages/sdk-browser/src/modules/virtualTextures/',
      'packages/sdk-core/src/modules/virtualTextures/',
    ],
    held: true,
  },
  // The baked light — the volumetric lightmap a baked scene carries —: no pass of the slots, its
  // code riding with the renderer, whose lit image, capsule shadows, fog and strands read it. Its
  // doors the renderer's (`engine.ts`), a session's reader of the cache's file (`file/`) and the
  // world's word on its images (`world/`); the sweep of every WGSL text reads its samples' text
  // through the kit. The read side stays in `lighting/volumetricLightmap/`.
  {
    name: 'bakedLight',
    folders: [
      'packages/sdk-browser/src/modules/bakedLight/',
      'packages/sdk-core/src/modules/bakedLight/',
    ],
    held: true,
  },
] as const satisfies readonly BorderedModule[]
