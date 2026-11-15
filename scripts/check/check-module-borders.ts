// The work border of an engine module (#1527): one switch, code no page downloads while it is
// off, and folders an agent works in alone, without reading the rest of the tree. Code outside a
// module reaches it through its doors alone (`module-doors.ts`: their names, who may import each,
// the code doors and the facade exempt); this check reads every file's references to a held
// module and lists the crossings. `index.ts` and `engine.ts` are light: neither reaches by a
// static value import, through the module's files, its code — a file loaded on demand, a worker's
// entry or a `*Code.ts` file; a type-only import or re-export reaches nothing (`heavyBehindDoors`).
// Inside, files import each other freely and never through their own doors, which would close a
// ring through one; a test, a fixture or a proof, which no source of the module imports, closes
// none, so it may test a door's own declarations there. A test or a fixture outside the folders is
// held like any other file. Every way a file names a module is read (`moduleReferences`): a
// side-effect import, a re-export, a reference path and `import x = require(…)` cross as an import
// does; a reference by no plain string — a worker started by its name (`besideModule`) — names no
// file, and crosses no border this check can see.
//
//   --module <name>   that module alone, its crossings listed even while it is not held.
import { posix } from 'node:path'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'
import { isTestModule, sourceFilesOf } from '../git/repository-files.ts'
import { importFacts, moduleReferences } from './import-facts.ts'
import {
  CODE_LOADERS,
  crossesFromOutside,
  doorOf,
  DOOR_NAMES,
  FACADE,
  FAMILIES,
  LIGHT,
  loadsCode,
  MODULES,
  named,
  type BorderedModule,
  type Tree,
} from './module-doors.ts'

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

type References = ReturnType<typeof moduleReferences>

/** What the check reads of a file, parsed once a run however many walks reach it: the modules it
 *  names (`moduleReferences`) and those it loads as it is evaluated (`loadedAhead`). */
interface Reader {
  references(file: string): References
  ahead(file: string): string[]
}

/** The modules `file` loads as it is evaluated, by their specifiers: its value imports and its
 *  re-exports of values — a type-only one erased, an `import()` deferred. */
function loadedAhead(file: string, text: string, references: References): string[] {
  const { imports, reExports, stars } = importFacts(file, text)
  const values = imports.map(({ specifier }) => specifier)
  // Each `import()` is one entry of `imports`: taken out once, the static imports stay.
  for (const { specifier, form } of references) {
    const at = form === 'import()' && specifier !== null ? values.indexOf(specifier) : -1
    if (at !== -1) values.splice(at, 1)
  }
  return [...values, ...reExports.map(({ specifier }) => specifier), ...stars]
}

/** The reader of `files`, each file parsed at its first read. */
function readerOf(files: ReadonlyMap<string, string>): Reader {
  const references = new Map<string, References>()
  const ahead = new Map<string, string[]>()
  const reader: Reader = {
    references(file) {
      let read = references.get(file)
      if (!read) references.set(file, (read = moduleReferences(file, files.get(file)!)))
      return read
    },
    ahead(file) {
      let read = ahead.get(file)
      if (!read)
        ahead.set(file, (read = loadedAhead(file, files.get(file)!, reader.references(file))))
      return read
    },
  }
  return reader
}

/** The files each code loader of `files` loads, by an `import()` or a file beside it. */
function loadedBy(
  files: ReadonlyMap<string, string>,
  reader: Reader,
  loaders: Iterable<string>,
): Set<string> {
  const loaded = new Set<string>()
  for (const loader of loaders) {
    if (!files.has(loader)) continue
    for (const { specifier, form } of reader.references(loader)) {
      if (specifier === null || !loadsCode(form)) continue
      const file = named(files, loader, specifier)
      if (file !== undefined) loaded.add(file)
    }
  }
  return loaded
}

/** The crossings of the light doors of `module` among `files`: each module file a light door
 *  reaches by static values, through the module's own files, that is its code (`heavy`), on the
 *  door's line its walk to it leaves from. */
function heavyBehindDoors(
  files: ReadonlyMap<string, string>,
  reader: Reader,
  module: BorderedModule,
  heavy: (file: string) => boolean,
): Crossing[] {
  const inside = (file: string) => module.folders.some((folder) => file.startsWith(folder))
  const crossings: Crossing[] = []
  for (const door of files.keys()) {
    if (!LIGHT.has(doorOf(module, door) ?? '')) continue
    const seen = new Set([door])
    const lines = reader.references(door)
    const walk = reader.ahead(door).map((specifier) => ({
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
      else for (const next of reader.ahead(file)) walk.push({ from: file, specifier: next, line })
    }
  }
  return crossings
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
  const reader = readerOf(files)
  const onDemand = loadedBy(files, reader, CODE_LOADERS)
  const tree: Tree = { files, families: loadedBy(files, reader, [FAMILIES]) }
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
    for (const { specifier, form, line } of reader.references(file)) {
      if (specifier === null) continue
      const imported = named(files, file, specifier)
      if (imported === undefined) continue
      const module = homeOf(imported)
      if (!module) continue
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
    appendAll(reach[index].crossings, heavyBehindDoors(files, reader, module, heavy))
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
        `(${DOOR_NAMES.join(', ')}), keep ${[...LIGHT].join(' and ')} light, or load its code ` +
        'from the code families.',
    )
    process.exitCode = 1
  }
}
