// What the caustics are planned from (`planCaustics`): nothing where nothing can move the sun's light, the waves the view
// shows, the windows held still under a moving camera, and the waves' phases carried to the windows' origin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import { WAVE_FLOATS } from '../../deformation/engine.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import { planCaustics } from './causticPlan.ts'
import { CAUSTIC_MAP_AT as M, CAUSTIC_VIEW_AT as V } from './layout.ts'
import { emptyPlan, lookDown, sheet, wavesAt } from './plan.fixture.ts'

const POOL = [-3, 0, -3, 3, 0, 3]
const rectOf = (view: Float32Array) => [...wordsOf(view).subarray(V.rect, V.rect + 4)]

test('nothing is planned without moving water in view, without a sun in it, nor at a depth of zero', () => {
  const pool = [sheet(POOL, wavesAt(0))]
  assert.equal(planCaustics(emptyPlan(), lookDown(pool)), true)
  assert.equal(planCaustics(emptyPlan(), lookDown([])), false, 'no water')
  assert.equal(planCaustics(emptyPlan(), lookDown([sheet(POOL, null)])), false, 'no waves')
  const flat = [sheet(POOL, wavesAt(0, 0))]
  assert.equal(planCaustics(emptyPlan(), lookDown(flat)), false, 'waves of no height')
  const aside = lookDown(pool, [200, 4, 0])
  assert.equal(planCaustics(emptyPlan(), aside), false, 'out of the view')
  const night = lookDown(pool, undefined, { sun: [0.6, 0.8, 0] })
  assert.equal(planCaustics(emptyPlan(), night), false, 'the sun under the horizon')
  assert.equal(planCaustics(emptyPlan(), lookDown(pool, undefined, { fadeDepth: 0 })), false)
})

test('the pixels read are those the water may cover, and all of them from within it', () => {
  const plan = emptyPlan()
  // Four metres under the eye of a 90° view, the pool's nearest face spans three quarters of the image.
  planCaustics(plan, lookDown([sheet(POOL, wavesAt(0))]))
  assert.deepEqual(rectOf(plan.view), [80, 80, 560, 560])
  planCaustics(plan, lookDown([sheet(POOL, wavesAt(0))], [0, -2, 0]))
  assert.deepEqual(rectOf(plan.view), [0, 0, 640, 640])
})

test('the meshes one water carries are one body; the nearest water of the view is the one planned', () => {
  const waves = wavesAt(0)
  const parts = [sheet(POOL, waves, 2), sheet([3, 0, -3, 8, 0, 3], waves, 5)]
  const plan = emptyPlan()
  planCaustics(plan, lookDown([sheet([-3, -9, -3, 3, -9, 3], wavesAt(-9)), ...parts]))
  assert.deepEqual([...plan.view.subarray(V.foot, V.foot + 4)], [-3, -3, 8, 3])
  assert.equal(plan.view[V.level], -4)
  assert.equal(plan.map[M.slices + 3], 5, 'down to the deepest part')
})

test('waters no waves carry bend the light by their ripples, one body at one level', () => {
  const link = {
    flatWater: { surface: new WaterSurface({ level: 0, waves: [] }), sea: null, hold() {} },
  }
  const flat = (bounds: readonly number[]) => {
    const item = sheet(bounds, null)
    return (
      Object.assign((item.drawSource as unknown as { node: object }).node, { _link: link }) && item
    )
  }
  const parts = [flat(POOL), flat([3, 0, -3, 8, 0, 3]), flat([-3, -9, -3, 3, -9, 3])]
  const plan = emptyPlan()
  assert.equal(planCaustics(plan, lookDown(parts)), false, 'no ripple, no bend')
  const ripples = { tile: 5, strength: 0.1, speed: 0.25, time: 0 }
  assert.equal(planCaustics(plan, lookDown(parts, undefined, { ripples })), true)
  assert.deepEqual([...plan.view.subarray(V.foot, V.foot + 4)], [-3, -3, 8, 3])
  assert.equal(plan.view[V.level], -4)
  // Basins at that level, dry ground between them: one box, each its own foot.
  const feetOf = () =>
    [0, 1, 2, 3].map((k) => [...plan.view.subarray(V.feet + 4 * k, V.feet + 4 * k + 4)])
  const NONE = [1, 1, -1, -1]
  assert.deepEqual(feetOf(), [[-3, -3, 8, 3], NONE, NONE, NONE])
  const apart = [flat([14, 0, -3, 16, 0, 3]), flat([10, 0, -3, 14, 0, 3])]
  const all = [...apart, ...parts]
  assert.equal(planCaustics(plan, lookDown(all, [9, 14, 0], { ripples })), true)
  assert.deepEqual([...plan.view.subarray(V.foot, V.foot + 4)], [-12, -3, 7, 3], 'both')
  assert.deepEqual(feetOf().sort(), [[-12, -3, -1, 3], [1, -3, 7, 3], NONE, NONE].sort())
})

