// The table from the grid's objects to the cache's placements, and the one that stands in for it where a caller of the image cannot
// read the cache (#1768): two buffers — with one, a caller of the light's old format and one of its new one in the same image wrote
// it in turn before the one submit, and every hit read the last write — and ranks read again only where the list of roots moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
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
