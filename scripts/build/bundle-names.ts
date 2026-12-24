// The names the CDN bundle's files pass each other, written once: a last step of the bundle's
// build (`build-bundle.ts`), on the files esbuild wrote. esbuild exports each symbol a chunk
// shares under a second short name (`export{sf as a,Dae as b,…}`), and the page's entry imports
// what it re-exports under a third: two thousand pairs of random letters no compression shortens,
// 7 kB of the core's gzip. A shared chunk here exports its symbols by the names its own code gives
// them, and an entry that only re-exports does so from the chunk itself. No code of a module
// changes, nor what a page imports; the source maps follow.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Metafile } from 'esbuild'
import { readJson, underFolder } from '../git/repository-files.ts'
import { staticClosure } from './bundle-hoist.ts'

/** One file of the bundle: its source, and its source map's `mappings`. */
export type BundleFile = { source: string; mappings: string }

/** An import statement as esbuild writes them, at a file's head: a chunk's names, or a bare one. */
const HEAD_IMPORT = /import(?:\{([^{}]*)\}from)?"\.\/([^"]+)";/y
/** A file named past the head: an import, or an export from another file, `HEAD_IMPORT` did not read. */
const LATER_IMPORT = /\bfrom\s*["']\.\/([^"']+)["']/g
/** The export clause as esbuild writes it: one, a file's last statement. */
const LAST_EXPORT = /export\{([^{}]*)\};(?=\n(?:\/\/# sourceMappingURL=[^\n]*\n?)?$)/

/** A pair `[name, alias]` of a clause: `name as alias`, or `name` for both. */
const pairsOf = (clause: string) =>
  clause.split(',').map((item) => {
    const [name, alias = name] = item.trim().split(' as ')
    return [name, alias] as const
  })

/** A clause of `pairs`, in the order given: sorted names compress best. */
const clauseOf = (pairs: readonly (readonly [string, string])[]) =>
  pairs.map(([name, alias]) => (name === alias ? name : `${name} as ${alias}`)).join(',')

/** `pairs` in the order of their `at`th name. */
const sorted = (pairs: readonly (readonly [string, string])[], at: 0 | 1) =>
  [...pairs].sort((a, b) => (a[at] < b[at] ? -1 : 1))

/** The statement by which a file imports `pairs` from the chunk `from`, or exports them again from
 *  it; without a pair, the bare import that runs the chunk. */
const linkOf = (word: 'import' | 'export', from: string, pairs: Parameters<typeof clauseOf>[0]) =>
  pairs.length ? `${word}{${clauseOf(pairs)}}from"./${from}";` : `import"./${from}";`

/** The import statements at the head of `source`, and where its code starts. */
function headOf(source: string) {
  const imports: { from: string; pairs: (readonly [string, string])[] }[] = []
  let end = 0
  for (;;) {
    HEAD_IMPORT.lastIndex = end
    const found = HEAD_IMPORT.exec(source)
    if (!found) return { imports, end }
    imports.push({ from: found[2], pairs: found[1] ? pairsOf(found[1]) : [] })
    end = HEAD_IMPORT.lastIndex
  }
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** `mappings` of a file whose first line's code moved by `delta` columns: a column is written as
 *  its distance from the one before it, so the line's first segment alone moves. */
export function shiftedMappings(mappings: string, delta: number) {
  const digits = /^[A-Za-z0-9+/]+/.exec(mappings)?.[0]
  if (!digits || !delta) return mappings // no code on the first line
  let value = 0,
    length = 0,
    digit: number
  do {
    digit = BASE64.indexOf(digits[length])
    value += (digit & 31) * 2 ** (5 * length++)
  } while (digit & 32)
  let left = (value / 2 + delta) * 2 // the first column of a line is never negative
  let written = ''
  do {
    const low = left % 32
    left = Math.floor(left / 32)
    written += BASE64[left ? low + 32 : low]
  } while (left)
  return written + mappings.slice(length)
}

/** `source`, whose code is one export of what `imports` bring, exporting it from each chunk itself;
 *  `undefined` where it holds code of its own, or exports a name none of them brings. */
function reExporting(source: string, { imports, end }: ReturnType<typeof headOf>) {
  const exported = LAST_EXPORT.exec(source)
  if (!exported || exported.index !== end || !imports.length) return undefined
  const left = new Map(pairsOf(exported[1]).map(([local, name]) => [name, local]))
  const clauses = imports.map(({ from, pairs }) => {
    const named = new Map(pairs.map(([name, local]) => [local, name]))
    const taken: (readonly [string, string])[] = []
    for (const [name, local] of left) {
      const kept = named.get(local)
      if (kept === undefined) continue
      taken.push([kept, name])
      left.delete(name)
    }
    return linkOf('export', from, sorted(taken, 1))
  })
  if (left.size) return undefined
  return clauses.join('') + source.slice(end + exported[0].length)
}

/**
 * `files`, the bundle's by name, with each symbol a chunk of `shared` exports named as its code
 * names it, in the chunk and in every file that imports it. `shared` are chunks made of what others
 * share alone, which only those files import: a family's own chunk, whose names a page reads from
 * its dynamic import, keeps them. An import or an export written in a form not read here is refused:
 * its file would ask a chunk for a name it no longer has.
 */
export function namedOnce(files: ReadonlyMap<string, BundleFile>, shared: ReadonlySet<string>) {
  const own = new Map<string, Map<string, string>>()
  for (const [name, { source }] of files) {
    const exported = shared.has(name) ? LAST_EXPORT.exec(source) : null
    if (!exported && shared.has(name) && source.includes('export{'))
      throw new Error(`the bundle's ${name}: its export is not read`)
    if (exported) own.set(name, new Map(pairsOf(exported[1]).map(([local, as]) => [as, local])))
  }
  return new Map(
    [...files].map(([name, { source, mappings }]) => {
      const { imports, end } = headOf(source)
      for (const [, from] of source.slice(end).matchAll(LATER_IMPORT))
        if (own.has(from))
          throw new Error(`the bundle's ${name}: its import of ${from} is not read`)
      const renamed = imports.map(({ from, pairs }) => ({
        from,
        pairs: pairs.map(([as, local]) => [own.get(from)?.get(as) ?? as, local] as const),
      }))
      const forwarded = reExporting(source, { imports: renamed, end })
      if (forwarded !== undefined) return [name, { source: forwarded, mappings }]
      const head = renamed
        .map(({ from, pairs }) => linkOf('import', from, sorted(pairs, 0)))
        .join('')
      const body = own.has(name)
        ? source
            .slice(end)
            .replace(LAST_EXPORT, () => `export{${[...own.get(name)!.values()].sort().join(',')}};`)
        : source.slice(end)
      return [name, { source: head + body, mappings: shiftedMappings(mappings, head.length - end) }]
    }),
  )
}

/** The chunks `namedOnce` names again in the bundle whose page imports `entry`, by their paths in
 *  `outputs`: those made for no entry that are the core's or import from it. A chunk keeps the hash
 *  esbuild gave its name before this step, and the core's hash, which moves with every version, is
 *  part of theirs: a cached copy of another version never stands under one of these names. */
function namedAgain(outputs: Metafile['outputs'], entry: string) {
  const core = new Set(staticClosure(outputs, entry))
  return Object.keys(outputs).filter(
    (file) =>
      file.endsWith('.js') &&
      !outputs[file].entryPoint &&
      staticClosure(outputs, file).some((one) => core.has(one)), // the file itself is one
  )
}

/** Writes the names of the bundle at `dist` once (`namedOnce`): each JavaScript file its build made
 *  (`metafile`) with its source map, `entry` the file a page imports. */
export function writeNamesOnce(
  dist: string,
  { outputs }: Pick<Metafile, 'outputs'>,
  entry: string,
) {
  const paths = Object.keys(outputs).filter((file) => file.endsWith('.js'))
  const named = (file: string) => underFolder(dist, file)
  const mapOf = (name: string) => join(dist, `${name}.map`)
  const maps = new Map(
    paths.map((file) => [named(file), readJson(mapOf(named(file))) as { mappings: string }]),
  )
  const files = new Map(
    [...maps].map(([name, { mappings }]) => [
      name,
      { source: readFileSync(join(dist, name), 'utf8'), mappings },
    ]),
  )
  const page = paths.find((file) => named(file) === entry)
  if (!page) throw new Error(`the bundle's build made no ${entry}`)
  const again = new Set(namedAgain(outputs, page).map(named))
  for (const [name, { source, mappings }] of namedOnce(files, again)) {
    writeFileSync(join(dist, name), source)
    if (mappings !== files.get(name)!.mappings)
      writeFileSync(mapOf(name), JSON.stringify({ ...maps.get(name), mappings }))
  }
}
