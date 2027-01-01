// The table from the grid's objects to the cache's placements, and the one that stands in for it where a caller of the image cannot
// read the cache (#1768): two buffers — with one, a caller of the light's old format and one of its new one in the same image wrote
// it in turn before the one submit, and every hit read the last write — and ranks read again only where the list of roots moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { joinedTo } from '../distanceField/joinedRoots.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { createHitImprints } from './hitImprints.ts'

installGpuGlobals()

/** A session of three roots and a stand-in whose cache is made in `WORD_LIGHT_FORMAT`; what its table writes and how often its
 *  list of roots is walked. */
function session() {
  const { device } = fakeDevice()
  const count = { writes: 0, walks: 0 }
  device.queue.writeBuffer = () => void count.writes++
  const roots: object[] = [{}, {}, {}, { standIn: 0, standsFor: 2 }]
  const walk = roots.forEach.bind(roots)
  roots.forEach = (each) => (count.walks++, walk(each))
  const placements = { version: 1, rootsOf: (id: number) => [roots[id]] }
  const buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE })
  const rt = {
    layout: { selectionRoots: roots, ranksEpoch: 0 },
    views: {},
    surfaceAtlas: {
      atlases: { light: WORD_LIGHT_FORMAT, physical: {}, factors: buffer },
      tables: { buffer },
      feedback: {},
      placements,
      cache: { placements: new Map([[0, {}]]) },
    },
  } as unknown as WebgpuPagesRuntime
  return { hits: createHitImprints(device), rt, placements, count }
}
const OTHER: LightAtlasFormat = 'rgba16float'

// Mutant: the stand-ins' table is the cache's.
test('two callers of one image, one that reads the cache and one that cannot, each keep their own table, written once', () => {
  const { hits, rt, count } = session()
  const image = () => [
    hits.resources(rt, OTHER).instances,
    hits.resources(rt, WORD_LIGHT_FORMAT).instances,
  ]
  const [standIn, cached] = image()
  assert.notEqual(standIn, cached)
  assert.equal(count.writes, 2)
  assert.deepEqual(image(), [standIn, cached])
  assert.equal(count.writes, 2, 'nothing written again while nothing moves')
  hits.dispose()
})

// Mutant: the early return of the ranking left out.
test('placements that move over the same roots rank none of them again; a list that moves is ranked', () => {
  const { hits, rt, placements, count } = session()
  hits.resources(rt, WORD_LIGHT_FORMAT)
  assert.equal(count.walks, 1)
  for (let image = 0; image < 5; image++) {
    placements.version++
    hits.resources(rt, WORD_LIGHT_FORMAT)
  }
  assert.equal(count.walks, 1)
  rt.layout.ranksEpoch++
  hits.resources(rt, WORD_LIGHT_FORMAT)
  assert.equal(count.walks, 2)
  hits.dispose()
})

// Mutant: the ranks of the stand-ins that left kept, or those of the ones that joined left out.
test('stand-ins that join and leave are ranked alone, and the table reads as one made whole', () => {
  const { rt, placements, count } = session()
  const cut = rt.layout.selectionRoots as unknown as TrackedRoot[],
    head = { length: cut.length },
    standIns = [1, 2, 3].map((standIn) => ({ standIn, standsFor: 2 }) as TrackedRoot),
    walks = () => count.walks
  let list: readonly TrackedRoot[] = []
  /** Each list walks its own `forEach`, as the cut's does. */
  const drawing = (...drawn: number[]) => {
    list = joinedTo(head, [...cut, ...drawn.map((at) => standIns[at])])
    const walk = list.forEach.bind(list)
    Object.assign(list, { forEach: (each: never) => (count.walks++, walk(each)) })
    Object.assign(rt, { distanceFields: { scene: { meshes: { roots: list }, field: {} } } })
    const held = [0, ...drawn.map((at) => at + 5)]
    rt.surfaceAtlas!.cache.placements.clear()
    for (const id of held) rt.surfaceAtlas!.cache.placements.set(id, {} as never)
    placements.version++
  }
  placements.rootsOf = (id) => [id < 5 ? cut[id] : standIns[id - 5]]
  /** A table's words as its device holds them after an image. */
  const table = () => {
    const { device } = fakeDevice()
    let words: number[] = []
    device.queue.writeBuffer = (_buffer, _at, data, from = 0, length = 0) =>
      void (words = Array.from((data as Uint32Array).subarray(from, from + length)))
    const hits = createHitImprints(device)
    return { image: () => (hits.resources(rt, WORD_LIGHT_FORMAT), words), hits }
  }
  const kept = table()
  drawing(0, 1)
  kept.image()
  for (const drawn of [[1, 2], [2], [0, 1, 2], [0]]) {
    drawing(...drawn)
    const before = walks()
    const words = kept.image()
    assert.equal(walks(), before, 'the roots of the cut keep their ranks')
    const fresh = table()
    assert.deepEqual(words, fresh.image(), `stand-ins ${drawn}`)
    fresh.hits.dispose()
  }
  kept.hits.dispose()
})
