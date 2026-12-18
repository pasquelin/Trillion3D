// The light a blade takes under its canopy (`bladeOcclusion`, `bladeShade`): the leaves above a
// point of a blade hide the sky from it as Beer's law says, by the variety's leaf area its uniform
// carries (`leafArea`) times the layer's weight at its root (the share the seeding keeps at a
// density scale of 1), within a floor and full light; a blade laid by a step lies in the open, so
// the push lifts that shade by how far it lies, its tilt in quarter turns. The shader run on the
// processor answers as its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BLADE_LEAF_SHAPE,
  BLADE_NORMAL_FAR,
  BLADE_OCCLUSION_FLOOR,
  BLADE_OCCLUSION_K,
} from './bladeWgsl.ts'
import { bladeLeafArea, bladeOcclusion, bladeShade } from './blade.ts'
import { close, drawOf, runner, variety } from './bladeWgsl.fixture.ts'
import { canopyNormal, canopyNormalWgsl } from '../../../../materials/surface/canopy.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { clamp, mix } from '../../../../../../math/src/scalar/reals.ts'
import { near, eyeAt, UP } from './bladeOcclusion.fixture.ts'

/** A dense tall sward, its root deep enough to reach the floor. */
const DENSE = variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012] })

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
    dense = drawOf(DENSE)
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

test('a blade laid by a step lies in the open: the push lifts the shade by its tilt', () => {
  const draw = drawOf(DENSE)
  const occl = bladeOcclusion(draw, 0)
  near(bladeShade(draw, 0, [0, 0]), occl, 1e-12, 'upright: the canopy')
  // The push is a tilt in quarter turns (`pushBend`): a quarter turn lies flat, in the open sky.
  near(bladeShade(draw, 0, [1, 0]), 1, 1e-12, 'laid flat: the open sky')
  near(bladeShade(draw, 0, [0, -0.5]), (occl + 1) / 2, 1e-12, 'half a quarter turn: halfway')
  near(bladeShade(draw, 0, [3, 4]), 1, 1e-12, 'never past the open sky')
  // A shallow wake leans a blade a little and lifts its shade as little, whatever its depth: a
  // variety laid 0.2 over at most, its blades at the full of their wake, some 18°.
  const shallow = drawOf(
    variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012], trampleDepth: 0.2 }),
  )
  near(bladeShade(shallow, 0, [0.2, 0]), mix(occl, 1, 0.2), 1e-12, 'a shallow wake')
  assert.ok(bladeShade(shallow, 0, [0.2, 0]) < 0.35, 'its root still in the shade')
})

test("the layer's weight at a blade's root thins its canopy", () => {
  const draw = drawOf(DENSE)
  near(bladeOcclusion(draw, 0, 1), bladeOcclusion(draw, 0), 0, 'a full weight, the variety')
  const thin = bladeOcclusion(draw, 0, 0.05)
  near(thin, Math.exp(-0.5 * draw.leafArea * 0.05), 1e-12, 'a twentieth of the leaves')
  assert.ok(thin > 0.5, `lone blades on a faint layer stand nearly in the open: ${thin}`)
  near(bladeOcclusion(draw, 0.3, 0), 1, 0, 'no layer, no canopy')
  near(bladeShade(draw, 0, [0, 0], 0.05), thin, 1e-12, 'the shade upright, thinned')
  near(bladeShade(draw, 0, [0.5, 0], 0.05), mix(thin, 1, 0.5), 1e-12, 'and lifted')
})

test('the shader and its twin shade the same: the occlusion and its lift', () => {
  for (const draw of [
    drawOf(variety({}, {})),
    drawOf(DENSE),
    drawOf(variety({ density: 60000 }, { trampleDepth: 0 })),
  ]) {
    const run = runner(draw)
    for (const t of [0, 0.2, 0.4, 0.7, 1])
      for (const weight of [1, 0.4, 0.05, 0]) {
        const occl = bladeOcclusion(draw, t, weight)
        near(run.bladeOcclusion(t, weight), occl, 1e-6, `occlusion at ${t}, ${weight}`)
        for (const push of [
          [0, 0],
          [0.3, -0.2],
          [0.9, 0],
          [2, 2],
        ])
          close(
            [run.bladeShade(t, push, weight)],
            [bladeShade(draw, t, push, weight)],
            1e-6,
            `shade at ${t}, ${weight}`,
          )
      }
  }
})

test("the defaults' sparse canopy lights the foot of the blades: the old root shade's 0.55 to 0.98, the mean 0.91 to 0.99", () => {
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

test("the canopy's normal: the ground's leaned toward the eye by its share, the shader as its twin", () => {
  const run = shaderRun<{ canopyNormal(n: number[], v: number[], share: number): number[] }>(
    wgslModule(canopyNormalWgsl),
    ['canopyNormal'],
    {},
  )
  const v = eyeAt(10)
  close(canopyNormal(UP, v, 0), UP, 1e-12, 'no canopy, the ground')
  const whole = canopyNormal(UP, v, 1)
  const mean = [0, BLADE_NORMAL_FAR, -(1 - BLADE_NORMAL_FAR)]
  close(
    whole,
    mean.map((x) => x / Math.hypot(...mean)),
    1e-12,
    'the far blades’ mean',
  )
  // Straight down, no way to the eye along the ground: the ground's normal.
  close(canopyNormal(UP, [0, 1, 0], 1), UP, 1e-12, 'seen from above')
  for (const [n, eye, share] of [
    [UP, v, 0.5],
    [[0.1, 0.99, 0].map((x) => x / Math.hypot(0.1, 0.99)), eyeAt(3), 1],
    [UP, [0.6, 0.48, -0.64], 0.3],
    [UP, [0, 1, 0], 0.7],
  ] as [number[], number[], number][])
    close(run.canopyNormal(n, eye, share), canopyNormal(n, eye, share), 1e-6, `at ${share}`)
})
