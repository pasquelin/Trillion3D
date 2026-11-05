import test from 'node:test'
import assert from 'node:assert/strict'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import { fileOf } from '../../../../../sdk-core/src/lighting/rayTracingFile.fixture.ts'
import { unmetered } from '../../../geometry/cluster/byteMeter.ts'
import { sha256Hex } from '../../../geometry/streaming/sha256Hex.ts'
import { rayTracingReader } from './rayTracingLoad.ts'

const BASE = 'http://site.test/cache/'

/** A manifest that announces `bytes`, whose file answers `served`, and the reads it was asked. */
async function reader(bytes: Uint8Array<ArrayBuffer>, served = bytes) {
  const version = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true)
  const metadata = {
    rayTracing: { file: 'rayTracing.bin', version, bytes: bytes.byteLength },
    files: {
      'rayTracing.bin': { bytes: bytes.byteLength, sha256: await sha256Hex(bytes.slice().buffer) },
    },
  } as unknown as ClusterManifest
  const asked: string[] = []
  const fetched = globalThis.fetch
  globalThis.fetch = (async (url: string) => (
    asked.push(url),
    new Response(served.slice())
  )) as never
  return {
    read: rayTracingReader(metadata, BASE, undefined, unmetered),
    asked,
    restore: () => void (globalThis.fetch = fetched),
  }
}

test('a manifest with no ray section has no reader, and one that lists no file is refused at the open', () => {
  assert.equal(rayTracingReader({} as ClusterManifest, BASE, undefined, unmetered), undefined)
  const unlisted = {
    rayTracing: { file: 'rayTracing.bin', version: 7, bytes: 1 },
  } as unknown as ClusterManifest
  assert.throws(() => rayTracingReader(unlisted, BASE, undefined, unmetered), /lists no such file/)
})

test('nothing is read until asked, and the file comes parsed', async () => {
  const bytes = fileOf() as Uint8Array<ArrayBuffer>
  const { read, asked, restore } = await reader(bytes)
  try {
    assert.deepEqual(asked, [])
    const file = await read!()
    assert.deepEqual(asked, [`${BASE}rayTracing.bin`])
    assert.ok(file.records.length > 0)
  } finally {
    restore()
  }
})

test('a file of another size or fingerprint is refused as corrupt', async () => {
  const bytes = fileOf() as Uint8Array<ArrayBuffer>
  const flipped = bytes.slice()
  flipped[flipped.length - 1] ^= 1
  for (const [served, words] of [
    [bytes.subarray(0, bytes.length - 4), /bytes received/],
    [flipped, /Corrupt cache object: SHA-256/],
  ] as const) {
    const { read, restore } = await reader(bytes, served as Uint8Array<ArrayBuffer>)
    try {
      await assert.rejects(read!(), words)
    } finally {
      restore()
    }
  }
})
