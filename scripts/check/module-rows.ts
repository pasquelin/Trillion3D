// The table of the engine modules whose work border `check-module-borders.ts` reads (#1527): each
// module's name, its folders and whether it is held to its border now. The doors themselves, who may
// import each and what crosses a border, are `module-doors.ts`', which re-exports this table.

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
 * table is read from those folders' names. The sky is not read yet.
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
  // and the rich update in the core's `world/animation/`, the sequencer and the cine camera, their
  // code chunks in the browser, and the module's own folders.
  {
    name: 'animation',
    folders: [
      'packages/sdk-browser/src/animation/',
      'packages/sdk-browser/src/cinematics/',
      'packages/sdk-browser/src/modules/animation/',
      'packages/sdk-core/src/modules/animation/',
      'packages/sdk-core/src/world/animation/',
      'packages/sdk-core/src/world/camera/cine/',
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
  // The ambient occlusion, a drawing module behind the renderer's pass slots (`frame/slots/`): its
  // code the `ambientOcclusion` family, its doors the slots' row and the world's word on its images
  // (`world/`).
  {
    name: 'ambientOcclusion',
    folders: [
      'packages/sdk-browser/src/modules/ambientOcclusion/',
      'packages/sdk-core/src/modules/ambientOcclusion/',
    ],
    held: true,
  },
  // The single-layer water, a drawing module behind the renderer's pass slots too: its code the
  // `water` family (`passes/`), its doors what the renderer reads of it and the world's word on its
  // images (`world/`).
  {
    name: 'water',
    folders: ['packages/sdk-browser/src/modules/water/', 'packages/sdk-core/src/modules/water/'],
    held: true,
  },
  // The path tracing, a drawing module behind the renderer's pass slots too: its code the
  // `pathTracing` family, its doors the slots' row and the world's word on its views.
  {
    name: 'pathTracing',
    folders: [
      'packages/sdk-browser/src/modules/pathTracing/',
      'packages/sdk-core/src/modules/pathTracing/',
    ],
    held: true,
  },
  // The heterogeneous volumes, behind the renderer's pass slots too: their code the `volumes`
  // family; their doors the slots' row with the read side the renderer binds, the world's word on
  // them (`world/`) and a session's reader of their file (`file/`).
  {
    name: 'volumes',
    folders: ['packages/sdk-browser/src/modules/volumes/', 'packages/sdk-core/src/modules/volumes/'],
    held: true,
  },
  // The decals, behind the renderer's pass slots too: their code the `decals` family; their doors
  // the slots' row and the world's word on them and its life (`world/`).
  {
    name: 'decals',
    folders: ['packages/sdk-browser/src/modules/decals/', 'packages/sdk-core/src/modules/decals/'],
    held: true,
  },
  // The subsurface scattering, behind the renderer's pass slots too: its code the `subsurface`
  // family; its doors the slots' row and the world's word on it (`world/`).
  {
    name: 'subsurface',
    folders: [
      'packages/sdk-browser/src/modules/subsurface/',
      'packages/sdk-core/src/modules/subsurface/',
    ],
    held: true,
  },
  // The sampled lighting, behind the renderer's pass slots too: its code the `sampledLights`
  // family; its doors the slots' row with the read side the renderer reads, and the world's word
  // on it (`world/`).
  {
    name: 'sampledLights',
    folders: [
      'packages/sdk-browser/src/modules/sampledLights/',
      'packages/sdk-core/src/modules/sampledLights/',
    ],
    held: true,
  },
  // The volumetric fog and the local fog volumes, behind the renderer's pass slots too: their code
  // the `fog` family; their doors the slots' row with the volume the code lends the renderer's
  // encode of the fog, and the world's word on their images (`world/`); tests read the rest
  // through the kit.
  {
    name: 'fog',
    folders: ['packages/sdk-browser/src/modules/fog/', 'packages/sdk-core/src/modules/fog/'],
    held: true,
  },
  // The translucency lighting volume's own passes, behind the renderer's pass slots too: their
  // code the `translucencyVolume` family; their doors the slots' row with the marks the code lends
  // the renderer's light step and the fetch of their code for the layers that join, and the world's
  // word on their images (`world/`); tests read the rest through the kit.
  {
    name: 'translucencyVolume',
    folders: [
      'packages/sdk-browser/src/modules/translucencyVolume/',
      'packages/sdk-core/src/modules/translucencyVolume/',
    ],
    held: true,
  },
  // The reflection captures' passes, behind the renderer's pass slots too: their code the
  // `reflectionCaptures` family; their doors the slots' row with the look and the start their code
  // lends the sky light step and the page's ask to capture again, and the world's word on their
  // images (`world/`); tests read the rest through the kit.
  {
    name: 'reflectionCaptures',
    folders: [
      'packages/sdk-browser/src/modules/reflectionCaptures/',
      'packages/sdk-core/src/modules/reflectionCaptures/',
    ],
    held: true,
  },
  // The sorted translucency's own passes, behind the renderer's pass slots too: their code the
  // `sortedTranslucency` family; their doors the slots' row with the reading of their code the
  // renderer calls where it called it before, and the world's word on their images (`world/`);
  // tests read the rest through the kit.
  {
    name: 'sortedTranslucency',
    folders: [
      'packages/sdk-browser/src/modules/sortedTranslucency/',
      'packages/sdk-core/src/modules/sortedTranslucency/',
    ],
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
  // The hair strands — grooms drawn strand by strand —, behind the renderer's pass slots too: their
  // code the `hair` family; their file's format and parser in the core named in place (the
  // session's reader of the file is `strandsLoad.ts`, behind `file/`). Their doors the
  // renderer's (`engine.ts`), the passes' that read a drawn view (`view/`) and its words
  // (`visibility/`), a session's reader of their file (`file/`), the ambient occlusion's pass over
  // them (`skyAo/`), the instruments' debug lines (`debugLines/`) and the world's word on their
  // images (`world/`).
  {
    name: 'hair',
    folders: [
      'packages/sdk-browser/src/modules/hair/',
      'packages/sdk-core/src/hair/',
      'packages/sdk-core/src/modules/hair/',
    ],
    held: true,
  },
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
  // The automatic exposure — the measure of the image the exposure adapts to —, behind the
  // renderer's pass slots too: its code the `autoExposure` family. Its doors the renderer's
  // (`engine.ts`: its row), the view's meter's (`meter/`: the measure its code lends) and the
  // world's word on its images (`world/`); tests read the rest through the kit.
  {
    name: 'autoExposure',
    folders: [
      'packages/sdk-browser/src/modules/autoExposure/',
      'packages/sdk-core/src/modules/autoExposure/',
    ],
    held: true,
  },
  // The tessellation of the displaced surfaces, behind the renderer's pass slots too, ahead of its
  // descriptor: its code the `displacement` family. Its doors the renderer's (`engine.ts`: its row
  // and the follow of a raster's instance its code lends) and the shadow maps' (`shadows/engine.ts`:
  // the chain its code lends); tests read the rest through the kit.
  {
    name: 'displacement',
    folders: ['packages/sdk-browser/src/modules/displacement/'],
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
  // The foliage — the placement's surfaces and queries at once, and the copies that scale with the
  // world's foliage density —: its code the `modelSurface` family. Its doors the core's
  // (`engine.ts`: the queries' inputs and the types), the module's word (`world/`) and its life in a
  // world (`life/`); tests read the rest through the kit.
  {
    name: 'foliage',
    folders: ['packages/sdk-browser/src/modules/foliage/', 'packages/sdk-core/src/modules/foliage/'],
    held: true,
  },
  // The instruments — the debug views drawn over the composed image —, behind the renderer's pass
  // slots too: their code the `debugViews` family. Their doors the renderer's (`engine.ts`: their
  // row and each view's choice, which the views' encoders, standing with the owners of what they
  // show, read) and the world's word on their images (`world/`), which the read sides that work for
  // the views read too. The rest of the instruments (`diagnostic/`) stands outside the border.
  {
    name: 'instruments',
    folders: [
      'packages/sdk-browser/src/modules/instruments/',
      'packages/sdk-core/src/modules/instruments/',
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
  // The pawn — the controllers of the character and of a possessed pawn, the spring arm they stand
  // the camera on and the controls' part the family makes —: its code the `pawn` family. Its doors
  // the core's (`engine.ts`: whether a kind is the family's, its round, the types the controls
  // name), its life in a world (`life/`) and its public face (`index.ts`); tests read the rest
  // through the kit. The controls' handle, the possession and the arm's checks
  // (`session/world/controls/`) stand outside, the core's: they hold a pawn declared while the
  // module is off.
  {
    name: 'pawn',
    folders: ['packages/sdk-browser/src/modules/pawn/', 'packages/sdk-core/src/modules/pawn/'],
    held: true,
  },
  // The world partition, the page's control of a partitioned scene's streaming and the HLOD
  // actors' switch: its code the `partition` family. Its doors the world's word and the one reading
  // of its part `hlod` (`world/`) and its life in a world (`life/`); tests and the LLM kit's maker
  // read the rest through the kit. The streaming itself (`geometry/partition/`) stands outside.
  {
    name: 'worldPartition',
    folders: [
      'packages/sdk-browser/src/modules/worldPartition/',
      'packages/sdk-core/src/modules/worldPartition/',
    ],
    held: true,
  },
] as const satisfies readonly BorderedModule[]
