// The border of a physics module read from a handful of files (`check-module-borders.test.ts`,
// `module-doors.test.ts`): its two folders, its own files the importers name, and the crossings.
import { moduleBorders } from './check-module-borders.ts'

export const BROWSER = 'packages/sdk-browser/src/physics/'
export const CORE = 'packages/sdk-core/src/physics/'
export const FAMILIES = 'packages/sdk-browser/src/session/host/families.ts'
const PHYSICS = [{ name: 'physics', folders: [BROWSER, CORE], held: true }]

/** The module's own files, which the importers below name: its two doors and two inside files. */
const INSIDE: [string, string][] = [
  [`${BROWSER}index.ts`, 'export const door = 1\n'],
  [`${CORE}index.ts`, 'export const coreDoor = 1\n'],
  [`${BROWSER}session/session.ts`, 'export const session = 1\n'],
  [`${CORE}options.ts`, 'export type Options = { gravity: number }\nexport const SIZE = 4\n'],
]

/** The border of the physics module read from `importers` beside its own files, the code's
 *  loaders those of the tree: the code families and the workers' entries. */
export const borderOf = (importers: Record<string, string>) =>
  moduleBorders(new Map([...INSIDE, ...Object.entries(importers)]), PHYSICS)[0]

/** The crossings of `importers`, each as `importer:line imported`. */
export const crossingsOf = (importers: Record<string, string>) =>
  borderOf(importers).crossings.map(
    ({ importer, line, imported }) => `${importer}:${line} ${imported}`,
  )
