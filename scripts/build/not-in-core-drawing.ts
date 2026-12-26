// The sources the core must never hold that are one module's of those that draw in the image
// (`NOT_IN_CORE_DRAWING`), group by group: `NOT_IN_CORE_MODULES` (`not-in-core-modules.ts`) takes
// them in among the modules' groups, which `coreSources` (`core-sources.ts`) checks the core
// against.
import type { NotInCore } from './not-in-core.ts'

/** The groups of the modules that draw in the image — the path tracer, the density volumes, the
 *  decals, the tyre marks, the subsurface scattering, the thin water, the hair strands, the
 *  displacement, the virtual textures, the instruments, the sorted translucency — and what a world's
 *  scene draws, each with its folders and the files of it the core holds all the same (`NotInCore`). */
export const NOT_IN_CORE_DRAWING: readonly NotInCore[] = [
  {
    // What a world's scene draws once a session opens — its batches, poses and model joins,
    // the source its session opens on and what a frame writes to it —, and the preparation's own
    // world: the session family's code. The core holds who the scene draws, what changed and the cuts,
    // which wait for no code (`session/world/contentsHeld.ts`, `contentsAhead.ts`).
    name: "the scene's drawn contents",
    under: [
      'sdk-browser/src/session/world/contents.js',
      'sdk-browser/src/session/world/contentsArriving.js',
      'sdk-browser/src/session/world/sessionWrites.js',
      'sdk-browser/src/session/world/source.js',
      'sdk-browser/src/session/world/batches.js',
      'sdk-browser/src/session/world/worldAssemblies.js',
      'sdk-browser/src/session/world/leaving.js',
      'sdk-browser/src/session/world/poses/pose',
      'sdk-browser/src/session/world/seats.js',
      'sdk-browser/src/session/world/repaint.js',
      'sdk-browser/src/session/world/materials/surface.js',
      'sdk-browser/src/session/world/models/modelJoin',
      'sdk-browser/src/session/world/prepareEngineCode.js',
    ],
    held: [],
  },
  {
    // The path tracer: its code fetched with its family by the first image that wants it, its row
    // read by the renderer alone; a world whose path tracing module is off fetches none of it.
    name: 'the path tracer',
    under: ['sdk-browser/src/modules/pathTracing/', 'sdk-core/src/modules/pathTracing/'],
    // The module's price, which the core reads through its light doors
    // (`modules/pathTracing/world/engine.ts`, `sdk-core/src/modules/pathTracing/engine.ts`): the
    // world's gate on its views, the life its hooks start and stop and the setting followed as the
    // page's word, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/pathTracing/world/worldPathTracing.js',
      'sdk-core/src/modules/pathTracing/descriptor.js',
    ],
  },
  {
    // The density volumes: their passes, programs, tables and per-view state, fetched with
    // their family by the first image whose session holds a volume its module draws, the renderer's
    // read side and the reader a session makes of their file.
    name: 'the density volumes',
    under: ['sdk-browser/src/modules/volumes/', 'sdk-core/src/modules/volumes/'],
    // The module's price, which the core reads through its light doors
    // (`modules/volumes/world/engine.ts`, `sdk-core/src/modules/volumes/engine.ts`): the world's gate
    // on its volumes, which its life (`session/world/slotLife.ts`) turns, and the descriptor the
    // table lists.
    held: [
      'sdk-browser/src/modules/volumes/world/gate.js',
      'sdk-core/src/modules/volumes/descriptor.js',
    ],
  },
  {
    // The decals: their row, their passes, programs and uniforms, fetched with the renderer and
    // their family by the first image of a session whose scene holds one while their module runs.
    name: 'the decals',
    under: ['sdk-browser/src/modules/decals/', 'sdk-core/src/modules/decals/'],
    // The module's price, which the core reads through its light doors
    // (`modules/decals/world/engine.ts`, `sdk-core/src/modules/decals/engine.ts`): the world's gate
    // on its decals, which its life (`session/world/slotLife.ts`) turns, and the descriptor the
    // table lists.
    held: [
      'sdk-browser/src/modules/decals/world/gate.js',
      'sdk-core/src/modules/decals/descriptor.js',
    ],
  },
  {
    // The tyre marks: their row, their pass, its program and the nodes' copy, fetched with the
    // renderer and their family by the first image of a session whose world's vehicles laid a mark
    // while their module runs; and the ring's laying, fetched with the physics that runs it through
    // its own door (`sdk-core/src/modules/marks/laying/engine.ts`).
    name: 'the tyre marks',
    under: ['sdk-browser/src/modules/marks/', 'sdk-core/src/modules/marks/'],
    // The module's price, which the core reads through its light doors
    // (`modules/marks/world/engine.ts`, `sdk-core/src/modules/marks/ring/engine.ts`,
    // `sdk-core/src/modules/marks/engine.ts`): the world's gate, which its marks are, and the
    // settings the world follows into them (`session/world/slotModules.ts`, `worldParts.ts`); the
    // ring's store the gate makes, `world.clearMarks` clears and the engine stats count, with the
    // layout of a node it holds (`MARK_NODE`); the check of a vehicle's marks, which `vehicle.set`
    // runs (`physics/vehicle/vehicleRefusals.ts`); and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/marks/world/gate.js',
      'sdk-browser/src/modules/marks/world/follow.js',
      'sdk-core/src/modules/marks/ring/markStore.js',
      'sdk-core/src/modules/marks/ring/markLayout.js',
      'sdk-core/src/modules/marks/ring/vehicleMarks.js',
      'sdk-core/src/modules/marks/descriptor.js',
    ],
  },
  {
    // The subsurface scattering: its row, its passes, their programs and debug views, fetched with
    // the renderer and its family by the first image whose surfaces may carry the model while its
    // module runs.
    name: 'the subsurface scattering',
    under: ['sdk-browser/src/modules/subsurface/', 'sdk-core/src/modules/subsurface/'],
    // The module's price, which the core reads through its light doors
    // (`modules/subsurface/world/engine.ts`, `sdk-core/src/modules/subsurface/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/subsurface/world/gate.js',
      'sdk-core/src/modules/subsurface/descriptor.js',
    ],
  },
  {
    // The thin water: its row and read side, its passes and their programs, fetched with
    // the renderer and its family by the first image of a scene that holds water while its module
    // runs.
    name: 'the thin water',
    under: ['sdk-browser/src/modules/water/', 'sdk-core/src/modules/water/'],
    // The module's price, which the core reads through its light doors
    // (`modules/water/world/engine.ts`, `sdk-core/src/modules/water/engine.ts`): the world's gate on
    // its images, which its life (`session/world/slotLife.ts`) turns, whether anything moves a
    // world's water, asked before its sight is fetched, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/water/world/gate.js',
      'sdk-browser/src/modules/water/world/moves.js',
      'sdk-core/src/modules/water/descriptor.js',
    ],
  },
  {
    // The hair strands: their row, their passes, their programs and the views' strands, fetched
    // with the renderer and their family by the first image of a session whose cache carries
    // strands while their module runs; their file's reader and parser, the session's.
    name: 'the hair strands',
    under: ['sdk-browser/src/modules/hair/', 'sdk-core/src/hair/', 'sdk-core/src/modules/hair/'],
    // The module's price, which the core reads through its light doors
    // (`modules/hair/world/engine.ts`, `sdk-core/src/modules/hair/engine.ts`): the world's gate on
    // its images, which its life (`session/world/slotLife.ts`) turns, and the descriptor the table
    // lists.
    held: ['sdk-browser/src/modules/hair/world/gate.js', 'sdk-core/src/modules/hair/descriptor.js'],
  },
  {
    // The displaced relief: its row, the tessellation's instance, programs, kernels and patterns'
    // table and the shadow maps' chain over it, fetched with the renderer and its family by the
    // first image of a session whose scene holds a displaced surface while its module runs.
    name: 'the displacement',
    under: ['sdk-browser/src/modules/displacement/', 'sdk-core/src/modules/displacement/'],
    // The module's price, which the core reads through its light doors
    // (`modules/displacement/world/engine.ts`, `sdk-core/src/modules/displacement/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/displacement/world/gate.js',
      'sdk-core/src/modules/displacement/descriptor.js',
    ],
  },
  {
    // The virtual textures' streaming: the feedback's reduction and readback, the requests and the
    // pump that serves them, the barrier's convergence and the image's hearing, fetched with the
    // renderer, which every textured scene's first image streams through.
    name: 'the virtual textures',
    under: ['sdk-browser/src/modules/virtualTextures/', 'sdk-core/src/modules/virtualTextures/'],
    // The module's price, which the core reads through its light doors
    // (`modules/virtualTextures/world/engine.ts`, `sdk-core/src/modules/virtualTextures/engine.ts`):
    // the world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/virtualTextures/world/gate.js',
      'sdk-core/src/modules/virtualTextures/descriptor.js',
    ],
  },
  {
    // The instruments: the debug views' row, what decides it and their code (the `debugViews`
    // family), fetched with the renderer and that family by the first image that asks a view while
    // the module runs.
    name: 'the instruments',
    under: ['sdk-browser/src/modules/instruments/', 'sdk-core/src/modules/instruments/'],
    // The module's price, which the core reads through its light doors
    // (`modules/instruments/world/engine.ts`, `sdk-core/src/modules/instruments/engine.ts`): the
    // world's gate on its images, which its life (`session/world/slotLife.ts`) turns, and the
    // descriptor the table lists.
    held: [
      'sdk-browser/src/modules/instruments/world/gate.js',
      'sdk-core/src/modules/instruments/descriptor.js',
    ],
  },
  {
    // The sorted translucency: its row, its buffers, its combination and its programs, fetched with
    // the renderer and their family by the first image of a session whose blend programs collect the
    // layers a pixel sorts, while their module runs.
    name: 'the sorted translucency',
    under: [
      'sdk-browser/src/modules/sortedTranslucency/',
      'sdk-core/src/modules/sortedTranslucency/',
    ],
    // The module's price, which the core reads through its light doors
    // (`modules/sortedTranslucency/world/engine.ts`, `sdk-core/src/modules/sortedTranslucency/engine.ts`):
    // the world's gate on its images and its one reading, which its life
    // (`session/world/slotLife.ts`) turns, and the descriptor the table lists.
    held: [
      'sdk-browser/src/modules/sortedTranslucency/world/gate.js',
      'sdk-core/src/modules/sortedTranslucency/descriptor.js',
    ],
  },
]
