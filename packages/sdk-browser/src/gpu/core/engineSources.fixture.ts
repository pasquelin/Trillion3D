import { readdirSync, readFileSync } from 'node:fs'

const ROOT = new URL('../../', import.meta.url)

/** Every module of the engine under `src/` but those whose name `aside` matches (its tests and
 *  fixtures by default), by its path under `src/` in forward slashes, with its text. */
export const engineSources = (aside = /\.(test|fixture)\.ts$/) =>
  readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split('\\').join('/'))
    .filter((file) => file.endsWith('.ts') && !aside.test(file))
    .map((file) => [file, readFileSync(new URL(file, ROOT), 'utf8')] as const)
