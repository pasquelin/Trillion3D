// The plan of the light functions under a limit is walked again at each image (`planLightFunctions`), the lamps sorted nearest first:
// filled in place — its lamps, their order, the materials' cells, the entries and the table kept —, an image whose lamps' distances
// cross makes nothing, measured as the optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first). It made a generator, two records a lamp, a sort's closure, its slots, a map, the entries, the granted lamps and a
// table at each image.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLightFunctionPlanner, planLightFunctions, type AtlasShape } from './plan.ts'
import { lampsAlong } from './plan.fixture.ts'

const AT: AtlasShape = { edge: 2, slot: 8, side: 16 }

test('a limited plan whose lamps’ distances cross at each image creates nothing', () => {
  // Three lamps, two entries granted: a and b at 1 and 2, the eye between them, nearer one then the other; c far, left out.
  const { store, materialOf } = lampsAlong([1, 2, 10])
  const planner = createLightFunctionPlanner()
  const eye = [0, 0, 0]
  const image = (i: number) => {
    eye[0] = i & 1 ? 1.4 : 1.6
    planLightFunctions(planner, store, AT, 3, eye, false, materialOf)
  }
  image(0)
  assert.equal(planner.plan.skipped, 1, 'limited: walked at each image')
  const bytes = grown(image, [image, planLightFunctions]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
