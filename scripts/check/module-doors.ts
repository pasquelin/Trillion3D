// The doors of an engine module's work border (#1527), which `check-module-borders.ts` holds every
// file to: code outside a module reaches it through its doors alone, each a file of a fixed name
// (`DOORS`) at the root of one of the module's folders or of one of their direct sub-folders — a
// part of the module, with doors of its own, so reading one part moves no other; a door's name two
// levels down is no door:
//   `index.ts`        its public face, what a page gets: the packages' public indexes publish it
//                     (`PUBLISHERS`), a test, a fixture and a file under `bench/`, `scripts/` or
//                     `tests/` read it, and no engine source;
//   `engine.ts`       what the rest of the engine reads of it, through the narrowest door (a
//                     part's before the root's): any file;
//   `kit.fixture.ts`  what tests and tools read beyond those: a test or a fixture, and a file
//                     under `bench/`, `scripts/` or `tests/` — a build generator
//                     (`scripts/build/`), which writes product files, for the kit's fixtures
//                     alone, as it reads a product value through `generators.ts`. Named as a
//                     fixture, the tree's mark of test code, so no bundle or production gate
//                     reads it (`tsconfig*.json`, `knip.production.config.ts`, `check:cycles`);
//   `generators.ts`   what the build's generators read of it: product values no engine source
//                     reads through a door; a file under `scripts/build/` alone. No bundle
//                     reaches it, so the core holds nothing a generator alone reads, and the
//                     production gates see its reads;
//   `llm.ts`          its face to the LLM kit: a file under `packages/sdk-core/src/llm/`.
// `index.ts` and `engine.ts` are light (`LIGHT`): neither reaches by a static value import, through
// the module's files, its code. The module's code goes through its code doors: a file a dynamic
// `import()` of the code families (`sdk-browser/src/session/host/families.ts`) or a worker's entry
// module (`scripts/build/workers.ts`, `WORKERS`) names — only those load it, by an `import()` or a
// file beside them (`new URL(…, import.meta.url)`) —, and a `*Code.ts` file, code another family
// composes, which only a file the code families load may import statically. A type crossing is
// still a file outside that breaks when the inside moves, so it crosses as a value does. The
// generated public facade (`packages/sdk/`, written by `scripts/sdkApi/generate-sdk-facade.ts`) is
// exempt: it re-exports each public name from the file that declares it, so the API reference names
// where a name lives, and no hand writes it.
import { WORKERS } from '../build/workers.ts'
import { isTestModule } from '../git/repository-files.ts'
import { candidates, importFacts } from './import-facts.ts'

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
  // The ambient occlusion, a drawing module behind the renderer's pass slots (`frame/slots/`), its
  // folder named in place: its code the `ambientOcclusion` family, its door the slots' row.
  {
    name: 'ambientOcclusion',
    folders: ['packages/sdk-browser/src/lighting/ao/'],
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
  // The hair strands — grooms drawn strand by strand —, their folders named in place until their
  // descriptor comes: the passes in the browser, their file's reader in the core. Their doors the
  // renderer's (`engine.ts`), the passes' that read a drawn view (`view/`) and its words
  // (`visibility/`), a session's reader of their file (`file/`), the ambient occlusion's pass over
  // them (`skyAo/`) and the instruments' debug lines (`debugLines/`).
  {
    name: 'hair',
    folders: ['packages/sdk-browser/src/hair/', 'packages/sdk-core/src/hair/'],
    held: true,
  },
] as const satisfies readonly BorderedModule[]

/** The files that publish a module's public face: the packages' public indexes, and the core's
 *  named types its index publishes. */
const PUBLISHERS: ReadonlySet<string> = new Set([
  'packages/sdk-core/src/index.ts',
  'packages/sdk-core/src/namedTypes.ts',
  'packages/sdk-browser/src/index.ts',
])

/** Whether `importer` is a test, a fixture or a proof, or a file of the benches, the scripts or the
 *  tests' tree: the tools, which read the module as no bundle does. */
const isTool = (importer: string) =>
  isTestModule(importer) || /^(?:bench|scripts|tests)\//.test(importer)

