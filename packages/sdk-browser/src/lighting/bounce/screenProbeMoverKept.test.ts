// A still probe keeps a mover's light over the images it slides by half a texel at most (#1598, `probeFilterWgsl.ts` run in JavaScript by
// `shaderRun`, the composite's marks laid on by `probeFilter.fixture.ts`). A floor probe at the foot of a gliding box dropped its directions
// toward the box at every image the box moved, and rebuilt them from one image of rays the image it stopped: the worst block of the image
// after a stop was at the box's foot. A direction a mover's ray met now keeps the mover's history over the images its marks allow (the
// composite's, above the code: those over which what its rays met slides across it by half a texel at most); it reads a mover's history
// alone — a still one is the light the mover came over —; where its marks allow none (a light that changed, a hit sliding past half a texel
// an image) it shows its own light and keeps none, so the next image reads nothing of it (the screen's hits read the last lit image). The
// image a mover stops, a direction a still ray fell in reads the mover's history on (one the mover left is crossed by its ray, which is
// marked); one no ray fell in reads a still history alone. A texel beside a mover's keeps its history over the images its moving
// neighbours allow.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CODE_SPAN, LONGEST, memoryImage, type Texel, type Texels } from './probeFilter.fixture.ts'

/** The code of every hit, the history's word of it, the wall's light and the mover's. */
const CODE = 40
const HIT = (CODE / 2) * 16
const WALL = [0.5, 0.5, 0.5]
const MOVER = [0.8, 0.8, 0.8]

/** The composite's texel of a mover's ray whose marks allow `images` images. */
const moverTexel = (images: number): Texel => [...MOVER, -(CODE + images * CODE_SPAN)]

/** One image of a still probe whose history holds `history` and whose texels are the wall's but those `fresh` names. */
function image(fresh: Record<string, Texel>, history: Texels) {
  return memoryImage((t) => fresh[String(t)] ?? [...WALL, CODE], history)
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.every((x, i) => Math.abs(x - b[i]!) < 1e-12)

test('a direction a mover’s ray met reads a mover’s history, held to the images its marks allow, and is marked a mover’s', () => {
  const three = new Map([['0,0', [0.2, 0.2, 0.2, -(HIT + 3)]]])
  const kept = image({ '0,0': moverTexel(5) }, three)
  assert.ok(
    near(kept.filtered.get('0,0')!, [0.35, 0.35, 0.35, CODE]),
    'three images and this one, at a quarter',
  )
  assert.equal(kept.history.get('0,0')![3], -(HIT + 4), 'four images, a mover’s')
  // Its marks allow two: the new light at a half, two images held.
  const six = new Map([['0,0', [0.2, 0.2, 0.2, -(HIT + 6)]]])
  const two = image({ '0,0': moverTexel(2) }, six)
  assert.ok(near(two.filtered.get('0,0')!, [0.5, 0.5, 0.5, CODE]), `${two.filtered.get('0,0')}`)
  assert.equal(two.history.get('0,0')![3], -(HIT + 2))
})

test('a direction a mover’s ray met that held a still light — the mover came — reads none of it', () => {
  const came = image({ '0,0': moverTexel(5) }, new Map([['0,0', [...WALL, HIT + LONGEST]]]))
  assert.deepEqual(came.filtered.get('0,0'), moverTexel(5).slice(0, 3).concat(CODE))
  assert.equal(came.history.get('0,0')![3], -(HIT + 1), 'one image, a mover’s')
})

test('a direction whose marks allow no image shows its own light and keeps none: the next image reads nothing of it', () => {
  const mover = new Map([['0,0', [0.2, 0.2, 0.2, -(HIT + 3)]]])
  const none = image({ '0,0': moverTexel(0) }, mover)
  assert.deepEqual(none.filtered.get('0,0'), [...MOVER, CODE], 'its own light')
  assert.equal(none.history.get('0,0')![3], -HIT, 'no image kept, its hit and its mark')
  const next = image({}, none.history)
  assert.deepEqual(next.filtered.get('0,0'), [...WALL, CODE], 'the next image: its own ray alone')
  assert.equal(next.history.get('0,0')![3], HIT + 1)
})

test('the image a mover stops, a direction a still ray fell in reads the mover’s history on; one no ray fell in a still one alone', () => {
  const glided = new Map([['0,0', [0.2, 0.2, 0.2, -(HIT + 4)]]])
  const stopped = image({ '0,0': [...MOVER, CODE] }, glided)
  assert.ok(
    near(stopped.filtered.get('0,0')!, [0.32, 0.32, 0.32, CODE]),
    'four images and this one',
  )
  assert.equal(stopped.history.get('0,0')![3], HIT + 5, 'five images, still')
  const rayless = image({ '0,0': [0, 0, 0, 0] }, glided)
  assert.deepEqual(rayless.filtered.get('0,0'), [0, 0, 0, 0], 'no ray, no still history: nothing')
  assert.equal(rayless.history.get('0,0')![3], 0)
})

test('a texel beside a mover’s keeps its history over the images the mover allows; none where it allows none', () => {
  const settled = new Map([['4,2', [0.6, 0.6, 0.6, HIT + LONGEST]]])
  const beside = image({ '3,2': moverTexel(4) }, settled)
  // Four allowed: four images held beside it, the new light at a quarter.
  const quarter = 0.6 + (WALL[0]! - 0.6) / 4
  assert.ok(
    near(beside.filtered.get('4,2')!, [quarter, quarter, quarter, CODE]),
    `${beside.filtered.get('4,2')}`,
  )
  assert.equal(beside.history.get('4,2')![3], HIT + 4, 'four images, still')
  const dropped = image({ '3,2': moverTexel(0) }, settled)
  assert.deepEqual(dropped.filtered.get('4,2'), [...WALL, CODE], 'its own ray alone')
  assert.equal(dropped.history.get('4,2')![3], HIT + 1)
})

test('a box gliding over a still probe’s directions keeps them, so the image it stops holds as many images as its glide allowed and one', () => {
  const covered = ['1,1', '2,1', '1,2', '2,2']
  let history: Texels = new Map()
  const gliding = Object.fromEntries(covered.map((key) => [key, moverTexel(6)]))
  for (let k = 0; k < 2 * LONGEST; k++) history = image(gliding, history).history
  const stopped = image(Object.fromEntries(covered.map((key) => [key, [...MOVER, CODE]])), history)
  for (const key of covered) assert.equal(stopped.history.get(key)![3], HIT + 7, key)
})
