// The texels beside a mover's (#1598, `probeFilterWgsl.ts` run in JavaScript by `shaderRun`, the composite's mark of them laid on by the
// shipped `spBesideImages`, `probeFilter.fixture.ts`): a ray lands in one of the four texels round its point, so a texel's history holds the
// light of the directions up to a texel from its centre. A still probe's texel beside one a mover's ray met this image whose marks allow no
// image (a light that changed, the place a mover left; `screenProbeMoverKept.test.ts` for those that allow some) — its eight neighbours,
// across the octahedron's folds — reads no history. One no ray fell in (a quarter of the directions a mover newly covers: kept,
// it held the light the mover hid, the mover's leading strip where it stopped) shows none, the spatial filter fills it, its next ray counts
// whole; one a ray fell in (its ray passed beside the mover: kept, it held the red of a box where the box left, a tenth of it going an
// image) shows its own ray alone. One no mover's ray stands beside keeps its history as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LONGEST, memoryImage, type Texel, type Texels } from './probeFilter.fixture.ts'

/** The code of the wall's and of the mover's hits, and the mover's light. */
const CODE = 40
const MOVER = [0.1, 0.1, 0.6]
/** The wall's still light along texel `t`. */
const wall = (t: number[]) => [0.5 + 0.01 * t[0]!, 0.4, 0.3 + 0.01 * t[1]!]

/** A still probe that saw the wall along every direction for twice the longest history: its words. */
function settled() {
  let history: Texels = new Map()
  for (let k = 0; k < 2 * LONGEST; k++)
    history = memoryImage((t) => [...wall(t), CODE], history).history
  return history
}

/** The image the mover comes: the texels of `met` a ray of which met it, those of `none` no ray fell in, every other the wall's. */
function arrival(history: Texels, met: readonly string[], none: readonly string[]) {
  return memoryImage((t) => {
    const key = String(t)
    if (met.includes(key)) return [...MOVER, -CODE]
    return none.includes(key) ? [0, 0, 0, 0] : [...wall(t), CODE]
  }, history)
}

/** The image after it, the mover standing: its light, unmarked, along `covered`, the wall's elsewhere. */
function standing(history: Texels, covered: readonly string[]) {
  return memoryImage(
    (t): Texel => (covered.includes(String(t)) ? [...MOVER, CODE] : [...wall(t), CODE]),
    history,
  )
}

test('a texel no ray fell in beside one the mover’s ray met shows none, its next ray counting whole', () => {
  const came = arrival(settled(), ['3,2'], ['4,2'])
  assert.deepEqual(
    came.filtered.get('4,2'),
    [0, 0, 0, 0],
    'no history shown: the spatial filter fills it',
  )
  assert.equal(came.history.get('4,2')![3], 0, 'no image kept')
  const stood = standing(came.history, ['3,2', '4,2'])
  assert.deepEqual(
    stood.filtered.get('4,2'),
    [...MOVER, CODE],
    'the mover’s light whole, none of the wall it hid',
  )
})

test('across the octahedron’s fold: the texel left of (0, 1) is (0, 6)', () => {
  const came = arrival(settled(), ['0,6'], ['0,1'])
  assert.deepEqual(came.filtered.get('0,1'), [0, 0, 0, 0])
  const alone = arrival(settled(), ['0,3'], ['0,1'])
  assert.notDeepEqual(alone.filtered.get('0,1'), [0, 0, 0, 0], '(0, 3) stands two texels off')
})

test('where a box left, a texel a ray fell in beside one the crossing ray met shows its own ray alone; two texels off it keeps the box’s light', () => {
  // The box stood along (3, 2) to (5, 2): the probe's history there holds its light, still (the box did not move).
  const box = ['3,2', '4,2', '5,2']
  let history: Texels = settled()
  for (let k = 0; k < 2 * LONGEST; k++) history = standing(history, box).history
  // The image it leaves: the ray that crossed its place fell in (3, 2), marked; those of (4, 2) and (5, 2) passed beside it, the wall's.
  const left = arrival(history, ['3,2'], [])
  assert.deepEqual(left.filtered.get('4,2'), [...wall([4, 2]), CODE], 'its own ray alone')
  assert.equal(left.history.get('4,2')![3], (CODE / 2) * 16 + 1, 'one image, still')
  const held = history.get('5,2')!
  assert.ok(Math.abs(held[0]! - MOVER[0]!) < 0.1, `the box’s light held: ${held}`)
  const share = 1 / LONGEST
  const kept = left.filtered.get('5,2')!
  wall([5, 2]).forEach((c, at) =>
    assert.ok(Math.abs(kept[at]! - (held[at]! * (1 - share) + c * share)) < 1e-12, `${kept}`),
  )
})

test('a texel no ray fell in with no mover’s ray beside it keeps its history and mixes its none in, as before', () => {
  const history = settled()
  const came = arrival(history, ['3,2'], ['6,6'])
  const kept = came.filtered.get('6,6')!
  const share = 1 / LONGEST
  wall([6, 6]).forEach((c, at) =>
    assert.ok(Math.abs(kept[at]! - c * (1 - share)) < 1e-12, `${kept}`),
  )
  assert.equal(kept[3], CODE, 'the hit kept')
  assert.equal(came.history.get('6,6')![3]! & 15, 15, 'the longest')
})
