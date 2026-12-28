import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TEXTURE_PREVIEW_VERSION } from '../../packages/sdk-core/src/contracts/writtenFormats.ts'
import { manifest } from '../../tests/fixtures/manifest/manifestBinary.ts'
import { writeCompiledCache } from '../../tests/fixtures/manifest/pagedManifest.ts'
import { compileCache, compileEach, isStale, stampOf, type CookedScene } from './scene-caches.ts'

const scene: CookedScene = { directory: 'scene', source: 'source/model.gltf' }

/** A root holding `scene`, its source older than its cache, the cache's head changed by `head`,
 *  stamped as `compileCache` stamps it; removed when `t` ends. */
async function rootWith(t: TestContext, head: object) {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-scene-caches-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'scene/source/model.gltf')
  await mkdir(join(source, '..'), { recursive: true })
  await writeFile(source, '{}')
  await utimes(source, 1_000, 1_000)
  const cache = join(root, 'scene/cache')
  await writeCompiledCache(cache, { ...manifest(), ...head })
  await writeFile(join(cache, 'compiled-with.json'), stampOf(scene, root))
  return root
}
const levels = (version: number) => ({ textures: { url: 'textures', version } })

// Behaviour: a cache the runtime refuses is stale though no source, option or compiler moved
// since: another version is compiled again, never served (#1850).
test('a cache the runtime does not read is stale, whatever its stamp says', async (t) => {
  const current = await rootWith(t, levels(TEXTURE_PREVIEW_VERSION))
  const older = await rootWith(t, levels(TEXTURE_PREVIEW_VERSION - 1))
  const model = await rootWith(t, { errorModel: 'dag-group-qem-v1' })
  const cut = await rootWith(t, levels(TEXTURE_PREVIEW_VERSION))
  await rm(join(cut, 'scene/cache/native/full/key/clusters.json'))
  assert.equal(await isStale(scene, current, 0), false)
  assert.equal(await isStale(scene, older, 0), true, 'texture levels of another version')
  assert.equal(await isStale(scene, model, 0), true, 'another error model')
  assert.equal(await isStale(scene, cut, 0), true, 'a file missing')
})

/** A root holding `scene`, and a compiler that writes it the same refused cache every time. */
async function refusedCompiler(t: TestContext) {
  const root = await rootWith(t, levels(TEXTURE_PREVIEW_VERSION - 1))
  const written = join(root, 'written')
  await rm(join(root, 'scene/cache/compiled-with.json'))
  cpSync(join(root, 'scene/cache'), written, { recursive: true })
  const compile = ({ cwd, cache = 'cache' }: { cwd: string; cache?: string }) =>
    cpSync(written, join(cwd, cache), { recursive: true })
  return { root, compile }
}

// Behaviour: a cache compiled again that the runtime still refuses — a compiler behind the runtime
// it ships with — is refused in the runtime's words and left unstamped (#1850).
test('a cache the runtime still refuses once compiled again is refused in its words', async (t) => {
  const { root, compile } = await refusedCompiler(t)
  await assert.rejects(
    compileCache(scene, root, compile),
    /still refused: .*texture levels are version/,
  )
  assert.equal(existsSync(join(root, 'scene/cache/compiled-with.json')), false)
})

// Behaviour: a refused cache or a compiler that fails on one scene stops no other: each scene is
// compiled, and every failure is said at the end (#1850).
test('every cache is compiled though one fails, the failures said together at the end', async (t) => {
  const { root, compile } = await refusedCompiler(t)
  const [broken, after]: CookedScene[] = ['broken', 'after'].map((directory) => ({
    directory,
    source: 'source/model.gltf',
  }))
  for (const { directory } of [broken, after])
    cpSync(join(root, 'scene/source'), join(root, directory, 'source'), { recursive: true })
  const failing = (job: { cwd: string; cache?: string }) => {
    if (job.cwd.endsWith('broken')) throw new Error('the compiler crashed')
    compile(job)
  }
  await assert.rejects(compileEach([scene, broken, after], root, failing), (error: Error) => {
    const lines = error.message.split('\n')
    assert.equal(lines.length, 3)
    assert.match(lines[0], /^COMPILE_CACHES: scene: .*texture levels are version/)
    assert.match(lines[1], /^COMPILE_CACHES: broken: the compiler crashed/)
    assert.match(lines[2], /^COMPILE_CACHES: after: .*texture levels are version/)
    return true
  })
  assert.equal(existsSync(join(root, 'after/cache/native/full/manifest.json')), true)
})
