// Where the fine ripples lie (`ripplePlan.ts`): they slide with the water's own time, the same from any origin, and lie on the
// water its waves carry alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import { carriedBy } from '../waterWaves.ts'
import { sheet, wavesAt } from '../caustics/plan.fixture.ts'
import { RIPPLE_LAYOUT, RIPPLE_RATIO, RIPPLE_TURNS } from './layout.ts'
import {
  rippleTime,
  rippleWaters,
  writeRipples,
  writeRippleSlide,
  type Ripples,
} from './ripplePlan.ts'

const RIPPLES: Ripples = { tile: 5, strength: 0.1, speed: 0.25, time: 0 }
/** A camera at `(x, 4, 0)` whose frustum holds everything. */
const from = (x: number) => ({ eye: Float64Array.of(x, 4, 0), planes: new Float64Array(24) }),
  WIDE = from(0)
const POOL = [-6, 0, -6, 6, 0, 6]

const slideOf = (given: Partial<Ripples>, x = 0, z = 0) => {
  const out = new Float32Array(4)
  writeRippleSlide(out, 0, { ...RIPPLES, ...given }, x, z)
  return [...out]
}
/** The distance between two fractions of a tile, round it. */
const apart = (a: number, b: number) => Math.abs(a - b - Math.round(a - b))

test('each layer slides along its own tile, by the metres the water’s time carries it', () => {
  const [near, across, wide, wideAcross] = slideOf({ time: 2 })
  assert.ok(apart(near!, -0.5 / 5) < 1e-6 && across === 0)
  // The wide layer, by the root of its width faster.
  assert.ok(apart(wide!, (-0.5 * Math.sqrt(RIPPLE_RATIO)) / 5) < 1e-6 && wideAcross === 0)
  assert.deepEqual(slideOf({ time: 7, speed: 0 }), [0, 0, 0, 0])
})

test('the slide read from another origin is the same point of the images, far from the world’s own', () => {
  const [x, z] = [81234.5, -40321.25],
    from = slideOf({ time: 3 }),
    there = slideOf({ time: 3 }, x, z)
  RIPPLE_TURNS.forEach((turn, layer) => {
    const width = layer ? 5 / RIPPLE_RATIO : 5,
      along = (x * Math.cos(turn) + z * Math.sin(turn)) / width,
      across = (z * Math.cos(turn) - x * Math.sin(turn)) / width
    assert.ok(apart(there[layer * 2]!, from[layer * 2]! + along) < 1e-5)
    assert.ok(apart(there[layer * 2 + 1]!, from[layer * 2 + 1]! + across) < 1e-5)
  })
})

test('a day of simulated time still slides by the millimetre', () => {
  const [a] = slideOf({ time: 86400 }),
    [b] = slideOf({ time: 86400.004 })
  assert.ok(Math.abs(apart(a!, b!) * 5 - 0.001) < 1e-5)
})

test('the ripples lie at the levels of the water its waves carry, a hidden or a still one apart', () => {
  const calm = new WaterSurface({ level: -3, waves: [] }),
    sea = wavesAt(2),
    hidden = { ...sheet(POOL, wavesAt(9)), hidden: true } as ReturnType<typeof sheet>
  const items = [sheet(POOL, sea), sheet(POOL, null), sheet(POOL, sea), sheet(POOL, calm), hidden]
  const { at: R, words: length } = RIPPLE_LAYOUT,
    words = new Float32Array(length)
  writeRipples(words, R, RIPPLES, items, rippleWaters(), WIDE.eye, WIDE.planes)
  assert.deepEqual([...words.subarray(R.rippleLevels, R.rippleLevels + 4)], [2, -3, 0, 0])
  const reaches = [...words.subarray(R.rippleReaches, R.rippleReaches + 4)]
  assert.ok(reaches[0]! > sea.crest && reaches[1]! > 0)
  assert.ok(reaches[2]! < 0 && reaches[3]! < 0, 'no height lies on a level left empty')
  sea.setTime(4)
  calm.setTime(6)
  assert.equal(rippleTime(items), 6)
  assert.equal(rippleTime([sheet(POOL, null)]), undefined)
})

