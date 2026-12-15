// The light a blade takes under its canopy (`bladeOcclusion`, `bladeShade`): the leaves above a
// point of a blade hide the sky from it as Beer's law says, by the variety's leaf area its uniform
// carries (`leafArea`), within a floor and full light; a blade laid by a step lies in the open, so
// the push lifts that shade by how far it lies of the variety's `trampleDepth`. The shader run on
// the processor answers as its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLADE_LEAF_SHAPE, BLADE_OCCLUSION_FLOOR, BLADE_OCCLUSION_K } from './bladeWgsl.ts'
import { bladeLeafArea, bladeOcclusion, bladeShade } from './blade.ts'
import { close, drawOf, runner, variety } from './bladeWgsl.fixture.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { GRASS_BLADE_DEFAULTS } from '../varietyDefaults.ts'

const near = (a: number, b: number, tolerance: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} against ${b}`)

test("the uniform carries the variety's leaf area: blades a square metre × height × root width × shape", () => {
  const blades = variety({ density: 4000 }, { height: [0.2, 0.6], width: [0.004, 0.008] })
  const expected = 40 * 0.4 * 0.006 * BLADE_LEAF_SHAPE
  near(bladeLeafArea(blades), expected, 1e-12, 'leaf area')
  near(drawOf(blades).leafArea, expected, 1e-7, 'in the uniform')
  // Twice the blades, twice the leaves.
  const twice = variety({ density: 8000 }, { height: [0.2, 0.6], width: [0.004, 0.008] })
  near(drawOf(twice).leafArea, 2 * expected, 1e-7, 'twice as dense')
  assert.equal(BLADE_LEAF_SHAPE, 0.55)
  assert.equal(BLADE_OCCLUSION_K, 0.5)
})

test("the canopy's shade: Beer's law down the blade, full light at its tip, a floor at its root", () => {
  const sparse = drawOf(variety({}, {})),
    dense = drawOf(variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012] }))
  for (const draw of [sparse, dense]) {
    const law = (t: number) =>
      clamp(Math.exp(-0.5 * draw.leafArea * (1 - t)), BLADE_OCCLUSION_FLOOR, 1)
    for (const t of [0, 0.4, 1]) near(bladeOcclusion(draw, t), law(t), 1e-12, `at t ${t}`)
    near(bladeOcclusion(draw, 1), 1, 0, 'the tip in the open')
    assert.ok(bladeOcclusion(draw, 0) <= bladeOcclusion(draw, 0.4), 'darker down the blade')
  }
  assert.ok(bladeOcclusion(sparse, 0) < bladeOcclusion(sparse, 0.4), 'strictly, off the floor')
  // Defaults: 25 blades a m², 0.425 m tall, 6.5 mm wide — a sparse canopy, its root hardly hidden.
  near(sparse.leafArea, 25 * 0.425 * 0.0065 * 0.55, 1e-7, 'the default leaf area')
  near(bladeOcclusion(sparse, 0), Math.exp(-0.5 * sparse.leafArea), 1e-7, 'default root')
  near(bladeOcclusion(sparse, 0.4), Math.exp(-0.3 * sparse.leafArea), 1e-7, 'default 0.4')
  // A dense tall sward: the root reaches the floor, never black.
  assert.equal(bladeOcclusion(dense, 0), BLADE_OCCLUSION_FLOOR)
  assert.ok(bladeOcclusion(dense, 0.4) >= BLADE_OCCLUSION_FLOOR)
  // A denser sward shades more at every height but its tip.
  for (const t of [0, 0.4, 0.9]) assert.ok(bladeOcclusion(dense, t) < bladeOcclusion(sparse, t))
})

test('a blade laid by a step lies in the open: the push lifts the shade by how far it lies', () => {
  const draw = drawOf(variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012] }))
  const depth = draw.trample[2]
  near(depth, GRASS_BLADE_DEFAULTS.blades.trampleDepth, 1e-7, 'the default depth')
  const occl = bladeOcclusion(draw, 0)
  near(bladeShade(draw, 0, [0, 0]), occl, 1e-12, 'upright: the canopy')
  near(bladeShade(draw, 0, [depth, 0]), 1, 1e-7, 'laid flat: the open sky')
  near(bladeShade(draw, 0, [0, -depth / 2]), (occl + 1) / 2, 1e-7, 'half laid: halfway')
  near(bladeShade(draw, 0, [3, 4]), 1, 1e-12, 'never past the open sky')
  // No wake in the variety: no lift, whatever the push.
  const none = drawOf(variety({ density: 400000 }, { height: [0.4, 0.8], trampleDepth: 0 }))
  near(bladeShade(none, 0, [0.5, 0]), bladeOcclusion(none, 0), 0, 'trampleDepth 0')
})

test('the shader and its twin shade the same: the occlusion and its lift', () => {
  for (const draw of [
    drawOf(variety({}, {})),
    drawOf(variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012] })),
    drawOf(variety({ density: 60000 }, { trampleDepth: 0 })),
  ]) {
    const run = runner(draw)
    for (const t of [0, 0.2, 0.4, 0.7, 1]) {
      near(run.bladeOcclusion(t), bladeOcclusion(draw, t), 1e-6, `occlusion at ${t}`)
      for (const push of [
        [0, 0],
        [0.3, -0.2],
        [0.9, 0],
        [2, 2],
      ])
        close([run.bladeShade(t, push)], [bladeShade(draw, t, push)], 1e-6, `shade at ${t}`)
    }
  }
})

test('the defaults keep their look: the mean light over a blade, old root shade against the canopy', () => {
  const draw = drawOf(variety({}, {}))
  // The fixed root shade it replaces: 0.55 at the root, rising to none by 0.4 of the length.
  const old = (t: number) => {
    const x = clamp(t / 0.4, 0, 1)
    return 0.55 + 0.45 * x * x * (3 - 2 * x)
  }
  let before = 0,
    after = 0
  const steps = 1000
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps
    before += old(t) / steps
    after += bladeOcclusion(draw, t) / steps
  }
  near(before, 0.91, 1e-3, 'the old mean')
  // The defaults' canopy is sparse: its root far lighter than the fixed shade's, its top a hair
  // under the full light the fixed shade gave it past 0.4 — under 2 % at any height.
  for (let k = 0; k <= 10; k++) assert.ok(bladeOcclusion(draw, k / 10) >= old(k / 10) - 0.02)
  assert.ok(bladeOcclusion(draw, 0) > 0.95, 'the root')
  assert.ok(after > before && after < 1, `the new mean ${after}`)
})
