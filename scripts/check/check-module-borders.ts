// The work border of an engine module (#1527): one switch, code no page downloads while it is
// off, and folders an agent works in alone, without reading the rest of the tree. Code outside a
// module reaches it through its doors alone, each a file of a fixed name (`DOORS`) at the root of
// one of the module's folders or of one of their direct sub-folders — a part of the module, with
// doors of its own, so reading one part moves no other; a door's name two levels down is no door:
//   `index.ts`        its public face, what a page gets: the packages' public indexes publish it
//                     (`PUBLISHERS`), a test, a fixture and a file under `bench/`, `scripts/` or
//                     `tests/` read it, and no engine source;
//   `engine.ts`       what the rest of the engine reads of it, through the narrowest door (a
//                     part's before the root's): any file;
//   `kit.fixture.ts`  what tests and tools read beyond those: a test or a fixture, and a file
//                     under `bench/`, `scripts/` or `tests/` — a build generator
//                     (`scripts/build/`), which writes product files, for the kit's fixtures
//                     alone, as it reads a product value through an `engine.ts` door. Named as a
//                     fixture, the tree's mark of test code, so no bundle or production gate
//                     reads it (`tsconfig*.json`, `knip.production.config.ts`, `check:cycles`);
//   `llm.ts`          its face to the LLM kit: a file under `packages/sdk-core/src/llm/`.
// `index.ts` and `engine.ts` are light: neither reaches by a static value import, through the
// module's files, its code — a file loaded on demand (below), a worker's entry or a `*Code.ts`
// file; a type-only import or re-export reaches nothing. A type crossing is still a file outside
// that breaks when the inside moves, so it crosses as a value does. The module's code goes through
// its code doors: a file a dynamic `import()` of the code families
// (`sdk-browser/src/session/host/families.ts`) or a worker's entry module
// (`scripts/build/workers.ts`, `WORKERS`) names — only those load it, by an `import()` or a file
// beside them (`new URL(…, import.meta.url)`) —, and a `*Code.ts` file, code another family
// composes, which only a file the code families load may import statically.
// Inside, files import each other freely and never through their own doors, which would close a
// ring through one; a test, a fixture or a proof, which no source of the module imports, closes
// none, so it may test a door's own declarations there. A test or a fixture outside the folders is
// held like any other file. The generated public facade (`packages/sdk/`, written by
// `scripts/sdkApi/generate-sdk-facade.ts`) is exempt: it re-exports each public name from the file
// that declares it, so the API reference names where a name lives, and no hand writes it. Every
// way a file names a module is read (`moduleReferences`): a side-effect import, a re-export, a
// reference path and `import x = require(…)` cross as an import does; a reference by no plain
// string — a worker started by its name (`besideModule`) — names no file, and crosses no border
// this check can see.
//
//   --module <name>   that module alone, its crossings listed even while it is not held.
import { posix } from 'node:path'
import { WORKERS } from '../build/workers.ts'
import { isTestModule, sourceFilesOf } from '../git/repository-files.ts'
import { candidates, importFacts, moduleReferences } from './import-facts.ts'

/** A module whose border is read: its name, its folders, each ending in `/`, and whether it is
 *  held to it now — a crossing fails the check — or its crossings are counted and not failed on,
 *  until they are gone, never with a list of debts beside it. */
