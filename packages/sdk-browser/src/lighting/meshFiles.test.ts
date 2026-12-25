// The meshes' fields and imprints a session follows (`meshFiles.ts`): every cache's, whatever the
// order their reads land in, as a session opened on all of them holds them (#1807); and what a
// cache gone, a read cut short or refused, a session closed leaves behind: nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { MeshImprints } from '../../../sdk-core/src/lighting/meshImprintsFile.ts'
import { createDeferred } from '../../../sdk-core/src/runtime/deferred.ts'
import { createMeshFiles, type MeshFile, type MeshLight } from './meshFiles.ts'

const light = (mesh: number, cell?: number, mips: object[] = []): MeshLight => {
  const list = [{ mesh, hlodCell: false, mips }]
  if (cell !== undefined) list.push({ mesh: cell, hlodCell: true, mips })
  return { fields: list as unknown as MeshField[], imprints: list as unknown as MeshImprints[] }
}
const file = (offset: number) => ({ offset, base: `cache-${offset}/` }) as unknown as MeshFile

/** The files a session opened on the cache at rank `opened` follows, each read answered by hand. */
function followed(opened?: number) {
  const reads = new Map<number, ReturnType<typeof createDeferred<MeshLight>>>()
  const signals: AbortSignal[] = [],
    said: string[] = [],
    shown: MeshLight[] = []
  const session = new AbortController()
  const files = createMeshFiles(opened === undefined ? undefined : [opened, light(opened)], {
    read: ({ offset }, signal) => {
      const read = createDeferred<MeshLight>()
      reads.set(offset, read)
      signals.push(signal)
      return read.promise
    },
    signal: session.signal,
    refused: (what, reason) => void said.push(`${what}: ${reason}`),
  })
  const follow = (...offsets: number[]) =>
    files.follow(offsets.map(file), (now) => void shown.push(now))
  const land = async (offset: number, brought: MeshLight) => {
    reads.get(offset)!.resolve(brought)
    await new Promise(setImmediate)
  }
  return { files, reads, signals, said, shown, session, follow, land }
}
const ranks = (now: MeshLight | undefined) => now?.fields.map(({ mesh }) => mesh)

test('every cache’s meshes are shown as its files land, in the caches’ order whatever theirs', async () => {
  const { follow, land, shown, reads } = followed(0)
  follow(0, 3, 8)
  assert.deepEqual([...reads.keys()], [3, 8], 'the one the session opened on is not read again')
  await land(8, light(8))
  assert.deepEqual(ranks(shown.at(-1)), [0, 8])
  await land(3, light(3))
  assert.deepEqual(ranks(shown.at(-1)), [0, 3, 8])
  assert.deepEqual(
    shown.at(-1)!.imprints.map(({ mesh }) => mesh),
    [0, 3, 8],
  )
  follow(0, 3, 8)
  assert.equal(shown.length, 2, 'the same caches: nothing read, nothing shown')
})

test('the cells of one world DAG alone are shown, the first cache’s that has one', async () => {
  const { follow, land, shown } = followed()
  follow(1, 2)
  await land(1, light(1, 5))
  await land(2, light(2, 6))
  assert.deepEqual(ranks(shown.at(-1)), [1, 5, 2])
})

test('a cache gone while it is read stops its read, and what lands after shows nothing', async () => {
  const { follow, land, shown, signals, said, files } = followed(0)
  follow(0, 3)
  follow(0)
  assert.equal(signals[0].aborted, true)
  await land(3, light(3))
  assert.deepEqual([shown.length, said.length, files.count], [0, 0, 1])
})

test('a cache gone and back while its first read is out is read again, the first read’s answer dropped', async () => {
  const { follow, reads, shown } = followed(0)
  follow(0, 3)
  const first = reads.get(3)!
  follow(0)
  follow(0, 3)
  reads.get(3)!.resolve(light(4))
  first.resolve(light(3))
  await new Promise(setImmediate)
  assert.deepEqual(shown.map(ranks), [[0, 4]])
})

test('files that cannot be read are said, and the others stay shown', async () => {
  const { follow, land, reads, said, shown } = followed(0)
  follow(0, 3, 8)
  reads.get(3)!.reject(new Error('cut short'))
  await land(8, light(8))
  assert.deepEqual(said, ['the mesh fields and imprints of cache-3/: Error: cut short'])
  assert.deepEqual(ranks(shown.at(-1)), [0, 8])
  follow(0, 3, 8)
  assert.equal(reads.size, 2, 'not asked again and again')
})

test('a session closed, its device lost, stops every read and says nothing', async () => {
  const { follow, reads, session, signals, said, shown } = followed(0)
  follow(0, 3, 8)
  session.abort()
  assert.deepEqual(
    signals.map(({ aborted }) => aborted),
    [true, true],
  )
  reads.get(3)!.reject(new Error('aborted'))
  reads.get(8)!.resolve(light(8))
  await new Promise(setImmediate)
  assert.deepEqual([said.length, shown.length], [0, 0])
})

test('a mip refused once its cache lights the scene takes that cache’s light away, and throws nothing', async () => {
  const { follow, land, said, shown, session } = followed(0)
  follow(0, 3)
  const read = () => Promise.reject(new Error('a corrupt mip'))
  await land(3, light(3, undefined, [{ read }]))
  const [, lit] = shown.at(-1)!.fields
  assert.equal((await lit.mips[0].read!()).bricks.length, 0)
  await lit.mips[0].read!()
  assert.deepEqual(said, ['the mesh fields and imprints of cache-3/: Error: a corrupt mip'])
  assert.deepEqual(shown.map(ranks), [[0, 3], [0]])
  session.abort()
  await assert.rejects(lit.mips[0].read!(), /a corrupt mip/, 'a session closed drops it itself')
})

test('a cache let go once landed has the reads of its mips under way left to end unheard', async () => {
  const { follow, land, signals, said } = followed(0)
  follow(0, 3)
  const mip = createDeferred<never>()
  await land(3, light(3, undefined, [{ read: () => mip.promise }]))
  follow(0)
  assert.equal(signals[0].aborted, false)
  assert.deepEqual(said, [])
})

test('200 caches come and go: nothing of them is held', async () => {
  const { follow, land, files, shown } = followed(0)
  for (let k = 1; k <= 200; k++) {
    follow(0, k)
    if (k % 2) await land(k, light(k)) // the even ones leave while they are read
    follow(0)
    if (!(k % 2)) await land(k, light(k))
  }
  assert.equal(files.count, 1)
  assert.deepEqual(ranks(shown.at(-1)), [0])
})
