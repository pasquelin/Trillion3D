// The shadows' level of detail follows the streaming quality scale by steps of half an octave, a
// step held across a scale that hovers at an edge: a coarser one only once the scale's inverse has
// passed its edge by a tenth more, a finer one as soon as it is the nearest, the first reading the
// nearest — never coarser than the nearest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shadowLodScale } from './shadowLodScale.ts'

/** The settings the maps are planned with: no bias. */
const NO_BIAS = { shadowGeometryLodBias: 0 }

/** The scale each image of a runtime of no bias takes, its images drawn at `qualities`, one each. */
function scales(qualities: readonly number[]) {
  const rt = {
    services: { residency: { qualityScale: 1 } },
    run: { frame: 0 },
  }
  return qualities.map((quality) => {
    rt.run.frame++
    rt.services.residency.qualityScale = quality
    return shadowLodScale(rt, NO_BIAS)
  })
}

/** The step nearest `quality`, half an octave a step: what a first reading takes. */
const nearest = (quality: number) => 2 ** (Math.round(Math.log2(quality) * 2) / 2)
/** The first step under 1, and the quality its edge is at: two to the minus a quarter. */
const HALF = 2 ** -0.5,
  EDGE = 2 ** -0.25

test('the first reading takes the nearest step, from 1 down to the floor of a tenth', () => {
  // Each pair is either side of an edge: 0.841, 0.595, 0.420, 0.297, 0.210, 0.149, 0.105.
  const qualities = [1, 0.97, 0.845, 0.835, 0.6, 0.59, 0.5, 0.425, 0.415, 0.3, 0.295, 0.215, 0.205]
  for (const quality of [...qualities, 0.15, 0.145, 0.12, 0.106, 0.104, 0.1])
    assert.equal(scales([quality])[0], nearest(quality), `a quality of ${quality}`)
})

test('a quality hovering at the edge of two steps keeps the step it had, never coarser than the nearest', () => {
  assert.deepEqual(scales([1, 0.82, 0.86, 0.82, 0.86]), [1, 1, 1, 1, 1], 'come from above')
  assert.deepEqual(scales([0.7, 0.83, 0.8, 0.83]), [HALF, HALF, HALF, HALF], 'come from below')
})

test('a coarser step only past a tenth beyond its edge, a finer one at once', () => {
  assert.deepEqual(scales([1, EDGE / 1.09, EDGE / 1.11]), [1, 1, HALF], 'a tenth past the edge')
  assert.deepEqual(scales([0.7, EDGE * 1.01]), [HALF, 1], 'the finer step once it is the nearest')
  // A fall of two steps at once is held at each step's margin: nearest the second step, within a
  // tenth of its edge, the first.
  assert.deepEqual(scales([1, 0.55]), [1, HALF], 'within the second edge’s tenth')
  assert.deepEqual(scales([1, 0.5]), [1, 0.5], 'past it')
})

test('the scale is worked out once an image, whatever the quality does before the next', () => {
  const rt = {
    services: { residency: { qualityScale: 1 } },
    run: { frame: 1 },
  }
  assert.equal(shadowLodScale(rt, NO_BIAS), 1)
  rt.services.residency.qualityScale = 0.5
  assert.equal(shadowLodScale(rt, NO_BIAS), 1, 'the same image: the scale it took')
  rt.run.frame++
  assert.equal(shadowLodScale(rt, NO_BIAS), 0.5, 'the next image reads the quality again')
})