/** A build generator writes the product files the production gates read
 *  (`knip.production.config.ts`, which reads no kit): it reads the module's product values
 *  through its `generators.ts`, and a kit for its fixtures alone. */
const GENERATOR = /^scripts\/build\//

/** A module's doors by their name, each with the files outside that may import it statically. */
const DOORS: Readonly<Record<string, (importer: string) => boolean>> = {
  'index.ts': (importer) => PUBLISHERS.has(importer) || isTool(importer),
  'engine.ts': () => true,
  'kit.fixture.ts': isTool,
  'generators.ts': (importer) => GENERATOR.test(importer),
  'llm.ts': (importer) => importer.startsWith('packages/sdk-core/src/llm/'),
}

/** The doors that stay light: no module code loaded on demand behind them. */
export const LIGHT = new Set(['index.ts', 'engine.ts'])

/** The generated public facade, exempt: each name re-exported from the file that declares it. */
export const FACADE = 'packages/sdk/'

export const FAMILIES = 'packages/sdk-browser/src/session/host/families.ts'

/** The modules that load a module's code as the program runs, by an `import()` or a file beside
 *  them: the code families and the workers' entries, which `dist/` names by their built path. */
export const CODE_LOADERS: ReadonlySet<string> = new Set([
  FAMILIES,
  ...WORKERS.map((built) => `packages/${built.replace(/\.js$/, '.ts')}`),
])

/** The door `file` is of `module` — its name —, if it is one: at the root of one of its folders or
 *  of one of their direct sub-folders. */
export function doorOf({ folders }: BorderedModule, file: string): string | undefined {
  const folder = folders.find((root) => file.startsWith(root))
  const steps = folder === undefined ? [] : file.slice(folder.length).split('/')
  const name = steps.at(-1)
  return name !== undefined && steps.length <= 2 && name in DOORS ? name : undefined
}

/** The file of `files` that `specifier` names from `importer`, if it names one. */
export const named = (files: ReadonlyMap<string, string>, importer: string, specifier: string) =>
  candidates(importer, specifier).find((candidate) => files.has(candidate))

/** Whether `importer` reads through `kit` a name the kit re-exports from no fixture: a product
 *  value, which a build generator reads through `generators.ts`. */
function readsProduct(files: ReadonlyMap<string, string>, importer: string, kit: string) {
  const fixtures = new Set(
    importFacts(kit, files.get(kit)!)
      .reExports.filter(({ specifier }) => isTestModule(specifier))
      .map(({ alias }) => alias),
  )
  const { imports, reExports, stars } = importFacts(importer, files.get(importer)!)
  const reads = [
    ...imports,
    ...reExports.map(({ specifier, name }) => ({ specifier, names: [name] })),
    ...stars.map((specifier) => ({ specifier, names: '*' as const })),
  ]
  return reads.some(
    ({ specifier, names }) =>
      named(files, importer, specifier) === kit &&
      (names === '*' || names.some((name) => !fixtures.has(name))),
  )
}

/** What a crossing is read against: the files, path to text, and those the code families load. */
export interface Tree {
  readonly files: ReadonlyMap<string, string>
  readonly families: ReadonlySet<string>
}

/** Whether `importer`'s reference of `form` to `imported`, a file of `module` it stands outside of,
 *  crosses its border: a dynamic load from no code loader, or a static one through no door its
 *  importer may use — a build generator's read of a kit's product value, a `*Code.ts` file
 *  statically from no file the code families load. */
export function crossesFromOutside(
  module: BorderedModule,
  importer: string,
  imported: string,
  form: string,
  { files, families }: Tree,
): boolean {
  if (form === 'import()' || form === 'new URL()') return !CODE_LOADERS.has(importer)
  const door = doorOf(module, imported)
  if (door === 'kit.fixture.ts' && GENERATOR.test(importer) && !isTestModule(importer))
    return readsProduct(files, importer, imported)
  if (door !== undefined) return !DOORS[door]!(importer)
  return !(imported.endsWith('Code.ts') && families.has(importer))
}
