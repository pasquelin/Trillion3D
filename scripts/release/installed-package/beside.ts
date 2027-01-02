import { basename, dirname, join, posix } from 'node:path'
import { OWN_URL } from '../../build/bundle-rewrite.ts'
import { BUILT_RESOURCES } from '../../build/built-resources.ts'

/** One emitted chunk: its path under the bundle's root, and its text. */
export interface EmittedChunk {
  path: string
  text: string
}

/** What a chunk naming `marker` must find in its own folder: the modules it fetches by its own
 *  URL (`new URL('./x', import.meta.url)`) and the workers it starts (`besideModule`). */
export interface BesideRule {
  marker: string
  beside: string[]
}

/** Jolt's two modules with the worker that runs them: the physics a page fetches. */
export const PHYSICS_RULE: BesideRule = {
  marker: 'joltPhysics.wasm',
  beside: ['physicsWorker.js', 'joltPhysics.wasm', 'joltPhysicsThreads.wasm'],
}

/** The engine's modules, each fetched beside the chunk that names it: the math kernels' and the
 *  physics'. */
const BESIDE_RULES: BesideRule[] = [
  { marker: 'kernels.wasm', beside: ['kernels.wasm'] },
  PHYSICS_RULE,
]

/** Every rule's module found missing beside a chunk that names it, as one line each; a rule no
 *  chunk names is a line too — the bundle lost the code that loads it. Paths are checked in the
 *  chunk's own folder, whether it sits at the root or deeper. */
export function missingBeside(
  chunks: EmittedChunk[],
  assets: string[],
  rules: BesideRule[] = BESIDE_RULES,
): string[] {
  const present = new Set(assets)
  return rules.flatMap(({ marker, beside }) => {
    const naming = chunks.filter(({ text }) => text.includes(marker))
    if (!naming.length) return [`no chunk names ${marker}`]
    return naming.flatMap(({ path }) =>
      beside
        .filter((file) => !present.has(join(dirname(path), file)))
        .map((file) => `${path} does not find ${basename(file)} beside it`),
    )
  })
}

/** Every URL a chunk of `chunks` names by its own (`OWN_URL`) that points, from the chunk's folder,
 *  at no file of `files` (paths under one root, forward slashes), as one line each. A resource a
 *  local setup builds (`BUILT_RESOURCES`) is no fault where absent: the release builds none, and
 *  the engine refuses its absence by name. */
export function unresolvedUrls(chunks: EmittedChunk[], files: string[]): string[] {
  const present = new Set([...files, ...BUILT_RESOURCES])
  return chunks.flatMap(({ path, text }) =>
    [...text.matchAll(OWN_URL)]
      .map(([, , url]) => url!)
      .filter((url) => !present.has(posix.normalize(posix.join(posix.dirname(path), url))))
      .map((url) => `${path} names ${url}, which the package does not hold`),
  )
}
