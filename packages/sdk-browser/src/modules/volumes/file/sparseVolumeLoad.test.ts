// The volumes' file is read once however often its reader is called, and again once that read is
// let go (`forget`, the volumes module's stop): a start reads it as if asked then, a download the
// stop found under way aborted, never beside the next.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import { unmetered } from '../../../geometry/cluster/byteMeter.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { SceneState } from '../liveShadingState.ts'
import { readSparse } from '../sparseFiles.ts'
import { sparseVolumesReader, type SparseVolumesReader } from './sparseVolumeLoad.ts'
import { turns, stepUntil } from '../../../../../../tests/kit/turns.ts'

const FILE = 'sparseVolumes.bin'

/** The manifest of a cache whose volumes file holds `bytes`, as its build announces it. */
async function manifestOf(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  // Only the section and the file's entry are read by the volumes' reader.
  return {
    sparseVolumes: { version: 1, file: FILE, bytes: bytes.length, volumes: [] },
    files: { [FILE]: { bytes: bytes.length, sha256 } },
  } as unknown as ClusterManifest
}

test('the volumes file is read once however often it is asked, and again once its read is let go', async (t) => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response(bytes.slice()))
  const reader = sparseVolumesReader(
    { metadata: await manifestOf(bytes), base: 'https://cache.test/scene/' },
    undefined,
    unmetered,
  )
  assert.equal(fetched.mock.callCount(), 0, 'nothing read before the first call')

  const first = await reader.files()[0].read()
  assert.equal(await reader.files()[0].read(), first, 'asked again, the same read answers')
  assert.equal(fetched.mock.callCount(), 1)

  reader.forget()
  assert.equal(fetched.mock.callCount(), 1, 'letting go reads nothing')
  assert.notEqual(await reader.files()[0].read(), first, 'let go, the file is read again')
  assert.equal(fetched.mock.callCount(), 2)
})

test('a read let go while it downloads is aborted, and the read asked after it is the one under way', async (t) => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  const signals: AbortSignal[] = []
  // The first download never ends of itself; it fails once its signal aborts. The next answers.
  const fetched = t.mock.method(globalThis, 'fetch', (_url: unknown, init?: RequestInit) => {
    const signal = init!.signal!
    signals.push(signal)
    if (signals.length > 1) return Promise.resolve(new Response(bytes.slice()))
    return new Promise<Response>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    )
  })
  const reader = sparseVolumesReader(
    { metadata: await manifestOf(bytes), base: 'https://cache.test/scene/' },
    undefined,
    unmetered,
  )!
  const stopped = reader.files()[0].read()
  await stepUntil(() => signals.length, 200, turns, 1)
  assert.equal(signals.length, 1, 'its download under way')
  reader.forget()
  await assert.rejects(stopped)
  assert.equal(signals[0].aborted, true, 'the download let go is aborted')
  await reader.files()[0].read()
  assert.equal(fetched.mock.callCount(), 2, 'one download more, none beside it')
  assert.equal(signals[1].aborted, false)
})

/** The volumes a scene holds of the files `reader` follows, all read. */
async function joined(reader: SparseVolumesReader) {
  const scene = { uploads: new Map(), landed: new Map() } as unknown as SceneState
  const rt = { run: { gate: { resourcesChanged() {} } } } as unknown as WebgpuPagesRuntime
  readSparse(rt, scene, reader)
  // Its reads themselves are awaited, which `readSparse` heard first: a slow machine checks a file's hash for longer than any count of turns.
  await Promise.all(reader.files().map((file) => file.read()))
  assert.equal(scene.landed.size, reader.files().length)
  return scene.sparse!
}

/** The manifest of a cache whose volumes file, of `bytes`, holds the volume node `node` cites. */
async function citing(node: number, bytes: Uint8Array<ArrayBuffer>) {
  const manifest = await manifestOf(bytes)
  const volume = { node, uri: 'smoke.vdb', resolution: [1, 1, 1], mipLevels: 1, formats: [1, 0] }
  const frames = [{ offset: 0, bytes: bytes.length, matrix: new Array(16).fill(0) }]
  Object.assign(manifest, {
    sparseVolumes: {
      version: 1,
      file: FILE,
      bytes: bytes.length,
      volumes: [{ ...volume, frames }],
    },
  })
  return manifest
}

test('a cache that joins after the opening brings its volumes, and one that leaves takes them away', async (t) => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response(bytes.slice()))
  const ground = { metadata: {} as ClusterManifest, base: 'https://cache.test/ground/' }
  const smoke = { metadata: await citing(3, bytes), base: 'https://cache.test/smoke/' }
  const fire = { metadata: await citing(5, bytes), base: 'https://cache.test/fire/' }
  const reader = sparseVolumesReader(ground, undefined, unmetered)
  assert.equal(reader.announced(), false, 'a scene that cites no volume has no file to read')
  const opened = reader.revision()

  reader.follow([ground, smoke])
  assert.equal(reader.announced(), true)
  assert.notEqual(reader.revision(), opened)
  assert.equal(fetched.mock.callCount(), 0, 'following reads nothing')
  assert.equal((await joined(reader)).volumeOfNode(3)?.uri, 'smoke.vdb')
  assert.equal(fetched.mock.callCount(), 1)

  const followed = reader.revision()
  reader.follow([ground, smoke])
  assert.equal(reader.revision(), followed, 'the same caches change nothing')

  reader.follow([ground, smoke, fire])
  const both = await joined(reader)
  assert.ok(both.volumeOfNode(3) && both.volumeOfNode(5))
  assert.equal(fetched.mock.callCount(), 2, 'the file held is not read again')

  reader.follow([ground, fire])
  assert.equal((await joined(reader)).volumeOfNode(3), undefined)
  reader.follow([ground])
  assert.equal(reader.announced(), false)
  assert.equal(fetched.mock.callCount(), 2)
})

test('two caches that cite a volume at one node: the first answers, or the one named', async (t) => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes.slice()))
  const smoke = { metadata: await citing(1, bytes), base: 'https://cache.test/smoke/' }
  const fire = { metadata: await citing(1, bytes), base: 'https://cache.test/fire/' }
  const reader = sparseVolumesReader(smoke, undefined, unmetered)
  reader.follow([smoke, fire])
  const both = await joined(reader)
  const [first, second] = both.volumes
  assert.notEqual(first, second)
  assert.equal(both.volumeOfNode(1), first)
  assert.equal(both.volumeOfNode(1, smoke.base), first)
  assert.equal(both.volumeOfNode(1, fire.base), second)
  assert.equal(both.volumeOfNode(1, 'https://cache.test/gone/'), undefined)
  reader.follow([fire])
  assert.equal((await joined(reader)).volumeOfNode(1), second, 'the first gone, the other answers')
})
