// The volumes' file is read once however often its reader is called, and again once that read is
// let go (`forget`, the volumes module's stop): a start reads it as if asked then.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import { unmetered } from '../../../geometry/cluster/byteMeter.ts'
import { sparseVolumesReader } from './sparseVolumeLoad.ts'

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
    await manifestOf(bytes),
    'https://cache.test/scene/',
    undefined,
    unmetered,
  )
  assert.ok(reader, 'a manifest that announces the file has a reader')
  assert.equal(fetched.mock.callCount(), 0, 'nothing read before the first call')

  const first = await reader()
  assert.equal(await reader(), first, 'asked again, the same read answers')
  assert.equal(fetched.mock.callCount(), 1)

  reader.forget()
  assert.equal(fetched.mock.callCount(), 1, 'letting go reads nothing')
  assert.notEqual(await reader(), first, 'let go, the file is read again')
  assert.equal(fetched.mock.callCount(), 2)
})

test('a cache whose manifest announces no volumes has no reader', async () => {
  const manifest = {} as unknown as ClusterManifest
  assert.equal(
    sparseVolumesReader(manifest, 'https://cache.test/scene/', undefined, unmetered),
    undefined,
  )
})
