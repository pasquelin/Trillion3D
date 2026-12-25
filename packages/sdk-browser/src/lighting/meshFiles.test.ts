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
const NONE: MeshLight = { fields: [], imprints: [] }
const file = (offset: number) => ({ offset, base: `cache-${offset}/` }) as unknown as MeshFile

/** The files a session opened on the cache at rank `opened` follows — on no model, none —, each
 *  read answered by hand; what each `image` is given anew, the world DAG drawn from `world.at`. */
function followed(opened?: number, first = opened === undefined ? NONE : light(opened)) {
  const reads = new Map<number, ReturnType<typeof createDeferred<MeshLight>>>()
  const signals: AbortSignal[] = [],
    said: string[] = [],
    shown: MeshLight[] = [],
    world: { at?: string } = {},
    asked = { images: 0 }
  const engine = new AbortController()
  const files = createMeshFiles([file(opened ?? -1), first], {
    read: ({ offset }, signal) => {
      const read = createDeferred<MeshLight>()
      reads.set(offset, read)
      signals.push(signal)
      return read.promise
    },
    refused: (what, reason) => void said.push(`${what}: ${reason}`),
  })
  const opening = files.take(undefined)!
  files.bind(engine.signal, () => void asked.images++)
  const image = () => {
    const now = files.take(world.at)
    if (now) shown.push(now)
  }
  const follow = (...offsets: number[]) => (files.follow(offsets.map(file)), image())
  const land = async (offset: number, brought: MeshLight) => {
    reads.get(offset)!.resolve(brought)
    await new Promise(setImmediate)
    image()
  }
  return { files, reads, signals, said, shown, engine, follow, land, image, world, asked, opening }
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

test('the cells that light the scene are those of the world DAG it draws, whatever file landed first', async () => {
  const { follow, land, shown, world, image } = followed()
  follow(1, 2)
  await land(2, light(2, 6))
  assert.deepEqual(ranks(shown.at(-1)), [2], 'no world DAG is drawn yet: none of its cells')
  world.at = 'cache-1/'
  image()
  assert.deepEqual(ranks(shown.at(-1)), [2], 'its own cells have not landed: no other’s stand in')
  await land(1, light(1, 5))
  assert.deepEqual(ranks(shown.at(-1)), [1, 5, 2])
  assert.deepEqual(
    shown.at(-1)!.imprints.map(({ mesh }) => mesh),
    [1, 5, 2],
    'the imprints are chosen as the fields are',
  )
})

test('files that land between two images are given to the next one together, and to no other', async () => {
  const { follow, reads, shown, image, asked } = followed(0)
  follow(0, 3, 8)
  const before = asked.images
  for (const offset of [3, 8]) reads.get(offset)!.resolve(light(offset))
  await new Promise(setImmediate)
  assert.equal(asked.images - before, 2, 'a held view is asked an image')
  image()
  image()
  assert.deepEqual(shown.map(ranks), [[0, 3, 8]])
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
  const { follow, reads, shown, image } = followed(0)
  follow(0, 3)
  const first = reads.get(3)!
  follow(0)
  follow(0, 3)
  reads.get(3)!.resolve(light(4))
  first.resolve(light(3))
  await new Promise(setImmediate)
  image()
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

test('an engine closed, its device lost, its session given no signal, stops every read and says nothing', async () => {
  const { follow, reads, engine, signals, said, shown, image } = followed(0)
  follow(0, 3, 8)
  engine.abort()
  assert.deepEqual(
    signals.map(({ aborted }) => aborted),
    [true, true],
  )
  reads.get(3)!.reject(new Error('aborted'))
  reads.get(8)!.resolve(light(8))
  await new Promise(setImmediate)
  image()
  assert.deepEqual([said.length, shown.length], [0, 0])
})

test('a mip refused once its cache lights the scene takes that cache’s light away, and throws nothing', async () => {
  const { follow, land, said, shown, engine, image } = followed(0)
  follow(0, 3)
  const read = () => Promise.reject(new Error('a corrupt mip'))
  await land(3, light(3, undefined, [{ read }]))
  const [, lit] = shown.at(-1)!.fields
  const [first, again] = [lit.mips[0].read!(), lit.mips[0].read!()]
  await new Promise(setImmediate)
  image()
  assert.equal((await first).bricks.length, 0)
  await again
  assert.deepEqual(said, ['the mesh fields and imprints of cache-3/: Error: a corrupt mip'])
  assert.deepEqual(shown.map(ranks), [[0, 3], [0]])
  engine.abort()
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

test('two mips under way as their cache goes, the first refused, the other after: neither throws', async () => {
  const { follow, land, signals, said, shown, image } = followed(0)
  follow(0, 3)
  const [one, two] = [createDeferred<never>(), createDeferred<never>()]
  await land(3, light(3, undefined, [{ read: () => one.promise }, { read: () => two.promise }]))
  const reading = shown.at(-1)!.fields[1].mips.map((mip) => mip.read!())
  one.reject(new Error('a corrupt mip'))
  await new Promise(setImmediate)
  image()
  await reading[0]
  follow(0)
  assert.equal(signals[0].aborted, false, 'its first read ended long ago')
  two.reject(new Error('aborted'))
  assert.equal((await reading[1]).bricks.length, 0)
  image()
  assert.deepEqual([said.length, shown.map(ranks)], [1, [[0, 3], [0]]])
})

test('a mip refused of the cache the session opened on takes its light away as any other’s', async () => {
  const read = () => Promise.reject(new Error('a corrupt mip'))
  const { opening, said, shown, image } = followed(0, light(0, undefined, [{ read }]))
  const mip = opening.fields[0].mips[0].read!()
  await new Promise(setImmediate)
  image()
  assert.equal((await mip).bricks.length, 0)
  assert.deepEqual([shown.map(ranks), said.length], [[[]], 1])
})

test('a mip refused is not there for the images drawn before the scene lets its field go', async () => {
  const { follow, land, shown, image } = followed(0)
  follow(0, 3)
  const read = () => Promise.reject(new Error('a corrupt mip'))
  await land(3, light(3, undefined, [{ read }]))
  let answered = false
  const mip = shown.at(-1)!.fields[1].mips[0].read!().then(() => (answered = true))
  await new Promise(setImmediate)
  assert.equal(answered, false, 'a capture draws on, its light unmoved')
  image()
  await mip
  assert.deepEqual(ranks(shown.at(-1)), [0])
})

test('a cache read twice, its first record without light, still lights the far world', async () => {
  const lent = { base: 'one/' } as MeshFile
  const files = createMeshFiles([{ ...lent, offset: 0 }, NONE], {
    read: async () => light(1, 5),
    refused: () => {},
  })
  const both = [0, 1].map((offset) => ({ ...lent, offset }))
  files.follow(both)
  await new Promise(setImmediate)
  assert.deepEqual(ranks(files.take('one/')), [1, 5])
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
