// The engine's sources as the tests that hold a rule of its code by a search of its text walk
// them: every TypeScript module of a tree, the tests and the fixtures left out — those write the
// fields of their rigs —, and the folders of no source (dependencies, builds) passed by.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The folder of every package. */
export const PACKAGES = fileURLToPath(new URL('../../../../', import.meta.url))

/** The folders that hold no source of the engine. */
const NO_SOURCE = new Set(['node_modules', 'target', 'dist'])

/** Whether a file of that name is a module of the engine: TypeScript, no test nor fixture. */
const isEngineModule = (name: string) =>
  /\.m?ts$/.test(name) && !/\.(test|fixture)\.m?ts$/.test(name)

/** The path of each engine module under `dir`, depth first. */
export function* engineSources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!NO_SOURCE.has(entry.name)) yield* engineSources(path)
    } else if (isEngineModule(entry.name)) yield path
  }
}
