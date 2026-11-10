/** The caches of the engine's test scenes, which git never tracks, compiled from their committed
 *  sources by this checkout's native compiler, on demand (`pnpm run compile:caches`) and before
 *  their readers. */
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { firstNewer } from '../../packages/sdk-node/src/compiler/freshness.mts'
import { heavyStep } from './heavy-lock.ts'
import {
  compileFullCache,
  type FullCompile,
  nativeCompiler,
  requireNativeCompiler,
  TRIANGLE_BUDGET,
} from './native-compiler.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

/** A scene folder, relative to the root, holding `source` and the `cache` compiled from it. */
export interface CookedScene extends Pick<
  FullCompile,
  'source' | 'cache' | 'simplification' | 'partitionGrid' | 'stdio'
> {
  directory: string
}

/** The folder of `scene`'s cache, relative to its directory: `cache` unless it names another. */
export const cacheOf = ({ cache = 'cache' }: CookedScene) => cache

/** The scenes the engine's tests read, beside them under `tests/`: a terrain of one large mesh,
 *  a garden of parametric rings under a light, a sphere under thousands of hair strands, and a
 *  figure skinned on Unreal's mannequin bones standing on a floor of its own. */
export const TEST_SCENES: Record<string, CookedScene> = {
  'mountain-terrain': {
    directory: 'tests/fixtures/scenes/mountain-terrain',
    source: 'source/geometry.gltf',
    simplification: 'qem-endpoints',
  },
  'kinetic-garden': {
    directory: 'tests/fixtures/scenes/kinetic-garden',
    source: 'source/garden.gltf',
  },
  'hair-strands': {
    directory: 'tests/fixtures/scenes/hair-strands',
    source: 'source/hair.usda',
  },
  'skinned-figure': {
    directory: 'tests/fixtures/scenes/skinned-figure',
    source: 'source/geometry.gltf',
    // One figure on its floor, read without a session that would place streamed cells: every
    // node in its core, as an actor Unreal does not load spatially.
    partitionGrid: false,
  },
}

/** The source folder of `scene`, absolute. */
export const sourceOf = ({ directory }: CookedScene, root = REPOSITORY_ROOT) =>
  resolve(root, directory, 'source')

/** Written beside a compiled cache: the options it was compiled with and the source files it
 *  read, so a file removed or renamed since, which no timestamp shows, makes it stale. */
const stampPath = (scene: CookedScene, root = REPOSITORY_ROOT) =>
  resolve(root, scene.directory, cacheOf(scene), 'compiled-with.json')
const stampOf = (scene: CookedScene, root = REPOSITORY_ROOT) => {
  // `none` as `compileFullCache` defaults it, not the compiler's default: the stamps pin it.
  const { source, simplification = 'none', partitionGrid } = scene
  const files = readdirSync(sourceOf(scene, root), { recursive: true }).map(String).sort()
  // A scene that names no grid keeps the stamp it had: JSON leaves the key out.
  return JSON.stringify({ source, simplification, budget: TRIANGLE_BUDGET, files, partitionGrid })
}

/** When the compiler was built, or null when there is none to compare with; a compiler older than
 *  its sources makes every cache stale, so the run refuses it instead of keeping its output. */
function compilerTime(): number | null {
  try {
    return statSync(nativeCompiler()).mtimeMs
  } catch (error) {
    return String(error).includes('COMPILER_STALE') ? Infinity : null
  }
}

/** Compiles the cache of `scene` again, from nothing, and stamps it. */
export function compileCache(scene: CookedScene): void {
  const { directory, ...compile } = scene
  const cwd = resolve(REPOSITORY_ROOT, directory),
    cache = cacheOf(scene)
  rmSync(resolve(cwd, cache), { recursive: true, force: true })
  compileFullCache({ cwd, ...compile, cache })
  rmSync(resolve(cwd, cache, 'native/.lock'), { force: true })
  writeFileSync(stampPath(scene), stampOf(scene))
}

/** Whether the cache of `scene` is missing, compiled with other options, or older than a file of
 *  its source or than the compiler built at `compiled`. */
export function isStale(
  scene: CookedScene,
  root = REPOSITORY_ROOT,
  compiled = compilerTime(),
): boolean {
  const stamp = stampPath(scene, root)
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== stampOf(scene, root)) return true
  const since = statSync(stamp).mtimeMs
  return (compiled ?? 0) > since || firstNewer(sourceOf(scene, root), since) !== null
}

/** Compiles every stale cache of `scenes`. Without a compiler, a `required` run throws; another
 *  names what it left and goes on, for a caller that may read none of them. */
export function compileCaches(required = true, scenes = Object.values(TEST_SCENES)): void {
  const compiled = compilerTime()
  const stale = scenes.filter((scene) => isStale(scene, REPOSITORY_ROOT, compiled))
  if (!stale.length) return
  try {
    requireNativeCompiler()
  } catch (error) {
    if (required) throw error
    const names = stale.map((scene) => `${scene.directory}/${cacheOf(scene)}`).join(', ')
    console.warn(`Scene caches not compiled (${(error as Error).message}): ${names}.`)
    return
  }
  // Only a real compilation is a heavy step: a fresh check never waits for another worktree's.
  heavyStep('compile:caches', () => {
    for (const scene of stale) compileCache(scene)
  })
}

if (import.meta.main) compileCaches()
