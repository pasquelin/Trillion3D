/** The caches of the engine's test scenes, which git never tracks, compiled from their committed
 *  sources by this checkout's native compiler, on demand (`pnpm run compile:caches`) and before
 *  their readers. */
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readCacheManifest } from '../../bench/runner/assets/cacheManifest.ts'
import {
  assertCacheIdentity,
  assertCacheReady,
} from '../../packages/sdk-core/src/contracts/cache.ts'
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
 *  figure skinned on mannequin bones standing on a floor of its own. */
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
    // node in its core.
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
export const stampOf = (scene: CookedScene, root = REPOSITORY_ROOT) => {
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

/** A compiler of one cache: the native one (`compileFullCache`), unless a test gives its own. */
type Compile = (job: FullCompile) => void

/** Why this runtime refuses the compiled cache under `cache`, by a load's own checks on its whole
 *  manifest, in their words; null when it reads it. */
async function cacheRefusal(cache: string): Promise<string | null> {
  try {
    const { manifest } = await readCacheManifest(resolve(cache, 'native', 'full'))
    assertCacheReady(manifest, 'full')
    assertCacheIdentity(manifest)
    return null
  } catch (error) {
    return messageOf(error)
  }
}
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Compiles the cache of `scene` again, from nothing, and stamps it. A cache this runtime still
 *  refuses — a compiler behind it — is refused in its words, unstamped. */
export async function compileCache(
  scene: CookedScene,
  root = REPOSITORY_ROOT,
  compile: Compile = compileFullCache,
): Promise<void> {
  const { directory, ...options } = scene
  const cwd = resolve(root, directory),
    cache = cacheOf(scene)
  rmSync(resolve(cwd, cache), { recursive: true, force: true })
  compile({ cwd, ...options, cache })
  rmSync(resolve(cwd, cache, 'native/.lock'), { force: true })
  const refusal = await cacheRefusal(resolve(cwd, cache))
  if (refusal) throw new Error(`compiled again, it is still refused: ${refusal}`)
  writeFileSync(stampPath(scene, root), stampOf(scene, root))
}

/** Whether the cache of `scene` is missing, compiled with other options, older than a file of its
 *  source or than the compiler built at `compiled`, or refused by this runtime (`cacheRefusal`). */
export async function isStale(
  scene: CookedScene,
  root = REPOSITORY_ROOT,
  compiled = compilerTime(),
): Promise<boolean> {
  const stamp = stampPath(scene, root)
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== stampOf(scene, root)) return true
  const since = statSync(stamp).mtimeMs
  if ((compiled ?? 0) > since || firstNewer(sourceOf(scene, root), since) !== null) return true
  return (await cacheRefusal(resolve(root, scene.directory, cacheOf(scene)))) !== null
}

/** Compiles the cache of each of `scenes`; one that fails stops no other: the failures are thrown
 *  together at the end. */
export async function compileEach(
  scenes: readonly CookedScene[],
  root = REPOSITORY_ROOT,
  compile: Compile = compileFullCache,
): Promise<void> {
  const failures: string[] = []
  for (const scene of scenes)
    try {
      await compileCache(scene, root, compile)
    } catch (error) {
      failures.push(`COMPILE_CACHES: ${scene.directory}: ${messageOf(error)}`)
    }
  if (failures.length) throw new Error(failures.join('\n'))
}

/** Compiles every stale cache of `scenes`; without a compiler, throws before any is compiled. */
export async function compileCaches(scenes = Object.values(TEST_SCENES)): Promise<void> {
  const compiled = compilerTime()
  const stale: CookedScene[] = []
  for (const scene of scenes) if (await isStale(scene, REPOSITORY_ROOT, compiled)) stale.push(scene)
  if (!stale.length) return
  requireNativeCompiler()
  // Only a real compilation is a heavy step: a fresh check never waits for another worktree's.
  await heavyStep('compile:caches', () => compileEach(stale))
}

if (import.meta.main) await compileCaches()