test('past four basins the nearest have the pattern, and a camera that trembles between two moves none', () => {
  const link = {
    flatWater: { surface: new WaterSurface({ level: 0, waves: [] }), sea: null, hold() {} },
  }
  const basins = [0, 10, 20, 30, 40].map((x) => {
    const item = sheet([x, 0, 0, x + 1, 0, 1], null)
    Object.assign((item.drawSource as unknown as { node: object }).node, { _link: link })
    return item
  })
  const plan = emptyPlan(),
    ripples = { tile: 5, strength: 0.1, speed: 0.25, time: 0 }
  const lit = (x: number) => {
    planCaustics(plan, lookDown(basins, [x, 60, 0], { ripples }))
    return [0, 1, 2, 3].map((k) => plan.feet[4 * k]!).sort((a, b) => a - b)
  }
  assert.deepEqual(lit(20), [0, 10, 20, 30])
  assert.deepEqual([lit(20.8), lit(20.2), lit(21)], Array(3).fill([0, 10, 20, 30]))
  assert.deepEqual(lit(65), [10, 20, 30, 40])
})

test('a camera out in space plans windows of a bounded width', () => {
  for (const height of [3.9e5, 4e5, 1e9]) {
    const plan = emptyPlan()
    assert.equal(
      planCaustics(
        plan,
        lookDown([sheet([-1e9, 0, -1e9, 1e9, 0, 1e9], wavesAt(0))], [0, height, 0]),
      ),
      true,
    )
    assert.ok(Number.isFinite(plan.map[M.windows + 2]!), `${height}`)
  }
})

test('a camera that moves less than a quad of the grid leaves the map as it was drawn', () => {
  const waves = wavesAt(0)
  const at = (x: number) => {
    const plan = emptyPlan()
    planCaustics(plan, lookDown([sheet(POOL, waves)], [x, 4, 0]))
    return plan
  }
  const first = at(0.01),
    near = at(0.02),
    far = at(1)
  assert.deepEqual(near.map, first.map)
  assert.deepEqual(near.waves, first.waves)
  assert.notDeepEqual(near.view, first.view, 'the reads follow the eye')
  assert.notDeepEqual(far.origin, first.origin)
})

test("the waves' phases are carried to the windows' origin, kilometres from the world's", () => {
  const waves = wavesAt(0),
    plan = emptyPlan()
  const x = 40_000,
    z = -25_000
  planCaustics(plan, lookDown([sheet([x - 3, 0, z - 3, x + 3, 0, z + 3], waves)], [x, 4, z]))
  const model = waves.waveModel
  for (let w = 0; w < model.count; w++) {
    const [dirX, dirZ, k] = plan.waves.subarray(w * WAVE_FLOATS)
    const phase = plan.waves.subarray(w * WAVE_FLOATS)[5]!
    const here = k! * (dirX! * 0.7 + dirZ! * 0.4) - phase
    const wx = plan.origin[0]! + 0.7,
      wz = plan.origin[1]! + 0.4
    const there = model.k[w]! * (model.dirX[w]! * wx + model.dirZ[w]! * wz) - model.phase[w]!
    assert.ok(Math.abs(Math.sin(here) - Math.sin(there)) < 1e-4, `wave ${w}`)
  }
})

test('a wave too short for the grid of a window is left out of it, and whole in the finer one', () => {
  const waves = wavesAt(0),
    plan = emptyPlan()
  // From a hundred and twenty metres up: the near window's quad spans a metre, the far one's three.
  planCaustics(plan, lookDown([sheet([-160, 0, -160, 160, 0, 160], waves)], [0, 120, 0]))
  const [near, far] = [0, 1].map((window) => plan.waves[window * 2 * WAVE_FLOATS + 3]!)
  assert.ok(near! < waves.waveModel.amplitude[0]!)
  assert.equal(far, 0)
  planCaustics(plan, lookDown([sheet(POOL, waves)]))
  assert.equal(plan.waves[3], Math.fround(waves.waveModel.amplitude[0]!))
})