interface BorderedModule {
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
const MODULES = [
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

/** A module's doors by their name, each with the files outside that may import it statically. */
const DOORS: Readonly<Record<string, (importer: string) => boolean>> = {
  'index.ts': (importer) => PUBLISHERS.has(importer) || isTool(importer),
  'engine.ts': () => true,
  'kit.fixture.ts': isTool,
  'llm.ts': (importer) => importer.startsWith('packages/sdk-core/src/llm/'),
}

/** A build generator writes the product files the production gates read
 *  (`knip.production.config.ts`, which reads no kit): it reads a kit for its fixtures alone. */
const GENERATOR = /^scripts\/build\//

/** The doors that stay light: no module code loaded on demand behind them. */
const LIGHT = new Set(['index.ts', 'engine.ts'])

/** The generated public facade, exempt: each name re-exported from the file that declares it. */
const FACADE = 'packages/sdk/'

const FAMILIES = 'packages/sdk-browser/src/session/host/families.ts'

/** The modules that load a module's code as the program runs, by an `import()` or a file beside
 *  them: the code families and the workers' entries, which `dist/` names by their built path. */
const CODE_LOADERS: ReadonlySet<string> = new Set([
  FAMILIES,
  ...WORKERS.map((built) => `packages/${built.replace(/\.js$/, '.ts')}`),
])

/** One import that crosses a border: who imports, on which line, and the module's file it names. */
interface Crossing {
  importer: string
  line: number
  imported: string
}

/** What reaches one module from outside: the files that import it, the files of it they import,
 *  doors included, and the crossings among those imports. */
interface Border {
  name: string
  held: boolean
  importers: number
  reached: number
  crossings: Crossing[]
}

/** The door `file` is of `module` — its name —, if it is one: at the root of one of its folders or
 *  of one of their direct sub-folders. */
function doorOf({ folders }: BorderedModule, file: string): string | undefined {
  const folder = folders.find((root) => file.startsWith(root))
  const steps = folder === undefined ? [] : file.slice(folder.length).split('/')
  const name = steps.at(-1)
  return name !== undefined && steps.length <= 2 && name in DOORS ? name : undefined
}

/** The file of `files` that `specifier` names from `importer`, if it names one. */
const named = (files: ReadonlyMap<string, string>, importer: string, specifier: string) =>
  candidates(importer, specifier).find((candidate) => files.has(candidate))

/** The files each code loader of `files` loads, by an `import()` or a file beside it. */
function loadedBy(files: ReadonlyMap<string, string>, loaders: Iterable<string>): Set<string> {
  const loaded = new Set<string>()
  for (const loader of loaders) {
    const text = files.get(loader)
    if (text === undefined) continue
    for (const { specifier, form } of moduleReferences(loader, text)) {
      if (specifier === null || (form !== 'import()' && form !== 'new URL()')) continue
      const file = named(files, loader, specifier)
      if (file !== undefined) loaded.add(file)
    }
  }
  return loaded
}

/** The modules `file` loads as it is evaluated, by their specifiers: its value imports and its
 *  re-exports of values — a type-only one erased, an `import()` deferred. */
function loadedAhead(file: string, text: string): string[] {
  const { imports, reExports, stars } = importFacts(file, text)
  const values = imports.map(({ specifier }) => specifier)
  // Each `import()` is one entry of `imports`: taken out once, the static imports stay.
  for (const { specifier, form } of moduleReferences(file, text)) {
    const at = form === 'import()' && specifier !== null ? values.indexOf(specifier) : -1
    if (at !== -1) values.splice(at, 1)
  }
  return [...values, ...reExports.map(({ specifier }) => specifier), ...stars]
}

/** The crossings of the light doors of `module` among `files`: each module file a light door
 *  reaches by static values, through the module's own files, that is its code (`heavy`), on the
 *  door's line its walk to it leaves from. */
function heavyBehindDoors(
  files: ReadonlyMap<string, string>,
  module: BorderedModule,
  heavy: (file: string) => boolean,
): Crossing[] {
  const inside = (file: string) => module.folders.some((folder) => file.startsWith(folder))
  const crossings: Crossing[] = []
  for (const [door, text] of files) {
    if (!inside(door) || !LIGHT.has(doorOf(module, door) ?? '')) continue
    const seen = new Set([door])
    const lines = moduleReferences(door, text)
    const walk = loadedAhead(door, text).map((specifier) => ({
      from: door,
      specifier,
      line: lines.find((reference) => reference.specifier === specifier)?.line ?? 1,
    }))
    while (walk.length) {
      const { from, specifier, line } = walk.pop()!
      const file = named(files, from, specifier)
      if (file === undefined || seen.has(file) || !inside(file)) continue
      seen.add(file)
      if (heavy(file)) crossings.push({ importer: door, line, imported: file })
      else
        for (const next of loadedAhead(file, files.get(file)!))
          walk.push({ from: file, specifier: next, line })
    }
  }
  return crossings
}

/** Whether `importer` reads through `kit` a name the kit re-exports from no fixture: a product
 *  value, which a build generator reads through an `engine.ts` door. */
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
interface Tree {
  readonly files: ReadonlyMap<string, string>
  readonly families: ReadonlySet<string>
}

/** Whether `importer`'s reference of `form` to `imported`, a file of `module` it stands outside of,
 *  crosses its border: a dynamic load from no code loader, or a static one through no door its
 *  importer may use — a build generator's read of a kit's product value, a `*Code.ts` file
 *  statically from no file the code families load. */
function crossesFromOutside(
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

/** The border of each of `modules` in `files`: path to text, the files a specifier may name
 *  among them. */
export function moduleBorders(
  files: ReadonlyMap<string, string>,
  modules: readonly BorderedModule[] = MODULES,
): Border[] {
  const homeOf = (file: string) =>
    modules.find(({ folders }) => folders.some((folder) => file.startsWith(folder)))
  // A file outside every module can only name one by a path that holds a folder's name.
  const names = modules.flatMap(({ folders }) => folders.map((folder) => posix.basename(folder)))
  const onDemand = loadedBy(files, CODE_LOADERS)
  const tree: Tree = { files, families: loadedBy(files, [FAMILIES]) }
  const reach = modules.map(({ name, held }) => ({
    name,
    held,
    importers: new Set<string>(),
    reached: new Set<string>(),
    crossings: [] as Crossing[],
  }))
  for (const [file, text] of files) {
    if (file.startsWith(FACADE)) continue
    const home = homeOf(file)
    if (!home && !names.some((name) => text.includes(name))) continue
    for (const { specifier, form, line } of moduleReferences(file, text)) {
      if (specifier === null) continue
      const imported = named(files, file, specifier)
      const module = imported === undefined ? undefined : homeOf(imported)
      if (!imported || !module) continue
      const border = reach[modules.indexOf(module)]
      let crosses: boolean
      if (module === home) crosses = !isTestModule(file) && doorOf(module, imported) !== undefined
      else {
        border.importers.add(file)
        border.reached.add(imported)
        crosses = crossesFromOutside(module, file, imported, form, tree)
      }
      if (crosses) border.crossings.push({ importer: file, line, imported })
    }
  }
  const heavy = (file: string) =>
    onDemand.has(file) || CODE_LOADERS.has(file) || file.endsWith('Code.ts')
  for (const [index, module] of modules.entries())
    reach[index].crossings.push(...heavyBehindDoors(files, module, heavy))
  return reach.map(({ name, held, importers, reached, crossings }) => ({
    name,
    held,
    importers: importers.size,
    reached: reached.size,
    crossings,
  }))
}

if (import.meta.main) {
  const flag = process.argv.indexOf('--module')
  const only = flag === -1 ? undefined : process.argv[flag + 1]
  if (only !== undefined && !MODULES.some(({ name }) => name === only))
    throw new Error(
      `Unknown module '${only}': expected one of ${MODULES.map(({ name }) => name).join(', ')}.`,
    )
  let failed = 0
  for (const border of moduleBorders(sourceFilesOf(/\.m?ts$/))) {
    if (only !== undefined && border.name !== only) continue
    const { held } = border
    console.log(
      `${border.name}${held ? '' : ' (not held yet)'}: ${border.importers} outside file(s) ` +
        `through ${border.reached} of its file(s), ${border.crossings.length} crossing(s)`,
    )
    const print = held ? console.error : console.log
    if (held || only !== undefined)
      for (const { importer, line, imported } of border.crossings)
        print(`  ${importer}:${line} → ${imported}`)
    if (held) failed += border.crossings.length
  }
  if (failed) {
    console.error(
      `${failed} crossing(s) of a held module's border: import the door your file may use ` +
        '(index.ts, engine.ts, kit.fixture.ts, llm.ts), keep index.ts and engine.ts light, or ' +
        'load its code from the code families.',
    )
    process.exitCode = 1
  }
}
