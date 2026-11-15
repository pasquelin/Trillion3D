// The work border of an engine module (#1527): one switch, code no page downloads while it is off,
// and folders an agent works in alone, without reading the rest of the tree. A module has two
// kinds of doors, and code outside its folders goes through them alone:
//   its light door, the `index.ts` at the root of each of its folders: the only file of the module
//                  another file imports statically, values and types alike — a type crossing is
//                  still a file outside that breaks when the inside moves;
//   its code doors, the files a dynamic `import()` of the code families names
//                  (`sdk-browser/src/session/host/families.ts`) or a worker's entry module does
//                  (`scripts/build/workers.ts`, `WORKERS`): only those load its code, by an
//                  `import()` or a file beside them (`new URL(…, import.meta.url)`).
// Inside, files import each other freely, and never through their own `index.ts`, which would
// close a ring through the door; a test, a fixture or a proof, which no source of the module
// imports, closes none, so it may test the door's own declarations there. A test or a fixture
// outside the folders is held like any other file: it reaches the module through its doors, or it
// lives inside. Every way a file names a module is read (`moduleReferences`): a side-effect
// import, a re-export, a reference path and `import x = require(…)` cross as an import does; a
// reference by no plain string — a worker started by its name (`besideModule`) — names no file,
// and crosses no border this check can see.
//
//   --module <name>   that module alone, its crossings listed even while it is not held.
import { posix } from 'node:path'
import { WORKERS } from '../build/workers.ts'
import { isTestModule, sourceFilesOf } from '../git/repository-files.ts'
import { candidates, moduleReferences } from './import-facts.ts'

/** A module whose border is read: its name, its folders, each ending in `/`, and whether it is
 *  held to it now — a crossing fails the check — or its crossings are counted and not failed on,
 *  until they are gone, never with a list of debts beside it. */
interface BorderedModule {
  readonly name: string
  readonly folders: readonly string[]
  readonly held: boolean
}

/**
 * The modules whose border is read. The physics' trees are where they stand today, beside its
 * descriptor's folder: once they move, every module's folders are `modules/<name>/` in both
 * packages, `sdk-browser/src` and `sdk-core/src`, and this table is read from those folders' names.
 * The sky is not read yet.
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
    held: false,
  },
] as const satisfies readonly BorderedModule[]

/** The modules that load a module's code as the program runs, by an `import()` or a file beside
 *  them: the code families and the workers' entries, which `dist/` names by their built path. */
const CODE_LOADERS: ReadonlySet<string> = new Set([
  'packages/sdk-browser/src/session/host/families.ts',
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

/** The border of each of `modules` in `files`: path to text, the files a specifier may name
 *  among them. */
export function moduleBorders(
  files: ReadonlyMap<string, string>,
  modules: readonly BorderedModule[] = MODULES,
): Border[] {
  const homeOf = (file: string) =>
    modules.find(({ folders }) => folders.some((folder) => file.startsWith(folder)))
  const isDoor = ({ folders }: BorderedModule, file: string) =>
    folders.some((folder) => file === `${folder}index.ts`)
  // A file outside every module can only name one by a path that holds a folder's name.
  const names = modules.flatMap(({ folders }) => folders.map((folder) => posix.basename(folder)))
  const reach = modules.map(({ name, held }) => ({
    name,
    held,
    importers: new Set<string>(),
    reached: new Set<string>(),
    crossings: [] as Crossing[],
  }))
  for (const [file, text] of files) {
    const home = homeOf(file)
    if (!home && !names.some((name) => text.includes(name))) continue
    for (const { specifier, form, line } of moduleReferences(file, text)) {
      if (specifier === null) continue
      const imported = candidates(file, specifier).find((candidate) => files.has(candidate))
      if (imported === undefined) continue
      const module = homeOf(imported)
      if (!module) continue
      const border = reach[modules.indexOf(module)]
      let crosses: boolean
      if (module === home) crosses = !isTestModule(file) && isDoor(module, imported)
      else {
        border.importers.add(file)
        border.reached.add(imported)
        const loads = form === 'import()' || form === 'new URL()'
        crosses = loads ? !CODE_LOADERS.has(file) : !isDoor(module, imported)
      }
      if (crosses) border.crossings.push({ importer: file, line, imported })
    }
  }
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
      `${failed} crossing(s) of a held module's border: import its index.ts, or load its code ` +
        'from the code families.',
    )
    process.exitCode = 1
  }
}
