// The table of the engine modules whose work border `check-module-borders.ts` reads (#1527): each
// module's name, its folders and whether it is held to its border now. The doors themselves, who may
// import each and what crosses a border, are `module-doors.ts`', which re-exports this table. The
// rows of the modules that draw in the renderer's image stand in tables of their own, those behind
// its pass slots (`module-rows-renderer.ts`) and those whose code rides with it
// (`module-rows-riding.ts`), taken in here.
import { RENDERER_MODULES } from './module-rows-renderer.ts'
import { RIDING_MODULES } from './module-rows-riding.ts'

/** A module whose border is read: its name, its folders, each ending in `/`, and whether it is
 *  held to it now — a crossing fails the check — or its crossings are counted and not failed on,
 *  until they are gone, never with a list of debts beside it. */
export interface BorderedModule {
  readonly name: string
  readonly folders: readonly string[]
  readonly held: boolean
}

/**
 * The modules whose border is read, every one through the same doors (`DOORS`). The physics' trees
 * are where they stand today, beside its descriptor's folder: once they move, every module's
 * folders are `modules/<name>/` in both packages, `sdk-browser/src` and `sdk-core/src`, and this
 * table is read from those folders' names.
 */
export const MODULES = [
  {
    name: 'stats',
    folders: ['packages/sdk-browser/src/modules/stats/', 'packages/sdk-core/src/modules/stats/'],
    held: true,
  },
  {
    name: 'physics',
    folders: [
      'packages/sdk-browser/src/physics/',
      'packages/sdk-core/src/physics/',
      'packages/sdk-core/src/modules/physics/',
    ],
    held: true,
  },
  {
    name: 'terrain',
    folders: [
      'packages/sdk-browser/src/modules/terrain/',
      'packages/sdk-core/src/modules/terrain/',
    ],
    held: true,
  },
  {
    name: 'particles',
    folders: [
      'packages/sdk-browser/src/modules/particles/',
      'packages/sdk-core/src/modules/particles/',
    ],
    held: true,
  },
  {
    name: 'audio',
    folders: ['packages/sdk-browser/src/modules/audio/', 'packages/sdk-core/src/modules/audio/'],
    held: true,
  },
  {
    name: 'effects',
    folders: [
      'packages/sdk-browser/src/modules/effects/',
      'packages/sdk-core/src/modules/effects/',
    ],
    held: true,
  },
  // The animation's trees stand where they are, named in place: the clips and mixers, the graph
  // and the rich update in the core's `world/animation/`, the sequence player and the film camera, their
  // code chunks in the browser, and the module's own folders.
  {
    name: 'animation',
    folders: [
      'packages/sdk-browser/src/animation/',
      'packages/sdk-browser/src/cinematics/',
      'packages/sdk-browser/src/modules/animation/',
      'packages/sdk-core/src/modules/animation/',
      'packages/sdk-core/src/world/animation/',
      'packages/sdk-core/src/world/camera/film/',
      'packages/sdk-core/src/world/sequence/',
    ],
    held: true,
  },
  {
    name: 'benchmark',
    folders: [
      'packages/sdk-browser/src/modules/benchmark/',
      'packages/sdk-core/src/modules/benchmark/',
    ],
    held: true,
  },
  {
    name: 'guides',
    folders: ['packages/sdk-browser/src/modules/guides/', 'packages/sdk-core/src/modules/guides/'],
    held: true,
  },
  // The browser compiler, its folder named in place: the native build writes its WebAssembly there
  // (`build-compiler-wasm.ts`) and other repositories' scripts read it there. Its code is the
  // `browserCompiler` family and its two workers' entries; its doors hold the page's names, the
  // gate of a ragdoll's fit and a world of its own modules for tests.
  {
    name: 'compiler',
    folders: ['packages/sdk-browser/src/compiler/', 'packages/sdk-core/src/modules/compiler/'],
    held: true,
  },
  // The GPU deformation — skinned, morphed, wave-carried and soft geometry —: its code the
  // `deformation` family; its doors the renderer's (`engine.ts`), the core's pass labels
  // (`labels/`), the soft bodies' source (`soft/`) and the world's word on its sessions (`world/`).
  {
    name: 'deformation',
    folders: [
      'packages/sdk-browser/src/modules/deformation/',
      'packages/sdk-core/src/modules/deformation/',
    ],
    held: true,
  },
  // The foliage — the placement's surfaces and queries at once, and the copies that scale with the
  // world's foliage density —: its code the `modelSurface` family. Its doors the core's
  // (`engine.ts`: the queries' inputs and the types), the module's word (`world/`) and its life in a
  // world (`life/`); tests read the rest through the kit.
  {
    name: 'foliage',
    folders: [
      'packages/sdk-browser/src/modules/foliage/',
      'packages/sdk-core/src/modules/foliage/',
    ],
    held: true,
  },
  // The vehicle sounds, a module of no image and no family: their voicing rides with the physics,
  // which runs it through its door (`voicing/engine.ts`); their doors the core's (`engine.ts`: the
  // descriptor), a vehicle's own options (`options/`), the store the world turns and follows (`store/`), and
  // the world's binding to it (`world/`); tests read the rest through the kit.
  {
    name: 'vehicleSounds',
    folders: [
      'packages/sdk-browser/src/modules/vehicleSounds/',
      'packages/sdk-core/src/modules/vehicleSounds/',
    ],
    held: true,
  },
  // The glTF export, a module of no image: its code the `gltfExport` family. Its doors the core's
  // (`engine.ts`: the export's types) and the world's word an export reads (`world/`); tests read
  // the rest through the kit.
  {
    name: 'gltfExport',
    folders: [
      'packages/sdk-browser/src/modules/gltfExport/',
      'packages/sdk-core/src/modules/gltfExport/',
    ],
    held: true,
  },
  // The avatar — the controllers of the character and of a possessed avatar, the arm camera they stand
  // the camera on and the controls' part the family makes —: its code the `avatar` family. Its doors
  // the core's (`engine.ts`: whether a kind is the family's, its round, the types the controls
  // name), its life in a world (`life/`) and its public face (`index.ts`); tests read the rest
  // through the kit. The controls' handle, the possession and the arm's checks
  // (`session/world/controls/`) stand outside, the core's: they hold an avatar declared while the
  // module is off.
  {
    name: 'avatar',
    folders: ['packages/sdk-browser/src/modules/avatar/', 'packages/sdk-core/src/modules/avatar/'],
    held: true,
  },
  // The world grid, the page's control of a partitioned scene's streaming and the HLOD
  // actors' switch: its code the `partition` family. Its doors the world's word and the one reading
  // of its part `hlod` (`world/`) and its life in a world (`life/`); tests and the LLM kit's maker
  // read the rest through the kit. The streaming itself (`geometry/partition/`) stands outside.
  {
    name: 'worldGrid',
    folders: [
      'packages/sdk-browser/src/modules/worldGrid/',
      'packages/sdk-core/src/modules/worldGrid/',
    ],
    held: true,
  },
  // The modules that draw in the renderer's image: behind its pass slots
  // (`./module-rows-renderer.ts`), and those whose code rides with it (`./module-rows-riding.ts`).
  ...RENDERER_MODULES,
  ...RIDING_MODULES,
] as const satisfies readonly BorderedModule[]
