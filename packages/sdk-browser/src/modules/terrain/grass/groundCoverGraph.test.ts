// The covered graph (`groundCover.ts`) computes the twin's arithmetic: the cover over the page's own
// surface in each view, the blades drawn shortened by their height layer's weight.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compileGraph } from '../../../materials/graph/compile.ts'
import { CANOPY_SHADING_MODEL } from '../../../materials/surface/canopy.ts'
import { COLOR_SAMPLE_WGSL } from '../../../materials/virtual/wgsl.ts'
import { variety } from './blades/seed.fixture.ts'
import {
  coverGraph,
  coverParameter,
  coveredSurface,
  coverValues,
  type CoverValues,
} from './groundCover.ts'
import { near, FOCAL, DEFAULT_VALUES, evaluate, pageGraph, reads } from './groundCover.fixture.ts'

test('the covered graph computes the twin’s cover over the page’s own surface, in each view', () => {
  const page = pageGraph()
  const g = coverGraph(page, [1, 1])!
  assert.equal(reads(g), reads(page), 'the weights the page reads, read again by none')
  const program = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  assert.ok(program.functions.baseColor && program.functions.roughness, 'its program compiles')
  // A layer the page reads no weights of — a mask — is read by the cover itself.
  assert.equal(reads(coverGraph(page, [5])!), reads(page) + 1)
  const thin = coverValues(
    variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1], transmission: 0.8, opacity: 0.3 }),
    1,
  )
  const laid: CoverValues[] = [DEFAULT_VALUES, thin]
  laid.forEach((values, slot) => {
    for (const part of ['colour', 'reach', 'rings', 'grow', 'light'] as const)
      g.set(coverParameter(slot, part), values[part])
  })
  // One material for every view: each view's own focal length, its own rings.
  for (const focal of [FOCAL, FOCAL / 3, 4 * FOCAL])
    for (const [weights, eye, world] of [
      [
        [0.2, 0.8, 0, 0],
        [0, 1.7, 0],
        [3, 0, 4],
      ],
      [
        [0, 1, 0, 0],
        [0, 1.7, 0],
        [40, 0, 20],
      ],
      [
        [0, 1, 0, 0],
        [0, 25, 0],
        [5, 0, 1],
      ],
      [
        [0.5, 0.5, 0, 0],
        [0, 2, 0],
        [80, 0, 30],
      ],
      [
        [0.7, 0.3, 0, 0],
        [0, 2, 0],
        [55, 0, 10],
      ],
      [
        [0, 1, 0, 0],
        [0, 1.7, 0],
        [130, 0, 0],
      ],
    ]) {
      const at = { weights: weights!, eye: eye!, world: world!, normal: [0, 1, 0], focal }
      const toEye = at.eye.map((e, k) => e - at.world[k]!),
        d = Math.hypot(...toEye)
      const ground = [0.35, 0.25, 0.15].map(
        (soil, k) => soil * weights![0]! + [0.1, 0.3, 0.05][k]! * weights![1]!,
      )
      const twin = coveredSurface(
        { colour: ground, roughness: 0.9 },
        laid.map((values) => ({ values, w: weights![1]! })),
        d,
        toEye[1]! / d,
        focal,
      )
      const colour = evaluate(g, g.outputs.baseColor!, at),
        rough = evaluate(g, g.outputs.roughness!, at)
      for (let k = 0; k < 3; k++)
        assert.ok(near(colour[k]!, twin.colour[k], 1e-9), `${d} m: ${colour} ≠ ${twin.colour}`)
      assert.ok(near(rough[0]!, twin.roughness, 1e-9), `${d} m roughness`)
      // The canopy's light: its model, and its share, transmission and opacity as the twin's.
      assert.deepEqual(evaluate(g, g.outputs.shadingModel!, at), [CANOPY_SHADING_MODEL])
      const sheet = evaluate(g, g.outputs.subsurfaceColor!, at)
      const want = [twin.cover, twin.transmission, twin.opacity]
      for (let k = 0; k < 3; k++)
        assert.ok(near(sheet[k]!, want[k]!, 1e-9), `${d} m sheet: ${sheet} ≠ ${want}`)
      // Two varieties of their own light: each weighs by its depth, within the two.
      assert.ok(twin.transmission > 0.5 && twin.transmission < 0.8, `${twin.transmission}`)
      assert.ok(twin.opacity > 0.3 && twin.opacity < 0.6, `${twin.opacity}`)
      // The fine grass covers its share of the layer at every distance.
      assert.ok(twin.cover > 0, `${d} m covers, focal ${focal}`)
    }
})

test('the covered graph shortens the blades drawn by their height layer’s weight, as its twin', () => {
  const page = pageGraph()
  // The height layer read with the page's weights; one of another four read by the cover.
  const g = coverGraph(page, [1], false, [2])!
  assert.equal(reads(g), reads(page))
  assert.equal(reads(coverGraph(page, [1], false, [5])!), reads(page) + 1)
  const values = coverValues(variety({ density: 20000 }, { heightLayer: 'rock' }), 1)
  for (const part of ['colour', 'reach', 'rings', 'grow', 'light'] as const)
    g.set(coverParameter(0, part), values[part])
  for (const h of [1, 0.5, 0.1, 0])
    for (const world of [
      [3, 0, 4],
      [20, 0, 9],
      [130, 0, 0],
    ]) {
      const at = { weights: [0, 1, h, 0], eye: [0, 1.7, 0], world, normal: [0, 1, 0], focal: FOCAL }
      const toEye = at.eye.map((e, k) => e - world[k]!),
        d = Math.hypot(...toEye)
      const twin = coveredSurface(
        { colour: [0.1, 0.3, 0.05], roughness: 0.9 },
        [{ values, w: 1, h }],
        d,
        toEye[1]! / d,
        FOCAL,
      )
      const colour = evaluate(g, g.outputs.baseColor!, at)
      for (let k = 0; k < 3; k++)
        assert.ok(near(colour[k]!, twin.colour[k], 1e-9), `h ${h}, ${d} m: ${colour}`)
    }
})
