// Where the thin water's bent ray passes close to the edge of an object standing in the water (`waterEdge`): what it met is told from what
// it passed behind, however few places the way is read at (#1744). The volume is the shipped one (`waterRefraction.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { seen } from './waterRefraction.fixture.ts'
import type { Shot } from './waterShot.fixture.ts'

/** The pole of the proof on the card (`tests/gpu/water/water-pole.gpu.ts`), seen from nearby in a small image. */
const NEAR_POLE: Shot = {
  ...{ depth: 0.5, eye: 2, pitch: Math.atan(2 / 3.4) / DEG2RAD, display: [480, 360] },
  pole: { x: 0.15, z: -3.4, lean: -0.309, half: 0.026, top: 0.955, deep: 0.025 },
}

test('the pole keeps one whole edge on every row under the reads and strides of the lower quality levels', () => {
  for (const [thinWaterRefractionReads, thinWaterRefractionStride, rows] of [
    [8, 10, [181, 182, 183]],
    [6, 16, [183, 184, 191]],
  ] as const)
    for (const y of rows) {
      const settings = { thinWaterRefractionReads, thinWaterRefractionStride }
      let shown = ''
      for (let x = 230; x < 262; x++) {
        const got = seen({ ...NEAR_POLE, settings, at: [(x + 0.5) / 480, (y + 0.5) / 360] })
        shown += !got.covered && got.pole > 0.5 ? '#' : ' '
      }
      const stretches = (shown.match(/#+/g) ?? []).length
      assert.equal(stretches, 1, `${thinWaterRefractionReads} reads, row ${y}: "${shown}"`)
    }
})