test('water no waves carry lies flat at its box, at the time of its world’s water, held as drawn', () => {
  const surface = new WaterSurface({ level: 0, waves: [] }),
    drawn: unknown[] = [],
    link = { flatWater: { surface, sea: null, hold: (node: unknown) => void drawn.push(node) } }
  const pool = sheet([-6, 0, -6, 6, 1.5, 6], null)
  Object.assign((pool.drawSource as unknown as { node: object }).node, { _link: link })
  surface.time = 5
  assert.equal(rippleTime([pool]), 5)
  const { at: R, words: length } = RIPPLE_LAYOUT,
    words = new Float32Array(length)
  writeRipples(words, R, RIPPLES, [pool], rippleWaters(), WIDE.eye, WIDE.planes)
  assert.equal(words[R.rippleLevels], 1.5)
  assert.ok(words[R.rippleReaches]! > 0)
  assert.equal(drawn.length, 2, 'its world told at each read')
  assert.equal(carriedBy(pool), carriedBy(pool), 'one surface, made once')
  assert.equal(carriedBy({ ...pool, hidden: true } as typeof pool), undefined)
})

test('a surface the page made, ahead of its world, holds no other water’s ripples back', () => {
  const sea = wavesAt(0).setTime(3),
    own = wavesAt(1).setTime(500),
    flatWater = { surface: new WaterSurface({ level: 0, waves: [] }), sea, hold() {} }
  const linked = (waves: WaterSurface) => {
    const item = sheet(POOL, waves)
    Object.assign((item.drawSource as unknown as { node: object }).node, { _link: { flatWater } })
    return item
  }
  assert.equal(rippleTime([linked(own), linked(sea)]), 3, 'the world’s first')
  assert.equal(rippleTime([linked(own)]), 500, 'its own alone')
})

test('the places go to the waters in view, those that wave first, then the nearest, and stay put', () => {
  const { at: R, words: length } = RIPPLE_LAYOUT,
    words = new Float32Array(length),
    held = rippleWaters()
  /** A pool of its own level, `x` metres along. */
  const pool = (x: number, level: number) =>
    sheet([x, level, 0, x + 1, level, 1], new WaterSurface({ level, waves: [] }))
  const pools = [0, 10, 20, 30, 40].map((x, k) => pool(x, -k - 1)),
    sea = sheet([500, 0, 0, 900, 0, 400], wavesAt(0))
  const placed = (cam: ReturnType<typeof from>, items = [...pools, sea]) => {
    writeRipples(words, R, RIPPLES, items, held, cam.eye, cam.planes)
    return [...words.subarray(R.rippleLevels, R.rippleLevels + 4)]
  }
  const first = placed(from(0))
  assert.deepEqual([...first].sort(), [-1, -2, -3, 0], 'the sea, then the three nearest')
  // The second and the fifth pools are as near from x = 26.28: a camera that trembles there moves none.
  const drawn = placed(from(26.1))
  for (const x of [26.5, 26.1, 26.6, 26]) assert.deepEqual(placed(from(x)), drawn)
  const far = placed(from(40))
  assert.deepEqual([...far].sort(), [-3, -4, -5, 0], 'clearly nearer, they take the places')
  assert.equal(far.indexOf(0), first.indexOf(0), 'the sea never left its own')
  // A plane that leaves out what lies past x = 100: the sea is out of view.
  const near = from(0)
  near.planes.set([-1, 0, 0, 100])
  assert.deepEqual([...placed(near)].sort(), [-1, -2, -3, -4])
  // Two metres past it at rest, a long steep wave pushes its edge into view: the image draws it, with its ripples.
  const swell = new WaterSurface({
    level: 7,
    waves: [{ direction: [1, 0], amplitude: 0.3, wavelength: 60, steepness: 0.8 }],
  })
  assert.ok(swell.waveModel!.aside > 2)
  assert.ok(placed(near, [sheet([102, 7, 0, 200, 7, 9], swell)]).includes(7))
})
