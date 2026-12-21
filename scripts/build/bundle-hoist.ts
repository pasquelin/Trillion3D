// What a build's members share beside their host (`sharedBeside`), which a second build hoists
// into it, and the files an output imports statically (`staticClosure`).
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Metafile } from 'esbuild'

/** `entry`, an output of a build, and every output it imports statically, at any depth, by their
 *  names in `outputs`, in the order a browser meets them: what it fetches before `entry` runs. A
 *  chunk imported on demand (`import()`) is left to the code that asks it. */
export function staticClosure(outputs: Metafile['outputs'], entry: string): string[] {
  const seen = new Set<string>()
  const visit = (path: string) => {
    if (seen.has(path) || !outputs[path]) return
    seen.add(path)
    for (const { path: next, kind } of outputs[path].imports)
      if (kind === 'import-statement') visit(next)
  }
  visit(entry)
  return [...seen]
}

/**
 * The modules a host's members share beside it, in the build `metafile` made from `root`: those of
 * every chunk that is no entry's own, that `host` (an entry's module, by its path) does not import
 * statically, and that only entries `member` accepts reach statically — each by its path, an
 * entry's module apart, and one that `may` refuses, or that imports statically one it refuses,
 * apart: hoisted, a module brings what it imports. A first build, written nowhere, finds them; the
 * second hoists them into the host (`hoistedInto`): one file where esbuild made one per set of
 * members that reach them.
 */
export function sharedBeside(
  metafile: Pick<Metafile, 'outputs' | 'inputs'>,
  { root, host, member, may = () => true }: SharedHost,
) {
  const { outputs } = metafile
  const entry = (file: string) => {
    const point = outputs[file]?.entryPoint
    return point === undefined ? undefined : resolve(root, point)
  }
  const reached = (file: string) => new Set(staticClosure(outputs, file))
  const files = Object.keys(outputs)
  const hosting = files.find((file) => entry(file) === host)
  if (!hosting) return []
  const held = reached(hosting)
  const entries = new Set<string>()
  const reachers = new Map<string, string[]>()
  for (const file of files) {
    const point = entry(file)
    if (point === undefined) continue
    entries.add(point)
    if (file === hosting) continue
    for (const one of reached(file)) append(reachers, one, point)
  }
  const shared = files.flatMap((file) =>
    entry(file) !== undefined || held.has(file) || !reachers.get(file)?.every(member)
      ? []
      : Object.keys(outputs[file]!.inputs).map((input) => resolve(root, input)),
  )
  // A module refuses where it, or one it imports statically at any depth, is one `may` refuses:
  // walked back from each refused module through its importers, so a cycle needs no answer of a
  // module still under way.
  const importers = new Map<string, string[]>()
  for (const [input, { imports }] of Object.entries(metafile.inputs))
    for (const { path: next, kind } of imports) {
      if (kind === 'import-statement') append(importers, resolve(root, next), resolve(root, input))
    }
  const modules = new Set([
    ...Object.keys(metafile.inputs).map((input) => resolve(root, input)),
    ...importers.keys(),
  ])
  const refused = new Set<string>()
  const walk = [...modules].filter((path) => existsSync(path) && !may(path))
  for (let path = walk.pop(); path !== undefined; path = walk.pop()) {
    if (refused.has(path)) continue
    refused.add(path)
    for (const importer of importers.get(path) ?? []) walk.push(importer)
  }
  return [...new Set(shared)].filter(
    (path) => existsSync(path) && !entries.has(path) && !refused.has(path),
  )
}

/** Where `sharedBeside` reads a build: the folder its paths are named from (esbuild's
 *  `absWorkingDir`), the host entry's module and the entries that are its members, each by its
 *  module's path. */
export interface SharedHost {
  readonly root: string
  readonly host: string
  readonly member: (entry: string) => boolean
  /** Whether the host may hold a module, by its path: any, unless told. */
  readonly may?: (path: string) => boolean
}

/** Adds `value` to the list `map` holds under `key`, made on its first value. Not the maths'
 *  `appendTo`: another repository's build imports this module, which imports nothing outside its
 *  folder. */
function append(map: Map<string, string[]>, key: string, value: string) {
  const all = map.get(key)
  if (all) all.push(value)
  else map.set(key, [value])
}
