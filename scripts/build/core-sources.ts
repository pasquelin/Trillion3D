import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Metafile } from 'esbuild'
import { readJson, underFolder } from '../git/repository-files.ts'
import { NOT_IN_CORE, type NotInCore } from './not-in-core.ts'

/** Beside the CDN bundle, the sources each of its files holds: `build-bundle.ts` writes it from
 *  esbuild's metafile, `cleanBundle` removes it with the bundle, the package never ships it. */
export const BUNDLE_SOURCES = 'trillion3d.module.js.sources.json'

/** Each output file of the bundle at `dist`, by name: its sources, under `dist`, and the minified
 *  bytes each one takes in it. */
type BundleSources = Record<string, Record<string, number>>

/** The `BundleSources` of an esbuild metafile whose outputs and inputs lie under `dist`. */
export function bundleSources(metafile: Metafile, dist: string): BundleSources {
  const under = (path: string) => underFolder(dist, path)
  return Object.fromEntries(
    Object.entries(metafile.outputs)
      .filter(([file]) => file.endsWith('.js'))
      .map(([file, { inputs }]) => [
        under(file),
        Object.fromEntries(
          Object.entries(inputs).map(([path, { bytesInOutput }]) => [under(path), bytesInOutput]),
        ),
      ]),
  )
}

/** Whether one of `prefixes` covers `source`. */
export const covers = (prefixes: readonly string[], source: string) =>
  prefixes.some((prefix) => source.startsWith(prefix))

/** The folder a source is listed under: its package's own `src/` and the folder below it. */
const folderOf = (source: string) => {
  const parts = source.split('/')
  const depth = parts[1] === 'src' ? 3 : 2
  return parts.length > depth ? parts.slice(0, depth).join('/') : source
}

/**
 * The core's sources at `dist`, `files` being its files: the minified bytes of each source folder,
 * the largest first; what of `groups` it holds, by name and source: a source a group covers and
 * that same group does not hold (`forbidden`); and the held sources it no longer holds (`stale`),
 * an exemption left behind by a rename or a removal. `null` without the sources file: a bundle
 * built before it existed.
 */
export function coreSources(
  dist: string,
  files: readonly string[],
  groups: readonly NotInCore[] = NOT_IN_CORE,
) {
  const path = join(dist, BUNDLE_SOURCES)
  if (!existsSync(path)) return null
  const sources = readJson(path) as BundleSources
  const held = new Map<string, number>()
  for (const file of files)
    for (const [source, bytes] of Object.entries(sources[file] ?? {}))
      if (bytes > 0) held.set(source, (held.get(source) ?? 0) + bytes)
  const folders = new Map<string, number>()
  for (const [source, bytes] of held)
    folders.set(folderOf(source), (folders.get(folderOf(source)) ?? 0) + bytes)
  const forbidden = groups.flatMap(({ name, under, held: kept }) =>
    [...held.keys()]
      .filter((source) => covers(under, source) && !kept.includes(source))
      .map((source) => `${name} (${source})`),
  )
  const stale = groups.flatMap(({ name, held: kept }) =>
    kept.filter((source) => !held.has(source)).map((source) => `${name} (${source})`),
  )
  return { folders: [...folders].sort((a, b) => b[1] - a[1]), forbidden, stale, holds: held }
}
