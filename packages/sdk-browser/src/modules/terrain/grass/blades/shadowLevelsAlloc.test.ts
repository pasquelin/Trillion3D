// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createBladeShadowFollow, followBladeShadows } from './shadowLevels.ts'

test('following the shadows allocates nothing image after image', () => {
  // The corners told are kept, as the maps' list keeps what it reads: none made for the call.
  const told: ArrayLike<number>[] = []
  const follow = createBladeShadowFollow(4),
    changes = {
      worldChanged: (lo: ArrayLike<number>, hi: ArrayLike<number>) =>
        void ((told[0] = lo), (told[1] = hi)),
    },
    plan = { last: 11, windLevel: 10 },
    origin = [0, 0, 0],
    image = {
      suns: [{ originWorld: origin, lightDirection: [0.3, -0.8, 0.52], levelBias: 2 }],
      sunCount: 1,
      ...{ low: 0, high: 1, extent: [-1e3, -1e3, 1e3, 1e3], reach: 0.6, key: [1, 2, 3, 4] },
    }
  const frame = (k: number) => {
    origin[0] = k * 0.01
    followBladeShadows(follow, plan, image, changes)
  }
  for (let k = 0; k < 100; k++) frame(k)
  const bytes = grown(frame, [frame, followBladeShadows])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  assert.equal(told[0], follow.lo)
})
