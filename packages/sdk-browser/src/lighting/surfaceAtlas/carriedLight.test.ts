// The light a page captured again starts with where its mesh deforms: a texel its surface comes to takes the light of the nearest that had one (`carriedLight`,
// `copyWgsl.ts`), where it was black in every reflection until its page was lit again. The shipped WGSL run as JavaScript over an atlas of one imprint.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { resampleLightingProgramOf } from './copyWgsl.ts'
import { createGrownImprints } from './grownImprints.ts'

/** The texels along the side of the imprint, and the lanes of a tile. */
const SIDE = 128,
  LANES = 64
type Pair = [number, number]
type Carried = { direct: number[]; indirect: number[]; covered: boolean }

/** The carry's functions over an imprint whose texel (x, y) had a surface, lit 5 directly and 2 by bounces, where `had` says. */
const carryOver = (had: (x: number, y: number) => boolean) =>
  shaderRun<{
    carryOffset(lane: number): Pair
    carriedAt(imprint: object, index: number, uv: Pair): Carried
  }>(resampleLightingProgramOf(false, WORD_LIGHT_FORMAT), ['carryOffset', 'carriedAt'], {
    params: { radiosity: 1 },
    directAtlas: 5,
    indirectAtlas: 2,
    scImprintLocal: (_: unknown, uv: Pair) => [...uv, 0],
    scComputeSample: (_: unknown, __: number, uv: Pair) => ({
      valid: true,
      uv,
      weights: [0, 0, 0.5, 0.5],
    }),
    scGatherBase: (uv: Pair) => uv.map((x) => Math.floor(x * SIDE)),
    scDepths4: ([x, y]: Pair) => [1, 1, had(x + 1, y) ? 0.5 : 1, had(x, y) ? 0.5 : 1],
    scLight4: (light: number, _: Pair, w: number[]) =>
      Array<number>(3).fill(light * w.reduce((a, b) => a + b, 0)),
  })

test('a texel that had a surface keeps the light of the surface alone; one that had none finds the nearest', () => {
  const run = carryOver((x) => x < 40)
  const at = (x: number, y: number) => run.carriedAt({}, 0, [(x + 0.5) / SIDE, (y + 0.5) / SIDE])
  assert.deepEqual(at(20, 60), { direct: [5, 5, 5], indirect: [2, 2, 2], covered: true })
  // On the edge, the empty texel beside it takes none of its light away.
  assert.deepEqual(at(39, 60).direct, [5, 5, 5])
  assert.equal(at(44, 60).covered, false)
  assert.equal(at(-3, 60).covered, false, 'outside the imprint there is none')
  const nearest = (x: number, y: number) => {
    for (let lane = 0; lane < LANES; lane++) {
      const [dx, dy] = run.carryOffset(lane)
      if (at(x + dx, y + dy).covered) return Math.hypot(dx, dy)
    }
    return undefined
  }
  assert.equal(Math.round(nearest(44, 60)!), 8)
  assert.equal(Math.round(nearest(100, 60)!), 128 / 2 + 0, 'sixty texels away')
})

test('the imprints of a mesh that deforms say so, those of one at rest do not', () => {
  const imprintsOf = createGrownImprints()
  const localBox = new Float64Array([0, 0, 0, 1, 2, 1])
  assert.equal(imprintsOf({ localBox })?.deforms, false)
  assert.equal(imprintsOf({ localBox: localBox.slice(), deformReach: 0.1 })?.deforms, true)
})
